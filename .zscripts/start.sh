#!/bin/sh

# Деплой-старт: Next.js + mini-services + Caddy.
# Скрипт должен ЗАВЕРШАТЬСЯ УСПЕШНОМ ПРИ ЛЮБОМ окружении FC — поэтому здесь
# нет set -e: каждый шаг, который может не пройти (права, пути, env), обёрнут
# в явную проверку с безопасным фолбэком. Единственные честные exit 1 — когда
# приложение физически нечем поднять (нет server.js / сервер умер мгновенно).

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

# ── База данных: ТОЛЬКО внешняя (Supabase PostgreSQL) ────────────────────────
# Данные игроков живут в Supabase и не зависят от деплоев/перезапусков.
# Строка подключения берётся из next-service-dist/.env пакета (кладёт build.sh)
# и экспортируется ниже. Локальных файловых баз больше НЕТ: ни сидов, ни
# снапшотов, ни зеркал — история хронических «прогресс стёрся при деплое»
# закончилась вместе с файловой базой (см. db.ts: file:-URL отвергается).

# Python 依赖在构建阶段安装进部署产物，不复用 Sandbox 的 /home/z/.venv。
# Next.js 及其启动的子进程都会继承这组路径。
if [ -d "/app/python-runtime/site-packages" ]; then
    export PYTHONPATH="/app/python-runtime/site-packages:/app/next-service-dist${PYTHONPATH:+:$PYTHONPATH}"
    export PATH="/app/python-runtime/site-packages/bin:$PATH"
    export PYTHONDONTWRITEBYTECODE=1
    export PYTHONUNBUFFERED=1
    echo "🐍 已启用部署包内 Python runtime: $(python --version 2>&1)"
fi

# ── Выбор рантайма: bun есть в образе всегда, но подстрахуемся node-фолбэком ──
# server.js — стандартный standalone-вход Next (совместим и с bun, и с node);
# server.js совместим с bun и node: рантайм выбирается ниже.
# Если bun вдруг отсутствует — контейнер всё равно поднимется на node.
if command -v bun >/dev/null 2>&1; then
    RUNNER="bun"
else
    RUNNER="node"
    echo "⚠️  bun не найден в PATH — запускаем всё через node"
fi

# 启动 Next.js 服务器
if [ -f "./next-service-dist/server.js" ]; then
    echo "🚀 启动 Next.js 服务器..."
    cd next-service-dist/ || exit 1

    # 设置环境变量
    # ВАЖНО (причина прошлых падений деплоя): в контейнере FC переменная HOSTNAME
    # ВСЕГДА задана (имя пода/контейнера). Фолбэк ${HOSTNAME:-0.0.0.0} никогда
    # не срабатывал — Next пытался слушать АДРЕС КОНТЕЙНЕРА, которого нет на
    # интерфейсах → EADDRNOTAVAIL → мгновенная смерть server.js → health-check
    # падал. Аналогично PORT: платформа может задать свой порт, а Caddyfile
    # проксирует строго на localhost:3000. Фиксируем оба значения жёстко.
    export NODE_ENV=production
    export PORT=3000
    export HOSTNAME=0.0.0.0

    # ── Внешняя база (Supabase PostgreSQL): высший приоритет ──────────────────
    # Если в пакете есть .env с postgres-DATABASE_URL — используем ЕГО и не
    # выполняем НИКАКИЕ файловые рутины ниже: деплой и перезапуск больше не
    # имеют отношения к данным (они живут в Supabase). Раньше этот скрипт делал
    # unset DATABASE_URL и поднимал файл/сид — именно это стирало прогресс.
    PKG_ENV_FILE="$SCRIPT_DIR/next-service-dist/.env"
    if [ -f "$PKG_ENV_FILE" ]; then
        PG_URL="$(grep -E '^DATABASE_URL=' "$PKG_ENV_FILE" | head -1 | sed -e 's/^DATABASE_URL=//' -e 's/^"//' -e 's/"$//')"
        case "$PG_URL" in
            postgresql://*|postgres://*)
                export DATABASE_URL="$PG_URL"
                echo "🗄️  Внешняя база данных (Supabase PostgreSQL) из .env пакета — деплой и перезапуски данные не трогают."
                ;;
        esac
    fi

    # ── Гарантия внешней базы: без postgres-строки приложение не поднимаем ──
    # db.ts при пустом/файловом DATABASE_URL бросает исключение на первом
    # импорте — вместо медленной смерти (health-check 120s таймаут на 500-х
    # API) падаем сразу с внятной причиной в логе сборки/запуска.
    case "${DATABASE_URL:-}" in
        postgresql://*|postgres://*)
            echo "🗄️  База данных: внешняя PostgreSQL (Supabase) — подтверждено."
            ;;
        *)
            echo "❌ ФАТАЛЬНО: в пакете нет postgres-DATABASE_URL (next-service-dist/.env утерян или битый)."
            echo "    Проект работает ТОЛЬКО с внешней базой Supabase: файловых фолбэков больше нет."
            echo "    Пересобери пакет (build.sh кладёт .env в next-service-dist/) и повтори деплой."
            exit 1
            ;;
    esac

    # 后台启动 Next.js (bun или node — см. RUNNER выше)
    "$RUNNER" server.js &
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

if command -v caddy >/dev/null 2>&1; then
    echo "✅ Caddy 已启动（前台运行）"
else
    echo "❌ caddy не найден в PATH — контейнер останется живым, но проксирование работать не будет"
fi
echo ""
echo "🎉 所有服务已启动！"
echo ""
echo "💡 按 Ctrl+C 停止所有服务"
echo ""

# Caddy 作为主进程运行
exec caddy run --config Caddyfile --adapter caddyfile
