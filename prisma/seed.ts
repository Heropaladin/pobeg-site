/**
 * Seed-скрипт: наполняет БД контентом для приложения-дуэли по языкам.
 * Запуск: cd /home/z/my-project && bun run prisma/seed.ts
 * Идемпотентен: сначала удаляет все строки (с учётом FK), затем вставляет заново.
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import { extraEnglishUnits } from './english-units';
import { englishUnit1 } from './english-unit1';
import { spanishUnit0 } from './spanish-unit0';
import { replacedSpanishUnits } from './spanish-units-replacement';

const prisma = new PrismaClient();

// ─────────────────────────────────────────────────────────────
// Типы
// ─────────────────────────────────────────────────────────────

type GrammarExample = { text: string; translation: string };

type WordSeed = {
  term: string;
  translation: string;
  transcription: string;
  example: string; // "Предложение на языке — перевод"
  audioUrl?: string; // путь к своему аудиофайлу слова (иначе TTS)
};

type GrammarSeed = {
  title: string;
  explanation: string;
  examples: GrammarExample[];
};

type QuestionSeed = {
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING';
  topic: 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION';
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  audioText?: string;
  audioUrl?: string; // путь к своему аудиофайлу (иначе TTS по audioText)
};

type UnitSeed = {
  title: string;
  subtitle: string;
  order?: number; // явный порядок (юнит 0 идёт с order = -1); по умолчанию — индекс в массиве
  words: WordSeed[];
  grammar: GrammarSeed[];
  questions: QuestionSeed[];
};

type CourseSeed = {
  name: string;
  emoji: string;
  speechLang: string;
  description: string;
  units: UnitSeed[];
};

// ─────────────────────────────────────────────────────────────
// КУРС 1: ИСПАНСКИЙ
// ─────────────────────────────────────────────────────────────

// Контент испанских юнитов живёт в отдельных файлах:
//   prisma/spanish-unit0.ts             — юнит 0 «Произношение» (order = -1)
//   prisma/spanish-units-replacement.ts — юниты 1-3 по учебнику:
//     Masculino femenino (1) el hijo/la hija, (2) el libro/la mesa, Singular/plural
const spanish: CourseSeed = {
  name: 'Испанский',
  emoji: '🇪🇸',
  speechLang: 'es-ES',
  description: 'Лексика, грамматика и аудирование по испанскому языку',
  units: [spanishUnit0, ...replacedSpanishUnits],
};

// ─────────────────────────────────────────────────────────────
// КУРС 2: АНГЛИЙСКИЙ
// ─────────────────────────────────────────────────────────────

const english: CourseSeed = {
  name: 'Английский',
  emoji: '🇬🇧',
  speechLang: 'en-US',
  description: 'Лексика, грамматика и аудирование по английскому языку',
  units: [
    englishUnit1,
    // Юниты 2-4 живут в prisma/english-units.ts — общий источник для seed и аддитивной вставки
    ...extraEnglishUnits,
  ],
};

const courses: CourseSeed[] = [spanish, english];

// ─────────────────────────────────────────────────────────────
// Валидация перед вставкой
// ─────────────────────────────────────────────────────────────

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
      // минимум 3 варианта: у юнита 0 (произношение) вопросы с тремя опциями
      if (!q.options || q.options.length < 3 || new Set(q.options).size !== q.options.length) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: нужно минимум 3 различных варианта`);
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
      if (q.audioUrl) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть audioUrl`);
      }
    } else {
      throw new Error(`[${unitTitle}] Неизвестный тип вопроса: ${q.type}`);
    }
  }
}

function validateAll(): void {
  for (const course of courses) {
    for (const unit of course.units) {
      validateQuestions(`${course.name} / ${unit.title}`, unit.questions);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Seed
// ─────────────────────────────────────────────────────────────

async function seed(): Promise<void> {
  validateAll();
  console.log('✅ Валидация контента пройдена');

  // Удаляем старые данные в порядке, безопасном для внешних ключей
  await prisma.question.deleteMany();
  await prisma.grammarRule.deleteMany();
  await prisma.word.deleteMany();
  await prisma.unit.deleteMany();
  await prisma.course.deleteMany();
  console.log('🧹 Старые данные удалены');

  for (const [ci, course] of courses.entries()) {
    await prisma.course.create({
      data: {
        name: course.name,
        emoji: course.emoji,
        speechLang: course.speechLang,
        description: course.description,
        order: ci,
        units: {
          create: course.units.map((unit, ui) => ({
            title: unit.title,
            subtitle: unit.subtitle,
            order: unit.order ?? ui,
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
          })),
        },
      },
    });
    console.log(`📚 Курс создан: ${course.emoji} ${course.name}`);
  }
}

async function report(): Promise<void> {
  const [coursesCount, unitsCount, wordsCount, grammarCount, questionsCount] = await Promise.all([
    prisma.course.count(),
    prisma.unit.count(),
    prisma.word.count(),
    prisma.grammarRule.count(),
    prisma.question.count(),
  ]);

  console.log('\n══════════════ ИТОГИ СИДА ══════════════');
  console.log(`Курсов:          ${coursesCount}`);
  console.log(`Юнитов:          ${unitsCount}`);
  console.log(`Слов:            ${wordsCount}`);
  console.log(`Грамм. правил:   ${grammarCount}`);
  console.log(`Вопросов:        ${questionsCount}`);

  const courseRows = await prisma.course.findMany({
    orderBy: { order: 'asc' },
    include: {
      units: {
        orderBy: { order: 'asc' },
        include: { _count: { select: { words: true, grammar: true, questions: true } } },
      },
    },
  });

  for (const course of courseRows) {
    const words = course.units.reduce((s, u) => s + u._count.words, 0);
    const grammar = course.units.reduce((s, u) => s + u._count.grammar, 0);
    const questions = course.units.reduce((s, u) => s + u._count.questions, 0);
    console.log(`\n${course.emoji} ${course.name} (${course.speechLang}) — юнитов: ${course.units.length}, слов: ${words}, правил: ${grammar}, вопросов: ${questions}`);
    for (const unit of course.units) {
      console.log(
        `   • ${unit.title} — слов: ${unit._count.words}, правил: ${unit._count.grammar}, вопросов: ${unit._count.questions}`,
      );
    }
  }
  console.log('\n🌱 Сид завершён успешно!');
}

async function main(): Promise<void> {
  await seed();
  await report();
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('❌ Ошибка сидирования:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
