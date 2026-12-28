/**
 * Прикрепляет аудиофайлы пользователя к Юниту 1 курса «Английский»
 * («Юнит 1. am/is/are»):
 *   1. К карточкам слов (10 фраз) — audioUrl на его MP3 из public/audio/unit1.
 *   2. К существующим LISTENING-вопросам — audioUrl вместо синтеза речи.
 *   3. Добавляет недостающие LISTENING-вопросы, чтобы каждая озвученная
 *      фраза встречалась в аудировании (итого 10 аудиовопросов).
 *
 * Скрипт аддитивен: id вопросов и слов сохраняются («Работа над ошибками»
 * и история дуэлей не ломаются). Повторный запуск идемпотентен.
 * Запуск: cd /home/z/my-project && bun run prisma/update-unit1-audio.ts
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import { englishUnit1 } from './english-unit1';

const prisma = new PrismaClient();

const UNIT_TITLE = 'Юнит 1. am/is/are';

// Нормализация для сопоставления фраз (апострофы/пунктуация/регистр не важны)
function phraseKey(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC\u00B4`]/g, "'")
    .replace(/[.,;:!?«»"()¡¿…—–-]/g, ' ')
    .replace(/'/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function main(): Promise<void> {
  const course = await prisma.course.findFirst({ where: { name: 'Английский' } });
  if (!course) throw new Error('Курс «Английский» не найден в БД');

  const unit = await prisma.unit.findFirst({
    where: { courseId: course.id, title: UNIT_TITLE },
    include: { words: true, questions: true },
  });
  if (!unit) throw new Error(`Юнит «${UNIT_TITLE}» не найден в БД`);

  // ── 1. Аудио к карточкам слов ───────────────────────────────
  const wordAudio = englishUnit1.words.filter((w) => w.audioUrl);
  let wordsUpdated = 0;
  for (const seedWord of wordAudio) {
    const key = phraseKey(seedWord.term);
    const word = unit.words.find((w) => phraseKey(w.term) === key);
    if (!word) {
      console.warn(`⚠ Слово «${seedWord.term}» не найдено в юните — пропускаем`);
      continue;
    }
    if (word.audioUrl !== seedWord.audioUrl) {
      await prisma.word.update({ where: { id: word.id }, data: { audioUrl: seedWord.audioUrl! } });
      wordsUpdated++;
    }
  }
  console.log(`🗣  Слов с пользовательским аудио: ${wordAudio.length} (обновлено: ${wordsUpdated})`);

  // ── 2. Аудио к существующим LISTENING-вопросам ──────────────
  const listeningSeeds = englishUnit1.questions.filter((q) => q.type === 'LISTENING' && q.audioUrl);
  const existingListening = unit.questions.filter((q) => q.type === 'LISTENING');
  let questionsUpdated = 0;
  for (const seedQ of listeningSeeds) {
    const key = phraseKey(seedQ.audioText!);
    const q = existingListening.find((row) => phraseKey(row.audioText) === key);
    if (!q) continue; // такого вопроса нет — добавим ниже
    if (q.audioUrl !== seedQ.audioUrl) {
      await prisma.question.update({ where: { id: q.id }, data: { audioUrl: seedQ.audioUrl! } });
      questionsUpdated++;
    }
  }
  console.log(`🔊 Существующих аудиовопросов обновлено: ${questionsUpdated}`);

  // ── 3. Добавляем недостающие аудиовопросы ───────────────────
  const existingUrls = new Set(
    unit.questions.map((q) => q.audioUrl).filter((u): u is string => Boolean(u)),
  );
  let added = 0;
  for (const seedQ of listeningSeeds) {
    if (existingUrls.has(seedQ.audioUrl!)) continue;
    const dup = unit.questions.find((row) => row.audioText && phraseKey(row.audioText) === phraseKey(seedQ.audioText!));
    if (dup) continue;
    await prisma.question.create({
      data: {
        unitId: unit.id,
        type: seedQ.type,
        topic: seedQ.topic,
        prompt: seedQ.prompt,
        options: seedQ.options ?? undefined,
        correctAnswer: seedQ.correctAnswer,
        explanation: seedQ.explanation,
        audioText: seedQ.audioText ?? '',
        audioUrl: seedQ.audioUrl ?? '',
      },
    });
    existingUrls.add(seedQ.audioUrl!);
    added++;
  }
  console.log(`➕ Добавлено новых аудиовопросов: ${added}`);

  // ── Итоги ───────────────────────────────────────────────────
  const [wordsTotal, questionsTotal] = await Promise.all([
    prisma.word.count({ where: { unitId: unit.id } }),
    prisma.question.count({ where: { unitId: unit.id } }),
  ]);
  const withAudio = await prisma.word.count({ where: { unitId: unit.id, NOT: { audioUrl: '' } } });
  const listening = await prisma.question.count({ where: { unitId: unit.id, type: 'LISTENING' } });
  const listeningWithFile = await prisma.question.count({
    where: { unitId: unit.id, type: 'LISTENING', NOT: { audioUrl: '' } },
  });
  console.log('\n════════ ИТОГ ════════');
  console.log(`Юнит:        ${UNIT_TITLE}`);
  console.log(`Слов:        ${wordsTotal} (с MP3 пользователя: ${withAudio})`);
  console.log(`Вопросов:    ${questionsTotal}`);
  console.log(`Аудирование: ${listening} вопросов (с MP3 пользователя: ${listeningWithFile})`);
  console.log('🎧 Готово: аудио юнита 1 заменено на файлы пользователя (public/audio/unit1)');
}

main()
  .catch((e) => {
    console.error('❌ Ошибка:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
