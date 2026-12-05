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

CREATE TABLE IF NOT EXISTS "vocabulary" (
  "id"            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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
