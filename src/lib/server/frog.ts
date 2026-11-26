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
  fedWords: unknown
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
  return row.fedWords
    .filter((w): w is FrogFedWord => {
      return Boolean(w) && typeof (w as FrogFedWord).ru === 'string' && typeof (w as FrogFedWord).en === 'string'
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
    rationDone: row.alive && row.fedToday >= row.dailyNorm,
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
}): Promise<{ state: FrogStateDto; rollover: FrogRollover; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
  })
  const tz = clampTz(params.tzOffset)
  const row = await db.frogEscape.findUnique({ where: { playerId: params.playerId } })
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
}): Promise<{ state: FrogStateDto; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
  })
  const tz = clampTz(params.tzOffset)
  const cleanName = cleanFrogName(params.frogName)
  const today = frogLocalDayKey(Date.now(), tz)
  const existing = await db.frogEscape.findUnique({ where: { playerId: params.playerId } })

  if (existing && existing.alive && existing.lastDayKey) {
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

  // Рестарт после смерти: слова, день и имя сбрасываются; рекорды остаются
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
      fedWords: [],
      lastDayKey: today,
      tzOffsetMinutes: tz,
    },
  })
  return { state: frogStateDto(restarted), stats: toPublicPlayerDto(stats) }
}

function cleanFrogName(raw: string): string {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  return (s || 'Лягушка').slice(0, 24)
}

// ─── Нормализация ввода ──────────────────────────────────────────────────────

const CYRILLIC_RE = /^[а-яё]+(?:-[а-яё]+)?$/
const LATIN_RE = /^[a-z]+(?:-[a-z]+)?(?:'[a-z]+)?$/

export interface NormalizedInput {
  ok: boolean
  reason: 'empty' | 'alphabet' | 'junk' | 'length'
  ru: string
  en: string
}

export function normalizePair(rawRu: string, rawEn: string): NormalizedInput {
  const ru = String(rawRu ?? '')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[«»"'.,!?;:()]+/g, '')
    .replace(/ё/g, 'е')
    .replace(/\s+/g, '')
    .trim()
  const en = String(rawEn ?? '')
    .toLowerCase()
    .replace(/[«»".,!?;:()]+/g, '')
    .replace(/\s+/g, '')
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
  | { verdict: 'bad_pair'; message: string; hint?: string }
  | { verdict: 'down'; message: string }

interface LlmPairAnswer {
  ruExists: boolean
  enExists: boolean
  isPair: boolean
  hint?: string
}

const LLM_TIMEOUT_MS = 20_000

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
      hint: typeof raw.hint === 'string' ? raw.hint.slice(0, 160) : undefined,
    }
  } catch {
    return null
  }
}

async function askLlm(ru: string, en: string): Promise<LlmPairAnswer | null> {
  const { default: ZAI } = await import('z-ai-web-dev-sdk')
  const zai = await ZAI.create()
  const prompt = [
    'You are a strict bilingual dictionary validator for an English-learning game.',
    'A player claims this word pair: RUSSIAN word -> ENGLISH word.',
    `RUSSIAN: "${ru}"`,
    `ENGLISH: "${en}"`,
    'Decide:',
    '1. ruExists: is this a real Russian word (any dictionary form: noun, verb, adjective, etc.)? Slang and proper nouns of common things are allowed. Made-up strings are not.',
    '2. enExists: is this a real English word (any dictionary form)?',
    '3. isPair: is the English word a correct translation of the Russian word in at least one common meaning? Synonyms and close equivalents are OK; unrelated words are not.',
    'Reply with ONLY a JSON object, no extra text:',
    '{"ruExists":boolean,"enExists":boolean,"isPair":boolean,"hint":"if isPair=false give the correct English translation, otherwise empty string"}',
  ].join('\n')
  const completion = (await Promise.race([
    zai.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      thinking: { type: 'disabled' },
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), LLM_TIMEOUT_MS)),
  ])) as { choices?: { message?: { content?: string } }[] } | null
  if (!completion) return null
  const text = completion.choices?.[0]?.message?.content ?? ''
  return parseLlmJson(text)
}

// Проверка пары: кэш → LLM → кэширование результата
export async function validatePair(ru: string, en: string): Promise<PairVerdict> {
  const cached = await db.frogWordPair.findUnique({
    where: { ru_en: { ru, en } },
  }).catch(() => null)
  if (cached) {
    if (cached.valid) return { verdict: 'valid' }
    if (cached.note.includes('перевод') || cached.note.startsWith('перевод:')) {
      return { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.', hint: cached.note.replace(/^перевод:\s*/, '') }
    }
    return { verdict: 'not_word', message: 'Такого слова не существует!' }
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

  let verdict: PairVerdict
  if (!answer.ruExists || !answer.enExists) {
    verdict = { verdict: 'not_word', message: 'Такого слова не существует!' }
  } else {
    verdict = {
      verdict: 'bad_pair',
      message: 'Перевод не подходит. Исправь пару и попробуй снова.',
      hint: answer.hint || undefined,
    }
  }
  const note =
    verdict.verdict === 'bad_pair'
      ? `перевод: ${answer.hint || ''}`.slice(0, 160)
      : 'слово не найдено'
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
  hint?: string
  state: FrogStateDto | null
  stats: PlayerStatsDto | null
}> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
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
  if (current.fedToday >= current.dailyNorm) {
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

  // Запрет повторов: слово (рус или англ) уже встречалось в этом забеге
  const eaten = fedWordsOf(current)
  const ruKey = norm.ru
  const enKey = norm.en
  if (eaten.some((w) => w.ru === ruKey || w.en === enKey)) {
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
      hint: verdict.verdict === 'bad_pair' ? verdict.hint : undefined,
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }

  // Слово принято: пишем в забег и начисляем XP атомарно
  const nextFed: Prisma.InputJsonValue[] = [
    ...eaten.map((w): Prisma.InputJsonObject => ({ ru: w.ru, en: w.en, day: w.day })),
    { ru: ruKey, en: enKey, day: current.dayNumber },
  ]
  const updated = await db.frogEscape.update({
    where: { playerId: params.playerId },
    data: {
      fedToday: { increment: 1 },
      totalWords: { increment: 1 },
      fedWords: nextFed,
    },
  })
  const player = await db.playerStats.update({
    where: { id: params.playerId },
    data: {
      xp: { increment: FROG_XP_PER_WORD },
      totalXp: { increment: FROG_XP_PER_WORD },
      lastSeen: new Date(),
    },
  })

  const rationDone = updated.fedToday >= updated.dailyNorm
  return {
    status: 'FED',
    message: rationDone
      ? 'Норма дня выполнена! Лягушка набралась сил и готова сбежать от Оли.'
      : 'Ням! Спасибо, вкусное слово.',
    state: frogStateDto(updated),
    stats: toPublicPlayerDto(player),
  }
}
