import type { Prisma, PrismaClient } from '@prisma/client'
import { extraEnglishUnits } from '../../../prisma/english-units'
import { englishUnits5to8 } from '../../../prisma/english-units-5-8'
import { englishUnit1 } from '../../../prisma/english-unit1'
import { spanishUnit0 } from '../../../prisma/spanish-unit0'
import { replacedSpanishUnits } from '../../../prisma/spanish-units-replacement'

// ─── Аддитивный сид учебного контента (импортируемый модуль) ─────────────────
// ЕДИНСТВЕННЫЙ источник сида: его вызывает и CLI (prisma/seed.ts), и рутина
// старта сервера (db-persistence.ts), когда живая база осталась БЕЗ контента
// (платформа затёрла workspace — курсы/юниты исчезли, игроки уцелели).
//
// Правила сида — НАПОЛНЯТЬ, НИКОГДА ничего не удаляя:
//   • курс отсутствует → создаётся целиком;
//   • юнит отсутствует (по названию в курсе) → создаётся со всем содержимым;
//   • слово/правило/вопрос отсутствуют (по term/title/prompt) → добавляются;
//   • существующее НЕ перетирается: правки редактора и ручные юниты неприкосновенны;
//   • надгробия ContentTombstone запрещают воскресать удалённому владельцем.
// Исключение — починка данных: если у MC-вопроса correctAnswer не совпадает ни
// с одним вариантом, а в сидe совпадает, эталон чинится (регистровый баг Юнита 4).

type GrammarExample = { text: string; translation: string }

type WordSeed = {
  term: string
  translation: string
  transcription: string
  example: string
  audioUrl?: string
}

type GrammarSeed = {
  title: string
  explanation: string
  examples: GrammarExample[]
}

type QuestionSeed = {
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
  topic: 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION'
  prompt: string
  options?: string[]
  correctAnswer: string
  explanation: string
  audioText?: string
  audioUrl?: string
}

type UnitSeed = {
  title: string
  subtitle: string
  order?: number // явный порядок (юнит 0 идёт с order = -1); по умолчанию — индекс в массиве
  words: WordSeed[]
  grammar: GrammarSeed[]
  questions: QuestionSeed[]
}

type CourseSeed = {
  name: string
  emoji: string
  speechLang: string
  description: string
  units: UnitSeed[]
}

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

// ── КУРС 2: АНГЛИЙСКИЙ ───────────────────────────────────────────────────────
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
}

const courses: CourseSeed[] = [spanish, english]

// ── Валидация перед вставкой ────────────────────────────────────────────────

function validateQuestions(unitTitle: string, questions: QuestionSeed[]): void {
  const prompts = new Set<string>()
  for (const q of questions) {
    // LISTENING-вопросы сознательно используют один общий prompt («Прослушай фразу…»),
    // поэтому дубликаты разрешены для аудирования
    if (prompts.has(q.prompt) && q.type !== 'LISTENING') {
      throw new Error(`[${unitTitle}] Дублирующийся prompt: «${q.prompt}»`)
    }
    prompts.add(q.prompt)

    if (!q.explanation || q.explanation.trim().length === 0) {
      throw new Error(`[${unitTitle}] Нет explanation у вопроса: «${q.prompt}»`)
    }

    if (q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING') {
      // минимум 3 варианта: у юнита 0 (произношение) вопросы с тремя опциями
      if (!q.options || q.options.length < 3 || new Set(q.options).size !== q.options.length) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: нужно минимум 3 различных варианта`)
      }
      if (!q.options.includes(q.correctAnswer)) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: correctAnswer не совпадает ни с одним вариантом`)
      }
      if (q.type === 'LISTENING' && (!q.audioText || q.audioText.trim().length === 0) && !q.audioUrl) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у LISTENING должен быть audioText или audioUrl`)
      }
    } else if (q.type === 'TEXT_INPUT') {
      if (q.options) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть options`)
      }
      if (q.audioText) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть audioText`)
      }
      if (q.audioUrl) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть audioUrl`)
      }
    } else {
      throw new Error(`[${unitTitle}] Неизвестный тип вопроса: ${q.type}`)
    }
  }
}

function validateAll(): void {
  for (const course of courses) {
    for (const unit of course.units) {
      validateQuestions(`${course.name} / ${unit.title}`, unit.questions)
    }
  }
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
  }

  validateAll()
  log('[content-seed] валидация контента пройдена')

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
        dbUnit = await client.unit.create({
          data: {
            courseId: dbCourse.id,
            title: unit.title,
            subtitle: unit.subtitle,
            order: unit.order ?? ui,
          },
          select: { id: true, title: true },
        })
        stats.unitsCreated++
        log(`[content-seed] юнит создан: ${unit.title}`)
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
            transcription: w.transcription,
            example: w.example,
            audioUrl: w.audioUrl ?? '',
            order: wi,
          },
        })
        stats.wordsCreated++
      }
      for (const [gi, g] of unit.grammar.entries()) {
        const exists = await client.grammarRule.findFirst({
          where: { unitId: dbUnit.id, title: g.title },
          select: { id: true },
        })
        if (exists) continue
        await client.grammarRule.create({
          data: { unitId: dbUnit.id, title: g.title, explanation: g.explanation, examples: g.examples, order: gi },
        })
        stats.grammarCreated++
      }
      for (const q of unit.questions) {
        const exists = await client.question.findFirst({
          where: { unitId: dbUnit.id, prompt: q.prompt },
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
          },
        })
        stats.questionsCreated++
      }
    }
  }

  return stats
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
