// ─── Разовая миграция: легаси-слова уроков → Глобальный словарь ────────────────
//
// Проблема: в старых уроках слова лежат внутри JSON-блоков (Unit.content и
// LessonStep.body), а также в таблице Word — в глобальной таблице vocabulary
// их нет, и управлять ими со страницы «Словарь курса» невозможно.
//
// Что делает скрипт:
//   1. Проходит по ВСЕМ юнитам (Unit.content — блочный контент: шаги с блоками
//      type='vocabulary'/'vocabulary_cards' → слова word/translation/
//      transcription/audioUrl/imageUrl).
//   2. Проходит по ВСЕМ шагам уроков (LessonStep.body):
//        • kind='BLOCKS'     → блоки type='wordCard' (wordCard/word_card)
//        • kind='VOCAB_TEST' → words[] (term + translations)
//   3. Проходит по таблице Word — слова юнитов из теста слов (term/translation/
//      transcription/audioUrl): именно они дают счётчики «139 в испанском,
//      271 в английском».
//   4. Если слова (без учёта регистра — как в приложении) ещё НЕТ в vocabulary —
//      создаёт запись (с языком курса — поле language). Если есть — только
//      ДОПОЛНЯЕТ ПУСТЫЕ поля (перевод, транскрипция, аудио, картинка, язык),
//      ничего не перетирая.
//   5. Аудио: по умолчанию сохраняется СТАРАЯ ссылка audioUrl (озвучка не
//      теряется в любом случае). С флагом --copy-audio скрипт пробует скачать
//      файл по старой ссылке и залить его в Supabase Storage по
//      audio/vocabulary/<слово>.<ext> (нужны SUPABASE_URL/…_URL и
//      SUPABASE_SERVICE_ROLE_KEY в окружении); неудача — остаётся старая ссылка.
//
// Запуск:
//   node prisma/scripts/migrate-legacy-vocabulary.mjs            # сухой прогон (ничего не пишет)
//   node prisma/scripts/migrate-legacy-vocabulary.mjs --apply    # записать изменения в базу
//   node prisma/scripts/migrate-legacy-vocabulary.mjs --apply --copy-audio
//
// Скрипт сам подгружает .env проекта (работает и через node, и через bun),
// DATABASE_URL → transaction-pooler (6543), DIRECT_URL не требуется.

import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

// ── Мини-загрузчик .env: чтобы скрипт работал чистым node без dotenv ──────────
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
const COPY_AUDIO = process.argv.includes('--copy-audio')
const VERBOSE = process.argv.includes('--verbose')

const { PrismaClient } = await import('@prisma/client')
const prisma = new PrismaClient()

// ── Нормализация: как в приложении (POST /api/vocabulary) ──────────────────────
function cleanWord(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}
function cleanField(raw, max) {
  return String(raw ?? '')
    .trim()
    .slice(0, max)
}

// Slug слова для пути объекта: «¿Qué tal?» → «que-tal» (как vocabularySlug в src/lib/server/storage.ts)
function vocabularySlug(word) {
  const slug = word
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'slovo'
}

// ── Копия аудио в Supabase Storage (audio/vocabulary/<слово>.<ext>) ────────────
const SUPABASE_BASE = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const BUCKET = 'lesson-media'

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac)(\?.*)?$/i
const CONTENT_TYPE = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac' }

/**
 * Пробует скачать файл по старой ссылке и залить в audio/vocabulary/<slug>.<ext>.
 * Возвращает новый публичный URL или null (остаётся старая ссылка).
 */
