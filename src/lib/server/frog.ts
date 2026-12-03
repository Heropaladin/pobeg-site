import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'
import { ensurePlayer, toPublicPlayerDto, type PlayerStatsDto } from './players'
import { frogLangByCode, FROG_EMOJIS } from '@/lib/frog-lang'
import {
  FROG_DAILY_BASE,
  FROG_XP_PER_WORD,
  frogLocalDayKey,
  frogNormForDay,
  type FrogCheckDto,
  type FrogFedWord,
  type FrogRitualDir,
  type FrogRitualDto,
  type FrogRitualStatus,
  type FrogRitualWord,
  type FrogStateDto,
  type FrogSummary,
} from '@/lib/frog'

// ─── Серверная логика «Побега от Оли» ────────────────────────────────────────
// У игрока НЕСКОЛЬКО лягушек (по одной на язык) — каждая ведёт свой забег.
// Дневной цикл разрешается на сервере при каждом чтении состояния: если
// локальный день игрока сменился, вчерашний день закрывается (побег или смерть).
// Часовой пояс хранится на сервере — клиент его сдаёт при каждом запросе.
//
// Кормление работает через ОЧЕРЕДЬ (модель FrogWordCheck): пара сдаётся в
// очередь мгновенно, фоновый воркер (frog-check-worker.ts) проверяет её без
// спешки — LLM-батчем по несколько пар за один запрос — и при успехе сам
// докармливает лягушку. Пока проверка идёт, игрок продолжает вводить слова.

// Сколько лягушек может быть у одного игрока
const MAX_FROGS = 8

export class FrogError extends Error {}

interface FrogRow {
  id: string
  playerId: string
  lang: string
  emoji: string
  color: string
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
  ritualQueue: Prisma.JsonValue
  ritualTotal: number
  ritualBurned: number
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
  // (`en` — слово на ИЗУЧАЕМОМ языке, ключ исторический — см. FrogFedWord)
  return (row.fedWords as unknown[])
    .filter((w): w is FrogFedWord => {
      const item = w as FrogFedWord | null
      return Boolean(item) && typeof item?.ru === 'string' && typeof item?.en === 'string'
    })
    .map((w) => ({ ru: String(w.ru), en: String(w.en), day: Number(w.day) || row.dayNumber }))
}

// Очередь обряда воскрешения (строки вида { ru, en, dir } кладём только мы)
function ritualQueueOf(row: FrogRow): FrogRitualWord[] {
  if (!Array.isArray(row.ritualQueue)) return []
  return (row.ritualQueue as unknown[])
    .filter((w): w is FrogRitualWord => {
      const item = w as FrogRitualWord | null
      return Boolean(item) && typeof item?.ru === 'string' && typeof item?.en === 'string'
    })
    .map((w) => ({ ru: String(w.ru), en: String(w.en), dir: w.dir === 'EN2RU' ? 'EN2RU' as FrogRitualDir : 'RU2EN' as FrogRitualDir }))
}

// DTO обряда для клиента. Активен, пока ritualTotal > 0.
function ritualDtoOf(row: FrogRow): FrogRitualDto | null {
  if (!row.ritualTotal) return null
  const queue = ritualQueueOf(row)
  // Каждое слово, убранное из очереди, либо спасено, либо сгорело
  const asked = Math.max(0, row.ritualTotal - queue.length)
  return {
    active: true,
    total: row.ritualTotal,
    asked,
    kept: Math.max(0, asked - row.ritualBurned),
    burned: row.ritualBurned,
    current: queue[0] ?? null,
  }
}

export function frogStateDto(row: FrogRow, now = Date.now()): FrogStateDto {
  return {
    exists: true,
    frogId: row.id,
    frogName: row.frogName,
    lang: row.lang,
    emoji: row.emoji,
    color: row.color,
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
    ritual: ritualDtoOf(row),
    serverNowMs: now,
  }
}

const EMPTY_STATE: FrogStateDto = {
  exists: false,
  frogId: '',
  frogName: '',
  lang: 'en',
  emoji: '🐸',
  color: '',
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
  ritual: null,
  serverNowMs: Date.now(),
}

export function emptyFrogState(): FrogStateDto {
  return { ...EMPTY_STATE, serverNowMs: Date.now() }
}

// Краткая сводка по лягушке (профиль/переключатель)
export function frogSummaryDto(row: FrogRow): FrogSummary {
  return {
    frogId: row.id,
    frogName: row.frogName,
    lang: row.lang,
    emoji: row.emoji,
    color: row.color,
    alive: row.alive,
    dayNumber: row.dayNumber,
    fedToday: row.fedToday,
    dailyNorm: row.dailyNorm,
    totalWords: row.totalWords,
    bestTotalWords: row.bestTotalWords,
    escapes: row.escapes,
    deaths: row.deaths,
  }
}

/**
 * Закрыть вчерашний день при смене локального дня игрока.
 * Норма выполнена → лягушка сбежала, открывается новый день (+1 к норме).
 * Норма не выполнена → Оля пришла, лягушка погибла от кринжа (весь забег сброс).
 * Пропуск нескольких дней: сначала побег (если норма была выполнена), затем смерть
 * за пропущенный день — вернуться к живой лягушке после полного дня без пропусков нельзя.
 */
