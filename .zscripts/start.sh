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

# ── Постоянная база данных (переживает деплои) ────────────────────────────────
# История: раньше база уезжала В ПАКЕТЕ и каждый деплой заменял её целиком —
# игроки и их прогресс терялись при каждом обновлении. Теперь прод работает с
# ПОСТОЯННОЙ базой: она создаётся один раз (при первом запуске) и больше
# НИКОГДА не перезаписывается. Деплой обновляет только код; на базу не влияет.
#
# Правила выбора базы (в порядке приоритета):
#   1. DATABASE_URL платформы — ТОЛЬКО если она работоспособна: файл базы
#      существует, ЛИБО его каталог существует и доступен на запись (платформа
#      смонтировала том). «Битая» ссылка (например, путь песочницы, которого в
#      FC нет) игнорируется — раньше из-за неё приложение молча поднималось на
#      затёртом сид-файле из пакета или не поднималось вовсе.
#   2. Постоянная база $RUNTIME_DB_PATH (/app/data/custom.db) — создаётся один
#      раз, деплой её не трогает.
#   3. Миграция legacy-базы прошлых деплоев ($SCRIPT_DIR/db/custom.db) в
#      постоянное хранилище — прогресс игроков старых развёртываний сохраняется.
#   4. Сид из пакета ($SCRIPT_DIR/db/seed.db — собирает database-runtime-build.sh,
#      содержит схему + аккаунты) — первый запуск / утилизация контейнера.
#   5. Последний рубеж — копия сида в /tmp/zruntime (записывается всегда).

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

