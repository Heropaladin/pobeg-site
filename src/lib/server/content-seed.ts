import { Prisma, type PrismaClient } from '@prisma/client'
import type { CourseSeed, QuestionSeed, UnitSeed } from '../../../prisma/english-units'
import { PRE_A1_EXAM_POOL, type PreA1PoolQuestion } from '../../../prisma/pre-a1-exam-pool'
import { englishUnits1to3 } from '../../../prisma/english-units-1-3'
import { englishUnit4 } from '../../../prisma/english-unit4'
import { englishUnits9to12 } from '../../../prisma/english-units-9-12'
import { englishUnits5to8 } from '../../../prisma/english-units-5-8'
import { japaneseCourse, japaneseUnits } from '../../../prisma/japanese-units'
import { spanishUnit0 } from '../../../prisma/spanish-unit0'
import { replacedSpanishUnits } from '../../../prisma/spanish-units-replacement'

// ─── Аддитивный сид учебного контента (импортируемый модуль) ─────────────────
// ЕДИНСТВЕННЫЙ источник сида: его вызывает и CLI (prisma/seed.ts), и рутина
// старта сервера (db-persistence.ts), когда живая база осталась БЕЗ контента
// (платформа затёрла workspace — курсы/юниты исчезли, игроки уцелели).
//
// Правила сида — НАПОЛНЯТЬ, НИКОГДА ничего не удаляя:
//   • курс отсутствует → создаётся целиком;
//   • юнит отсутствует (по названию в курсе) → создаётся со всем содержимым
//     (включая шаги урока и ПОСТОЯННЫЙ id юнита — на него ссылается прогресс
//     игроков unitsDone, поэтому пересевы и деплои не меняют идентификаторы);
//   • слово/правило/вопрос отсутствуют (по term/title/prompt) → добавляются;
//   • существующее НЕ перетирается: правки редактора и ручные юниты неприкосновенны;
//   • надгробия ContentTombstone запрещают воскресать удалённому владельцем.
// Исключение — починка данных: если у MC-вопроса correctAnswer не совпадает ни
// с одним вариантом, а в сидe совпадает, эталон чинится (регистровый баг Юнита 4).
//
// СОСТАВ КУРСОВ владелец подтверждал лично:
//   • Английский — юниты 1-12 учебника (Murphy). Мусорные «Юнит 2. Еда и напитки»,
//     «Юнит 3. Семья», «Юнит 4. Путешествия» удалены навсегда (надгробия) —
//     именно они воскресали при каждом пересеве, пока жили в сиде;
//   • Японский — 7 юнитов (курс восстановлен из git после затирания 30.11).

// Сид-структуры описаны в prisma/english-units.ts; локальные алиасы — для
// строгой типизации при вставке (Prisma.InputJsonValue и т.п.).

// ── КУРС 1: ИСПАНСКИЙ ────────────────────────────────────────────────────────
// Контент испанских юнитов живёт в отдельных файлах:
//   prisma/spanish-unit0.ts             — юнит 0 «Произношение» (order = -1)
//   prisma/spanish-units-replacement.ts — юниты 1-3 по учебнику
const spanish: CourseSeed = {
  name: 'Испанский',
  emoji: '🇪🇸',
  speechLang: 'es-ES',
  description: 'Лексика, грамматика и аудирование по испанскому языку',
  units: [spanishUnit0, ...replacedSpanishUnits],
}

// ── КУРС 2: АНГЛИЙСКИЙ — юниты 1-12 учебника (Murphy) ────────────────────────
const english: CourseSeed = {
  name: 'Английский',
  emoji: '🇬🇧',
  speechLang: 'en-US',
  description: 'Лексика, грамматика и аудирование по английскому языку',
  units: [
    // Юниты 1-3 — восстановлены из снапшота 27.11 (шаги урока, аудио, постоянные id),
    // юнит 4 — «I do / work / like etc. (present simple)» (пересоздан по описанию),
    // юниты 5-8 — don't/doesn't, do/does, continuous vs simple, have got,
    // юниты 9-12 — was/were, past simple, past continuous (возвращены по просьбе владельца).
    ...englishUnits1to3,
    englishUnit4,
    ...englishUnits5to8,
    ...englishUnits9to12,
  ],
}

