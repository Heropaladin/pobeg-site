/**
 * Seed-скрипт: НАПОЛНЯЕТ БД контентом, НИКОГДА ничего не удаляя.
 * Запуск: cd /home/z/my-project && bun run prisma/seed.ts
 *
 * Раньше сид был деструктивным (deleteMany по всем курсам/юнитам перед вставкой):
 * каждый запуск стирал ВСЁ, чего нет в файлах сида — вручную созданные юниты,
 * правки редактора, новые юниты прошлых обновлений («пропали юниты испанского»).
 *
 * Теперь сид идемпотентен и аддитивен:
 *   • курс отсутствует → создаётся целиком;
 *   • юнит отсутствует (по названию в курсе) → создаётся со всем содержимым;
 *   • слово/правило/вопрос отсутствуют (по term/title/prompt) → добавляются;
 *   • существующее НЕ перетирается: правки редактора и ручные юниты неприкосновенны.
 * Исключение — починка данных: если у MC-вопроса correctAnswer не совпадает ни
 * с одним вариантом, а в сидe совпадает, эталон чинится (регистровый баг Юнита 4).
 *
 * Замена юнитов (старые → новые по учебнику) — ответственность отдельных
 * скриптов prisma/add-spanish-units.ts; сид её не выполняет.
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import { extraEnglishUnits } from './english-units';
import { englishUnits5to8 } from './english-units-5-8';
import { englishUnit1 } from './english-unit1';
import { spanishUnit0 } from './spanish-unit0';
import { replacedSpanishUnits } from './spanish-units-replacement';

const prisma = new PrismaClient();

// ─────────────────────────────────────────────────────────────
// Типы (общие с аддитивными скриптами)
// ─────────────────────────────────────────────────────────────

type GrammarExample = { text: string; translation: string };

type WordSeed = {
  term: string;
  translation: string;
  transcription: string;
  example: string;
  audioUrl?: string;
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
  audioUrl?: string;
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
    // Юниты 5-8 (продолжение учебника: don't/doesn't, do/does, continuous vs simple, have got)
    ...englishUnits5to8,
    // Юниты 9-12 (was/were, past simple, past continuous) владелец НЕ заказывал —
    // прошлый сеанс вставил их сам, они удалены с надгробиями. Файл остаётся
    // (prisma/english-units-9-12.ts), но в сид НЕ включается: иначе сид при
    // каждом запуске восстанавливал бы «лишние» юниты в английском.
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
// Аддитивный сид
// ─────────────────────────────────────────────────────────────

const stats = {
  coursesCreated: 0,
  unitsCreated: 0,
  wordsCreated: 0,
  grammarCreated: 0,
  questionsCreated: 0,
  answersFixed: 0,
};

async function ensureWord(unitId: string, w: WordSeed, order: number): Promise<void> {
  const exists = await prisma.word.findFirst({
    where: { unitId, term: w.term },
    select: { id: true },
  });
  if (exists) return;
  await prisma.word.create({
    data: {
      unitId,
      term: w.term,
      translation: w.translation,
      transcription: w.transcription,
      example: w.example,
      audioUrl: w.audioUrl ?? '',
      order,
    },
  });
  stats.wordsCreated++;
}

async function ensureGrammar(unitId: string, g: GrammarSeed, order: number): Promise<void> {
  const exists = await prisma.grammarRule.findFirst({
    where: { unitId, title: g.title },
    select: { id: true },
  });
  if (exists) return;
  await prisma.grammarRule.create({
    data: { unitId, title: g.title, explanation: g.explanation, examples: g.examples, order },
  });
  stats.grammarCreated++;
}

async function ensureQuestion(unitId: string, q: QuestionSeed): Promise<void> {
  const exists = await prisma.question.findFirst({
    where: { unitId, prompt: q.prompt },
    select: { id: true, correctAnswer: true, options: true, type: true },
  });
  if (exists) {
    // Починка данных: у MC/LISTENING-вопроса эталон обязан совпадать с одним из
    // вариантов. Если в БД эталон «поехал» (регистр), а сид-значение корректно —
    // чиним (иначе верные ответы засчитывались как неправильные).
    if (
      (exists.type === 'MULTIPLE_CHOICE' || exists.type === 'LISTENING') &&
      Array.isArray(exists.options) &&
      (exists.options as string[]).length > 0 &&
      !(exists.options as string[]).includes(exists.correctAnswer) &&
      q.options?.includes(q.correctAnswer)
    ) {
      await prisma.question.update({ where: { id: exists.id }, data: { correctAnswer: q.correctAnswer } });
      stats.answersFixed++;
    }
    return;
  }
  await prisma.question.create({
    data: {
      unitId,
      type: q.type,
      topic: q.topic,
      prompt: q.prompt,
      options: q.options ?? undefined,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      audioText: q.audioText ?? '',
      audioUrl: q.audioUrl ?? '',
    },
  });
  stats.questionsCreated++;
}

// ── Надгробия: сид НЕ воскрешает намеренно удалённое ──────────────────────────
// god-владелец удалял юниты/курсы (кнопкой в редакторе или скриптом замены).
// Без этой сверки каждый запуск сида создавал бы удалённое заново — «вернулись
// удалённые юниты». Матчинг по (курс + название) и по имени курса — id курсов
// меняются между эпохами базы, имя — нет.
function normTitle(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

interface Tombstones {
  courseKeys: Set<string>; // id и нормализованные имена удалённых курсов
  unitIds: Set<string>;
  unitKeys: Set<string>; // `${courseId}|${название}` и `${имя курса}|${название}`
}

async function loadTombstones(): Promise<Tombstones> {
  const t: Tombstones = { courseKeys: new Set(), unitIds: new Set(), unitKeys: new Set() };
  try {
    const rows = await prisma.contentTombstone.findMany();
    for (const r of rows) {
      if (r.kind === 'course') {
        t.courseKeys.add(r.courseId);
        t.courseKeys.add(normTitle(r.title));
        if (r.courseName) t.courseKeys.add(normTitle(r.courseName));
      } else {
        if (r.unitId) t.unitIds.add(r.unitId);
        t.unitKeys.add(`${r.courseId}|${normTitle(r.title)}`);
        if (r.courseName) t.unitKeys.add(`${normTitle(r.courseName)}|${normTitle(r.title)}`);
      }
    }
  } catch {
    // таблицы ещё нет (свежая база без db push) — считаем надгробий нет
  }
  return t;
}

async function seed(): Promise<void> {
  validateAll();
  console.log('✅ Валидация контента пройдена');

  const tombs = await loadTombstones();
  if (tombs.unitIds.size + tombs.courseKeys.size > 0) {
    console.log(`⚰️ Надгробий в базе: ${tombs.unitIds.size + tombs.courseKeys.size} — удалённое владельцем не восстанавливается`);
  }

  for (const [ci, course] of courses.entries()) {
    // Курс удалён владельцем — не воскрешаем (по id или имени)
    let dbCourse = await prisma.course.findFirst({ where: { name: course.name } });
    if (dbCourse && tombs.courseKeys.has(dbCourse.id)) {
      console.log(`🪦 Курс «${course.name}» удалён владельцем — сид пропускает его целиком`);
      continue;
    }
    if (tombs.courseKeys.has(normTitle(course.name))) {
      console.log(`🪦 Курс «${course.name}» удалён владельцем (по имени) — сид пропускает его целиком`);
      continue;
    }
    if (!dbCourse) {
      dbCourse = await prisma.course.create({
        data: {
          name: course.name,
          emoji: course.emoji,
          speechLang: course.speechLang,
          description: course.description,
          order: ci,
        },
      });
      stats.coursesCreated++;
      console.log(`📚 Курс создан: ${course.emoji} ${course.name}`);
    }

    for (const [ui, unit] of course.units.entries()) {
      // Юнит удалён владельцем — не воскрешаем (по id, по курсу+названию, по имени курса+названию)
      if (tombs.unitKeys.has(`${dbCourse.id}|${normTitle(unit.title)}`) || tombs.unitKeys.has(`${normTitle(course.name)}|${normTitle(unit.title)}`)) {
        console.log(`   🪦 Юнит «${unit.title}» удалён владельцем — не восстанавливается`);
        continue;
      }
      // Нормализованное сравнение названий: «Юнит 1. el hijo…» и «юнит 1.  el  hijo…» — один юнит,
      // иначе сид создавал бы дубль при отличии только регистром/пробелами
      let dbUnit = await prisma.unit.findFirst({
        where: { courseId: dbCourse.id, title: { in: [unit.title] } },
        select: { id: true, title: true },
      });
      if (!dbUnit) {
        const sameTitle = await prisma.unit.findMany({
          where: { courseId: dbCourse.id },
          select: { id: true, title: true },
        });
        dbUnit = sameTitle.find((u) => normTitle(u.title) === normTitle(unit.title)) ?? null;
      }
      if (!dbUnit) {
        dbUnit = await prisma.unit.create({
          data: {
            courseId: dbCourse.id,
            title: unit.title,
            subtitle: unit.subtitle,
            order: unit.order ?? ui,
          },
          select: { id: true, title: true },
        });
        stats.unitsCreated++;
        console.log(`   ➕ Юнит создан: ${unit.title}`);
      }
      for (const [wi, w] of unit.words.entries()) await ensureWord(dbUnit.id, w, wi);
      for (const [gi, g] of unit.grammar.entries()) await ensureGrammar(dbUnit.id, g, gi);
      for (const q of unit.questions) await ensureQuestion(dbUnit.id, q);
    }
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

  console.log('\n══════════════ ИТОГИ СИДА (аддитивный) ══════════════');
  console.log(`Создано курсов:      ${stats.coursesCreated}`);
  console.log(`Создано юнитов:      ${stats.unitsCreated}`);
  console.log(`Добавлено слов:      ${stats.wordsCreated}`);
  console.log(`Добавлено правил:    ${stats.grammarCreated}`);
  console.log(`Добавлено вопросов:  ${stats.questionsCreated}`);
  console.log(`Починено эталонов:   ${stats.answersFixed}`);

  const courseRows = await prisma.course.findMany({
    orderBy: { order: 'asc' },
    include: {
      units: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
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
  console.log('\n🌱 Сид завершён успешно — ничего не удалено и не перетёрто.');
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
