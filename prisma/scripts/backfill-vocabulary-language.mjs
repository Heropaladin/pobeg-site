// ─── Разовый бэкфилл: тегируем слова Глобального словаря ЯЗЫКОМ КУРСА ──────────
//
// Зачем: словарь общий на все курсы, а в редакторе курса модалка «Выбрать из
// словаря» должна показывать только слова ЭТОГО языка (в испанском курсе —
// без английских и японских). Для этого у таблицы vocabulary появилось поле
// language (es|en|ja|de|fr, '' — не указан). Старые записи (438 слов из
// миграции легаси) поля не имеют — скрипт выводит язык из курсов.
//
// Откуда берётся язык слова:
//   1. Unit.content JSONB (vocabulary-блоки) — юнит знает свой courseId.
//   2. LessonStep.body (wordCard / VOCAB_TEST words) — шаг знает unitId → courseId.
//   3. Таблица Word (слова теста слов) — тоже привязана к юниту → курсу.
// Слово, встреченное в нескольких курсах, получает язык по БОЛЬШИНСТВУ
// упоминаний (ничья — алфавитно первый, детерминированно).
//
// Запуск:
//   node prisma/scripts/backfill-vocabulary-language.mjs            # сухой прогон
//   node prisma/scripts/backfill-vocabulary-language.mjs --apply    # записать в базу

import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

function loadEnv() {
  const envPath = path.join(process.cwd(), '.env')
  if (!existsSync(envPath)) return
  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!m) continue
    let value = m[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value
  }
}
loadEnv()

const APPLY = process.argv.includes('--apply')
const VERBOSE = process.argv.includes('--verbose')

const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()

// speechLang курса («es-ES») → код языка слова («es»)
function langFromSpeechLang(speechLang) {
  const base = String(speechLang ?? '').trim().toLowerCase().split(/[-_]/)[0]
  return /^[a-z]{2,3}$/.test(base) ? base : ''
}

