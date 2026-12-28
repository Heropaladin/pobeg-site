#!/bin/bash
# ─── Независимый тянущий демон прод-бэкапов ─────────────────────────────────────
# ЗАЧЕМ: встроенная рутина пулла (src/lib/server/remote-backup.ts) живёт внутри
# dev-сервера Next.js и умирает вместе с ним / зависит от порядка старта
# instrumentation. Из-за этого песочница месяцы жила БЕЗ прод-бэкапов, и каждый
# деплой поднимал прод на чистом сиде — прогресс игроков стирался.
#
# Этот скрипт НИ ОТ ЧЕГО НЕ ЗАВИСИТ: обычный curl (проверен — ходит в прод),
# свой цикл, свои логи. Тянет снапшот прода каждые 5 минут в db/remote-backups/.
# Снапшоты подхватывает: 1) сборщик пакета деплоя (database-runtime-build.sh) —
# прод восстановит игроков из них при потере базы; 2) ручной разбор/восстановление.
#
# Запуск: nohup scripts/pull-prod-backup.sh >/dev/null 2>&1 &

set -u

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="$PROJECT_DIR/db/remote-backups"
LOG_FILE="$PROJECT_DIR/scripts/pull-prod-backup.log"
REMOTE_BASE="${GALINA_REMOTE_ORIGIN:-https://e1gky9hfhvp0-d.space-z.ai}"
TOKEN="galina-remote-backup-7f3k9v2"
INTERVAL_SEC="${PULL_INTERVAL_SEC:-300}"
KEEP=24

mkdir -p "$BACKUP_DIR"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG_FILE"; }

log "демон запущен: базовый URL=$REMOTE_BASE, интервал=${INTERVAL_SEC}s, хранить=$KEEP"

prune() {
    # Свежие первыми, хвост удаляем (занятые файлы пропускаем до следующего раза)
    ls -t "$BACKUP_DIR"/prod-*.db.gz 2>/dev/null | tail -n +$((KEEP + 1)) | while IFS= read -r stale; do
        rm -f "$stale" 2>/dev/null || true
    done
}

while true; do
    stamp="$(date '+%Y-%m-%d-%H-%M')"
    target="$BACKUP_DIR/prod-$stamp.db.gz"
    tmp="$BACKUP_DIR/.pull-$$.tmp"

    http="$(curl -sS -m 45 -H "x-galina-backup-token: $TOKEN" "$REMOTE_BASE/api/system/remote-dump" -o "$tmp" -w '%{http_code}' 2>>"$LOG_FILE" || echo "ERR")"

    if [ "$http" != "200" ]; then
        log "прод недоступен: HTTP=$http — пропускаю цикл"
        rm -f "$tmp" 2>/dev/null || true
    else
        size=$(wc -c < "$tmp" 2>/dev/null || echo 0)
        # Валидация: gzip читается целиком и внутри SQLite (магия 'SQLite format 3')
        if [ "$size" -gt 10240 ] && [ "$size" -lt 41943040 ] && gunzip -t "$tmp" 2>/dev/null; then
            if gunzip -c "$tmp" 2>/dev/null | head -c 16 | grep -q "SQLite format 3"; then
                # Оверлей восстановления: пока прод сам не вернёт прогресс игроков
                # (это произойдёт при ближайшем деплое — пакет уедет уже с оверлеем),
                # каждый снапшот обогащаем строками потерянной эпохи. Оверлей
                # идемпотентен и сам выключается, когда у прода данных уже больше.
                plain="$BACKUP_DIR/.pull-plain-$$.db"
                if gunzip -c "$tmp" > "$plain" 2>/dev/null; then
                    if node "$PROJECT_DIR/scripts/recovery-overlay.mjs" "$plain" >>"$LOG_FILE" 2>&1; then
                        gzip -9 -c "$plain" > "$tmp.gz" 2>/dev/null
                        mv -f "$tmp.gz" "$target"
                    else
                        # оверлей упал — сохраняем как есть: бэкап важнее оверлея
                        mv -f "$tmp" "$target"
                    fi
                    rm -f "$plain" 2>/dev/null || true
                else
                    mv -f "$tmp" "$target"
                fi
                log "снапшот спасён: $(basename "$target") (${size} байт gz)"
                prune
            else
                log "мусор вместо SQLite (${size} байт) — выбрасываю"
                rm -f "$tmp" 2>/dev/null || true
            fi
        else
            log "битый/пустой ответ (${size} байт) — выбрасываю"
            rm -f "$tmp" 2>/dev/null || true
        fi
    fi

    sleep "$INTERVAL_SEC"
done
