import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'
import { ensurePlayer, toPublicPlayerDto, type PlayerStatsDto } from './players'
import {
  FROG_DAILY_BASE,
  FROG_XP_PER_WORD,
  frogLocalDayKey,
  frogNormForDay,
  type FrogFedWord,
  type FrogStateDto,
} from '@/lib/frog'

// ─── Серверная логика «Побега от Оли» ────────────────────────────────────────
// Дневной цикл разрешается на сервере при каждом чтении состояния: если
// локальный день игрока сменился, вчерашний день закрывается (побег или смерть).
// Часовой пояс хранится на сервере — клиент его сдаёт при каждом запросе.

interface FrogRow {
  playerId: string
  frogName: string
  alive: boolean
  dayNumber: number
  dailyNorm: number
  fedToday: number
  totalWords: number
  escapes: number
  deaths: number
  bestTotalWords: number
  lastDayKey: string
  tzOffsetMinutes: number
  fedWords: Prisma.JsonValue
  godUnlocked: boolean
  createdAt: Date
  updatedAt: Date
}

export interface FrogRollover {
  kind: 'none' | 'escaped' | 'died'
  fromNorm: number
  toNorm: number
}

function fedWordsOf(row: FrogRow): FrogFedWord[] {
  if (!Array.isArray(row.fedWords)) return []
  // JsonValue → FrogFedWord: строки вида { ru, en, day } кладём только мы
  return (row.fedWords as unknown[])
    .filter((w): w is FrogFedWord => {
      const item = w as FrogFedWord | null
      return Boolean(item) && typeof item?.ru === 'string' && typeof item?.en === 'string'
    })
    .map((w) => ({ ru: String(w.ru), en: String(w.en), day: Number(w.day) || row.dayNumber }))
}

export function frogStateDto(row: FrogRow, now = Date.now()): FrogStateDto {
  return {
    exists: true,
    frogName: row.frogName,
    alive: row.alive,
    dayNumber: row.dayNumber,
    dailyNorm: row.dailyNorm,
    fedToday: row.fedToday,
    rationDone: !row.godUnlocked && row.alive && row.fedToday >= row.dailyNorm,
    godUnlocked: Boolean(row.godUnlocked),
    totalWords: row.totalWords,
    escapes: row.escapes,
    deaths: row.deaths,
    bestTotalWords: row.bestTotalWords,
    fedWords: fedWordsOf(row),
    lastDayKey: row.lastDayKey,
    serverNowMs: now,
  }
}

const EMPTY_STATE: FrogStateDto = {
  exists: false,
  frogName: '',
  alive: false,
  dayNumber: 1,
  dailyNorm: FROG_DAILY_BASE,
  fedToday: 0,
  rationDone: false,
  godUnlocked: false,
  totalWords: 0,
  escapes: 0,
  deaths: 0,
  bestTotalWords: 0,
  fedWords: [],
  lastDayKey: '',
  serverNowMs: Date.now(),
}

export function emptyFrogState(): FrogStateDto {
  return { ...EMPTY_STATE, serverNowMs: Date.now() }
}

/**
 * Закрыть вчерашний день при смене локального дня игрока.
 * Норма выполнена → лягушка сбежала, открывается новый день (+1 к норме).
 * Норма не выполнена → Оля пришла, лягушка погибла от кринжа (весь забег сброс).
 * Пропуск нескольких дней: сначала побег (если норма была выполнена), затем смерть
 * за пропущенный день — вернуться к живой лягушке после полного дня без еды нельзя.
 */
