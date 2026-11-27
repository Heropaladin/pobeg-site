#!/bin/sh

set -e

# 获取脚本所在目录
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$SCRIPT_DIR"

# 存储所有子进程的 PID
pids=""

# 清理函数：优雅关闭所有服务
cleanup() {
    echo ""
    echo "🛑 正在关闭所有服务..."
    
    # 发送 SIGTERM 信号给所有子进程
    for pid in $pids; do
        if kill -0 "$pid" 2>/dev/null; then
            service_name=$(ps -p "$pid" -o comm= 2>/dev/null || echo "unknown")
            echo "   关闭进程 $pid ($service_name)..."
            kill -TERM "$pid" 2>/dev/null
        fi
    done
    
    # 等待所有进程退出（最多等待 5 秒）
    sleep 1
    for pid in $pids; do
        if kill -0 "$pid" 2>/dev/null; then
            # 如果还在运行，等待最多 4 秒
            timeout=4
            while [ $timeout -gt 0 ] && kill -0 "$pid" 2>/dev/null; do
                sleep 1
                timeout=$((timeout - 1))
            done
            # 如果仍然在运行，强制关闭
            if kill -0 "$pid" 2>/dev/null; then
                echo "   强制关闭进程 $pid..."
                kill -KILL "$pid" 2>/dev/null
            fi
        fi
    done
    
    echo "✅ 所有服务已关闭"
    exit 0
}

echo "🚀 开始启动所有服务..."
echo ""

# 切换到构建目录
cd "$BUILD_DIR" || exit 1

ls -lah

# ── Постоянная база данных (переживает деплои) ────────────────────────────────
# База, уехавшая в пакете, при каждом деплое заменяется целиком — игроки и их
# прогресс терялись при каждом обновлении. Поэтому прод работает с ПОСТОЯННОЙ
# базой: она создаётся один раз (при первом запуске) и больше НИКОГДА не
# перезаписывается. Деплой может обновлять только код; на базу он не влияет.
#
#   APP_DATA_DIR       — каталог постоянной базы (по умолчанию /app/data,
#                        вне путей, которые деплой-пакет перезаписывает)
#   SCRIPT_DIR/db/seed.db — «сид» из пакета: схема + аккаунты. Нужен только
#                        при ПЕРВОМ запуске (когда постоянной базы ещё нет)
#   SCRIPT_DIR/db/custom.db — путь баз прошлых деплоев; если на проде есть
#                        старый файл — он переносится в постоянное хранилище,
#                        и прогресс, сделанный игроками, полностью сохраняется.
#
# Если платформа передаёт свою DATABASE_URL — она имеет приоритет (как и раньше).

RUNTIME_DB_DIR="${APP_DATA_DIR:-/app/data}"
RUNTIME_DB_PATH="$RUNTIME_DB_DIR/custom.db"
PACKAGED_SEED_DB_PATH="$SCRIPT_DIR/db/seed.db"
LEGACY_PACKAGED_DB_PATH="$SCRIPT_DIR/db/custom.db"

# Python 依赖在构建阶段安装进部署产物，不复用 Sandbox 的 /home/z/.venv。
# Next.js 及其启动的子进程都会继承这组路径。
if [ -d "/app/python-runtime/site-packages" ]; then
    export PYTHONPATH="/app/python-runtime/site-packages:/app/next-service-dist${PYTHONPATH:+:$PYTHONPATH}"
    export PATH="/app/python-runtime/site-packages/bin:$PATH"
    export PYTHONDONTWRITEBYTECODE=1
    export PYTHONUNBUFFERED=1
    echo "🐍 已启用部署包内 Python runtime: $(python --version 2>&1)"
fi