async function resolveDay(row: FrogRow, now: number): Promise<{ row: FrogRow; rollover: FrogRollover }> {
  const today = frogLocalDayKey(now, row.tzOffsetMinutes)
  if (!row.lastDayKey || row.lastDayKey === today || !row.alive) {
    if (row.alive && row.lastDayKey === '') {
      const fresh = { ...row, lastDayKey: today }
      const updated = await db.frogEscape.update({
        where: { id: row.id },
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
        where: { id: row.id },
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
      where: { id: row.id },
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
    where: { id: row.id },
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

function clampTz(v: number): number {
  const n = Math.floor(Number(v) || 0)
  return Number.isFinite(n) ? Math.max(-720, Math.min(840, n)) : 0
}

// ─── Поиск лягушки игрока ────────────────────────────────────────────────────
// frogId указан → берём именно её (если принадлежит игроку); иначе — первая
// (самая старая) лягушка игрока. Так старые клиенты и поллер статуса работают
// без frogId, а новый клиент всегда передаёт активную лягушку.
async function resolveFrogRow(playerId: string, frogId?: string | null): Promise<FrogRow | null> {
  if (frogId) {
    const row = await db.frogEscape.findUnique({ where: { id: frogId } })
    if (row && row.playerId === playerId) return row
    // чужой/устаревший id — падаем на первую лягушку (клиент обновит frogId из ответа)
  }
  // Живых лягушек у игрока может быть несколько: без frogId берём живую
  // (старейшую живую), а если все погибли — старейшую любую (клиент увидит
  // экран смерти и предложит начать новый забег конкретной лягушки).
  const firstAlive = await db.frogEscape.findFirst({
    where: { playerId, alive: true },
    orderBy: { createdAt: 'asc' },
  })
  if (firstAlive) return firstAlive
  const first = await db.frogEscape.findFirst({
    where: { playerId },
    orderBy: { createdAt: 'asc' },
  })
  return first
}

// ─── Получение состояния (с закрытием вчерашнего дня) ───────────────────────

export async function getFrogState(params: {
  playerId: string
  frogId?: string | null
  name?: string
  avatar?: string
  tzOffset: number
}): Promise<{ state: FrogStateDto; rollover: FrogRollover; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const tz = clampTz(params.tzOffset)
  const row = await resolveFrogRow(params.playerId, params.frogId)
  if (!row) {
    return { state: emptyFrogState(), rollover: { kind: 'none', fromNorm: 0, toNorm: 0 }, stats: toPublicPlayerDto(stats) }
  }
  // Сменился часовой пояс — запоминаем (дни дальше считаем по новому поясу)
  const current: FrogRow =
    row.tzOffsetMinutes !== tz
      ? { ...row, tzOffsetMinutes: tz }
      : row
  if (row.tzOffsetMinutes !== tz) {
    await db.frogEscape.update({ where: { id: row.id }, data: { tzOffsetMinutes: tz } })
  }
  const { row: resolved, rollover } = await resolveDay(current, Date.now())
  return { state: frogStateDto(resolved), rollover, stats: toPublicPlayerDto(stats) }
}

// ─── Список лягушек игрока (переключатель + профиль) ─────────────────────────

export async function listFrogs(playerId: string): Promise<FrogSummary[]> {
  const rows = await db.frogEscape.findMany({
    where: { playerId },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map(frogSummaryDto)
}

// ─── Кастомизация лягушки (имя/эмодзи/цвет/язык) ─────────────────────────────

export async function customizeFrog(params: {
  playerId: string
  frogId: string
  frogName?: string
  emoji?: string
  color?: string
  lang?: string
}): Promise<FrogSummary> {
  const row = await db.frogEscape.findUnique({ where: { id: params.frogId } })
  if (!row || row.playerId !== params.playerId) {
    throw new FrogError('Лягушка не найдена')
  }
  const data: Prisma.FrogEscapeUpdateInput = {}
  if (params.frogName !== undefined) data.frogName = cleanFrogName(params.frogName)
  if (params.emoji !== undefined) data.emoji = cleanEmoji(params.emoji)
  if (params.color !== undefined) data.color = cleanColor(params.color)
  if (params.lang !== undefined) data.lang = frogLangByCode(params.lang).code
  const updated = await db.frogEscape.update({ where: { id: row.id }, data })
  return frogSummaryDto(updated)
}

function cleanEmoji(raw: string): string {
  const s = String(raw ?? '').trim()
  return FROG_EMOJIS.includes(s) ? s : '🐸'
}

function cleanColor(raw: string): string {
  const s = String(raw ?? '').trim().toLowerCase()
  return /^#[0-9a-f]{6}$/.test(s) || s === '' ? s : ''
}

// ─── Создание забега и рестарт после смерти ─────────────────────────────────
// Без frogId: заводим ДОПОЛНИТЕЛЬНУЮ лягушку (у игрока их может быть до MAX_FROGS —
// по одной на язык, забеги независимы). С frogId: рестарт конкретной лягушки —
// обычный после смерти или force-бросок живой (забег завершается как смерть).

export async function createFrogRun(params: {
  playerId: string
  name?: string
  avatar?: string
  frogName: string
  tzOffset: number
  force?: boolean // для frogId: бросить ЖИВУЮ лягушку и начать её заново (смерть +1)
  frogId?: string // какую лягушку перезапустить (без него — создать новую)
  lang?: string // язык изучения (для новой лягушки)
  emoji?: string // кастом-эмодзи иконки
  color?: string // кастом-цвет кружка иконки
}): Promise<{ state: FrogStateDto; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const tz = clampTz(params.tzOffset)
  const cleanName = cleanFrogName(params.frogName)
  const lang = frogLangByCode(params.lang).code
  const emoji = params.emoji !== undefined ? cleanEmoji(params.emoji) : '🐸'
  const color = params.color !== undefined ? cleanColor(params.color) : ''
  const today = frogLocalDayKey(Date.now(), tz)

  // ── Рестарт конкретной лягушки ──
  if (params.frogId) {
    let row = await db.frogEscape.findUnique({ where: { id: params.frogId } })
    if (!row || row.playerId !== params.playerId) {
      throw new FrogError('Лягушка не найдена')
    }
    // Сначала закрываем «висящий» вчерашний день (побег/смерть на сервере):
    // судьба забега решается здесь, а не в момент нажатия кнопки.
    row = (await resolveDay(row, Date.now())).row
    if (row.alive && !params.force) {
      // Живая лягушка — новый забег не заводим, возвращаем её как есть
      return { state: frogStateDto(row), stats: toPublicPlayerDto(stats) }
    }
    const wasAlive = Boolean(row.alive)
    const restarted = await db.frogEscape.update({
      where: { id: row.id },
      data: {
        frogName: cleanName,
        lang,
        emoji,
        color,
        alive: true,
        dayNumber: 1,
        dailyNorm: frogNormForDay(1),
        fedToday: 0,
        totalWords: 0,
        escapes: 0,
        ...(wasAlive
          ? {
              deaths: { increment: 1 },
              bestTotalWords: Math.max(row.bestTotalWords, row.totalWords),
            }
          : {}),
        fedWords: [],
        // Обряд воскрешения тоже закрывается: новый забег — старые слова больше не спасти
        ritualQueue: [],
        ritualTotal: 0,
        ritualBurned: 0,
        lastDayKey: today,
        tzOffsetMinutes: tz,
      },
    })
    return { state: frogStateDto(restarted), stats: toPublicPlayerDto(stats) }
  }

  // ── Новая (дополнительная) лягушка ──
  const count = await db.frogEscape.count({ where: { playerId: params.playerId } })
  if (count >= MAX_FROGS) {
    throw new FrogError(`Лягушек уже ${count} — больше ${MAX_FROGS} одновременно не завести. Пусть кто-то сбежит или сгорит!`)
  }
  const created = await db.frogEscape.create({
    data: {
      playerId: params.playerId,
      frogName: cleanName,
      lang,
      emoji,
      color,
      alive: true,
      dayNumber: 1,
      dailyNorm: frogNormForDay(1),
      fedToday: 0,
      totalWords: 0,
      escapes: 0,
      lastDayKey: today,
      tzOffsetMinutes: tz,
      fedWords: [],
      // Явно задаём JSON-колонку обряда: пустая строка вместо [] ломает
      // типизированные чтения (см. normalizeJsonColumns)
      ritualQueue: [],
    },
  })
  return { state: frogStateDto(created), stats: toPublicPlayerDto(stats) }
}

function cleanFrogName(raw: string): string {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  return (s || 'Лягушка').slice(0, 60)
}

// ─── Нормализация ввода (стороны пары в ЛЮБОМ порядке) ──────────────────────

// Пробелы СОХРАНЯЕМ: словосочетания («морской котик», «interim committee») —
// легитимные словарные пары. Раньше пробелы вычищались, из-за чего «морской
// котик» превращался в несуществующее «морскойкотик»: валидатор честно отвечал
// «такого слова нет», а в словарном запасе пара писалась без пробела.

const CYRILLIC_RE = /^[а-яёе]+(?:[ -][а-яёе]+){0,2}$/
// Алфавиты изучаемых языков: одно поле пары — кириллица, второе — язык лягушки.
// Порядок сторон не важен: «книга — book» и «book — книга» это одна и та же пара.
const WORD_ALPHABET_RE: Record<string, RegExp> = {
  en: /^[a-z]+(?:[' -][a-z']+){0,2}$/,
  es: /^[a-záéíóúüñ]+(?:[' -][a-záéíóúüñ]+){0,2}$/,
  de: /^[a-zäöüß]+(?:[' -][a-zäöüß]+){0,2}$/,
  fr: /^[a-zàâäéèêëîïôöùûüçœæ]+(?:[' -][a-zàâäéèêëîïôöùûüçœæ]+){0,2}$/,
  ja: /^[ぁ-んァ-ヶ一-龯々ーゐ-鿿・]+(?:[・ ]?[ぁ-んァ-ヶ一-龯々ーゐ-鿿・]+){0,3}$/,
}

function wordAlphabetRe(lang: string): RegExp {
  return WORD_ALPHABET_RE[lang] ?? WORD_ALPHABET_RE.en
}

// Ключ для сравнения повторов: без пробелов и дефисов — «морской котик» и
// «морскойкотик» (старые записи до правки) считаются одним и тем же словом
function squashKey(s: string): string {
  return s.replace(/[\s-]+/g, '')
}

export interface NormalizedInput {
  ok: boolean
  reason: 'empty' | 'alphabet' | 'junk' | 'length'
  ru: string
  word: string
}

// Чистка одной стороны пары. Кириллица: ё→е и все виды кавычек/апострофов;
// латиница/кана: только явная пунктуация (апостроф в словах сохраняем).
function cleanSide(raw: string, isRu: boolean): string {
  let s = String(raw ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  if (isRu) {
    s = s.replace(/[«»"'.,!?;:()]+/g, '').replaceAll('ё', 'е')
  } else {
    s = s.replace(/[«»".,!?;:()]+/g, '')
  }
  return s.trim()
}

const HAS_CYRILLIC_RE = /[а-яё]/

// Автоопределение сторон: одно поле русское (кириллица), другое — язык лягушки.
// Игрок вводит пару в любом порядке: «книга — book» или «book — книга» (или
// «книга — 本») — раскладку менять не нужно.
export function normalizePairAuto(rawA: string, rawB: string, lang: string): NormalizedInput {
  const a = cleanSide(rawA, HAS_CYRILLIC_RE.test(String(rawA ?? '')))
  const b = cleanSide(rawB, HAS_CYRILLIC_RE.test(String(rawB ?? '')))
  const aCyr = HAS_CYRILLIC_RE.test(a)
  const bCyr = HAS_CYRILLIC_RE.test(b)

  if (!a || !b) return { ok: false, reason: 'empty', ru: a, word: b }
  if (a.length > 40 || b.length > 40) return { ok: false, reason: 'length', ru: a, word: b }

  let ru: string
  let word: string
  if (aCyr && !bCyr) {
    ru = a
    word = b
  } else if (bCyr && !aCyr) {
    ru = b
    word = a
  } else {
    // оба поля кириллицей или оба — нет: стороны не различить
    return { ok: false, reason: 'alphabet', ru: a, word: b }
  }

  if (!CYRILLIC_RE.test(ru)) return { ok: false, reason: 'alphabet', ru, word }
  if (!wordAlphabetRe(lang).test(word)) return { ok: false, reason: 'alphabet', ru, word }
  // Явный мусор: один символ повторён («ааааа», «zzzz»)
  if (/^(.)\1+$/.test(ru) || (/^(.)\1+$/.test(word) && lang !== 'ja')) return { ok: false, reason: 'junk', ru, word }
  return { ok: true, reason: 'empty', ru, word }
}

// ─── Проверка пар слов через LLM (с кэшем в БД) ─────────────────────────────

export type PairVerdict =
  | { verdict: 'valid' }
  | { verdict: 'not_word'; message: string }
  | { verdict: 'bad_pair'; message: string }
  | { verdict: 'down'; message: string }

interface LlmPairAnswer {
  ruExists: boolean
  wordExists: boolean
  isPair: boolean
  /** Оба слова — словарные начальные формы (инфинитив, им. падеж ед.ч., базовая форма) */
  ruLemma: boolean
  wordLemma: boolean
  /** Хотя бы одно из слов — имя собственное (Иван, Москва, John…) */
  properNoun: boolean
}

// Сколько часов действует негативный вердикт кэша. LLM ошибается редко, но
// метко: однажды признанная «несуществующей» пара (например, редкое, но
// реальное словосочетание) блокировалась навсегда. Даём слову шанс быть
// перепроверенным через сутки.
const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000

const LLM_TIMEOUT_MS = 15_000
const LLM_RETRY_TIMEOUT_MS = 10_000
// Батч: несколько пар одним запросом — главный ускоритель проверки
const LLM_BATCH_TIMEOUT_MS = 40_000
const LLM_BATCH_SIZE = 10

// «ЛЛМ мёртв»: после полного провала LLM (нет конфига/сети/зависшие таймауты —
// ровно ситуация Render, где SDK импортируется, но каждый запрос висит до
// таймаута) не дёргаем его 10 минут — проверка сразу идёт офлайн (Wikidata +
// Викисловарь). Иначе каждая партия платила 15-40с за зависший запрос до
// фолбэка. globalThis — переживает HMR в dev-режиме.
const LLM_DEAD_COOLDOWN_MS = 10 * 60 * 1000
const llmDeadGlobal = globalThis as typeof globalThis & { __frogLlmDeadUntil?: number }

function llmDeadRecently(): boolean {
  return (llmDeadGlobal.__frogLlmDeadUntil ?? 0) > Date.now()
}

function markLlmDead(): void {
  llmDeadGlobal.__frogLlmDeadUntil = Date.now() + LLM_DEAD_COOLDOWN_MS
}

function markLlmAlive(): void {
  llmDeadGlobal.__frogLlmDeadUntil = 0
}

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

function buildLlmPrompt(ru: string, word: string, lang: string, strictJson: boolean): string {
  const target = frogLangByCode(lang)
  const langName = `${target.name} (${target.code})`
  return [
    'You are a strict bilingual dictionary validator for a language-learning game.',
    `A player claims this vocabulary pair: RUSSIAN word/phrase -> ${langName.toUpperCase()} word/phrase.`,
    `RUSSIAN: "${ru}"`,
    `${target.name.toUpperCase()}: "${word}"`,
    'The input is usually a single word, but it can also be a legitimate multi-word expression (e.g. collocations, set phrases). Judge the expression as a whole, not word by word.',
    'STRICT RULES of this game:',
    '- Only DICTIONARY BASE FORMS are accepted. Russian: nouns in singular nominative ("стол", NOT "столом", "столы", "стола"), verbs in infinitive ("делать", NOT "делает", "делал", "делая"), adjectives in masculine singular ("красивый", NOT "красивая"). Target language: base dictionary form (infinitive for verbs, singular for nouns, base form for adjectives) — e.g. English "go" NOT "goes/going/went", "cat" NOT "cats".',
    '- PROPER NOUNS are forbidden: first names (иван, анна, john), cities (москва, london), countries, months/days, brands, languages as names. Even if written in lowercase, recognize proper nouns and reject them. Common nouns (кот, city) are fine.',
    '- Abbreviations, made-up strings and gibberish are forbidden.',
    'Decide:',
    '1. ruExists: is this a real Russian word or set phrase? Slang and common-noun phrases are allowed; made-up strings are not.',
    `2. wordExists: is this a real ${target.name} word or set phrase?`,
    `3. isPair: is the ${target.name} entry a correct translation of the Russian entry in at least one common meaning? Synonyms and close equivalents are OK; unrelated words are not.`,
    '4. ruLemma: is the RUSSIAN entry in dictionary base form (see STRICT RULES)?',
    '5. wordLemma: is the TARGET entry in dictionary base form?',
    '6. properNoun: is either entry a proper noun?',
    'Never reveal or suggest the correct translation — the player must recall it themselves.',
    strictJson
      ? 'Reply with ONLY a JSON object and nothing else: {"ruExists":boolean,"wordExists":boolean,"isPair":boolean,"ruLemma":boolean,"wordLemma":boolean,"properNoun":boolean}'
      : 'Answer with a tiny JSON object: {"ruExists":boolean,"wordExists":boolean,"isPair":boolean,"ruLemma":boolean,"wordLemma":boolean,"properNoun":boolean} — no prose, no markdown fences.',
  ].join('\n')
}

// Батч-промпт: несколько пар за один запрос. Каждая строка — своя пара и свой
// целевой язык (игрок может учить несколько языков разными лягушками).
function buildLlmBatchPrompt(items: { ru: string; word: string; lang: string }[]): string {
  const lines: string[] = [
    'You are a strict bilingual dictionary validator for a language-learning game.',
    `You will check ${items.length} vocabulary pairs. Each pair: a RUSSIAN word -> a word in the TARGET language given per line.`,
    'The input is usually a single word, but it can also be a legitimate multi-word expression (collocations, set phrases). Judge the expression as a whole, not word by word.',
    'STRICT RULES of this game:',
    '- Only DICTIONARY BASE FORMS are accepted. Russian: nouns in singular nominative ("стол", NOT "столом", "столы"), verbs in infinitive ("делать", NOT "делает", "делал"), adjectives in masculine singular ("красивый"). Target language: base dictionary form (infinitive for verbs, singular for nouns, base form for adjectives) — e.g. English "go" NOT "goes/going/went", "cat" NOT "cats".',
    '- PROPER NOUNS are forbidden: first names (иван, анна, john), cities (москва, london), countries, months/days, brands, languages as names. Even if written in lowercase, recognize proper nouns and reject them. Common nouns are fine.',
    '- Abbreviations, made-up strings and gibberish are forbidden.',
    'For EACH pair decide: ruExists (real Russian word/phrase?), wordExists (real word/phrase in the target language?), isPair (correct translation in at least one common meaning; synonyms OK), ruLemma (Russian entry in base form?), wordLemma (target entry in base form?), properNoun (either entry a proper noun?).',
    'Never reveal or suggest correct translations.',
    `Reply with ONLY a JSON array of ${items.length} objects — one per pair, field "i" is the 1-based pair number, nothing else:`,
    '[{"i":1,"ruExists":boolean,"wordExists":boolean,"isPair":boolean,"ruLemma":boolean,"wordLemma":boolean,"properNoun":boolean},...]',
    'Pairs to check:',
  ]
  items.forEach((item, idx) => {
    const target = frogLangByCode(item.lang)
    lines.push(`${idx + 1}. RUSSIAN: "${item.ru}" -> TARGET (${target.name}): "${item.word}"`)
  })
  return lines.join('\n')
}

// Строгие булевы поля: только true/'true'/1 считаются истиной
function boolStrict(v: unknown): boolean {
  return v === true || v === 'true' || v === 1
}
// Мягкие поля (ruLemma/wordLemma): модель иногда вместо boolean возвращает
// само слово ("ruLemma":"книга") или пустую строку — это НЕ отказ в начальной
// форме, поэтому трактуем как «форма ок». Отказ — только явные false/'false'/'no'.
function boolLooseLemma(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase()
    if (s === 'false' || s === 'no' || s === 'нет' || s === '0') return false
    return true
  }
  return boolStrict(v)
}

function parseLlmJson(text: string): LlmPairAnswer | null {
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return null
  try {
    const raw = JSON.parse(match[0]) as Record<string, unknown>
    return {
      ruExists: boolStrict(raw.ruExists),
      wordExists: boolStrict(raw.wordExists ?? raw.enExists),
      isPair: boolStrict(raw.isPair),
      ruLemma: boolLooseLemma(raw.ruLemma),
      wordLemma: boolLooseLemma(raw.wordLemma === undefined ? raw.enLemma : raw.wordLemma),
      properNoun: boolStrict(raw.properNoun),
    }
  } catch {
    return null
  }
}

// Один запрос к LLM с таймаутом. Возвращает null при сбое сети/таймауте/мусорном ответе.
async function askLlmOnce(prompt: string, timeoutMs: number): Promise<string | null> {
  const zai = await getZai()
  const completion = (await Promise.race([
    zai.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      thinking: { type: 'disabled' },
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ])) as { choices?: { message?: { content?: string } }[] } | null
  if (!completion) return null
  return completion.choices?.[0]?.message?.content ?? ''
}

// Две попытки: первая со строгой инструкцией, вторая — на случай сбоя сети или
// нечестного JSON. Так простые пары («иметь — have») больше не отваливаются с
// «проверка недоступна» из-за разового сбоя.
async function askLlm(ru: string, word: string, lang: string): Promise<LlmPairAnswer | null> {
  try {
    const text = await askLlmOnce(buildLlmPrompt(ru, word, lang, true), LLM_TIMEOUT_MS)
    const parsed = text ? parseLlmJson(text) : null
    if (parsed) return parsed
  } catch {
    // сеть/SDK упали — сбрасываем инстанс и пробуем ещё раз с чистого листа
    resetZai()
  }
  try {
    const text = await askLlmOnce(buildLlmPrompt(ru, word, lang, false), LLM_RETRY_TIMEOUT_MS)
    return text ? parseLlmJson(text) : null
  } catch {
    resetZai()
    return null
  }
}

// ─── Вердикт из ответа модели (без кэширования и без перепроверки) ──────────
function verdictFromAnswer(answer: LlmPairAnswer, item: { ru: string; word: string; lang: string }): PairVerdict {
  // Строгие правила: имя собственное или не начальная форма — отказ с понятной причиной
  if (answer.ruExists && answer.wordExists && answer.isPair) {
    if (answer.properNoun) {
      return {
        verdict: 'not_word',
        message: 'Имена собственные не подходят: лягушка ест нарицательные слова (кот, а не Иван)!',
      }
    }
    if (!answer.ruLemma || !answer.wordLemma) {
      return {
        verdict: 'not_word',
        message: 'Лягушка ест слова только в начальной форме: делать, а не «делает»; стол, а не «столом»!',
      }
    }
    return { verdict: 'valid' }
  }
  return !answer.ruExists || !answer.wordExists
    ? { verdict: 'not_word', message: 'Такого слова не существует!' }
    : { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
}

// Компактная пометка кэша из вердикта (нужна для воспроизведения вердикта из кэша)
function noteOfVerdict(v: PairVerdict): string {
  if (v.verdict === 'valid') return ''
  if (v.verdict === 'bad_pair') return 'перевод не подходит'
  if (v.verdict === 'down') return 'проверка недоступна'
  if (v.message.includes('собственные')) return 'имя собственное'
  if (v.message.includes('начальной форме')) return 'не начальная форма'
  return 'слово не найдено'
}

// Финализация вердикта с «вторым мнением»: модель нестабильна и иногда помечает
// заведомо верную пару как «перевод не подходит» (наблюдение на живой игре:
// «книга — libro» получало отказ в батче, но проходило одиночным запросом).
// Негативные вердикты перепроверяем одиночным запросом — если перепроверка
// говорит «валид», верим ей. Мусор («какашка — cocina») перепроверку не проходит
// и остаётся отклонённым. Кэшируем ТОЛЬКО финальный вердикт.
// Когда LLM мёртв (Render), перепроверка не запускается — иначе каждая пара
// платила зависшие 15-10с таймауты до офлайн-фолбэка.
async function finalizeVerdict(answer: LlmPairAnswer, item: { ru: string; word: string; lang: string }): Promise<PairVerdict> {
  const first = verdictFromAnswer(answer, item)
  if (first.verdict === 'valid') return first
  if (llmDeadRecently()) return first
  try {
    const second = await askLlm(item.ru, item.word, item.lang)
    if (second) {
      const secondVerdict = verdictFromAnswer(second, item)
      if (secondVerdict.verdict === 'valid') return secondVerdict
    }
  } catch {
    // перепроверка не удалась — оставляем первый вердикт
  }
  return first
}

// Вердикт из кэша пар (или null — кэша нет/устарел). Негативный вердикт не вечный:
// через сутки перепроверяем заново.
async function cachedVerdictOf(ru: string, word: string, lang: string): Promise<PairVerdict | null> {
  const cached = await db.frogWordPair
    .findUnique({ where: { lang_ru_word: { lang, ru, word } } })
    .catch(() => null)
  if (!cached) return null
  if (cached.valid) return { verdict: 'valid' }
  const age = Date.now() - cached.createdAt.getTime()
  if (age > NEGATIVE_CACHE_TTL_MS) {
    await db.frogWordPair.delete({ where: { id: cached.id } }).catch(() => undefined)
    return null
  }
  if (cached.note.includes('перевод')) {
    // Подсказывать перевод нельзя — игрок должен вспомнить его сам
    return { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
  }
  if (cached.note.includes('имя собственное')) {
    return { verdict: 'not_word', message: 'Имена собственные не подходят: лягушка ест нарицательные слова (кот, а не Иван)!' }
  }
  if (cached.note.includes('начальная форма')) {
    return { verdict: 'not_word', message: 'Лягушка ест слова только в начальной форме: делать, а не «делает»; стол, а не «столом»!' }
  }
  return { verdict: 'not_word', message: 'Такого слова не существует!' }
}

// ─── Батч-валидация: N пар одним LLM-запросом ────────────────────────────────
// 1. Кэш первичен: решённые пары не тратят запрос и не перетираются свежими
//    капризами модели.
// 2. Некэшированные пары идут ОДНИМ батч-запросом (когда их >1).
// 3. Негативные вердикты перепроверяются одиночным запросом (finalizeVerdict).
// 4. Когда LLM мёртв (Render), офлайн-проверка запускается СРАЗУ — вердикты
//    Wikidata/Викисловаря готовы за ~6с вместо 30-40с зависшего LLM-запроса.
// Возвращает массив той же длины: вердикт или null (пара не распознана —
// вызывающий код добирает её одиночной проверкой / помечает как недоступную).
export async function validatePairsBatch(items: { ru: string; word: string; lang: string }[]): Promise<(PairVerdict | null)[]> {
  if (items.length === 0) return []
  const out: (PairVerdict | null)[] = await Promise.all(
    items.map((it) => cachedVerdictOf(it.ru, it.word, it.lang).catch(() => null)),
  )
  const uncachedIdx = items.map((_, i) => i).filter((i) => out[i] === null)
  if (uncachedIdx.length === 0) return out
  const toCheck = uncachedIdx.map((i) => items[i])

  // Офлайн-гонка стартует заранее, если LLM недавно умер — не ждать его таймаут
  let offlinePromise: Promise<(PairVerdict | null)[]> | null = null
  if (llmDeadRecently()) {
    offlinePromise = Promise.all(
      toCheck.map((it) => offlineValidatePair(it.ru, it.word, it.lang).catch(() => null)),
    )
  }

  let answers: (LlmPairAnswer | null)[]
  if (llmDeadRecently()) {
    // LLM считаем мёртвым после недавнего полного провала (Render): не платим
    // таймаут заново — вердикты дадит запущенная выше офлайн-проверка
    answers = toCheck.map(() => null)
  } else if (toCheck.length === 1) {
    const one = await askLlm(toCheck[0].ru, toCheck[0].word, toCheck[0].lang).catch(() => null)
    answers = [one]
    if (!one) markLlmDead()
    else markLlmAlive()
  } else {
    const text = await askLlmOnce(buildLlmBatchPrompt(toCheck), LLM_BATCH_TIMEOUT_MS).catch(() => null)
    if (!text) {
      resetZai()
      markLlmDead()
      answers = toCheck.map(() => null)
    } else {
      answers = parseBatchAnswer(text, toCheck.length)
      if (answers.some((a) => a !== null)) markLlmAlive()
      else markLlmDead()
    }
  }

  // LLM не дал ответа, а офлайн-гонка ещё не была запущена — запускаем сейчас
  if (answers.every((a) => a === null) && !offlinePromise) {
    offlinePromise = Promise.all(
      toCheck.map((it) => offlineValidatePair(it.ru, it.word, it.lang).catch(() => null)),
    )
  }

  // Финализируем параллельно: LLM-вердикт приоритетнее; где LLM не ответил —
  // офлайн-вердикт (Wikidata + Викисловарь); null — сеть не ответила вовсе
  const offlineResults = await (offlinePromise ?? Promise.resolve(toCheck.map(() => null)))
  await Promise.all(
    toCheck.map(async (item, k) => {
      const answer = answers[k]
      if (answer) {
        const verdict = await finalizeVerdict(answer, item)
        void cachePair(item, verdict.verdict === 'valid', noteOfVerdict(verdict))
        out[uncachedIdx[k]] = verdict
        return
      }
      const off = offlineResults[k]
      if (off) out[uncachedIdx[k]] = off
    }),
  )
  return out
}

function parseBatchAnswer(text: string, expectedCount: number): (LlmPairAnswer | null)[] {
  const match = text.match(/\[[\s\S]*\]/)
  if (!match) return new Array(expectedCount).fill(null)
  let arr: unknown[]
  try {
    arr = JSON.parse(match[0]) as unknown[]
  } catch {
    return new Array(expectedCount).fill(null)
  }
  const out: (LlmPairAnswer | null)[] = new Array(expectedCount).fill(null)
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue
    const rec = raw as Record<string, unknown>
    const i = Number(rec.i)
    if (!Number.isInteger(i) || i < 1 || i > expectedCount) continue
    out[i - 1] = {
      ruExists: boolStrict(rec.ruExists),
      wordExists: boolStrict(rec.wordExists ?? rec.enExists),
      isPair: boolStrict(rec.isPair),
      ruLemma: boolLooseLemma(rec.ruLemma),
      wordLemma: boolLooseLemma(rec.wordLemma === undefined ? rec.enLemma : rec.wordLemma),
      properNoun: boolStrict(rec.properNoun),
    }
  }
  return out
}

function llmAnswerVerdict(answer: LlmPairAnswer, item: { ru: string; word: string; lang: string }): PairVerdict {
  // Тонкий синхронный вердикт без перепроверки и кэша: вызывается вне батча там,
  // где негативный вердикт сразу перепроверяется офлайн-логикой ритуала.
  void item
  return verdictFromAnswer(answer, item)
}

// ─── Офлайн-проверка без LLM (Wikidata + Викисловарь) ─────────────────────────
// Нужна на хостингах, где Z.ai-SDK недоступен (Render и любой другой VPS):
// LLM-валидация там падала с «Проверка слов недоступна», и лягушка умирала.
//
// Первая версия проверяла только СУЩЕСТВОВАНИЕ обоих слов в Викисловаре — и
// пропускала неверные переводы («небоскреб - perro» принималось, ведь оба
// слова существуют). Теперь три ступени:
//   1. Существование обоих слов (ru.wiktionary.org + <lang>.wiktionary.org).
//   2. ПЕРЕВОД: у пары есть общая сущность в Wikidata (один Q-id за обоими
//      словами — «кошка» и «gato» означают одно и то же). Это настоящая
//      проверка перевода без LLM, работает и для каны (ねこ → Q146).
//   3. Фолбэк перевода: «Перевод»-блок страницы русского слова в Викисловаре
//      содержит слово изучаемого языка в секции нужного языка.
// Если пара существует, но перевод не подтвердился ни разу — bad_pair
// («Перевод не подходит»). Фразы без собственной страницы (стр. нет, но каждое
// слово есть) переводную проверку не проходят технически — принимаем по п.1,
// чтобы не душить «идти пешком - walk».

const WIKTIONARY_TIMEOUT_MS = 6_000
const WIKIDATA_TIMEOUT_MS = 6_000
const FROG_UA =
  'PobegFrogGame/1.0 (https://github.com/Heropaladin/pobeg-site; frog-word-validator)'

async function wiktionaryHasPage(host: string, title: string): Promise<boolean | null> {
  try {
    const url = `https://${host}/w/api.php?action=query&format=json&redirects=1&titles=${encodeURIComponent(title)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKTIONARY_TIMEOUT_MS),
      // Wikimedia требует описательный User-Agent с контактами — без него 403
      headers: { 'User-Agent': FROG_UA },
    })
    if (!res.ok) return null
    const data = (await res.json()) as { query?: { pages?: Record<string, { missing?: string; pageid?: number }> } }
    const pages = Object.values(data.query?.pages ?? {})
    if (pages.length === 0) return null
    return pages.every((p) => !p.missing && (p.pageid ?? 0) > 0)
  } catch {
    return null
  }
}

// Слово или устойчивое словосочетание: сначала ищем страницу целиком, для
// словосочетаний — если её нет, требуем существования каждого слова.
async function wiktionaryHasWord(host: string, text: string): Promise<boolean | null> {
  const whole = await wiktionaryHasPage(host, text)
  if (whole !== null && whole) return true
  if (whole === null) return null
  const parts = text.split(/[ -]+/).filter((w) => w.length > 1)
  if (parts.length <= 1) return whole
  const checks = await Promise.all(parts.map((p) => wiktionaryHasPage(host, p)))
  if (checks.some((c) => c === null)) return null
  return checks.every(Boolean)
}

// Wikidata: какие Q-сущности стоят за словом в данном языке (метки + алиасы).
// Пара — перевод, если у обоих слов нашлась ОБЩАЯ сущность.
async function wikidataQIds(term: string, lang: string): Promise<string[]> {
  try {
    const url =
      'https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json' +
      `&language=${encodeURIComponent(lang)}&uselang=${encodeURIComponent(lang)}` +
      `&limit=20&search=${encodeURIComponent(term)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKIDATA_TIMEOUT_MS),
      headers: { 'User-Agent': FROG_UA },
    })
    if (!res.ok) return []
    const data = (await res.json()) as { search?: { id?: string }[] }
    return (data.search ?? [])
      .map((s) => s.id)
      .filter((id): id is string => typeof id === 'string')
  } catch {
    return []
  }
}

// Нормализация для словарного сравнения: нижний регистр, ё→е
function dictNorm(s: string): string {
  return s.toLowerCase().replaceAll('ё', 'е').trim()
}

// Секции «Перевод» страницы русского слова: сырые куски вики-текста каждого
// блока (у омонимов блоков несколько — перевод годится из любого).
// null — сеть не ответила (воркер повторит тик); [] — страница есть, но секции
// для этого языка нет (проверить перевод нечем).
async function ruWiktionaryTranslationSections(ru: string, lang: string): Promise<string[] | null> {
  try {
    const url =
      'https://ru.wiktionary.org/w/api.php?action=parse&format=json&prop=wikitext' +
      `&redirects=1&page=${encodeURIComponent(ru)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKTIONARY_TIMEOUT_MS),
      headers: { 'User-Agent': FROG_UA },
    })
    if (!res.ok) return null
    const data = (await res.json()) as { parse?: { wikitext?: { '*': string } } }
    const wikitext = data.parse?.wikitext?.['*'] ?? ''
    if (!wikitext) return null // страницы нет (редиректы не помогли)
    const chunks = wikitext.split(/=\s*Перевод\s*=/).slice(1)
    const sections: string[] = []
    const langRe = new RegExp(`^\\|\\s*${lang}\\s*=(.*)$`)
    for (const chunk of chunks) {
      const endMatch = chunk.search(/\n=[^=\n]+=+/) // следующий заголовок того же уровня
      const block = endMatch >= 0 ? chunk.slice(0, endMatch) : chunk
      // построчно: значение секции — вся строка после «|es=» (внутри бывают
      // шаблоны {{t|en|beautiful}} со своими пайпами — их нельзя обрезать)
      for (const line of block.split('\n')) {
        const m = line.match(langRe)
        if (m?.[1]) sections.push(m[1])
      }
    }
    return sections
  } catch {
    return null // сеть не ответила
  }
}

// Слова из куска вики-разметки: [[слово]], [[слово#Язык|алиас]], {{t|en|слово}}
function extractWikiWords(segment: string): string[] {
  const out: string[] = []
  for (const m of segment.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
    const target = m[1].split('#')[0].trim()
    if (target) out.push(target)
  }
  for (const m of segment.matchAll(/\{\{\s*t\+?\s*\|[^|}]+\|([^|}\s]+)/gi)) {
    const w = m[1].trim()
    if (w) out.push(w)
  }
  return out
}

// Проверка перевода по «Перевод»-блоку русского слова:
//   true      — слово найдено в секции языка (перевод подтверждён)
//   false     — секция есть, слова в ней нет (перевод НЕ подтверждён)
//   'nodata'  — секции для языка нет вовсе (проверить нечем)
//   null      — сеть не ответила (воркер повторит тик)
async function wiktionaryTranslationHasWord(
  ru: string,
  word: string,
  lang: string,
): Promise<boolean | 'nodata' | null> {
  const sections = await ruWiktionaryTranslationSections(ru, lang)
  if (sections === null) return null // сеть не ответила
  if (sections.length === 0) return 'nodata'
  const targets = new Set<string>()
  for (const raw of extractWikiWords(sections.join(' '))) {
    const norm = dictNorm(raw)
    targets.add(norm)
    targets.add(norm.replace(/[\s-]+/g, ''))
  }
  const wordNorm = dictNorm(word)
  const hit = targets.has(wordNorm) || targets.has(wordNorm.replace(/[\s-]+/g, ''))
  return hit ? true : false
}

// Офлайн-проверка пары (без LLM). Экспортируется и для воркера: когда LLM
// недоступен, он проверяет весь батч ПАРАЛЛЕЛЬНО здесь.
export async function offlineValidatePair(ru: string, word: string, lang: string): Promise<PairVerdict | null> {
  const [ruWhole, ruOk, wordOk] = await Promise.all([
    wiktionaryHasPage('ru.wiktionary.org', ru),
    wiktionaryHasWord('ru.wiktionary.org', ru),
    wiktionaryHasWord(`${lang}.wiktionary.org`, word),
  ])
  if (ruOk === null || wordOk === null) return null // сеть тоже недоступна
  if (!ruOk || !wordOk) {
    void cachePair({ ru, word, lang }, false, 'слово не найдено (офлайн)')
    return { verdict: 'not_word', message: 'Такого слова не существует!' }
  }

  // Перевод №1: общая сущность Wikidata («кошка» и «gato» = Q146)
  const [ruIds, wordIds] = await Promise.all([wikidataQIds(ru, 'ru'), wikidataQIds(word, lang)])
  if (ruIds.length > 0 && wordIds.length > 0 && ruIds.some((id) => wordIds.includes(id))) {
    void cachePair({ ru, word, lang }, true, 'офлайн-проверка')
    return { verdict: 'valid' }
  }

  // Перевод №2: слово стоит в «Перевод»-блоке русского слова (только для слов
  // с собственной страницей; у фраз проверяемой страницы нет)
  if (ruWhole) {
    const hasWord = await wiktionaryTranslationHasWord(ru, word, lang)
    if (hasWord === true) {
      void cachePair({ ru, word, lang }, true, 'офлайн-проверка')
      return { verdict: 'valid' }
    }
    if (hasWord === false) {
      // Оба слова существуют, но перевод не подтвердился: «небоскреб - perro»
      void cachePair({ ru, word, lang }, false, 'перевод не подходит')
      return { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
    }
    if (hasWord === null) {
      // Сеть не ответила посреди проверки — вердикта нет, воркер повторит тик
      return null
    }
    // 'nodata' — секции перевода для языка нет: проверять нечем
  }

  // Страницы перевода нет (фраза без страницы, редкий язык секции) —
  // доверяем существованию обоих слов
  void cachePair({ ru, word, lang }, true, 'офлайн-проверка')
  return { verdict: 'valid' }
}

// Кэш пары (мягкие сбои записи не роняют проверку). Upsert: свежий вердикт
// обновляет кэш — повторная подача той же пары не тратит запросы.
async function cachePair(item: { ru: string; word: string; lang: string }, valid: boolean, note: string): Promise<void> {
  await db.frogWordPair
    .upsert({
      where: { lang_ru_word: { lang: item.lang, ru: item.ru, word: item.word } },
      create: { lang: item.lang, ru: item.ru, word: item.word, valid, note },
      update: { valid, note },
    })
    .catch(() => undefined)
}

// Проверка пары: кэш → LLM (с вторым мнением на отказ; пока «мёртв» — сразу
// офлайн) → офлайн-фолбэк (Wikidata + Викисловарь) → кэширование результата
export async function validatePair(ru: string, word: string, lang: string): Promise<PairVerdict> {
  const cached = await cachedVerdictOf(ru, word, lang)
  if (cached) return cached

  let answer: LlmPairAnswer | null = null
  if (!llmDeadRecently()) {
    try {
      answer = await askLlm(ru, word, lang)
    } catch {
      answer = null
    }
    if (!answer) markLlmDead()
    else markLlmAlive()
  }

  if (answer) {
    const verdict = await finalizeVerdict(answer, { ru, word, lang })
    void cachePair({ ru, word, lang }, verdict.verdict === 'valid', noteOfVerdict(verdict))
    return verdict
  }

  // LLM недоступен (нет конфига/сети/таймауты) — офлайн-проверка через Викисловарь
  const offline = await offlineValidatePair(ru, word, lang).catch(() => null)
  if (offline) return offline
  return {
    verdict: 'down',
    message: 'Проверка слов недоступна. Лягушка подождёт — попробуй скормить слово чуть позже.',
  }
}

// ─── Очередь проверки слов: сдача пар и полл статусов ────────────────────────

const MAX_PAIRS_PER_SUBMIT = 20

const CHECK_STATUSES: FrogCheckDto['status'][] = ['PENDING', 'CHECKING', 'VALID', 'DUPLICATE', 'INVALID', 'BAD_PAIR', 'JUNK', 'DOWN']

function checkDto(row: {
  id: string
  ru: string
  word: string
  status: string
  note: string
  createdAt: Date
}): FrogCheckDto {
  return {
    id: row.id,
    ru: row.ru,
    word: row.word,
    status: (CHECK_STATUSES.includes(row.status as FrogCheckDto['status']) ? row.status : 'PENDING') as FrogCheckDto['status'],
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  }
}

// Сдать пары в очередь. Ответ МГНОВЕННЫЙ: пары только нормализуются и
// проверяются на локальные правила (мусор/повторы/рацион) — тяжёлая проверка
// словаря происходит в фоне воркером.
export async function enqueueFrogFeed(params: {
  playerId: string
  name?: string
  avatar?: string
  frogId?: string | null
  pairs: { a: string; b: string }[]
  tzOffset: number
}): Promise<{
  queued: FrogCheckDto[]
  rejected: { a: string; b: string; status: FrogCheckDto['status']; message: string }[]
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
  const row = await resolveFrogRow(params.playerId, params.frogId)
  if (!row) {
    throw new FrogError('Сначала заведи лягушку!')
  }
  const { row: current } = await resolveDay(row, Date.now())
  if (!current.alive) {
    return {
      queued: [],
      rejected: (params.pairs ?? []).slice(0, MAX_PAIRS_PER_SUBMIT).map((p) => ({
        a: String(p.a ?? ''),
        b: String(p.b ?? ''),
        status: 'INVALID' as const,
        message: 'Лягушка погибла от кринжа! Начни новый забег.',
      })),
      message: 'Лягушка погибла от кринжа! Начни новый забег.',
      state: frogStateDto(current),
      stats: dtoStats,
    }
  }

  // Слова, которые уже съедены или уже ждут проверки, — повторы
  const eaten = fedWordsOf(current)
  const knownRu = new Set<string>(eaten.map((w) => squashKey(w.ru)))
  const knownWord = new Set<string>(eaten.map((w) => squashKey(w.en)))
  const pendingRows = await db.frogWordCheck.findMany({
    where: { frogId: current.id, status: { in: ['PENDING', 'CHECKING'] } },
    select: { ru: true, word: true },
  })
  for (const p of pendingRows) {
    knownRu.add(squashKey(p.ru))
    knownWord.add(squashKey(p.word))
  }

  // Сколько слов сегодня ещё можно скормить (god-режим снимает дневной лимит)
  let slots = current.godUnlocked ? Number.MAX_SAFE_INTEGER : Math.max(0, current.dailyNorm - current.fedToday)

  const queued: FrogCheckDto[] = []
  const rejected: { a: string; b: string; status: FrogCheckDto['status']; message: string }[] = []
  const batchRu = new Set<string>()
  const batchWord = new Set<string>()
  const pairs = (params.pairs ?? []).slice(0, MAX_PAIRS_PER_SUBMIT)
  let rationRejected = 0

  for (const pair of pairs) {
    const a = String(pair.a ?? '')
    const b = String(pair.b ?? '')
    const norm = normalizePairAuto(a, b, current.lang)
    if (!norm.ok) {
      const messages: Record<string, string> = {
        empty: 'Напиши оба слова: русское и на языке лягушки.',
        alphabet: 'Одно слово должно быть русским (кириллицей), второе — на изучаемом языке.',
        junk: 'Это не похоже на слово. Попробуй другое.',
        length: 'Слишком длинная запись. Нужно одно слово.',
      }
      rejected.push({ a, b, status: 'JUNK', message: messages[norm.reason] ?? 'Проверь написание слов.' })
      continue
    }
    const ruKey = squashKey(norm.ru)
    const wordKey = squashKey(norm.word)
    if (knownRu.has(ruKey) || knownWord.has(wordKey)) {
      rejected.push({ a, b, status: 'DUPLICATE', message: 'Лягушка сыта по горло этим словом! Предложи другое.' })
      continue
    }
    if (slots <= 0) {
      rationRejected++
      rejected.push({ a, b, status: 'INVALID', message: 'Дневной рацион выполнен! Лягушка ждёт прихода Оли.' })
      continue
    }
    const created = await db.frogWordCheck.create({
      data: {
        frogId: current.id,
        playerId: params.playerId,
        lang: current.lang,
        ru: norm.ru,
        word: norm.word,
        status: 'PENDING',
      },
    })
    knownRu.add(ruKey)
    knownWord.add(wordKey)
    batchRu.add(ruKey)
    batchWord.add(wordKey)
    queued.push(checkDto(created))
    slots--
  }

  // Пары встали в очередь — будим фоновый воркер (ленивый старт)
  const { ensureFrogCheckWorker } = await import('./frog-check-worker')
  ensureFrogCheckWorker()

  const message = queued.length === 0
    ? rationRejected > 0
      ? 'Дневной рацион выполнен! Лягушка ждёт прихода Оли.'
      : rejected.length > 0
        ? rejected[0].message
        : 'Нечего скармливать — напиши пару слов.'
    : `В очереди ${queued.length} ${pluralRuWords(queued.length)} — проверяем, лягушка скоро попробует.`

  return { queued, rejected, message, state: frogStateDto(current), stats: dtoStats }
}

function pluralRuWords(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'пара'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'пары'
  return 'пар'
}

// Полл очереди: статусы проверки + свежее состояние лягушки (воркер уже
// докормил принятые слова — счётчики на клиенте обновятся сами).
export async function pollFrogFeed(params: {
  playerId: string
  frogId?: string | null
  name?: string
  avatar?: string
  tzOffset: number
}): Promise<{ checks: FrogCheckDto[]; state: FrogStateDto | null; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const dtoStats = toPublicPlayerDto(stats)
  const row = await resolveFrogRow(params.playerId, params.frogId)
  if (!row) {
    return { checks: [], state: null, stats: dtoStats }
  }
  const { row: current } = await resolveDay(row, Date.now())

  // Активная очередь (PENDING/CHECKING) + свежие финальные статусы (клиент
  // покажет «съедено»/ошибку один раз, потом строка исчезает из списка).
  const since = new Date(Date.now() - 60_000)
  const rows = await db.frogWordCheck.findMany({
    where: {
      frogId: current.id,
      playerId: params.playerId,
      OR: [
        { status: { in: ['PENDING', 'CHECKING'] } },
        { checkedAt: { gte: since } },
      ],
    },
    orderBy: { createdAt: 'asc' },
    take: 60,
  })

  // Ленивый старт воркера: любой полл поддерживает конвейер проверки
  const { ensureFrogCheckWorker } = await import('./frog-check-worker')
  ensureFrogCheckWorker()

  return { checks: rows.map(checkDto), state: frogStateDto(current), stats: dtoStats }
}

// ─── Применение проверенного слова к забегу (вызывает воркер) ────────────────
// Возвращает финальный статус строки очереди и пояснение.

export async function applyCheckedWord(
  check: {
    id: string
    frogId: string
    playerId: string
    ru: string
    word: string
    lang: string
  },
  opts?: { expectStatus?: 'CHECKING' | 'DOWN' },
): Promise<{ status: FrogCheckDto['status']; note: string; owned: boolean }> {
  // Идемпотентный затвор: ровно один применитель переводит строку очереди из
  // исходного статуса в APPLYING. Второй воркер (оверлап деплоя Render, второй
  // инстанс, песочница+прод на одной базе) получает count=0 и НЕ трогает забег.
  // Без затвора два воркера успевали докормить одно и то же слово: двойной фид
  // и двойной XP (поймано вживую: fedToday=3 при двух словах, +6 XP).
  const gate = await db.frogWordCheck.updateMany({
    where: { id: check.id, status: opts?.expectStatus ?? 'CHECKING' },
    data: { status: 'APPLYING' },
  })
  if (gate.count === 0) {
    // Слово уже применил другой воркер — он сам поставит финальный статус.
    return { status: 'VALID', note: '', owned: false }
  }

  const row = await db.frogEscape.findUnique({ where: { id: check.frogId } })
  if (!row || row.playerId !== check.playerId) {
    return { status: 'INVALID', note: 'Лягушка не найдена — слово не засчитано.', owned: true }
  }
  const { row: current } = await resolveDay(row, Date.now())
  if (!current.alive) {
    return { status: 'INVALID', note: 'Лягушка погибла до проверки — слово не засчитано.', owned: true }
  }

  const ruKey = squashKey(check.ru)
  const wordKey = squashKey(check.word)

  // Оптимистичная запись забега: сравниваем fedWords/fedToday/totalWords с
  // прочитанными — конкурентный применитель (другая строка очереди, параллельный
  // воркер) обновит те же поля, и наш updateMany не пройдёт: перечитываем свежее
  // состояние и пробуем снова. Без этого два параллельных применения теряли
  // слово из fedWords (read-modify-write по Json-колонке).
  let updated: { godUnlocked: boolean; fedToday: number; dailyNorm: number; dayNumber: number; id: string } | null =
    null
  for (let attempt = 0; attempt < 5; attempt++) {
    const fresh = await db.frogEscape.findUnique({ where: { id: current.id } })
    if (!fresh || !fresh.alive) {
      return { status: 'INVALID', note: 'Лягушка погибла до проверки — слово не засчитано.', owned: true }
    }
    const { row: freshDay } = await resolveDay(fresh, Date.now())
    const eatenNow = fedWordsOf(freshDay)
    if (eatenNow.some((w) => squashKey(w.ru) === ruKey || squashKey(w.en) === wordKey)) {
      return { status: 'DUPLICATE', note: 'Лягушка сыта по горло этим словом! Предложи другое.', owned: true }
    }
    if (!freshDay.godUnlocked && freshDay.fedToday >= freshDay.dailyNorm) {
      return { status: 'INVALID', note: 'Дневной рацион выполнен! Лягушка ждёт прихода Оли.', owned: true }
    }
    const nextFed: Prisma.InputJsonValue[] = [
      ...eatenNow.map((w): Prisma.InputJsonObject => ({ ru: w.ru, en: w.en, day: w.day })),
      { ru: check.ru, en: check.word, day: freshDay.dayNumber },
    ]
    const ok = await db.frogEscape.updateMany({
      where: {
        id: freshDay.id,
        fedToday: freshDay.fedToday,
        totalWords: freshDay.totalWords,
        fedWords: { equals: (freshDay.fedWords ?? []) as Prisma.InputJsonValue },
      },
      data: {
        fedToday: { increment: 1 },
        totalWords: { increment: 1 },
        fedWords: nextFed,
      },
    })
    if (ok.count > 0) {
      updated = {
        id: freshDay.id,
        godUnlocked: freshDay.godUnlocked,
        fedToday: freshDay.fedToday + 1,
        dailyNorm: freshDay.dailyNorm,
        dayNumber: freshDay.dayNumber,
      }
      break
    }
  }
  if (!updated) {
    return { status: 'INVALID', note: 'Не удалось применить слово — попробуй ещё раз.', owned: true }
  }

  // Разблокированный режим (god-кнопка): выполненный день засчитывается сразу
  if (updated.godUnlocked && updated.fedToday >= updated.dailyNorm) {
    const nextNorm = frogNormForDay(updated.dayNumber + 1)
    await db.frogEscape.update({
      where: { id: updated.id },
      data: {
        dayNumber: { increment: 1 },
        dailyNorm: nextNorm,
        fedToday: 0,
        escapes: { increment: 1 },
      },
    })
  }
  await db.playerStats.update({
    where: { id: check.playerId },
    data: {
      xp: { increment: FROG_XP_PER_WORD },
      totalXp: { increment: FROG_XP_PER_WORD },
      lastSeen: new Date(),
    },
  }).catch(() => undefined)

  return { status: 'VALID', note: '', owned: true }
}

// ─── Обряд воскрешения ──────────────────────────────────────────────────────────────
// Лягушка погибла — игрок может вспомнить скормленные слова и вернуть питомца.
// Слова предлагаются по одному вразнобой (случайный порядок и направление:
// то русское — вводи перевод, то иностранное — вводи русский). Верный ответ
// спасает слово, ошибка — СЖИГАЕТ его навсегда. Когда очередь пуста, лягушка
// воскрешается, а день забега вычисляется из оставшихся слов.

// День забега и «съедено сегодня» по общему числу слов словаря:
// ищем первый день, чья КУМУЛЯТИВНАЯ норма покрывает n слов (10, 21, 33, 46…).
export function frogDayFromTotalWords(n: number): { dayNumber: number; fedToday: number; dailyNorm: number } {
  let day = 1
  let cumulative = 0
  for (let guard = 0; guard < 100_000; guard++) {
    const norm = frogNormForDay(day)
    if (n <= cumulative + norm) {
      return { dayNumber: day, fedToday: Math.max(0, n - cumulative), dailyNorm: norm }
    }
    cumulative += norm
    day++
  }
  return { dayNumber: day, fedToday: 0, dailyNorm: frogNormForDay(day) }
}

// Переразметка дней скормленных слов под новый забег: слова идут по порядку,
// день 1 вмещает первые 10, день 2 — следующие 11 и т.д. (как если бы их
// скормили заново с первого дня).
function redistributeFedDays(words: FrogFedWord[]): FrogFedWord[] {
  const out: FrogFedWord[] = []
  let day = 1
  let capacity = frogNormForDay(1)
  for (const w of words) {
    while (capacity <= 0) {
      day++
      capacity = frogNormForDay(day)
    }
    out.push({ ru: w.ru, en: w.en, day })
    capacity--
  }
  return out
}

// Воскрешение: оставшиеся слова словаря становятся новым забегом. Норма «съедено
// сегодня» уменьшается на слова прошлых дней — докормить нужно только остаток дня.
async function resurrectFrog(row: FrogRow, tz: number): Promise<FrogRow> {
  const kept = fedWordsOf(row)
  const total = kept.length
  const { dayNumber, fedToday, dailyNorm } = frogDayFromTotalWords(total)
  const fedWords = redistributeFedDays(kept)
  return db.frogEscape.update({
    where: { id: row.id },
    data: {
      alive: true,
      dayNumber,
      dailyNorm,
      fedToday,
      totalWords: total,
      fedWords: fedWords as unknown as Prisma.InputJsonValue,
      lastDayKey: frogLocalDayKey(Date.now(), tz),
      ritualQueue: [],
      ritualTotal: 0,
      ritualBurned: 0,
    },
  })
}

function shuffle<T>(items: T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export interface FrogRitualActionParams {
  playerId: string
  name?: string
  avatar?: string
  tzOffset: number
  action: 'start' | 'answer' | 'cancel'
  answer?: string
  frogId?: string | null
}

export interface FrogRitualActionResult {
  status: FrogRitualStatus
  message: string
  state: FrogStateDto | null
  stats: PlayerStatsDto | null
}

// Нормализация ответа игрока — как в normalizePairAuto, но для одной стороны.
// Пробелы сохраняем («морской котик» — легитимное слово), регистр и ё→е приводим.
function normRuSide(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[«»"'.,!?;:()]+/g, '')
    .replaceAll('ё', 'е')
    .replace(/\s+/g, ' ')
    .trim()
}
function normWordSide(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[«»".,!?;:()]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function frogRitualAction(params: FrogRitualActionParams): Promise<FrogRitualActionResult> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const dtoStats = toPublicPlayerDto(stats)
  const row = await resolveFrogRow(params.playerId, params.frogId)
  if (!row) {
    return { status: 'CANCELED', message: 'Сначала заведи лягушку!', state: null, stats: dtoStats }
  }
  const tz = clampTz(params.tzOffset)

  // ── Начать обряд ──
  if (params.action === 'start') {
    if (row.alive) {
      return { status: 'STARTED', message: 'Лягушка жива — обряд не нужен.', state: frogStateDto(row), stats: dtoStats }
    }
    if (row.ritualTotal > 0) {
      // Обряд уже идёт — просто возвращаем его (продолжение после перезагрузки)
      return { status: 'STARTED', message: 'Обряд продолжается — духи ждут ответа.', state: frogStateDto(row), stats: dtoStats }
    }
    const fed = fedWordsOf(row)
    if (fed.length === 0) {
      return { status: 'CANCELED', message: 'Лягушка не успела съесть ни одного слова — обряд нечего проводить. Заведи нового питомца.', state: frogStateDto(row), stats: dtoStats }
    }
    const queue = shuffle(fed.map((w) => ({ ru: w.ru, en: w.en, dir: (Math.random() < 0.5 ? 'RU2EN' : 'EN2RU') as FrogRitualDir })))
    const updated = await db.frogEscape.update({
      where: { id: row.id },
      data: {
        ritualQueue: queue as unknown as Prisma.InputJsonValue,
        ritualTotal: queue.length,
        ritualBurned: 0,
      },
    })
    return { status: 'STARTED', message: 'Обряд начат. Духи болота ждут ответа!', state: frogStateDto(updated), stats: dtoStats }
  }

  // ── Прервать обряд (спасённое/сгоревшее уже учтено, лягушка ждёт нового обряда) ──
  if (params.action === 'cancel') {
    const updated = await db.frogEscape.update({
      where: { id: row.id },
      data: { ritualQueue: [], ritualTotal: 0, ritualBurned: 0 },
    })
    return { status: 'CANCELED', message: 'Обряд прерван. Слова можно будет вспомнить позже.', state: frogStateDto(updated), stats: dtoStats }
  }

  // ── Ответ на слово обряда ──
  if (row.alive || row.ritualTotal <= 0) {
    return { status: 'CANCELED', message: row.alive ? 'Лягушка жива — обряд не нужен.' : 'Обряд не начат.', state: frogStateDto(row), stats: dtoStats }
  }
  const queue = ritualQueueOf(row)
  const current = queue[0]
  if (!current) {
    // Очередь пуста (например, обряд оборвался на воскрешении) — завершаем
    const revived = await resurrectFrog(row, tz)
    return { status: 'RESURRECTED', message: 'Лягушка воскрешена!', state: frogStateDto(revived), stats: dtoStats }
  }

  const answerRaw = String(params.answer ?? '')
  if (!answerRaw.trim()) {
    return { status: 'STARTED', message: 'Напиши перевод.', state: frogStateDto(row), stats: dtoStats }
  }

  // Правильный ответ: точное совпадение с сохранённой парой (регистр/ё/пунктуация не важны),
  // иначе — проверка пары у LLM: синоним тоже спасает слово, ошибка сжигает.
  const dirRuToTarget = current.dir !== 'EN2RU'
  const given = dirRuToTarget ? normWordSide(answerRaw) : normRuSide(answerRaw)
  if (!given) {
    return { status: 'STARTED', message: dirRuToTarget ? 'Перевод — словами языка лягушки.' : 'Перевод — кириллицей.', state: frogStateDto(row), stats: dtoStats }
  }
  const expected = dirRuToTarget ? current.en : current.ru
  let correct = squashKey(given) === squashKey(expected)
  if (!correct) {
    // Синонимы: проверяем пару как при кормлении. LLM недоступен — слово НЕ горит
    // (проверка вернёт «down», игрок попробует еще раз позже).
    const verdict = dirRuToTarget
      ? await validatePair(current.ru, given, row.lang)
      : await validatePair(given, current.en, row.lang)
    if (verdict.verdict === 'down') {
      return { status: 'VALIDATION_DOWN', message: verdict.message, state: frogStateDto(row), stats: dtoStats }
    }
    correct = verdict.verdict === 'valid'
  }

  const nextQueue = queue.slice(1)
  if (!correct) {
    // Слово сгорает: выбрасываем из словаря забега НАВСЕГДА (и из очереди обряда)
    const burnedRu = current.ru
    const burnedWord = current.en
    const keptFed = fedWordsOf(row).filter((w) => !(squashKey(w.ru) === squashKey(burnedRu) && squashKey(w.en) === squashKey(burnedWord)))
    const updated = await db.frogEscape.update({
      where: { id: row.id },
      data: {
        fedWords: keptFed.map((w) => ({ ru: w.ru, en: w.en, day: w.day })) as unknown as Prisma.InputJsonValue,
        ritualQueue: nextQueue as unknown as Prisma.InputJsonValue,
        ritualBurned: { increment: 1 },
      },
    })
    if (nextQueue.length === 0) {
      const revived = await resurrectFrog(updated, tz)
      return { status: 'RESURRECTED', message: `Обряд завершен! «${burnedWord}» сгорело, но лягушка воскресла.`, state: frogStateDto(revived), stats: dtoStats }
    }
    return {
      status: 'BURNED',
      message: `Слово «${dirRuToTarget ? burnedRu : burnedWord}» сгорело в пламени обряда!`,
      state: frogStateDto(updated),
      stats: dtoStats,
    }
  }

  // Слово спасено: убираем из очереди (в словаре оно и остаётся)
  const updated = await db.frogEscape.update({
    where: { id: row.id },
    data: { ritualQueue: nextQueue as unknown as Prisma.InputJsonValue },
  })
  if (nextQueue.length === 0) {
    const revived = await resurrectFrog(updated, tz)
    return { status: 'RESURRECTED', message: 'Обряд завершен — лягушка воскресла!', state: frogStateDto(revived), stats: dtoStats }
  }
  return { status: 'SAVED', message: 'Слово спасено! Духи болота довольны.', state: frogStateDto(updated), stats: dtoStats }
}

// ─── God-операции с лягушкой другого игрока ──────────────────────────────────
// Вызывается из /api/frog/god (права проверяются там):
//   • rename — сменить имя лягушки любому игроку (активной/первой);
//   • unlock/lock — снять/вернуть дневной лимит: при unlock выполненные дни
//     засчитываются сразу, и игрок вводит первые 10 слов, потом 11, 12 и т.д. подряд
export type FrogGodActionResult =
  | { ok: true; state: FrogStateDto }
  | { ok: false; error: string }

export async function godFrogAction(params: {
  targetPlayerId: string
  action: 'rename' | 'unlock' | 'lock'
  frogName?: string
  frogId?: string
}): Promise<FrogGodActionResult> {
  const row = await resolveFrogRow(params.targetPlayerId, params.frogId ?? null)
  if (!row) {
    return { ok: false, error: 'У этого игрока ещё нет лягушки — сначала пусть заведёт её в «Побеге».' }
  }
  if (params.action === 'rename') {
    const name = cleanFrogName(params.frogName ?? '')
    const updated = await db.frogEscape.update({ where: { id: row.id }, data: { frogName: name } })
    return { ok: true, state: frogStateDto(updated) }
  }
  const unlocked = params.action === 'unlock'
  const updated = await db.frogEscape.update({
    where: { id: row.id },
    data: { godUnlocked: unlocked },
  })
  return { ok: true, state: frogStateDto(updated) }
}

// Состояние лягушки чужого профиля для god-панели: читаем строку напрямую,
// БЕЗ закрытия дня и БЕЗ записи часового пояса — god-просмотр не должен
// ломать дневной цикл игрока (tz остаётся его собственным).
export async function godFrogState(targetPlayerId: string, frogId?: string): Promise<FrogStateDto | null> {
  const row = await resolveFrogRow(targetPlayerId, frogId ?? null)
  return row ? frogStateDto(row) : null
}