async function resolveDay(row: FrogRow, now: number): Promise<{ row: FrogRow; rollover: FrogRollover }> {
  const today = frogLocalDayKey(now, row.tzOffsetMinutes)
  if (!row.lastDayKey || row.lastDayKey === today || !row.alive) {
    if (row.alive && row.lastDayKey === '') {
      const fresh = { ...row, lastDayKey: today }
      const updated = await db.frogEscape.update({
        where: { playerId: row.playerId },
        data: { lastDayKey: today },
      })
      return { row: { ...fresh, updatedAt: updated.updatedAt }, rollover: { kind: 'none', fromNorm: row.dailyNorm, toNorm: row.dailyNorm } }
    }
    return { row, rollover: { kind: 'none', fromNorm: row.dailyNorm, toNorm: row.dailyNorm } }
  }

  if (row.fedToday >= row.dailyNorm) {
    // Побег засчитан в момент выполнения нормы; полночь просто открывает новый день.
    const gapDays = dayGap(row.lastDayKey, today)
    if (gapDays <= 1) {
      const nextNorm = frogNormForDay(row.dayNumber + 1)
      const updated = await db.frogEscape.update({
        where: { playerId: row.playerId },
        data: {
          dayNumber: { increment: 1 },
          dailyNorm: nextNorm,
          fedToday: 0,
          escapes: { increment: 1 }, // успешный побег: счётчик растёт каждый выполненный день
          lastDayKey: today,
        },
      })
      return {
        row: updated,
        rollover: { kind: 'escaped', fromNorm: row.dailyNorm, toNorm: nextNorm },
      }
    }
    // Побег случился, но затем был пропущен целый день → лягушка не ела и погибла
    const updated = await db.frogEscape.update({
      where: { playerId: row.playerId },
      data: {
        alive: false,
        escapes: { increment: 1 },
        deaths: { increment: 1 },
        bestTotalWords: Math.max(row.bestTotalWords, row.totalWords),
        lastDayKey: today,
      },
    })
    return {
      row: updated,
      rollover: { kind: 'died', fromNorm: row.dailyNorm, toNorm: row.dailyNorm },
    }
  }

  // Норма не выполнена — смерть забега
  const updated = await db.frogEscape.update({
    where: { playerId: row.playerId },
    data: {
      alive: false,
      deaths: { increment: 1 },
      bestTotalWords: Math.max(row.bestTotalWords, row.totalWords),
      lastDayKey: today,
    },
  })
  return { row: updated, rollover: { kind: 'died', fromNorm: row.dailyNorm, toNorm: row.dailyNorm } }
}

// Сколько целых дней между ключами YYYY-MM-DD (положительное — второй позже)
function dayGap(a: string, b: string): number {
  const da = Date.parse(`${a}T00:00:00Z`)
  const dbt = Date.parse(`${b}T00:00:00Z`)
  if (!Number.isFinite(da) || !Number.isFinite(dbt)) return 0
  return Math.round((dbt - da) / 86_400_000)
}

// ─── Получение состояния (с закрытием вчерашнего дня) ───────────────────────

export async function getFrogState(params: {
  playerId: string
  name?: string
  avatar?: string
  tzOffset: number
  backup?: FrogBackupInput | null
}): Promise<{ state: FrogStateDto; rollover: FrogRollover; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const tz = clampTz(params.tzOffset)
  let row = await db.frogEscape.findUnique({ where: { playerId: params.playerId } })
  if (!row && params.backup && params.backup.playerId === params.playerId) {
    // База пересоздавалась (деплой с перезаливкой), а у клиента есть бэкап —
    // восстанавливаем лягушку: имя, словарь забега, дни и рекорды целиком.
    row = await upsertFrogFromBackup(params.playerId, params.backup, tz)
  }
  if (!row) {
    return { state: emptyFrogState(), rollover: { kind: 'none', fromNorm: 0, toNorm: 0 }, stats: toPublicPlayerDto(stats) }
  }
  // Сменился часовой пояс — запоминаем (дни дальше считаем по новому поясу)
  const current: FrogRow =
    row.tzOffsetMinutes !== tz
      ? { ...row, tzOffsetMinutes: tz }
      : row
  if (row.tzOffsetMinutes !== tz) {
    await db.frogEscape.update({ where: { playerId: row.playerId }, data: { tzOffsetMinutes: tz } })
  }
  const { row: resolved, rollover } = await resolveDay(current, Date.now())
  return { state: frogStateDto(resolved), rollover, stats: toPublicPlayerDto(stats) }
}

function clampTz(v: number): number {
  const n = Math.floor(Number(v) || 0)
  return Number.isFinite(n) ? Math.max(-720, Math.min(840, n)) : 0
}

// ─── Создание забега (выбор имени лягушки) и рестарт после смерти ───────────

