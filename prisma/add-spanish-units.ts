/**
 * ЗАМЕНА испанских юнитов 1-3 контентом из prisma/spanish-units-replacement.ts
 * (по учебнику: Masculino femenino 1-2, Singular plural).
 *
 * ВАЖНО: юнит 0 «Произношение» (order = -1) НЕ трогается. Удаляются только
 * испанские юниты с order >= 0 — старые «Юнит 1/2/3» (Приветствия, Семья,
 * Числа и возраст) вместе с их словами, правилами и вопросами.
 *
 * Запуск: cd /home/z/my-project && bun run prisma/add-spanish-units.ts
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import type { QuestionSeed } from './english-units';
import { replacedSpanishUnits } from './spanish-units-replacement';

const prisma = new PrismaClient();

// Та же валидация, что в seed.ts / add-english-units.ts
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
  for (const unit of replacedSpanishUnits) {
    validateQuestions(unit.title, unit.questions);
  }
  console.log('✅ Валидация новых юнитов пройдена');

  const course = await prisma.course.findFirst({ where: { name: 'Испанский' } });
  if (!course) throw new Error('Курс «Испанский» не найден в БД');

  const unit0 = await prisma.unit.findFirst({
    where: { courseId: course.id, order: -1 },
    select: { id: true, title: true },
  });
  if (!unit0) {
    throw new Error('Юнит 0 (order=-1) не найден — замена остановлена, чтобы не потерять его');
  }
  console.log(`🛡 Юнит 0 в безопасности: «${unit0.title}» (id=${unit0.id})`);

  const toDelete = await prisma.unit.findMany({
    where: { courseId: course.id, order: { gte: 0 } },
    select: { id: true, title: true },
  });
  for (const u of toDelete) {
    // Каскад: words / grammar / questions / steps удаляются вместе с юнитом
    await prisma.question.deleteMany({ where: { unitId: u.id } });
    await prisma.grammarRule.deleteMany({ where: { unitId: u.id } });
    await prisma.word.deleteMany({ where: { unitId: u.id } });
    await prisma.lessonStep.deleteMany({ where: { unitId: u.id } });
    await prisma.unit.delete({ where: { id: u.id } });
    console.log(`🗑 Удалён старый юнит: «${u.title}» (id=${u.id})`);
  }

  for (const [i, unit] of replacedSpanishUnits.entries()) {
    await prisma.unit.create({
      data: {
        courseId: course.id,
        title: unit.title,
        subtitle: unit.subtitle,
        order: i, // 0, 1, 2 — сразу после юнита 0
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
    console.log(`➕ Создан: ${unit.title} (order=${i}, слов: ${unit.words.length}, правил: ${unit.grammar.length}, вопросов: ${unit.questions.length})`);
  }

  const units = await prisma.unit.findMany({
    where: { courseId: course.id },
    orderBy: { order: 'asc' },
    select: { order: true, title: true, _count: { select: { words: true, grammar: true, questions: true } } },
  });
  console.log('\n📚 Испанский теперь:');
  for (const u of units) {
    console.log(`   [order=${u.order}] ${u.title} — слов:${u._count.words} правил:${u._count.grammar} вопросов:${u._count.questions}`);
  }
}

main()
  .catch((e) => {
    console.error('❌ Ошибка:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
