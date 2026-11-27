#!/bin/bash

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/home/z/my-project}"
BUILD_DIR="${BUILD_DIR:?BUILD_DIR is required}"
SOURCE_DB_DIR="$PROJECT_DIR/db"
SOURCE_DB_PATH="$SOURCE_DB_DIR/custom.db"
TARGET_DB_DIR="$BUILD_DIR/db"
TARGET_DB_PATH="$TARGET_DB_DIR/seed.db"

mkdir -p "$TARGET_DB_DIR"
rm -f "$TARGET_DB_PATH" "$TARGET_DB_PATH-wal" "$TARGET_DB_PATH-shm"

# ─── Сид базы для деплой-пакета ───────────────────────────────────────────────
# Раньше из сида стирали всех игроков (DELETE FROM PlayerStats, GalinasBun, …):
# после каждого деплоя на проде не оставалось НИ ОДНОГО аккаунта — игроки видели
# «Аккаунт не найден», а их прогресс существовал только в бэкапе того же браузера.
#
# Теперь прод работает с ПОСТОЯННОЙ базой (start.sh: /app/data/custom.db), которую
# деплой не перезаписывает вовсе. Сид нужен только при ПЕРВОМ запуске или при
# полной утилизации контейнера платформой — и в этих случаях аккаунты должны
# УЖЕ существовать (логин+пароль+прогресс из превью), чтобы игрок мог войти.
#
# «Эпоху» базы (DbMeta.id='epoch') оставляем БЕЗ значения: она генерируется при
# первом старте постоянной базы. Клиенты увидят смену эпохи и вернут свои свежие
# данные из localStorage-бэкапов поверх сид-строк (у клиента данные всегда
# новее, чем в сиде из превью).

if [ -f "$SOURCE_DB_PATH" ]; then
    echo "🗄️  Снимаем консистентный снапшот дев-базы (VACUUM INTO — безопасно при живом dev-сервере)..."
    bun -e "
const { Database } = require('bun:sqlite');
const src = new Database('$SOURCE_DB_PATH');
src.exec(\"VACUUM INTO '$TARGET_DB_PATH'\");
src.close();
console.log('снапшот готов: $TARGET_DB_PATH');
"
else
    echo "ℹ️  Дев-база db/custom.db не найдена — сид будет создан prisma db push (пустая схема)"
    touch "$TARGET_DB_PATH"
fi

echo "🗄️  Синхронизируем схему сида с prisma/schema.prisma..."
(
    cd "$PROJECT_DIR"
    DATABASE_URL="file:$TARGET_DB_PATH" bun run db:push
)

if [ ! -f "$TARGET_DB_PATH" ]; then
    echo "❌ db push выполнился, но $TARGET_DB_PATH не создан"
    exit 1
fi

# Чистим из сида только явный дев-мусор: безымянные гостевые профили без прогресса.
# Реальные аккаунты (логин+пароль) и весь прогресс НЕ трогаем — они уезжают в
# пакет, чтобы аккаунт существовал даже после полной утилизации контейнера.
echo "🧹 Чистим дев-мусор из сида (гости без имени и без прогресса)..."
bun -e "
const { Database } = require('bun:sqlite');
const db = new Database('$TARGET_DB_PATH');
let n = 0;
try {
  const res = db.prepare(\"DELETE FROM PlayerStats WHERE (username IS NULL OR username = '') AND xp = 0 AND totalXp = 0 AND name = 'Игрок'\").run();
  n = res.changes;
} catch (e) { console.log('  пропуск гостевых: ' + String(e)); }
try {
  // осиротевшие строки без игрока (на всякий случай, обычно их нет)
  db.prepare('DELETE FROM GalinasBun WHERE playerId NOT IN (SELECT id FROM PlayerStats)').run();
  db.prepare('DELETE FROM FrogEscape WHERE playerId NOT IN (SELECT id FROM PlayerStats)').run();
  db.prepare('DELETE FROM DuelRivalry WHERE aId NOT IN (SELECT id FROM PlayerStats) OR bId NOT IN (SELECT id FROM PlayerStats)').run();
  db.prepare('DELETE FROM DuelRivalDay WHERE aId NOT IN (SELECT id FROM PlayerStats) OR bId NOT IN (SELECT id FROM PlayerStats)').run();
} catch (e) { console.log('  пропуск осиротевших: ' + String(e)); }
db.close();
console.log('удалено дев-строк: ' + n);
"

# Сброс «эпохи»: постоянная база при первом старте получит НОВУЮ эпоху —
# клиенты по смене эпохи вернут себе свежие данные из локальных бэкапов.
echo "🧹 Сбрасываем маркер эпохи DbMeta (новая эпоха = клиент восстановит свежий бэкап)..."
bun -e "
const { Database } = require('bun:sqlite');
const db = new Database('$TARGET_DB_PATH');
try { db.prepare('DELETE FROM DbMeta WHERE id = ?').run('epoch'); } catch (e) { console.log('  DbMeta: ' + String(e)); }
db.close();
console.log('эпоха сброшена');
"

echo "✅ Сид базы готов"
ls -lah "$TARGET_DB_DIR"