export async function createFrogRun(params: {
  playerId: string
  name?: string
  avatar?: string
  frogName: string
  tzOffset: number
  force?: boolean // завести новую лягушку, даже если текущая жива (забег завершится как смерть)
}): Promise<{ state: FrogStateDto; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const tz = clampTz(params.tzOffset)
  const cleanName = cleanFrogName(params.frogName)
  const today = frogLocalDayKey(Date.now(), tz)
  let existing = await db.frogEscape.findUnique({ where: { playerId: params.playerId } })
  if (existing) {
    // Сначала закрываем «висящий» вчерашний день (побег/смерть на сервере):
    // судьба забега решается здесь, а не в момент нажатия кнопки.
    existing = (await resolveDay(existing, Date.now())).row
  }

  if (existing && existing.alive && existing.lastDayKey && !params.force) {
    // Живая лягушка есть — новый забег не заводим, возвращаем её
    return { state: frogStateDto(existing), stats: toPublicPlayerDto(stats) }
  }

  if (!existing) {
    const created = await db.frogEscape.create({
      data: {
        playerId: params.playerId,
        frogName: cleanName,
        alive: true,
        dayNumber: 1,
        dailyNorm: frogNormForDay(1),
        fedToday: 0,
        totalWords: 0,
        escapes: 0,
        lastDayKey: today,
        tzOffsetMinutes: tz,
        fedWords: [],
      },
    })
    return { state: frogStateDto(created), stats: toPublicPlayerDto(stats) }
  }

  // Рестарт забега. Два пути:
  // 1) лягушка погибла — обычный рестарт после смерти;
  // 2) force: игрок бросает ЖИВУЮ лягушку ради новой — брошенный забег
  //    завершаем как смерть (Оля настигла оставленную лягушку), иначе кнопкой
  //    «новая лягушка» можно было бы обнулять любой неудачный день без потерь.
  // Слова, день и имя сбрасываются; рекорды остаются честными.
  const wasAlive = Boolean(existing.alive)
  const restarted = await db.frogEscape.update({
    where: { playerId: params.playerId },
    data: {
      frogName: cleanName,
      alive: true,
      dayNumber: 1,
      dailyNorm: frogNormForDay(1),
      fedToday: 0,
      totalWords: 0,
      escapes: 0,
      ...(wasAlive
        ? {
            deaths: { increment: 1 },
            bestTotalWords: Math.max(existing.bestTotalWords, existing.totalWords),
          }
        : {}),
      fedWords: [],
      lastDayKey: today,
      tzOffsetMinutes: tz,
    },
  })
  return { state: frogStateDto(restarted), stats: toPublicPlayerDto(stats) }
}

function cleanFrogName(raw: string): string {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  return (s || 'Лягушка').slice(0, 60)
}

// ─── Восстановление лягушки из клиентского бэкапа ────────────────────────────
// Вызывается, когда у игрока в БД ещё нет лягушки (файл базы пересоздан деплоем),
// а клиент прислал сохранённый снапшот. Все поля чистятся и зажимаются в разумные
// пределы: бэкап приходит из localStorage, доверять ему полностью нельзя.
export interface FrogBackupInput {
  playerId: string
  state?: {
    frogName?: unknown
    alive?: unknown
    dayNumber?: unknown
    dailyNorm?: unknown
    fedToday?: unknown
    totalWords?: unknown
    escapes?: unknown
    deaths?: unknown
    bestTotalWords?: unknown
    lastDayKey?: unknown
    tzOffsetMinutes?: unknown
    fedWords?: unknown
  }
}

function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.floor(Number(v) || 0)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min
}