function cleanWord(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

// ── Голосование: word → { lang: count } ────────────────────────────────────────
const votes = new Map() // lower(word) → Map(lang → упоминаний)
function voteWord(rawWord, lang) {
  const word = cleanWord(rawWord)
  if (!word || !lang) return
  const key = word.toLowerCase()
  if (!votes.has(key)) votes.set(key, new Map())
  const m = votes.get(key)
  m.set(lang, (m.get(lang) ?? 0) + 1)
}

/** Итоговый язык слова: большинство упоминаний, ничья — алфавитно первый */
function winnerLang(key) {
  const m = votes.get(key)
  if (!m || m.size === 0) return ''
  let best = ''
  let bestCount = 0
  for (const [lang, count] of [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (count > bestCount) {
      best = lang
      bestCount = count
    }
  }
  return best
}

// ── Обход JSONB в поисках слов (как в migrate-legacy-vocabulary) ───────────────
function wordLike(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const w = cleanWord(item.word ?? item.term)
  return w ? item : null
}

function harvestVocabularyBlock(block) {
  if (!block || typeof block !== 'object') return 0
  const type = String(block.type ?? '')
  if (!/vocab/i.test(type)) return 0
  if (!Array.isArray(block.words)) return 0
  let n = 0
  for (const item of block.words) {
    const w = wordLike(item)
    if (!w) continue
    voteWord(w.word ?? w.term, currentLang)
    n++
  }
  return n
}

function harvestWordCardBlock(block) {
  if (!block || typeof block !== 'object') return 0
  const type = String(block.type ?? '')
  if (!/word[_ ]?card|vocab/i.test(type)) return 0
  const w = wordLike(block)
  if (!w) return 0
  voteWord(w.word ?? w.term, currentLang)
  return 1
}

function harvestLessonStepBody(kind, body) {
  if (!body || typeof body !== 'object') return
  if (Array.isArray(body.blocks)) {
    for (const block of body.blocks) harvestWordCardBlock(block)
  }
  if (Array.isArray(body.words)) {
    for (const item of body.words) {
      const w = wordLike(item)
      if (w) voteWord(w.term ?? w.word, currentLang)
    }
  }
  void kind
}

function walk(value, depth = 0) {
  if (depth > 6 || value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const v of value) walk(v, depth + 1)
    return
  }
  if (Array.isArray(value.blocks)) {
    for (const b of value.blocks) harvestVocabularyBlock(b)
  }
  if (typeof value.kind === 'string' && value.body && typeof value.body === 'object') {
    harvestLessonStepBody(value.kind, value.body)
    walk(value.body, depth + 1)
    return
  }
  if (Array.isArray(value.words)) harvestLessonStepBody('', value)
  for (const v of Object.values(value)) walk(v, depth + 1)
}

// Язык контекста на время обхода конкретного юнита/шага/слова
let currentLang = ''

async function main() {
  console.log('── Бэкфилл: язык курса для слов Глобального словаря ───────────────')
  console.log(`Режим: ${APPLY ? 'ЗАПИСЬ В БАЗУ (--apply)' : 'сухой прогон (добавьте --apply для записи)'}`)
  console.log('')

  // ── 1. Курсы → язык
  const courses = await prisma.course.findMany({ select: { id: true, name: true, speechLang: true } })
  const langByCourse = new Map()
  for (const c of courses) {
    const lang = langFromSpeechLang(c.speechLang)
    langByCourse.set(c.id, lang)
    console.log(`Курс «${c.name}» (speechLang=${c.speechLang || '—'}) → язык слов: ${lang || 'НЕ ОПРЕДЕЛЁН'}`)
  }
  console.log('')

  // ── 2. Юниты: блочный контент (Unit.content)
  const units = await prisma.unit.findMany({ select: { id: true, courseId: true, content: true } })
  const courseByUnit = new Map(units.map((u) => [u.id, u.courseId]))
  let unitWords = 0
  for (const u of units) {
    if (!u.content || typeof u.content !== 'object') continue
    currentLang = langByCourse.get(u.courseId) ?? ''
    walk(u.content)
    unitWords++
  }
  console.log(`Юнитов с контентом: ${unitWords}`)

  // ── 3. Шаги уроков (LessonStep.body) → язык через unitId → courseId
  const steps = await prisma.lessonStep.findMany({ select: { id: true, unitId: true, kind: true, body: true } })
  let stepWords = 0
  for (const s of steps) {
    currentLang = langByCourse.get(courseByUnit.get(s.unitId)) ?? ''
    harvestLessonStepBody(s.kind, s.body)
    walk(s.body)
    stepWords++
  }
  console.log(`Шагов просмотрено: ${stepWords}`)

  // ── 4. Таблица Word (слова теста слов)
  const wordRows = await prisma.word.findMany({ select: { term: true, unitId: true } })
  for (const w of wordRows) {
    voteWord(w.term, langByCourse.get(courseByUnit.get(w.unitId)) ?? '')
  }
  console.log(`Строк в таблице Word: ${wordRows.length}`)
  console.log('')

  // ── 5. Итоги голосования
  const byLang = {}
  for (const key of votes.keys()) {
    const lang = winnerLang(key)
    byLang[lang || '(нет данных)'] = (byLang[lang || '(нет данных)'] ?? 0) + 1
  }
  console.log(`Уникальных слов с голосами: ${votes.size}`)
  console.log(`По языкам: ${JSON.stringify(byLang)}`)
  console.log('')

  // ── 6. Запись: обновляем language у строк словаря, если он отличается
  const rows = await prisma.vocabulary.findMany({ select: { id: true, word: true, language: true } })
  const toUpdate = []
  for (const r of rows) {
    const lang = winnerLang(r.word.toLowerCase())
    if (lang && lang !== r.language) toUpdate.push({ id: r.id, word: r.word, from: r.language, to: lang })
  }
  const untouched = rows.length - toUpdate.length
  console.log(`Записей в словаре: ${rows.length}. Обновить language: ${toUpdate.length}, без изменений: ${untouched}`)
  if (toUpdate.length) {
    const sample = {}
    for (const u of toUpdate) sample[u.to] = (sample[u.to] ?? 0) + 1
    console.log(`  распределение: ${JSON.stringify(sample)}`)
    if (VERBOSE) {
      for (const u of toUpdate.slice(0, 40)) console.log(`  · ${u.word}: ${u.from || "''"} → ${u.to}`)
      if (toUpdate.length > 40) console.log(`  … и ещё ${toUpdate.length - 40}`)
    }
  }

  if (!APPLY) {
    console.log('')
    console.log('Сухой прогон завершён — база НЕ изменена. Для записи запустите с --apply.')
    return
  }

  let updated = 0
  let failed = 0
  for (const u of toUpdate) {
    try {
      await prisma.vocabulary.update({ where: { id: u.id }, data: { language: u.to } })
      updated++
    } catch (e) {
      failed++
      console.log(`  ! не удалось обновить «${u.word}»: ${String(e).slice(0, 100)}`)
    }
  }

  const total = await prisma.vocabulary.count()
  const langs = await prisma.vocabulary.groupBy({ by: ['language'], _count: true })
  console.log('───────────────────────────────────────────────────────────────────')
  console.log(`Готово. Обновлено: ${updated}, ошибок: ${failed}.`)
  console.log(`Словарь: ${total} слов по языкам: ${JSON.stringify(langs.map((l) => ({ [l.language || "''"]: l._count })))}`)
}

main()
  .catch((e) => {
    console.error('Бэкфилл упал:', e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
