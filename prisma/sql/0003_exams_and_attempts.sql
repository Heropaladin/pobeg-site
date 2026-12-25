-- ─── 0003: попытки юнитов, экзамены на языковой уровень, уровни игроков ───────
-- Ручной фолбэк для прода (как 0001/0002): применить через psql "$DIRECT_URL" -f …
-- или Supabase SQL Editor. Основной путь — prisma db push (создаёт те же таблицы).
-- Напоминание о типах: id строк — TEXT (cuid), словарные ссылки — TEXT (не UUID!).

-- Попытки прохождения юнита (статистика на экране завершения, сравнение с лучшей)
CREATE TABLE IF NOT EXISTS "unit_attempts" (
  "id"         TEXT PRIMARY KEY,
  "player_id"  TEXT NOT NULL,
  "unit_id"    TEXT NOT NULL,
  "correct"    INTEGER NOT NULL DEFAULT 0,
  "wrong"      INTEGER NOT NULL DEFAULT 0,
  "percent"    INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "unit_attempts_player_id_unit_id_idx" ON "unit_attempts"("player_id", "unit_id");

-- Экзамены на языковой уровень (условия допуска + вопросы + порог сдачи)
CREATE TABLE IF NOT EXISTS "exams" (
  "id"             TEXT PRIMARY KEY,
  "language"       TEXT NOT NULL DEFAULT '',
  "code"           TEXT NOT NULL DEFAULT '',   -- PRE_A1 | A1_MINUS | A1 | PRE_A2 | …
  "title"          TEXT NOT NULL DEFAULT '',
  "description"    TEXT NOT NULL DEFAULT '',
  "unit_ids"       JSONB NOT NULL DEFAULT '[]', -- обязательные юниты
  "min_words"      INTEGER NOT NULL DEFAULT 80, -- порог слов уровня min_word_level+
  "min_word_level" INTEGER NOT NULL DEFAULT 2,
  "question_ids"   JSONB NOT NULL DEFAULT '[]', -- вопросы из банков юнитов
  "pass_percent"   INTEGER NOT NULL DEFAULT 80,
  "order"          INTEGER NOT NULL DEFAULT 0,
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "exams_language_code_key" ON "exams"("language", "code");

-- Попытки экзаменов (процент, сдан/не сдан; лучший результат — max percent)
CREATE TABLE IF NOT EXISTS "exam_attempts" (
  "id"         TEXT PRIMARY KEY,
  "exam_id"    TEXT NOT NULL REFERENCES "exams"("id") ON DELETE CASCADE,
  "player_id"  TEXT NOT NULL,
  "correct"    INTEGER NOT NULL DEFAULT 0,
  "total"      INTEGER NOT NULL DEFAULT 0,
  "percent"    INTEGER NOT NULL DEFAULT 0,
  "passed"     BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "exam_attempts_exam_id_player_id_idx" ON "exam_attempts"("exam_id", "player_id");
CREATE INDEX IF NOT EXISTS "exam_attempts_player_id_idx" ON "exam_attempts"("player_id");

-- Языковой уровень игрока — отдельный на каждый язык (повышается экзаменами)
CREATE TABLE IF NOT EXISTS "player_language_levels" (
  "id"         TEXT PRIMARY KEY,
  "player_id"  TEXT NOT NULL,
  "language"   TEXT NOT NULL,
  "level"      TEXT NOT NULL DEFAULT '',  -- PRE_A1 | A1_MINUS | A1 | …
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "player_language_levels_player_id_language_key" ON "player_language_levels"("player_id", "language");