async function copyAudioToVocabulary(word, oldUrl) {
  if (!SUPABASE_BASE || !SUPABASE_KEY) return null
  if (!/^https?:\/\//i.test(oldUrl)) return null // относительные ссылки (/api/media/…) не копируем
  if (oldUrl.includes('/audio/vocabulary/')) return null // уже в нужной папке
  try {
    const res = await fetch(oldUrl, { cache: 'no-store' })
    if (!res.ok) return null
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length < 512) return null // пустышка — не трогаем

    const m = oldUrl.match(AUDIO_EXT_RE)
    const ext = m ? `.${m[1].toLowerCase()}` : '.mp3'
    const objectPath = `audio/vocabulary/${vocabularySlug(word)}${ext}`

    const up = await fetch(`${SUPABASE_BASE}/storage/v1/object/${BUCKET}/${objectPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': CONTENT_TYPE[ext] || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: new Uint8Array(buffer),
    })
    if (!up.ok) return null

    const publicUrl = `${SUPABASE_BASE}/storage/v1/object/public/${BUCKET}/${objectPath}`
    const check = await fetch(publicUrl, { method: 'GET', cache: 'no-store' })
    if (!check.ok) return null
    return publicUrl
  } catch {
    return null
  }
}

// ── Сбор слов из всех источников ───────────────────────────────────────────────
// key: lower(word) → { word, translation, transcription, audioUrl, imageUrl, sources:Set }
const words = new Map()
const stats = { unitsContent: 0, lessonStepBlocks: 0, lessonStepVocabTest: 0, wordTable: 0 }

// ── Язык курса: во время обхода конкретного юнита/шага/слова держим его язык ──
// (speechLang «es-ES» → «es»); голоса слов копятся в langVotes — слово из
// нескольких курсов получает язык по большинству упоминаний.
let currentLang = ''
const langVotes = new Map() // lower(word) → Map(lang → упоминаний)
function voteLang(rawWord, lang) {
  const key = cleanWord(rawWord).toLowerCase()
  if (!key || !lang) return
  if (!langVotes.has(key)) langVotes.set(key, new Map())
  const m = langVotes.get(key)
  m.set(lang, (m.get(lang) ?? 0) + 1)
}
function winnerLang(key) {
  const m = langVotes.get(key)
  if (!m || m.size === 0) return ''
  let best = ''
  let bestN = 0
  for (const [lang, n] of [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (n > bestN) {
      best = lang
      bestN = n
    }
  }
  return best
}
function langFromSpeechLang(speechLang) {
  const base = String(speechLang ?? '').trim().toLowerCase().split(/[-_]/)[0]
  return /^[a-z]{2,3}$/.test(base) ? base : ''
}

function addWord(rawWord, fields, source) {
  const word = cleanWord(rawWord)
  if (!word) return
  const key = word.toLowerCase()
  const incoming = {
    translation: cleanField(fields.translation, 500),
    transcription: cleanField(fields.transcription, 100),
    audioUrl: cleanField(fields.audioUrl, 2000),
    imageUrl: cleanField(fields.imageUrl, 2000),
  }
  const cur = words.get(key)
  if (!cur) {
    words.set(key, { word, ...incoming, sources: new Set([source]) })
  } else {
    cur.sources.add(source)
    // Дозаполняем пустые поля из другого источника (первый непустой выигрывает)
    for (const f of Object.keys(incoming)) {
      if (!cur[f] && incoming[f]) cur[f] = incoming[f]
    }
  }
  voteLang(word, currentLang)
}

/** Является ли элемент словом-карточкой (у него есть непустое поле word/term) */
function wordLike(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const w = cleanWord(item.word ?? item.term)
  return w ? item : null
}

/** Вытаскивает слова vocabulary-блока (vocabulary / vocabulary_cards / любые *vocab*) */
function harvestVocabularyBlock(block) {
  if (!block || typeof block !== 'object') return 0
  const type = String(block.type ?? '')
  if (!/vocab/i.test(type)) return 0
  if (!Array.isArray(block.words)) return 0
  let n = 0
  for (const item of block.words) {
    const w = wordLike(item)
    if (!w) continue
    addWord(w.word ?? w.term, {
      translation: w.translation ?? (Array.isArray(w.translations) ? w.translations.join(', ') : ''),
      transcription: w.transcription,
      audioUrl: w.audioUrl,
      imageUrl: w.imageUrl,
    }, 'unit:content')
    n++
  }
  return n
}

/** Вытаскивает слова из body шага урока (BLOCKS → wordCard, VOCAB_TEST → words) */
function harvestLessonStepBody(kind, body) {
  if (!body || typeof body !== 'object') return
  const source = `step:${kind}`
  // 1) Блочный шаг: массив blocks с карточками слов
  if (Array.isArray(body.blocks)) {
    let n = 0
    for (const block of body.blocks) {
      const type = String(block?.type ?? '')
      if (!/word[_ ]?card|vocab/i.test(type)) continue
      const w = wordLike(block)
      if (!w) continue
      addWord(w.word ?? w.term, {
        translation: w.translation ?? '',
        transcription: w.transcription ?? '',
        audioUrl: w.audioUrl ?? '',
        imageUrl: w.imageUrl ?? '',
      }, source)
      n++
    }
    if (n) stats.lessonStepBlocks += n
  }
  // 2) Шаг теста слов: words[] с term/translations
  if (Array.isArray(body.words)) {
    let n = 0
    for (const item of body.words) {
      const w = wordLike(item)
      if (!w) continue
      addWord(w.term ?? w.word, {
        translation: Array.isArray(w.translations) ? w.translations.join(', ') : String(w.translation ?? ''),
        transcription: String(w.transcription ?? ''),
        audioUrl: String(w.audioUrl ?? ''),
        imageUrl: String(w.imageUrl ?? ''),
      }, source)
      n++
    }
    if (n) stats.lessonStepVocabTest += n
  }
}

/** Рекурсивный обход JSONB в поисках шагов/блоков со словами (с ограничением глубины) */
function walk(value, kindHint, depth = 0) {
  if (depth > 6 || value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const v of value) walk(v, kindHint, depth + 1)
    return
  }
  // Блочный контент юнита: { steps: [ { blocks: [...] } ] } или шаг с blocks
  if (Array.isArray(value.blocks)) {
    let n = 0
    for (const b of value.blocks) n += harvestVocabularyBlock(b)
    if (n) stats.unitsContent += n
  }
  // Шаг урока: { kind, body }
  if (typeof value.kind === 'string' && value.body && typeof value.body === 'object') {
    harvestLessonStepBody(value.kind, value.body)
    walk(value.body, value.kind, depth + 1)
    return
  }
  // Прочие структуры со словами (body шага напрямую и т.п.)
  if (Array.isArray(value.words)) harvestLessonStepBody(kindHint, value)
  for (const v of Object.values(value)) walk(v, kindHint, depth + 1)
}

async function main() {
  console.log('── Миграция легаси-слов в Глобальный словарь ─────────────────────')
  console.log(`Режим: ${APPLY ? 'ЗАПИСЬ В БАЗУ (--apply)' : 'сухой прогон (добавьте --apply для записи)'}`)
  console.log(`Копия аудио в Storage: ${COPY_AUDIO ? 'да (--copy-audio)' : 'нет — сохраняются старые ссылки'}`)
  console.log('')

  // ── 1. Уже есть в словаре (сопоставление без учёта регистра — как в приложении)
  const existingRows = await prisma.vocabulary.findMany({
    select: { id: true, word: true, translation: true, transcription: true, audioUrl: true, imageUrl: true, language: true },
  })
  const existing = new Map(existingRows.map((r) => [r.word.toLowerCase(), r]))
  console.log(`В глобальном словаре сейчас: ${existingRows.length} слов`)

  // ── 2. Курсы → язык слов (для поля language)
  const courses = await prisma.course.findMany({ select: { id: true, name: true, speechLang: true } })
  const langByCourse = new Map(courses.map((c) => [c.id, langFromSpeechLang(c.speechLang)]))
  for (const c of courses) console.log(`Курс «${c.name}» → язык слов: ${langByCourse.get(c.id) || 'НЕ ОПРЕДЕЛЁН'}`)

  // ── 3. Юниты: блочный контент (Unit.content)
  const units = await prisma.unit.findMany({ select: { id: true, courseId: true, title: true, content: true } })
  const courseByUnit = new Map(units.map((u) => [u.id, u.courseId]))
  for (const u of units) {
    if (u.content && typeof u.content === 'object') {
      currentLang = langByCourse.get(u.courseId) ?? ''
      walk(u.content, 'unit:content')
    }
  }
  console.log(`Юнитов просмотрено: ${units.length} (слов в vocabulary-блоках: ${stats.unitsContent})`)

  // ── 4. Шаги уроков (LessonStep.body) — язык через unitId → courseId
  const steps = await prisma.lessonStep.findMany({ select: { id: true, unitId: true, kind: true, body: true } })
  for (const s of steps) {
    currentLang = langByCourse.get(courseByUnit.get(s.unitId)) ?? ''
    harvestLessonStepBody(s.kind, s.body)
    walk(s.body, s.kind)
  }
  console.log(`Шагов просмотрено: ${steps.length} (карточек wordCard: ${stats.lessonStepBlocks}, слов VOCAB_TEST: ${stats.lessonStepVocabTest})`)

  // ── 5. Таблица Word — слова юнитов из теста слов
  const wordRows = await prisma.word.findMany({
    select: { term: true, unitId: true, translation: true, transcription: true, audioUrl: true, kind: true },
  })
  for (const w of wordRows) {
    currentLang = langByCourse.get(courseByUnit.get(w.unitId)) ?? ''
    addWord(w.term, {
      translation: w.translation,
      transcription: w.transcription,
      audioUrl: w.audioUrl,
      imageUrl: '',
    }, `word:${w.kind}`)
  }
  console.log(`Строк в таблице Word: ${wordRows.length}`)
  console.log('')

  console.log(`Уникальных слов собрано: ${words.size}`)
  if (VERBOSE) {
    for (const w of words.values()) {
      console.log(`  · ${w.word} — ${w.translation || '—'} | аудио: ${w.audioUrl ? 'есть' : 'нет'} | из: ${[...w.sources].join(', ')}`)
    }
    console.log('')
  }

  // ── 5. Копия аудио (--copy-audio): старая ссылка → audio/vocabulary/<слово>.<ext>
  let audioCopied = 0
  let audioKeptOld = 0
  if (COPY_AUDIO) {
    if (!SUPABASE_BASE || !SUPABASE_KEY) {
      console.log('⚠ --copy-audio: нет SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY в окружении — аудио остаётся по старым ссылкам')
    } else {
      console.log('Копирую аудио в audio/vocabulary/ …')
      for (const w of words.values()) {
        if (!w.audioUrl) continue
        const newUrl = await copyAudioToVocabulary(w.word, w.audioUrl)
        if (newUrl) {
          w.audioUrl = newUrl
          audioCopied++
        } else {
          audioKeptOld++
        }
      }
      console.log(`  скопировано: ${audioCopied}, оставлено по старой ссылке: ${audioKeptOld}`)
    }
    console.log('')
  }

  // ── 6. План записи: новые создаём, у существующих дозаполняем только ПУСТЫЕ поля
  const toCreate = []
  const toUpdate = [] // { id, word, data }
  for (const w of words.values()) {
    const lang = winnerLang(w.word.toLowerCase())
    const row = existing.get(w.word.toLowerCase())
    if (!row) {
      toCreate.push({
        word: w.word,
        translation: w.translation,
        transcription: w.transcription,
        audioUrl: w.audioUrl,
        imageUrl: w.imageUrl,
        language: lang,
      })
    } else {
      const data = {}
      if (!row.translation && w.translation) data.translation = w.translation
      if (!row.transcription && w.transcription) data.transcription = w.transcription
      if (!row.audioUrl && w.audioUrl) data.audioUrl = w.audioUrl
      if (!row.imageUrl && w.imageUrl) data.imageUrl = w.imageUrl
      if (!row.language && lang) data.language = lang
      if (Object.keys(data).length) toUpdate.push({ id: row.id, word: row.word, data })
    }
  }

  console.log(`Новых слов будет создано: ${toCreate.length}`)
  const newByLang = {}
  for (const w of toCreate) newByLang[w.language || "''"] = (newByLang[w.language || "''"] ?? 0) + 1
  console.log(`  по языкам: ${JSON.stringify(newByLang)}`)
  console.log(`Существующих записей будет дополнено (пустые поля): ${toUpdate.length}`)
  if (toCreate.length) {
    console.log('Примеры новых слов:')
    for (const w of toCreate.slice(0, 15)) {
      console.log(`  + ${w.word} — ${w.translation || '—'}${w.audioUrl ? ' [mp3]' : ''}${w.imageUrl ? ' [img]' : ''}`)
    }
    if (toCreate.length > 15) console.log(`  … и ещё ${toCreate.length - 15}`)
  }
  console.log('')

  if (!APPLY) {
    console.log('Сухой прогон завершён — база НЕ изменена. Для записи запустите с --apply.')
    return
  }

  let created = 0
  let updated = 0
  let failed = 0

  // createMany батчем (PostgreSQL, skipDuplicates отрабатывает race-дубликаты);
  // при сбое уникальности — построчное создание с пропуском ошибок
  if (toCreate.length) {
    try {
      const res = await prisma.vocabulary.createMany({ data: toCreate, skipDuplicates: true })
      created = res.count
    } catch (e) {
      console.log(`createMany не прошёл (${String(e).slice(0, 120)}) — создаю построчно…`)
      for (const data of toCreate) {
        try {
          await prisma.vocabulary.create({ data })
          created++
        } catch {
          failed++
        }
      }
    }
  }

  for (const u of toUpdate) {
    try {
      await prisma.vocabulary.update({ where: { id: u.id }, data: u.data })
      updated++
    } catch (e) {
      failed++
      console.log(`  ! не удалось дополнить «${u.word}»: ${String(e).slice(0, 100)}`)
    }
  }

  const total = await prisma.vocabulary.count()
  console.log('───────────────────────────────────────────────────────────────────')
  console.log(`Готово. Создано: ${created}, дополнено: ${updated}, ошибок: ${failed}.`)
  console.log(`Теперь в Глобальном словаре: ${total} слов — управляйте ими на странице «Словарь курса».`)
}

main()
  .catch((e) => {
    console.error('Миграция упала:', e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