async function upsertFrogFromBackup(playerId: string, backup: FrogBackupInput, tz: number) {
  const s = backup.state ?? {}
  const alive = Boolean(s.alive)
  const dayNumber = Math.max(1, clampInt(s.dayNumber, 1, 100_000))
  const dailyNorm = Math.max(1, clampInt(s.dailyNorm, 1, 1000))
  const fedWordsRaw = Array.isArray(s.fedWords) ? s.fedWords : []
  const fedWords: FrogFedWord[] = []
  for (const w of fedWordsRaw.slice(-3000)) {
    const item = (w ?? {}) as Record<string, unknown>
    const ru = String(item.ru ?? '').toLowerCase().slice(0, 40).trim()
    const en = String(item.en ?? '').toLowerCase().slice(0, 40).trim()
    if (!ru || !en) continue
    fedWords.push({ ru, en, day: Math.max(1, clampInt(item.day, 1, 100_000)) })
  }
  const totalWords = Math.max(fedWords.length, clampInt(s.totalWords, 0, 1_000_000))
  const fedToday = Math.min(dailyNorm, Math.max(0, clampInt(s.fedToday, 0, 1_000_000)))
  const bestTotalWords = Math.max(totalWords, clampInt(s.bestTotalWords, 0, 1_000_000))
  const lastDayRaw = String(s.lastDayKey ?? '')
  const lastDayKey = /^\d{4}-\d{2}-\d{2}$/.test(lastDayRaw) ? lastDayRaw : frogLocalDayKey(Date.now(), tz)
  try {
    return await db.frogEscape.upsert({
      where: { playerId },
      update: {}, // строка есть — ничего не перетираем (серверное состояние главнее)
      create: {
        playerId,
        frogName: cleanFrogName(String(s.frogName ?? '')),
        alive,
        dayNumber,
        dailyNorm,
        fedToday,
        totalWords,
        escapes: clampInt(s.escapes, 0, 1_000_000),
        deaths: clampInt(s.deaths, 0, 1_000_000),
        bestTotalWords,
        lastDayKey,
        tzOffsetMinutes: tz,
        // FrogFedWord[] → InputJsonValue: интерфейс без индексной подписи,
        // приводим явно (данные валидируются выше при сборке массива)
        fedWords: fedWords as unknown as Prisma.InputJsonValue,
      },
    })
  } catch {
    return null
  }
}

// ─── Нормализация ввода ──────────────────────────────────────────────────────

// Пробелы СОХРАНЯЕМ: словосочетания («морской котик», «interim committee») —
// легитимные словарные пары. Раньше пробелы вычищались, из-за чего «морской
// котик» превращался в несуществующее «морскойкотик»: валидатор честно отвечал
// «такого слова нет», а в словарном запасе пара писалась без пробела.

const CYRILLIC_RE = /^[а-яё]+(?:[ -][а-яё]+){0,2}$/
const LATIN_RE = /^[a-z]+(?:[' -][a-z']+){0,2}$/

// Ключ для сравнения повторов: без пробелов и дефисов — «морской котик» и
// «морскойкотик» (старые записи до правки) считаются одним и тем же словом
function squashKey(s: string): string {
  return s.replace(/[\s-]+/g, '')
}

export interface NormalizedInput {
  ok: boolean
  reason: 'empty' | 'alphabet' | 'junk' | 'length'
  ru: string
  en: string
}

