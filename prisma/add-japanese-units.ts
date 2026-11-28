/**
 * ДОБАВЛЕНИЕ курса «Японский» (аддитивно, ничего не удаляет и не перезаписывает).
 *
 *  1. Создаёт курс «Японский» (🇯🇵, ja-JP), если его ещё нет.
 *  2. Добавляет юниты из prisma/japanese-units.ts (0, 0.2, 0.3, 0.4, 1.1, 1.2, 1.3)
 *     с словами, грамматикой и вопросами (nested create).
 *
 * Идемпотентность: повторный запуск пропускает уже существующие юниты
 * (сверка по названию внутри курса) — дубликатов не создаёт.
 *
 * Запуск: cd /home/z/my-project && bun run prisma/add-japanese-units.ts
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import type { QuestionSeed } from './english-units';
import { japaneseCourse, japaneseUnits } from './japanese-units';

const prisma = new PrismaClient();

// Та же валидация, что в seed.ts / add-spanish-units.ts
function validateQuestions(unitTitle: string, questions: QuestionSeed[]): void {
  const prompts = new Set<string>();
  for (const q of questions) {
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
      if (q.audioText) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть audioText`);
      }
    } else {
      throw new Error(`[${unitTitle}] Неизвестный тип вопроса: ${q.type}`);
    }
  }
}

async function main(): Promise<void> {
  for (const unit of japaneseUnits) {
    validateQuestions(unit.title, unit.questions);
  }
  console.log('✅ Валидация японских юнитов пройдена');

  // Курс: создаём, если нет. Существующий курс не трогаем (правки не перетираем)
  let course = await prisma.course.findFirst({ where: { name: japaneseCourse.name } });
  if (!course) {
    const count = await prisma.course.count();
    course = await prisma.course.create({
      data: {
        name: japaneseCourse.name,
        emoji: japaneseCourse.emoji,
        speechLang: japaneseCourse.speechLang,
        description: japaneseCourse.description,
        order: count,
      },
    });
    console.log(`🆕 Создан курс «${course.name}» (id=${course.id})`);
  } else {
    console.log(`↩️ Курс «${course.name}» уже существует (id=${course.id}) — юниты добавим в него`);
  }

  for (const [i, unit] of japaneseUnits.entries()) {
    const exists = await prisma.unit.findFirst({
      where: { courseId: course.id, title: unit.title },
      select: { id: true },
    });
    if (exists) {
      console.log(`⏭ Юнит «${unit.title}» уже есть — пропускаем`);
      continue;
    }
    const created = await prisma.unit.create({
      data: {
        courseId: course.id,
        title: unit.title,
        subtitle: unit.subtitle,
        order: i,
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
      select: { id: true, title: true, _count: { select: { words: true, grammar: true, questions: true } } },
    });
    console.log(
      `➕ Юнит «${created.title}»: слов ${created._count.words}, правил ${created._count.grammar}, вопросов ${created._count.questions}`,
    );
  }

  const total = await prisma.unit.count({ where: { courseId: course.id } });
  console.log(`🎉 Готово. В курсе «${course.name}» юнитов: ${total}`);
}

main()
  .catch((e) => {
    console.error('❌', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
