/**
 * Аддитивная вставка новых юнитов английского (Юниты 2-4 из prisma/english-units.ts).
 * В отличие от seed.ts НЕ удаляет существующие данные — сохраняет id вопросов,
 * на которые ссылаются «Работа над ошибками» и история дуэлей.
 * Запуск: cd /home/z/my-project && bun run prisma/add-english-units.ts
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import { extraEnglishUnits, type QuestionSeed } from './english-units';

const prisma = new PrismaClient();

// Та же валидация, что в seed.ts
function validateQuestions(unitTitle: string, questions: QuestionSeed[]): void {
  const prompts = new Set<string>();
  for (const q of questions) {
    // LISTENING-вопросы сознательно используют один общий prompt («Прослушай фразу…»),
    // поэтому дубликаты разрешены для аудирования
    if (prompts.has(q.prompt) && q.type !== 'LISTENING') {
      throw new Error(`[${unitTitle}] Дублирующийся prompt: «${q.prompt}»`);
    }
    prompts.add(q.prompt);

    if (!q.explanation || q.explanation.trim().length === 0) {
      throw new Error(`[${unitTitle}] Нет explanation у вопроса: «${q.prompt}»`);
    }

    if (q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING') {
      if (!q.options || q.options.length !== 4 || new Set(q.options).size !== 4) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: нужно ровно 4 различных варианта`);
      }
      if (!q.options.includes(q.correctAnswer)) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: correctAnswer не совпадает ни с одним вариантом`);
      }
      if (q.type === 'LISTENING' && (!q.audioText || q.audioText.trim().length === 0) && !q.audioUrl) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у LISTENING должен быть audioText или audioUrl`);
      }
    } else if (q.type === 'TEXT_INPUT') {
      if (q.options) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть options`);
      }
      // Регистр не важен — сравнение ответов регистронезависимо (answer-match)
      if (q.audioText) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть audioText`);
      }
    } else {
      throw new Error(`[${unitTitle}] Неизвестный тип вопроса: ${q.type}`);
    }
  }
}

async function main(): Promise<void> {
  for (const unit of extraEnglishUnits) {
    validateQuestions(unit.title, unit.questions);
  }
  console.log('✅ Валидация новых юнитов пройдена');

  const course = await prisma.course.findFirst({ where: { name: 'Английский' } });
  if (!course) throw new Error('Курс «Английский» не найден в БД');

  for (const [i, unit] of extraEnglishUnits.entries()) {
    const existing = await prisma.unit.findFirst({
      where: { courseId: course.id, title: unit.title },
    });
    if (existing) {
      console.log(`⏭  ${unit.title} — уже существует, пропускаем`);
      continue;
    }

    const maxOrder = await prisma.unit.aggregate({
      where: { courseId: course.id },
      _max: { order: true },
    });
    const order = (maxOrder._max.order ?? -1) + 1;

    await prisma.unit.create({
      data: {
        courseId: course.id,
        title: unit.title,
        subtitle: unit.subtitle,
        order,
        words: {
          create: unit.words.map((w, wi) => ({
            term: w.term,
            translation: w.translation,
            transcription: w.transcription,
            example: w.example,
            audioUrl: w.audioUrl ?? '',
            order: wi,
          })),
        },
        grammar: {
          create: unit.grammar.map((g, gi) => ({
            title: g.title,
            explanation: g.explanation,
            examples: g.examples,
            order: gi,
          })),
        },
        questions: {
          create: unit.questions.map((q) => ({
            type: q.type,
            topic: q.topic,
            prompt: q.prompt,
            options: q.options ?? undefined,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            audioText: q.audioText ?? '',
            audioUrl: q.audioUrl ?? '',
          })),
        },
      },
    });
    console.log(`➕ ${unit.title} — создан (order=${order}, вопросов: ${unit.questions.length})`);
  }

  const total = await prisma.unit.count({ where: { courseId: course.id } });
  console.log(`📚 Всего юнитов в курсе «Английский»: ${total}`);
}

main()
  .catch((e) => {
    console.error('❌ Ошибка:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