export function normalizePair(rawRu: string, rawEn: string): NormalizedInput {
  const ru = String(rawRu ?? '')
    .toLowerCase()
    .replace(/[«»"'.,!?;:()]+/g, '')
    .replaceAll('ё', 'е')
    .replace(/\s+/g, ' ')
    .trim()
  const en = String(rawEn ?? '')
    .toLowerCase()
    .replace(/[«»".,!?;:()]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!ru || !en) return { ok: false, reason: 'empty', ru, en }
  if (ru.length > 40 || en.length > 40) return { ok: false, reason: 'length', ru, en }
  if (!CYRILLIC_RE.test(ru)) return { ok: false, reason: 'alphabet', ru, en }
  if (!LATIN_RE.test(en)) return { ok: false, reason: 'alphabet', ru, en }
  // Явный мусор: один символ повторён («ааааа», «zzzz»)
  if (/^(.)\1+$/.test(ru) || /^(.)\1+$/.test(en)) return { ok: false, reason: 'junk', ru, en }
  return { ok: true, reason: 'empty', ru, en }
}

// ─── Проверка пары слов через LLM (с кэшем в БД) ─────────────────────────────

export type PairVerdict =
  | { verdict: 'valid' }
  | { verdict: 'not_word'; message: string }
  | { verdict: 'bad_pair'; message: string }
  | { verdict: 'down'; message: string }

interface LlmPairAnswer {
  ruExists: boolean
  enExists: boolean
  isPair: boolean
}

// Сколько часов действует негативный вердикт кэша. LLM ошибается редко, но
// метко: однажды признанная «несуществующей» пара (например, редкое, но
// реальное словосочетание) блокировалась навсегда. Даём слову шанс быть
// перепроверенным через сутки.
const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000

const LLM_TIMEOUT_MS = 15_000
const LLM_RETRY_TIMEOUT_MS = 10_000

// SDK инициализируем один раз на процесс: ZAI.create() при каждом кормлении
// добавлял лишние секунды и точки отказа («проверка недоступна» на простых
// словах вроде «иметь — have»).
let zaiPromise: Promise<{ chat: { completions: { create: (args: unknown) => Promise<unknown> } } }> | null = null
async function getZai() {
  if (!zaiPromise) {
    zaiPromise = (async () => {
      const { default: ZAI } = await import('z-ai-web-dev-sdk')
      return (await ZAI.create()) as { chat: { completions: { create: (args: unknown) => Promise<unknown> } } }
    })().catch((e) => {
      zaiPromise = null // упало — дадим следующему вызову создать заново
      throw e
    })
  }
  return zaiPromise
}

// Сбросить закэшированный инстанс: ретрай после ошибки сети/401 должен
// инициализировать SDK с нуля — «отравленный» инстанс сам не полечится
function resetZai() {
  zaiPromise = null
}

function buildLlmPrompt(ru: string, en: string, strictJson: boolean): string {
  return [
    'You are a strict bilingual dictionary validator for an English-learning game.',
    'A player claims this vocabulary pair: RUSSIAN word/phrase -> ENGLISH word/phrase.',
    `RUSSIAN: "${ru}"`,
    `ENGLISH: "${en}"`,
    'The input is usually a single word, but it can also be a legitimate multi-word expression (e.g. collocations, set phrases like "морской котик" -> "seal", "временный комитет" -> "interim committee", "morning star"). Judge the expression as a whole, not word by word.',
    'Any standard dictionary form counts: nouns (including plurals and inflected forms), verbs (including "have", "has", "went"), adjectives, short idioms.',
    'Decide:',
    '1. ruExists: is this a real Russian word or set phrase (any dictionary form)? Slang and common-noun phrases are allowed. Made-up strings are not.',
    '2. enExists: is this a real English word or set phrase (any dictionary form)?',
    '3. isPair: is the English entry a correct translation of the Russian entry in at least one common meaning? Synonyms and close equivalents are OK; unrelated words are not.',
    'Never reveal or suggest the correct translation — the player must recall it themselves.',
    strictJson
      ? 'Reply with ONLY a JSON object and nothing else: {"ruExists":boolean,"enExists":boolean,"isPair":boolean}'
      : 'Answer with a tiny JSON object: {"ruExists":boolean,"enExists":boolean,"isPair":boolean} — no prose, no markdown fences.',
  ].join('\n')
}

function parseLlmJson(text: string): LlmPairAnswer | null {
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return null
  try {
    const raw = JSON.parse(match[0]) as Record<string, unknown>
    const bool = (v: unknown) => v === true || v === 'true' || v === 1
    return {
      ruExists: bool(raw.ruExists),
      enExists: bool(raw.enExists),
      isPair: bool(raw.isPair),
    }
  } catch {
    return null
  }
}

// Один запрос к LLM с таймаутом. Возвращает null при сбое сети/таймауте/мусорном ответе.
async function askLlmOnce(prompt: string, timeoutMs: number): Promise<LlmPairAnswer | null> {
  const zai = await getZai()
  const completion = (await Promise.race([
    zai.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      thinking: { type: 'disabled' },
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ])) as { choices?: { message?: { content?: string } }[] } | null
  if (!completion) return null
  const text = completion.choices?.[0]?.message?.content ?? ''
  return parseLlmJson(text)
}

// Две попытки: первая со строгой инструкцией, вторая — на случай сбоя сети или
// нечестного JSON. Так простые пары («иметь — have») больше не отваливаются с
// «проверка недоступна» из-за разового сбоя.
async function askLlm(ru: string, en: string): Promise<LlmPairAnswer | null> {
  try {
    const first = await askLlmOnce(buildLlmPrompt(ru, en, true), LLM_TIMEOUT_MS)
    if (first) return first
  } catch {
    // сеть/SDK упали — сбрасываем инстанс и пробуем ещё раз с чистого листа
    resetZai()
  }
  try {
    return await askLlmOnce(buildLlmPrompt(ru, en, false), LLM_RETRY_TIMEOUT_MS)
  } catch {
    resetZai()
    return null
  }
}

// Проверка пары: кэш → LLM → кэширование результата
export async function validatePair(ru: string, en: string): Promise<PairVerdict> {
  const cached = await db.frogWordPair.findUnique({
    where: { ru_en: { ru, en } },
  }).catch(() => null)
  if (cached) {
    if (cached.valid) return { verdict: 'valid' }
    // Негативный вердикт не вечный: через сутки перепроверяем у LLM.
    const age = Date.now() - cached.createdAt.getTime()
    if (age > NEGATIVE_CACHE_TTL_MS) {
      await db.frogWordPair.delete({ where: { id: cached.id } }).catch(() => undefined)
    } else if (cached.note.includes('перевод')) {
      // Подсказывать перевод нельзя — игрок должен вспомнить его сам
      return { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
    } else {
      return { verdict: 'not_word', message: 'Такого слова не существует!' }
    }
  }

  let answer: LlmPairAnswer | null = null
  try {
    answer = await askLlm(ru, en)
  } catch {
    answer = null
  }
  if (!answer) {
    return {
      verdict: 'down',
      message: 'Проверка слов недоступна. Лягушка подождёт — попробуй скормить слово чуть позже.',
    }
  }

  if (answer.ruExists && answer.enExists && answer.isPair) {
    await db.frogWordPair
      .create({ data: { ru, en, valid: true, note: '' } })
      .catch(() => undefined)
    return { verdict: 'valid' }
  }

  const verdict: PairVerdict =
    !answer.ruExists || !answer.enExists
      ? { verdict: 'not_word', message: 'Такого слова не существует!' }
      : { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
  const note = verdict.verdict === 'bad_pair' ? 'перевод не подходит' : 'слово не найдено'
  await db.frogWordPair
    .create({ data: { ru, en, valid: false, note } })
    .catch(() => undefined)
  return verdict
}

// ─── Кормление: нормализация → повтор → валидация → запись + XP ──────────────

export async function feedFrog(params: {
  playerId: string
  name?: string
  avatar?: string
  ru: string
  en: string
  tzOffset: number
}): Promise<{
  status: import('@/lib/frog').FrogFeedStatus
  message: string
  state: FrogStateDto | null
  stats: PlayerStatsDto | null
}> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const dtoStats = toPublicPlayerDto(stats)
  const row = await db.frogEscape.findUnique({ where: { playerId: params.playerId } })
  if (!row) {
    return { status: 'NOT_FOUND', message: 'Сначала заведи лягушку!', state: null, stats: dtoStats }
  }
  const { row: current } = await resolveDay(row, Date.now())
  if (!current.alive) {
    return {
      status: 'DEAD',
      message: 'Лягушка погибла от кринжа! Начни новый забег.',
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }
  if (current.fedToday >= current.dailyNorm && !current.godUnlocked) {
    return {
      status: 'RATION_DONE',
      message: 'Дневной рацион выполнен! Лягушка ждёт прихода Оли.',
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }

  const norm = normalizePair(params.ru, params.en)
  if (!norm.ok) {
    const messages: Record<string, string> = {
      empty: 'Напиши оба слова: русское и английское.',
      alphabet: 'Русское слово — кириллицей, английское — латиницей.',
      junk: 'Это не похоже на слово. Попробуй другое.',
      length: 'Слишком длинная запись. Нужно одно слово.',
    }
    return {
      status: 'JUNK',
      message: messages[norm.reason] ?? 'Проверь написание слов.',
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }

  // Запрет повторов: слово (рус или англ) уже встречалось в этом забеге.
  // Сравнение без пробелов/дефисов — см. squashKey (старые записи без пробелов
  // тоже считаются повтором).
  const eaten = fedWordsOf(current)
  const ruKey = norm.ru
  const enKey = norm.en
  if (eaten.some((w) => squashKey(w.ru) === squashKey(ruKey) || squashKey(w.en) === squashKey(enKey))) {
    return {
      status: 'REPEAT',
      message: 'Лягушка сыта по горло этим словом! Предложи другое.',
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }

  const verdict = await validatePair(ruKey, enKey)
  if (verdict.verdict !== 'valid') {
    return {
      status: verdict.verdict === 'down' ? 'VALIDATION_DOWN' : verdict.verdict === 'not_word' ? 'INVALID_WORD' : 'BAD_PAIR',
      message: verdict.message,
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }

  // Слово принято: пишем в забег и начисляем XP атомарно
  const nextFed: Prisma.InputJsonValue[] = [
    ...eaten.map((w): Prisma.InputJsonObject => ({ ru: w.ru, en: w.en, day: w.day })),
    { ru: ruKey, en: enKey, day: current.dayNumber },
  ]
  let updated = await db.frogEscape.update({
    where: { playerId: params.playerId },
    data: {
      fedToday: { increment: 1 },
      totalWords: { increment: 1 },
      fedWords: nextFed,
    },
  })

  // Разблокированный режим (god-кнопка): выполненный день засчитывается сразу —
  // лягушка «перескакивает» на следующий день, и игрок может вводить слова без
  // ожидания полуночи: первые 10, потом следующие 11, потом 12 и т.д.
  let dayAdvanced = 0
  if (updated.godUnlocked && updated.fedToday >= updated.dailyNorm) {
    const nextNorm = frogNormForDay(updated.dayNumber + 1)
    updated = await db.frogEscape.update({
      where: { playerId: params.playerId },
      data: {
        dayNumber: { increment: 1 },
        dailyNorm: nextNorm,
        fedToday: 0,
        escapes: { increment: 1 },
      },
    })
    dayAdvanced = updated.dayNumber
  }
  const player = await db.playerStats.update({
    where: { id: params.playerId },
    data: {
      xp: { increment: FROG_XP_PER_WORD },
      totalXp: { increment: FROG_XP_PER_WORD },
      lastSeen: new Date(),
    },
  })

  const rationDone = !updated.godUnlocked && updated.fedToday >= updated.dailyNorm
  return {
    status: 'FED',
    message: dayAdvanced
      ? `День ${dayAdvanced} пройден! Норма дня ${updated.dayNumber}: ${updated.dailyNorm} слов — можно продолжать прямо сейчас.`
      : rationDone
        ? 'Норма дня выполнена! Лягушка набралась сил и готова сбежать от Оли.'
        : 'Ням! Спасибо, вкусное слово.',
    state: frogStateDto(updated),
    stats: toPublicPlayerDto(player),
  }
}

// ─── God-операции с лягушкой другого игрока ──────────────────────────────────
// Вызывается из /api/frog/god (права проверяются там):
//   • rename — сменить имя лягушки любому игроку;
//   • unlock/lock — снять/вернуть дневной лимит: при unlock выполненные дни
//     засчитываются сразу, и игрок проходит день за днём без ожидания полуночи.
export type FrogGodActionResult =
  | { ok: true; state: FrogStateDto }
  | { ok: false; error: string }

export async function godFrogAction(params: {
  targetPlayerId: string
  action: 'rename' | 'unlock' | 'lock'
  frogName?: string
}): Promise<FrogGodActionResult> {
  const row = await db.frogEscape.findUnique({ where: { playerId: params.targetPlayerId } })
  if (!row) {
    return { ok: false, error: 'У этого игрока ещё нет лягушки — сначала пусть заведёт её в «Побеге».' }
  }
  if (params.action === 'rename') {
    const name = cleanFrogName(params.frogName ?? '')
    const updated = await db.frogEscape.update({ where: { playerId: params.targetPlayerId }, data: { frogName: name } })
    return { ok: true, state: frogStateDto(updated) }
  }
  const unlocked = params.action === 'unlock'
  const updated = await db.frogEscape.update({
    where: { playerId: params.targetPlayerId },
    data: { godUnlocked: unlocked },
  })
  return { ok: true, state: frogStateDto(updated) }
}

// Состояние лягушки чужого профиля для god-панели: читаем строку напрямую,
// БЕЗ закрытия дня и БЕЗ записи часового пояса — god-просмотр не должен
// ломать дневной цикл игрока (tz остаётся его собственным).
export async function godFrogState(targetPlayerId: string): Promise<FrogStateDto | null> {
  const row = await db.frogEscape.findUnique({ where: { playerId: targetPlayerId } })
  return row ? frogStateDto(row) : null
}