// ── КУРС 3: ЯПОНСКИЙ ─────────────────────────────────────────────────────
const japanese: CourseSeed = {
  name: japaneseCourse.name,
  emoji: japaneseCourse.emoji,
  speechLang: japaneseCourse.speechLang,
  description: japaneseCourse.description,
  units: japaneseUnits,
}

const courses: CourseSeed[] = [spanish, english, japanese]

// ── Валидация перед вставкой ────────────────────────────────────────────────
// Мягкая: собирает проблемы вместо того, чтобы ронять весь сид. Плохой вопрос
// пропускается с предупреждением — единичная опечатка в снапшот-контенте не
// должна оставлять всю базу без контента (раньше validateAll кидал исключение
// и пересев останавливался целиком).
function questionProblems(unitTitle: string, q: QuestionSeed): string[] {
  const problems: string[] = []
  if (!q.explanation || q.explanation.trim().length === 0) {
    problems.push('нет explanation')
  }
  if (q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING') {
    // минимум 3 варианта: у юнита 0 (произношение) вопросы с тремя опциями
    if (!q.options || q.options.length < 3 || new Set(q.options).size !== q.options.length) {
      problems.push('нужно минимум 3 различных варианта')
    } else if (!q.options.includes(q.correctAnswer)) {
      problems.push('correctAnswer не совпадает ни с одним вариантом')
    }
    if (q.type === 'LISTENING' && (!q.audioText || q.audioText.trim().length === 0) && !q.audioUrl) {
      problems.push('у LISTENING должен быть audioText или audioUrl')
    }
  } else if (q.type !== 'TEXT_INPUT') {
    problems.push(`неизвестный тип вопроса: ${q.type}`)
  }
  if (problems.length > 0) {
    return problems.map((p) => `[${unitTitle}] «${q.prompt.slice(0, 60)}»: ${p} — вопрос пропущен`)
  }
  return []
}

function collectValidationProblems(): string[] {
  const problems: string[] = []
  for (const course of courses) {
    for (const unit of course.units) {
      const unitTitle = `${course.name} / ${unit.title}`
      const prompts = new Set<string>()
      for (const q of unit.questions) {
        // LISTENING-вопросы сознательно используют один общий prompt («Прослушай фразу…»),
        // поэтому дубликаты разрешены для аудирования
        if (prompts.has(q.prompt) && q.type !== 'LISTENING') {
          problems.push(`[${unitTitle}] Дублирующийся prompt: «${q.prompt}» — второй экземпляр пропущен`)
          continue
        }
        prompts.add(q.prompt)
        problems.push(...questionProblems(unitTitle, q))
      }
    }
  }
  return problems
}

// ── Надгробия: сид НЕ воскрешает намеренно удалённое ─────────────────────────
function normTitle(s: string): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

interface Tombstones {
  courseKeys: Set<string> // id и нормализованные имена удалённых курсов
  unitIds: Set<string>
  unitKeys: Set<string> // `${courseId}|${название}` и `${имя курса}|${название}`
}

async function loadTombstones(client: PrismaClient): Promise<Tombstones> {
  const t: Tombstones = { courseKeys: new Set(), unitIds: new Set(), unitKeys: new Set() }
  try {
    const rows = await client.contentTombstone.findMany()
    for (const r of rows) {
      if (r.kind === 'course') {
        t.courseKeys.add(r.courseId)
        t.courseKeys.add(normTitle(r.title))
        if (r.courseName) t.courseKeys.add(normTitle(r.courseName))
      } else {
        if (r.unitId) t.unitIds.add(r.unitId)
        t.unitKeys.add(`${r.courseId}|${normTitle(r.title)}`)
        if (r.courseName) t.unitKeys.add(`${normTitle(r.courseName)}|${normTitle(r.title)}`)
      }
    }
  } catch {
    // таблицы ещё нет (свежая база без db push) — считаем надгробий нет
  }
  return t
}