# 启动 Next.js 服务器
if [ -f "./next-service-dist/server.js" ]; then
    echo "🚀 启动 Next.js 服务器..."
    cd next-service-dist/ || exit 1

    # 设置环境变量
    export NODE_ENV=production
    export PORT="${PORT:-3000}"
    export HOSTNAME="${HOSTNAME:-0.0.0.0}"

    # ── Выбор базы данных ──
    # DATABASE_URL платформы уважается, только если она указывает ВНЕ пакета
    # (например, на смонтированный платформой том). Если же она указывает на
    # базу внутри пакета (legacy-путь старых деплоев /app/db/custom.db), то
    # это та самая база, которую каждый деплой затирает, — её содержимое
    # переносится в постоянное хранилище, а DATABASE_URL переписывается.
    DB_URL_PATH="${DATABASE_URL#file:}"
    if [ -n "$DB_URL_PATH" ] && [ "$DB_URL_PATH" != "$LEGACY_PACKAGED_DB_PATH" ]; then
        echo "🗄️  当前使用外部指定数据库: $DATABASE_URL"
    else
        if [ -n "$DB_URL_PATH" ]; then
            echo "⚠️  DATABASE_URL указывает на базу внутри пакета — legacy-схема, которую затирает каждый деплой. Переносим в постоянное хранилище."
        fi
        # ── Готовим постоянную базу (однократно) ──
        if mkdir -p "$RUNTIME_DB_DIR" 2>/dev/null; then
            if [ ! -f "$RUNTIME_DB_PATH" ]; then
                if [ -f "$LEGACY_PACKAGED_DB_PATH" ]; then
                    # Прошлые деплои держали базу внутри пакета (/app/db/custom.db).
                    # Она содержит ПРОГРЕСС ИГРОКОВ с прода — переносим её в
                    # постоянное хранилище как есть (миграция старых развёртываний).
                    # WAL/SHM переносим вместе с базой: в -wal могут лежать
                    # незаписанные данные, разделение файлов их потеряет бы.
                    echo "🗄️  Миграция: переношу прошлую базу $LEGACY_PACKAGED_DB_PATH → $RUNTIME_DB_PATH"
                    for suffix in "" "-wal" "-shm"; do
                        if [ -f "$LEGACY_PACKAGED_DB_PATH$suffix" ]; then
                            mv "$LEGACY_PACKAGED_DB_PATH$suffix" "$RUNTIME_DB_PATH$suffix"
                        fi
                    done
                elif [ -f "$PACKAGED_SEED_DB_PATH" ]; then
                    echo "🗄️  Первый запуск: создаю постоянную базу из сида $PACKAGED_SEED_DB_PATH → $RUNTIME_DB_PATH"
                    cp -a "$PACKAGED_SEED_DB_PATH" "$RUNTIME_DB_PATH"
                fi
            fi

            # Схема пакета может быть свежее постоянной базы (новые модели Prisma).
            # Достраиваем недостающие таблицы/колонки/индексы — данные не трогаем.
            if [ -f "$PACKAGED_SEED_DB_PATH" ] && [ -f "$RUNTIME_DB_PATH" ]; then
                bun "$SCRIPT_DIR/db-schema-sync.mjs" "$PACKAGED_SEED_DB_PATH" "$RUNTIME_DB_PATH" \
                    || echo "⚠️  schema-sync завершился с ошибкой (не критично, продолжаем)"
            fi

            if [ -f "$RUNTIME_DB_PATH" ]; then
                export DATABASE_URL="file:$RUNTIME_DB_PATH"
                echo "🗄️  База данных: $RUNTIME_DB_PATH (постоянная — деплой её не затирает)"
            fi
        else
            echo "⚠️  Не удалось создать каталог постоянной базы $RUNTIME_DB_DIR"
        fi

        # Fallback: постоянное хранилище не заработало — работаем по-старому,
        # с базой из пакета (она будет заменяться при каждом деплое).
        if [ -z "${DATABASE_URL:-}" ] || [ "${DATABASE_URL#file:}" = "$LEGACY_PACKAGED_DB_PATH" ]; then
            unset DATABASE_URL
            if [ -f "$PACKAGED_SEED_DB_PATH" ]; then
                export DATABASE_URL="file:$PACKAGED_SEED_DB_PATH"
                echo "⚠️  Постоянное хранилище недоступно — используется база из пакета: $PACKAGED_SEED_DB_PATH"
            elif [ -f "$LEGACY_PACKAGED_DB_PATH" ]; then
                export DATABASE_URL="file:$LEGACY_PACKAGED_DB_PATH"
                echo "⚠️  Постоянное хранилище недоступно — используется база из пакета: $LEGACY_PACKAGED_DB_PATH"
            else
                echo "❌ Не найдено ни постоянной базы ($RUNTIME_DB_PATH), ни базы в пакете"
                echo "   Запуск прерван, чтобы приложение не поднялось на пустой базе"
                exit 1
            fi
        fi
    fi

    # 后台启动 Next.js
    bun server.js &
    NEXT_PID=$!
    pids="$NEXT_PID"
    
    # 等待一小段时间检查进程是否成功启动
    sleep 1
    if ! kill -0 "$NEXT_PID" 2>/dev/null; then
        echo "❌ Next.js 服务器启动失败"
        exit 1
    else
        echo "✅ Next.js 服务器已启动 (PID: $NEXT_PID, Port: $PORT)"
    fi
    
    cd ../
else
    echo "⚠️  未找到 Next.js 服务器文件: ./next-service-dist/server.js"
fi

# 启动 mini-services
if [ -f "./mini-services-start.sh" ]; then
    echo "🚀 启动 mini-services..."
    
    # 运行启动脚本（从根目录运行，脚本内部会处理 mini-services-dist 目录）
    sh ./mini-services-start.sh &
    MINI_PID=$!
    pids="$pids $MINI_PID"
    
    # 等待一小段时间检查进程是否成功启动
    sleep 1
    if ! kill -0 "$MINI_PID" 2>/dev/null; then
        echo "⚠️  mini-services 可能启动失败，但继续运行..."
    else
        echo "✅ mini-services 已启动 (PID: $MINI_PID)"
    fi
elif [ -d "./mini-services-dist" ]; then
    echo "⚠️  未找到 mini-services 启动脚本，但目录存在"
else
    echo "ℹ️  mini-services 目录不存在，跳过"
fi

# 启动 Caddy（如果存在 Caddyfile）
echo "🚀 启动 Caddy..."

# Caddy 作为前台进程运行（主进程）
echo "✅ Caddy 已启动（前台运行）"
echo ""
echo "🎉 所有服务已启动！"
echo ""
echo "💡 按 Ctrl+C 停止所有服务"
echo ""

# Caddy 作为主进程运行
exec caddy run --config Caddyfile --adapter caddyfile
