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

# ─── Гарантия тестового аккаунта «бубочки галлины» / 1234 ─────────────────────
# Сид — это СТРАХОВКА первого запуска прода и глубокий фолбэк db.ts: в нём обязан
# быть ЧИСТЫЙ рабочий аккаунт с валидным логином. Если дев-базы не было (сборка
# из чистого клона) — создаём аккаунт алгоритмом приложения (scrypt(NFKC, соль, 32)
# → hex). Если аккаунт пришёл из живой дев-базы ВМЕСТЕ с реальным прогрессом
# (купленные аватары, пройденные юниты, булочки) — нормализуем его к эталону:
# сид не должен разносить личный прогресс в новый прод, а верификация ниже
# требует валидные пустые JSON-колонки. Реальные данные игрока живут в
# /app/data/custom.db (переживает деплои) и восстанавливаются зеркалами
# db-persistence.ts — сид им не конкурент.
echo "🛡️  Проверяем гарантию тестового аккаунта в сиде..."
bun -e "
const { Database } = require('bun:sqlite');
const { randomBytes, scryptSync } = require('crypto');
const db = new Database('$TARGET_DB_PATH');
const username = 'бубочки галлины';
let row = null;
try { row = db.prepare('SELECT id FROM PlayerStats WHERE username = ?').get(username); } catch (e) { console.log('  PlayerStats: ' + String(e)); }
if (!row) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync('1234'.normalize('NFKC'), salt, 32).toString('hex');
  const id = globalThis.crypto.randomUUID();
  try {
    db.prepare(\"INSERT INTO PlayerStats (id, username, passwordHash, passwordSalt, name, avatar, avatarGen, owned, unitsDone, isTest, createdAt, lastSeen) VALUES (?, ?, ?, ?, ?, ?, 1, '[]', '[]', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)\").run(id, username, hash, salt, 'Бубочки Галлины', '🐔');
    console.log('  аккаунт «' + username + '» создан в сиде (пароль 1234)');
  } catch (e) { console.log('  не удалось создать аккаунт: ' + String(e)); }
} else {
  // Аккаунт существует (снимок живой базы) — сбрасываем прогресс к эталону сида.
  // Логин/пароль/имя не трогаем: вход обязан работать сразу после деплоя.
  try {
    db.prepare(\"UPDATE PlayerStats SET owned='[]', unitsDone='[]', xp=0, totalXp=0, rating=0, wins=0, losses=0, ties=0, streak=0, bestStreak=0, bestSpeedrun=0, weeklyPoints=0, league=0, studyStreak=0, bestStudyStreak=0, bips=0, bunsEarned=0, lastStudyDay='', unitsCompleted=0, wordsLearned=0, mmr=0, rankLeague=0, rankDiv=0, lp=0, demotionShield=0, promoBestOf=0, promoWins=0, promoLosses=0, activityKey='', activityLabel='', activityAt=NULL, avatar='🐔', avatarGen=1, isTest=0 WHERE username = ?\").run(username);
    // Личный прогресс (булочки, лягушка, дуэльные счёты) в сид не попадает
    db.prepare('DELETE FROM GalinasBun WHERE playerId = ?').run(row.id);
    db.prepare('DELETE FROM FrogEscape WHERE playerId = ?').run(row.id);
    db.prepare('DELETE FROM DuelRivalry WHERE aId = ? OR bId = ?').run(row.id, row.id);
    db.prepare('DELETE FROM DuelRivalDay WHERE aId = ? OR bId = ?').run(row.id, row.id);
    db.prepare(\"DELETE FROM FriendLink WHERE playerId = ? OR friendId = ?\").run(row.id, row.id);
    console.log('  аккаунт «' + username + '» нормализован к эталону сида (прогресс сброшен, логин сохранён)');
  } catch (e) { console.log('  не удалось нормализовать аккаунт: ' + String(e)); }
}
db.close();
"

# ─── Гигиена сида: НИКАКОГО прогресса игроков в пакет ────────────────────────
# Сид — это СТРАХОВКА первого запуска прода: из него должны работать ЛОГИНЫ
# (имя+пароль+аватар), но не прогресс. Раньше сид уезжал целиком вместе с дев-базой
# песочницы, и при пересоздании постоянной базы прод получал ЧУЖОЙ прогресс:
#   — «xp откатилась до уровня недели назад» (дев-строки старше прод-строк),
#   — «лягушка li умерла после каждого деплоя и считает что всего 2 слова»
#     (в сиде лежала мёртвая дев-лягушка с 2 словами вместо живой прод-лягушки),
#   — «аватарка вернулась в магазин» (owned='[]' из сида),
#   — «профиль у каждого свой / база телефона отличается от пк» (две живые базы
#     постоянно обменивались мусором).
# Прогресс после деплоя возвращают КЛИЕНТСКИЕ бэкапы (/api/player/restore —
# xp, покупки, стрики, булочки; /api/frog/state backup — лягушка со словарём;
# social/restore — друзья и переписка; content/restore — «Мои списки»).
# Поэтому: гостей удаляем, у аккаунтов обнуляем всю статистику, лягушки/булочки/
# друзей/переписку/соперничества удаляем, ВСЕ надгробия и контент сохраняем.
echo "🧹 Гигиена сида: удаляем прогресс и соц-данные (остаются только логины)..."
bun -e "
const { Database } = require('bun:sqlite');
const db = new Database('$TARGET_DB_PATH');
try {
  // 1. Гости (без логина) не уезжают в прод вовсе — вместе с их имуществом
  const guests = db.prepare(\"SELECT id FROM PlayerStats WHERE username IS NULL OR username = ''\").all();
  for (const g of guests) {
    for (const t of ['GalinasBun','FrogEscape','FriendLink','FriendRequest','FriendMessage','DuelRivalry','DuelRivalDay']) {
      try { db.prepare('DELETE FROM ' + t + ' WHERE playerId = ? OR fromId = ? OR toId = ? OR aId = ? OR bId = ?').run(g.id, g.id, g.id, g.id, g.id); } catch (e) {}
    }
  }
  const dg = db.prepare(\"DELETE FROM PlayerStats WHERE username IS NULL OR username = ''\").run();
  console.log('  гостей удалено: ' + dg.changes);
  // 2. Осиротевшее имущество (страховка)
  for (const [t, col] of [['GalinasBun','playerId'],['FrogEscape','playerId'],['FriendLink','playerId'],['DuelRivalry','aId']]) {
    try { db.prepare('DELETE FROM ' + t + ' WHERE ' + col + ' NOT IN (SELECT id FROM PlayerStats)').run(); } catch (e) {}
  }
  try { db.prepare('DELETE FROM DuelRivalDay WHERE aId NOT IN (SELECT id FROM PlayerStats) OR bId NOT IN (SELECT id FROM PlayerStats)').run(); } catch (e) {}
  try { db.prepare('DELETE FROM FriendMessage WHERE fromId NOT IN (SELECT id FROM PlayerStats) OR toId NOT IN (SELECT id FROM PlayerStats)').run(); } catch (e) {}
  try { db.prepare('DELETE FROM FriendRequest WHERE fromId NOT IN (SELECT id FROM PlayerStats) OR toId NOT IN (SELECT id FROM PlayerStats)').run(); } catch (e) {}
  // 3. У аккаунтов обнуляем прогресс: логин/пароль/имя/аватар — остаются
  try {
    db.prepare(\"UPDATE PlayerStats SET xp=0, totalXp=0, rating=0, wins=0, losses=0, ties=0, streak=0, bestStreak=0, bestSpeedrun=0, weeklyPoints=0, league=0, owned='[]', studyStreak=0, bestStudyStreak=0, bips=0, bunsEarned=0, lastStudyDay='', tzOffsetMinutes=0, unitsDone='[]', unitsCompleted=0, wordsLearned=0, mmr=0, rankLeague=0, rankDiv=0, lp=0, demotionShield=0, promoBestOf=0, promoWins=0, promoLosses=0, activityKey='', activityLabel='', activityAt=NULL\").run();
    console.log('  прогресс аккаунтов обнулён');
  } catch (e) { console.log('  обнуление прогресса: ' + String(e)); }
  // 4. Личные/social-таблицы чистятся целиком: в сиде им не место
  for (const t of ['GalinasBun','FrogEscape','FriendLink','FriendRequest','FriendMessage','DuelRivalry','DuelRivalDay']) {
    try { const r = db.prepare('DELETE FROM ' + t).run(); if (r.changes) console.log('  ' + t + ': удалено ' + r.changes); } catch (e) {}
  }
} catch (e) { console.log('  гигиена сида: ' + String(e)); }
db.close();
"

# ─── Автономность сида: чекпоинт WAL + rollback-журнал ────────────────────────
# Все шаги выше пишут в сид через WAL: если последний -wal не дочекпоинтился
# (задержавшийся handle prisma-движка от db:push), в артефакт уезжает НЕПОЛНЫЙ
# файл — таблицы могут остаться только в -wal. Переводим сид в journal_mode=DELETE:
# после этого seed.db гарантированно самодостаточен, -wal/-shm не нужны.
echo "🔧 Чекпоинт WAL и перевод сида в автономный режим..."
bun -e "
const { Database } = require('bun:sqlite');
const db = new Database('$TARGET_DB_PATH');
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
db.exec('PRAGMA journal_mode=DELETE');
db.close();
console.log('  seed.db самодостаточен (journal_mode=DELETE)');
"

# ─── Хард-верификация сида ────────────────────────────────────────────────────
# Аккаунт «бубочки галлины» обязан существовать с валидными JSON-колонками:
# строки, созданные сырым INSERT, иначе ломают Prisma («Inconsistent column
# data») — логин отдаёт 500 сразу после деплоя. Провал верификации = провал
# сборки: битый сид в прод хуже упавшей сборки.
echo "🔬 Верификация сида..."
bun -e "
const { Database } = require('bun:sqlite');
const db = new Database('$TARGET_DB_PATH', { readonly: true });
const row = db.prepare(\"SELECT owned, unitsDone FROM PlayerStats WHERE username = 'бубочки галлины'\").get();
const frog = db.prepare(\"SELECT COUNT(*) c FROM FrogEscape\").get();
let ok = !!row && row.owned === '[]' && row.unitsDone === '[]';
db.close();
if (!ok) { console.error('❌ сид повреждён: аккаунт «бубочки галлины» без валидных JSON-колонок'); process.exit(1); }
console.log('✅ сид верифицирован: аккаунт на месте, owned/unitsDone валидны');
"

# ─── Дублируем сид внутрь next-service-dist/db/ ───────────────────────────────
# Глубокий фолбэк src/lib/db.ts ищет БД по пути <cwd>/db/seed.db (cwd = next-service-dist
# на проде). Если вся старт-логика start.sh вдруг не сработает — приложение обязано
# найти СИД С АККАУНТАМИ, а не остаться без базы. Затёртую копию custom.db убираем:
# приложение никогда не должно молча стартовать на пустой базе.
echo "📋 Кладём сид в next-service-dist/db/seed.db (глубокий фолбэк db.ts)..."
mkdir -p "$BUILD_DIR/next-service-dist/db"
rm -f "$BUILD_DIR/next-service-dist/db/custom.db" "$BUILD_DIR/next-service-dist/db/custom.db-wal" "$BUILD_DIR/next-service-dist/db/custom.db-shm"
cp -f "$TARGET_DB_PATH" "$BUILD_DIR/next-service-dist/db/seed.db" || echo "⚠️  не удалось скопировать сид (не критично)"

# ─── Прод-бэкапы едут В ПАКЕТ деплоя (главная защита игроков от затирания) ────
# КАК ПРОГРЕСС ПЕРЕЖИВАЕТ ДЕПЛОЙ: песочница каждые 5-10 минут тянет снапшот
# прода (scripts/pull-prod-backup.sh + src/lib/server/remote-backup.ts) в
# workspace db/remote-backups/. Здесь мы кладём свежие снапшоты в пакет — и
# новый контейнер прода при потере базы разворачивает ИГРОКОВ ИЗ НЕГО
# (db-persistence.ts → materializeRemoteBackup), а не чистый сид.
#
# ИСТОРИЯ ПРОБЛЕМЫ: этот блок РАНЬШЕ ВООБЩЕ ОТСУТСТВОВАЛ (хотя комментарии в
# remote-backup.ts утверждали обратное). Пакет уезжал с одним сидом → каждый
# деплой поднимал прод с нуля → «каждый раз весь прогресс стирается». Теперь:
#   1) снапшоты копируются в ДВЕ точки пакета: db/remote-backups/ и
#      next-service-dist/db/remote-backups/ (второе — cwd запущенного сервера,
#      именно там их ищет bootstrapIfLost);
#   2) если снапшоты в workspace есть, но в пакет не легли — СБОРКА ПАДАЕТ:
#      задеплоить пакет без прод-игроков хуже, чем отложить деплой.
REMOTE_BACKUPS_SRC="$PROJECT_DIR/db/remote-backups"
if ls "$REMOTE_BACKUPS_SRC"/prod-*.db.gz >/dev/null 2>&1; then
    echo "🗄️  Кладём прод-бэкапы в пакет деплоя..."
    for dest in "$BUILD_DIR/db/remote-backups" "$BUILD_DIR/next-service-dist/db/remote-backups"; do
        mkdir -p "$dest"
        # только 6 свежайших (~150 КБ каждый): пакет не раздуваем, история не нужна
        ls -t "$REMOTE_BACKUPS_SRC"/prod-*.db.gz | head -6 | while IFS= read -r snap; do
            cp -f "$snap" "$dest/" || true
        done
        count=$(ls "$dest"/prod-*.db.gz 2>/dev/null | wc -l || true)
        echo "  - $dest: $count снапшот(ов)"
    done
    # Хард-верификация: прод-бэкапы обязаны доехать до обеих точек пакета
    for dest in "$BUILD_DIR/db/remote-backups" "$BUILD_DIR/next-service-dist/db/remote-backups"; do
        if ! ls "$dest"/prod-*.db.gz >/dev/null 2>&1; then
            echo "❌ прод-бэкапы не попали в пакет ($dest) — деплой стёр бы игроков. Останавливаю сборку."
            exit 1
        fi
    done
    newest_in_pkg="$(ls -t "$BUILD_DIR/next-service-dist/db/remote-backups"/prod-*.db.gz | head -1)"
    echo "✅ прод-бэкапы в пакете: свежий — $(basename "$newest_in_pkg")"
else
    echo "⚠️  В workspace НЕТ прод-бэкапов (db/remote-backups пуст). Пакет уедет с сидом:"
    echo "    если у прода сейчас живая база — при следующей перезаливке контейнера"
    echo "    прогресс игроков будет потерян. Проверь scripts/pull-prod-backup.sh!"
fi

echo "✅ Сид базы готов"
ls -lah "$TARGET_DB_DIR" "$BUILD_DIR/next-service-dist/db/"