export interface ContentSeedStats {
  coursesCreated: number
  unitsCreated: number
  wordsCreated: number
  grammarCreated: number
  questionsCreated: number
  answersFixed: number
  stepsCreated: number
  skipped: number
}

/**
 * Аддитивно досыпает контент курсов в базу клиента. Безопасно вызывать в любой
 * момент: существующее не перетирается, удалённое владельцем не воскресает.
 */
export async function runContentSeed(client: PrismaClient, log = console.log): Promise<ContentSeedStats> {
  const stats: ContentSeedStats = {
    coursesCreated: 0,
    unitsCreated: 0,
    wordsCreated: 0,
    grammarCreated: 0,
    questionsCreated: 0,
    answersFixed: 0,
    stepsCreated: 0,
    skipped: 0,
  }

  const problems = collectValidationProblems()
  if (problems.length > 0) {
    for (const p of problems) log(`[content-seed] ВНИМАНИЕ: ${p}`)
  }
  log('[content-seed] валидация контента завершена')

  // Индекс «курс/нормализованный prompt» → true: вопросы с дублем-prompt
  // внутри юнита (кроме LISTENING) вставляются один раз
  const invalidQuestions = new Set<string>()
  {
    const seen = new Set<string>()
    for (const course of courses) {
      for (const unit of course.units) {
        const unitKey = `${normTitle(course.name)}|${normTitle(unit.title)}`
        for (const q of unit.questions) {
          const qProblems = questionProblems(`${course.name} / ${unit.title}`, q)
          const key = `${unitKey}|${q.prompt}`
          if (q.type !== 'LISTENING' && seen.has(key)) {
            invalidQuestions.add(key)
            continue
          }
          seen.add(key)
          if (qProblems.length > 0) invalidQuestions.add(key)
        }
      }
    }
  }

  const tombs = await loadTombstones(client)
  if (tombs.unitIds.size + tombs.courseKeys.size > 0) {
    log(`[content-seed] надгробий в базе: ${tombs.unitIds.size + tombs.courseKeys.size} — удалённое владельцем не восстанавливается`)
  }

  for (const [ci, course] of courses.entries()) {
    // Курс удалён владельцем — не воскрешаем (по id или имени)
    let dbCourse = await client.course.findFirst({ where: { name: course.name } })
    if (dbCourse && tombs.courseKeys.has(dbCourse.id)) {
      log(`[content-seed] курс «${course.name}» удалён владельцем — сид пропускает его целиком`)
      continue
    }
    if (tombs.courseKeys.has(normTitle(course.name))) {
      log(`[content-seed] курс «${course.name}» удалён владельцем (по имени) — сид пропускает его целиком`)
      continue
    }
    if (!dbCourse) {
      dbCourse = await client.course.create({
        data: {
          name: course.name,
          emoji: course.emoji,
          speechLang: course.speechLang,
          description: course.description,
          order: ci,
        },
      })
      stats.coursesCreated++
      log(`[content-seed] курс создан: ${course.emoji} ${course.name}`)
    }

    for (const [ui, unit] of course.units.entries()) {
      // Юнит удалён владельцем — не воскрешаем (по id, по курсу+названию, по имени курса+названию)
      if (
        tombs.unitKeys.has(`${dbCourse.id}|${normTitle(unit.title)}`) ||
        tombs.unitKeys.has(`${normTitle(course.name)}|${normTitle(unit.title)}`)
      ) {
        log(`[content-seed] юнит «${unit.title}» удалён владельцем — не восстанавливается`)
        continue
      }
      // Нормализованное сравнение названий: «Юнит 1. el hijo…» и «юнит 1.  el  hijo…» — один юнит,
      // иначе сид создавал бы дубль при отличии только регистром/пробелами
      let dbUnit = await client.unit.findFirst({
        where: { courseId: dbCourse.id, title: { in: [unit.title] } },
        select: { id: true, title: true },
      })
      if (!dbUnit) {
        const sameTitle = await client.unit.findMany({
          where: { courseId: dbCourse.id },
          select: { id: true, title: true },
        })
        dbUnit = sameTitle.find((u) => normTitle(u.title) === normTitle(unit.title)) ?? null
      }
      if (!dbUnit) {
        dbUnit = await client.unit
          .create({
            data: {
              ...(unit.id ? { id: unit.id } : {}),
              courseId: dbCourse.id,
              title: unit.title,
              subtitle: unit.subtitle ?? '',
              order: unit.order ?? ui,
              steps: {
                create: (unit.steps ?? []).map((s, si) => ({
                  ...(s.id ? { id: s.id } : {}),
                  order: s.order ?? si,
                  kind: s.kind,
                  title: s.title,
                  subtitle: s.subtitle ?? '',
                  body: (s.body ?? {}) as Prisma.InputJsonValue,
                })),
              },
            },
            select: { id: true, title: true },
          })
          .catch(async (e) => {
            // id юнита уже занят (перезапуск после частичного сида) — ищем по id
            if (unit.id && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
              const byId = await client.unit.findUnique({ where: { id: unit.id }, select: { id: true, title: true } })
              if (byId) return byId
            }
            throw e
          })
        stats.unitsCreated++
        stats.stepsCreated += unit.steps?.length ?? 0
        log(`[content-seed] юнит создан: ${unit.title}${unit.steps?.length ? ` (шагов: ${unit.steps.length})` : ''}`)
      }
      for (const [wi, w] of unit.words.entries()) {
        const exists = await client.word.findFirst({
          where: { unitId: dbUnit.id, term: w.term },
          select: { id: true },
        })
        if (exists) continue
        await client.word.create({
          data: {
            unitId: dbUnit.id,
            term: w.term,
            translation: w.translation,
            transcription: w.transcription ?? '',
            example: w.example ?? '',
            audioUrl: w.audioUrl ?? '',
            kind: w.kind ?? 'WORD',
            order: w.order ?? wi,
          },
        })
        stats.wordsCreated++
      }
      for (const [gi, g] of (unit.grammar ?? []).entries()) {
        const exists = await client.grammarRule.findFirst({
          where: { unitId: dbUnit.id, title: g.title },
          select: { id: true },
        })
        if (exists) continue
        await client.grammarRule.create({
          data: {
            unitId: dbUnit.id,
            title: g.title,
            explanation: g.explanation,
            examples: (g.examples ?? []) as Prisma.InputJsonValue,
            order: g.order ?? gi,
          },
        })
        stats.grammarCreated++
      }
      const unitKey = `${normTitle(course.name)}|${normTitle(unit.title)}`
      for (const q of unit.questions) {
        const qKey = `${unitKey}|${q.prompt}`
        if (invalidQuestions.has(qKey)) {
          stats.skipped++
          continue
        }
        // LISTENING-вопросы сознательно делят один prompt («Прослушай фразу…») и
        // различаются озвучкой: существование проверяем по prompt + audioText,
        // иначе сид вставлял бы только первую фразу юнита, теряя остальные
        const exists = await client.question.findFirst({
          where:
            q.type === 'LISTENING'
              ? { unitId: dbUnit.id, prompt: q.prompt, audioText: q.audioText ?? '', audioUrl: q.audioUrl ?? '' }
              : { unitId: dbUnit.id, prompt: q.prompt },
          select: { id: true, correctAnswer: true, options: true, type: true },
        })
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
            await client.question.update({ where: { id: exists.id }, data: { correctAnswer: q.correctAnswer } })
            stats.answersFixed++
          }
          continue
        }
        await client.question.create({
          data: {
            unitId: dbUnit.id,
            type: q.type,
            topic: q.topic,
            prompt: q.prompt,
            options: q.options ?? undefined,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            audioText: q.audioText ?? '',
            audioUrl: q.audioUrl ?? '',
            imageUrl: q.imageUrl ?? '',
            ruleTag: q.ruleTag ?? '',
            minWords: q.minWords ?? 0,
            requiredTokens: q.requiredTokens ?? '',
          },
        })
        stats.questionsCreated++
      }
    }
  }

  // Экзамены уровня языка с готовыми пулами (Pre-A1 английский и т.п.)
  await seedExamPools(client, log)

  return stats
}

