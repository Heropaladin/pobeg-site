#!/bin/bash

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/home/z/my-project}"
BUILD_DIR="${BUILD_DIR:?BUILD_DIR is required}"
SOURCE_DB_DIR="$PROJECT_DIR/db"
SOURCE_DB_PATH="$SOURCE_DB_DIR/custom.db"
TARGET_DB_DIR="$BUILD_DIR/db"
TARGET_DB_PATH="$TARGET_DB_DIR/custom.db"

mkdir -p "$TARGET_DB_DIR"

if [ -f "$SOURCE_DB_PATH" ]; then
    echo "🗄️  复制 Preview 数据库到构建产物..."
    mkdir -p "$TARGET_DB_DIR"
    cp -a "$SOURCE_DB_PATH" "$TARGET_DB_PATH"
else
    echo "ℹ️  未找到 Preview 数据库 db/custom.db，将初始化空的生产数据库"
fi

echo "🗄️  同步构建产物中的数据库结构..."
(
    cd "$PROJECT_DIR"
    DATABASE_URL="file:$TARGET_DB_PATH" bun run db:push
)

if [ ! -f "$TARGET_DB_PATH" ]; then
    echo "❌ 数据库初始化命令执行成功，但未生成 $TARGET_DB_PATH"
    exit 1
fi

# Деплой-безопасный снапшот: база в пакете не должна содержать ни одной строки
# игроков (PlayerStats/GalinasBun/FrogEscape/ShopAvatar/…) — иначе на прод уезжает
# дев-мусор, а строки «выживших» игроков обманывают клиентский детект сброса базы
# (свежий lastSeen + старый createdAt) и восстановление профиля не срабатывает —
# именно поэтому у игроков «сбрасывались» желания и аватарки после деплоя.
# Чистим игроков и маркер эпохи: на проде строки создаются заново при первом
# заходе (createdAt свежий → /api/player/restore срабатывает), новый epoch
# генерируется при старте, «Мои списки» и профиль каждый клиент тянет из своего
# localStorage-бэкапа. Контент курсов (Course/Unit/Word/…) НЕ трогаем.
cd "$PROJECT_DIR"
echo "🧹 清理部署快照中的玩家数据与 DbMeta epoch（客户端会从本地备份恢复）..."
bun -e "const { Database } = require('bun:sqlite'); const db = new Database('$TARGET_DB_PATH'); db.prepare('DELETE FROM DbMeta WHERE id = ?').run('epoch'); for (const t of ['GalinasBun','FrogEscape','FrogWordPair','DuelRivalDay','DuelRivalry','ShopAvatar','BroccoliWord','BroccoliList','PlayerStats']) { db.prepare('DELETE FROM ' + t).run(); } db.close(); console.log('deploy snapshot cleaned: no player rows, no epoch marker')"

echo "✅ 构建产物数据库已准备完成"
ls -lah "$TARGET_DB_DIR"
