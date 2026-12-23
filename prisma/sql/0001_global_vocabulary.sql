-- ─── Миграция: Глобальный словарь (таблица vocabulary) ────────────────────────
-- Централизованное хранилище слов курса: слово + перевод + транскрипция + аудио.
-- MP3 грузится один раз в Supabase Storage (audio/vocabulary/<слово>.mp3) и
-- переиспользуется во всех уроках — блок «Карточки слов» урока хранит только
-- значения полей (audio_url), поэтому файлы не дублируются в бакете.
--
-- Применение (любой из способов):
--   1) prisma db push                    — схема в prisma/schema.prisma уже содержит модель Vocabulary
--   2) этот файл напрямую в Supabase SQL Editor или psql:
--        psql "$DIRECT_URL" -f prisma/sql/0001_global_vocabulary.sql
--
-- ВАЖНО ПРО ТИП id: TEXT, а НЕ UUID — так его создаёт `prisma db push` (String
-- в Prisma = TEXT в Postgres), и такой он на проде. От него зависит тип
-- "vocabulary_id" в FK таблиц word_progress/deck_items (см. 0002): UUID здесь
-- сломал бы внешние ключи. Значения id генерирует Prisma-клиент (@default(uuid())).

CREATE TABLE IF NOT EXISTS "vocabulary" (
  "id"            TEXT PRIMARY KEY,
  "word"          TEXT NOT NULL,
  "translation"   TEXT NOT NULL DEFAULT '',
  "transcription" TEXT NOT NULL DEFAULT '',
  "audio_url"     TEXT NOT NULL DEFAULT '',
  "image_url"     TEXT NOT NULL DEFAULT '',
  "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"    TIMESTAMP(3) NOT NULL
);

-- Слово уникально: повторная загрузка аудио того же слова перезаписывает файл
-- (upsert), а не плодит копии в бакете.
CREATE UNIQUE INDEX IF NOT EXISTS "vocabulary_word_key" ON "vocabulary"("word");

-- Быстрый поиск по подстроке (модалка «Выбрать из словаря» в редакторе урока)
CREATE INDEX IF NOT EXISTS "vocabulary_word_search" ON "vocabulary" (lower("word") text_pattern_ops);