// ─── Сид экзаменов уровня языка с готовыми пулами вопросов ───────────────────
// Пул Pre-A1 (английский) вставляется аддитивно и идемпотентно:
//   • экзамен (language+code) отсутствует → создаётся с секциями;
//   • экзамен есть, но секции пусты (старая схема questionIds) → секции заполняются;
//   • секции уже заполнены → НЕ трогаем (правки учителя неприкосновенны).
export async function seedExamPools(client: PrismaClient, log = console.log): Promise<{ created: boolean; filled: boolean }> {
  const pool = PRE_A1_EXAM_POOL
  const language = 'en'
  const code = 'PRE_A1'

  const toSections = () => {
    const section = (
      key: 'listening' | 'reading' | 'vocabulary' | 'grammar',
      pick: number,
      minCorrect: number,
      qs: PreA1PoolQuestion[],
    ) => ({
      key,
      pick,
      minCorrect,
      questions: qs.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        passage: q.passage ?? '',
        audioUrl: '',
        audioText: q.audio_script ?? '',
        mode: q.type === 'mcq' ? 'choice' : 'text',
        options: q.options ?? [],
        answer: (q.accepted_answers ?? [q.answer ?? '']).join('|') || (q.answer ?? ''),
        explanation: '',
      })),
    })
    return [
      section('listening', pool.questions_per_section_draw, pool.section_minimums.listening, pool.sections.listening),
      section('reading', pool.questions_per_section_draw, pool.section_minimums.reading, pool.sections.reading),
      section('vocabulary', pool.questions_per_section_draw, pool.section_minimums.vocab, pool.sections.vocab),
      section('grammar', pool.questions_per_section_draw, pool.section_minimums.grammar, pool.sections.grammar),
    ]
  }

  try {
    const existing = await client.exam.findUnique({
      where: { language_code: { language, code } },
      select: { id: true, sections: true, passPercent: true },
    })
    if (!existing) {
      await client.exam.create({
        data: {
          language,
          code,
          title: 'Экзамен Pre-A1 (английский)',
          description:
            '36 вопросов: аудирование, чтение, лексика и грамматика (по 9 из пула 40). Порог сдачи — 29/36 и минимум по каждой секции.',
          minWords: 0, // пул готов — допуск по словам не требуется
          minWordLevel: 1,
          unitIds: [],
          questionIds: [],
          sections: toSections() as unknown as Prisma.InputJsonValue,
          passPercent: 80,
          order: 0,
        },
      })
      log('[content-seed] экзамен Pre-A1 (en) создан: 4 секции × 40 вопросов в пуле')
      return { created: true, filled: false }
    }
    const hasSections = Array.isArray(existing.sections) && (existing.sections as unknown[]).some((s) => {
      const sec = s as { questions?: unknown[] }
      return Array.isArray(sec?.questions) && sec.questions.length > 0
    })
    if (!hasSections) {
      await client.exam.update({
        where: { id: existing.id },
        data: { sections: toSections() as unknown as Prisma.InputJsonValue },
      })
      log('[content-seed] секции экзамена Pre-A1 (en) заполнены готовым пулом')
      return { created: false, filled: true }
    }
    return { created: false, filled: false }
  } catch (e) {
    log(`[content-seed] сид экзамена Pre-A1 пропущен: ${e instanceof Error ? e.message : String(e)}`)
    return { created: false, filled: false }
  }
}

/** Итоги по базе после сида (для CLI-отчёта и логов рутины старта). */
export async function contentTotals(client: PrismaClient): Promise<{
  courses: number
  units: number
  words: number
  grammar: number
  questions: number
}> {
  const [courses, units, words, grammar, questions] = await Promise.all([
    client.course.count(),
    client.unit.count(),
    client.word.count(),
    client.grammarRule.count(),
    client.question.count(),
  ])
  return { courses, units, words, grammar, questions }
}

// Тип Prisma нужен для аннотаций examples/options при создании строк (см. выше).
export type { Prisma }