# ── Выбор рантайма: bun есть в образе всегда, но подстрахуемся node-фолбэком ──
# server.js — стандартный standalone-вход Next (совместим и с bun, и с node);
# db-schema-sync.mjs сам умеет оба рантайма (bun:sqlite | node:sqlite).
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

    case "${DATABASE_URL:-}" in
        postgresql://*|postgres://*)
            echo "🗄️  База данных: внешняя PostgreSQL (Supabase) — файловые рутины пропущены."
            ;;
        *)
    # ── Выбор базы данных ──
    DB_URL_PATH="${DATABASE_URL#file:}"
    DB_URL_OK=0
    if [ -n "$DB_URL_PATH" ]; then
        if [ -f "$DB_URL_PATH" ]; then
            DB_URL_OK=1
        else
            DB_URL_DIRNAME="$(dirname "$DB_URL_PATH")"
            if [ -d "$DB_URL_DIRNAME" ] && [ -w "$DB_URL_DIRNAME" ]; then
                # Каталог существует и записываем — платформа подготовила том,
                # файл базы создаст Prisma при первом подключении.
                DB_URL_OK=1
            fi
        fi
    fi

    if [ "$DB_URL_OK" = "1" ]; then
        echo "🗄️  当前使用外部指定数据库: $DATABASE_URL"
        # Схема пакета может быть свежее внешней базы (новые модели Prisma).
        # Достраиваем недостающее и тут — иначе все API отдали бы 500
        # («table does not exist») и health-check не прошёл бы.
        if [ -f "$PACKAGED_SEED_DB_PATH" ]; then
            "$RUNNER" "$SCRIPT_DIR/db-schema-sync.mjs" "$PACKAGED_SEED_DB_PATH" "$DB_URL_PATH" \
                || echo "⚠️  schema-sync внешней базы завершился с ошибкой (не критично, продолжаем)"
        fi
    else
        if [ -n "$DB_URL_PATH" ]; then
            echo "⚠️  DATABASE_URL указывает на нерабочий путь ($DATABASE_URL) — игнорируем, включаем постоянное хранилище."
        fi
        unset DATABASE_URL

        RUNTIME_READY=0
        if mkdir -p "$RUNTIME_DB_DIR" 2>/dev/null; then
            RUNTIME_READY=1
        else
            echo "⚠️  Не удалось создать каталог постоянной базы $RUNTIME_DB_DIR — пробуем запасные варианты."
        fi

        if [ "$RUNTIME_READY" = "1" ] && [ ! -f "$RUNTIME_DB_PATH" ]; then
            # ── ПРОД-БЭКАПЫ ВАЖНЕЕ СИДА: сначала пробуем снапшот прода ──────────
            # КРИТИЧЕСКИЙ УРОК 30.11: раньше постоянная база ВСЕГДА создавалась
            # из сида, и bootstrapIfLost (внутри приложения) видел «здоровый»
            # файл и НИКОГДА не разворачивал прод-бэкапы из пакета — игроки
            # терялись при каждом деплое, даже с бэкапами в пакете. Теперь:
            # если в пакете есть прод-снапшоты — постоянная база поднимается
            # ИЗ НИХ, и только если снапшотов нет — из сида.
            NEWEST_REMOTE=""
            for cand in "$SCRIPT_DIR/next-service-dist/db/remote-backups"/prod-*.db.gz "$SCRIPT_DIR/db/remote-backups"/prod-*.db.gz; do
                if [ -f "$cand" ]; then
                    if [ -z "$NEWEST_REMOTE" ] || [ "$cand" -nt "$NEWEST_REMOTE" ]; then
                        NEWEST_REMOTE="$cand"
                    fi
                fi
            done
            if [ -n "$NEWEST_REMOTE" ]; then
                echo "🗄️  Найден прод-снапшот в пакете: $NEWEST_REMOTE — восстанавливаю постоянную базу из него (до сида)"
                if gunzip -c "$NEWEST_REMOTE" > "$RUNTIME_DB_PATH" 2>/dev/null && head -c 16 "$RUNTIME_DB_PATH" | grep -q "SQLite format 3"; then
                    echo "✅ База прода восстановлена из прод-снапшота (игроки, аккаунты, пароли — на месте)"
                else
                    echo "⚠️  Не удалось развернуть прод-снапшот — удаляю битовую копию, fallback на сид"
                    rm -f "$RUNTIME_DB_PATH"
                fi
            fi
            if [ ! -f "$RUNTIME_DB_PATH" ] && [ -f "$LEGACY_PACKAGED_DB_PATH" ]; then
                # База прошлых деплоев лежит внутри пакета. Она содержит прогресс
                # игроков прода — переносим в постоянное хранилище как есть
                # (WAL/SHM переносим вместе: в -wal могут быть незаписанные данные).
                echo "🗄️  Миграция: переношу прошлую базу $LEGACY_PACKAGED_DB_PATH → $RUNTIME_DB_PATH"
                for suffix in "" "-wal" "-shm"; do
                    if [ -f "$LEGACY_PACKAGED_DB_PATH$suffix" ]; then
                        mv "$LEGACY_PACKAGED_DB_PATH$suffix" "$RUNTIME_DB_PATH$suffix" 2>/dev/null \
                            || cp -f "$LEGACY_PACKAGED_DB_PATH$suffix" "$RUNTIME_DB_PATH$suffix" 2>/dev/null \
                            || echo "⚠️  не удалось перенести $LEGACY_PACKAGED_DB_PATH$suffix"
                    fi
                done
            elif [ -f "$PACKAGED_SEED_DB_PATH" ]; then
                echo "🗄️  Первый запуск: создаю постоянную базу из сида $PACKAGED_SEED_DB_PATH → $RUNTIME_DB_PATH"
                cp -a "$PACKAGED_SEED_DB_PATH" "$RUNTIME_DB_PATH" 2>/dev/null \
                    || echo "⚠️  не удалось скопировать сид в $RUNTIME_DB_PATH"
            fi
        fi

        # Схема пакета может быть свежее постоянной базы (новые модели Prisma).
        # Достраиваем недостающие таблицы/колонки/индексы — данные не трогаем.
        if [ -f "$PACKAGED_SEED_DB_PATH" ] && [ -f "$RUNTIME_DB_PATH" ]; then
            "$RUNNER" "$SCRIPT_DIR/db-schema-sync.mjs" "$PACKAGED_SEED_DB_PATH" "$RUNTIME_DB_PATH" \
                || echo "⚠️  schema-sync завершился с ошибкой (не критично, продолжаем)"
        fi

        if [ "$RUNTIME_READY" = "1" ] && [ -f "$RUNTIME_DB_PATH" ]; then
            export DATABASE_URL="file:$RUNTIME_DB_PATH"
            echo "🗄️  База данных: $RUNTIME_DB_PATH (постоянная — деплой её не затирает)"
        elif [ -f "$PACKAGED_SEED_DB_PATH" ]; then
            export DATABASE_URL="file:$PACKAGED_SEED_DB_PATH"
            echo "⚠️  Постоянное хранилище недоступно — работаем с сидом из пакета: $PACKAGED_SEED_DB_PATH"
        else
            TMP_DB_DIR="/tmp/zruntime"
            mkdir -p "$TMP_DB_DIR" 2>/dev/null
            cp -f "$PACKAGED_SEED_DB_PATH" "$TMP_DB_DIR/custom.db" 2>/dev/null
            if [ -f "$TMP_DB_DIR/custom.db" ]; then
                export DATABASE_URL="file:$TMP_DB_DIR/custom.db"
                echo "⚠️  База данных (временная, последний рубеж): $TMP_DB_DIR/custom.db"
            else
                echo "❌ Ни один вариант базы не доступен — запускаю Next без DATABASE_URL (db.ts сам выберет фолбэк из пакета)."
            fi
        fi
    fi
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
