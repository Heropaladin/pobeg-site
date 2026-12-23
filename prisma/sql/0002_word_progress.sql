-- ─── Миграция: Единый прогресс слова у игрока (таблица word_progress) ─────────
-- Список слов общий (глобальный словарь vocabulary), прогресс у каждого игрока
-- СВОЙ: сюда сходят баллы из «Побега» (+1 за верный повтор) и тренажёра «ГалИНКИ»
-- (1–3 балла по скорости ответа). Уровень мастерства 1–5 растёт по порогам очков
-- (10/15/20/25), ошибка с шансом 50% роняет уровень, srs_due управляет цветом
-- в словаре курса (зелёный — срок не пришёл, жёлтый — пора повторить, серый —
-- не изучалось, красный — много ошибок). Прогресс ЛИЧНЫЙ: чужой игрок его не видит.
--
-- Применение (любой из способов):
--   1) prisma db push                    — модель WordProgress уже в prisma/schema.prisma
--   2) этот файл напрямую в Supabase SQL Editor или psql:
--        psql "$DIRECT_URL" -f prisma/sql/0002_word_progress.sql

CREATE TABLE IF NOT EXISTS "word_progress" (
  "id"             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "player_id"      TEXT NOT NULL,
  "vocabulary_id"  UUID NOT NULL REFERENCES "vocabulary"("id") ON DELETE CASCADE,
  "mastery_level"  INTEGER NOT NULL DEFAULT 1,
  "level_progress" INTEGER NOT NULL DEFAULT 0,
  "total_points"   INTEGER NOT NULL DEFAULT 0,
  "srs_interval"   INTEGER NOT NULL DEFAULT 0,
  "srs_due"        TIMESTAMP(3),
  "corrects"       INTEGER NOT NULL DEFAULT 0,
  "mistakes"       INTEGER NOT NULL DEFAULT 0,
  "last_source"    TEXT NOT NULL DEFAULT '',
  "last_answered"  TIMESTAMP(3),
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"     TIMESTAMP(3) NOT NULL
);

-- Один прогресс слова на игрока: повторный ответ обновляет запись (upsert)
CREATE UNIQUE INDEX IF NOT EXISTS "word_progress_player_id_vocabulary_id_key"
  ON "word_progress"("player_id", "vocabulary_id");

-- Быстрый выбор «пора повторить» конкретного игрока
CREATE INDEX IF NOT EXISTS "word_progress_player_id_srs_due_idx"
  ON "word_progress"("player_id", "srs_due");
