import { db } from '@/lib/db'
import { Prisma } from '@prisma/client'
import { ensureWordStudied, creditWordRepeat, punishWordMistake } from './word-progress'
import { ensurePlayer, toPublicPlayerDto, type PlayerStatsDto } from './players'
import { frogLangByCode, FROG_EMOJIS } from '@/lib/frog-lang'
import {
  FROG_BOOTSTRAP_NEW_WORDS_GOAL,
  FROG_BOOTSTRAP_REPEAT_GOAL,
  FROG_DEFAULT_NEW_WORDS_GOAL,
  FROG_DEFAULT_REPEAT_GOAL,
  FROG_XP_PER_REPEAT,
  FROG_XP_PER_WORD,
  frogDailyNormOf,
  frogLocalDayKey,
  frogRepeatIntervalDays,
  type FrogCheckDto,
  type FrogFedWord,
  type FrogRepeatDir,
  type FrogRepeatResult,
  type FrogRepeatStatus,
  type FrogRepeatWord,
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

// God-отсрочка «+1 час»: одноразовый сдвиг судного дня (ролловера) на 60 минут.
// Хранится в FrogEscape.extendMinutes, при любом ролловере сбрасывается в 0 —
// значит на следующий день отсрочка уже НЕ действует, полночь снова в 00:00.
const FROG_EXTEND_MINUTES = 60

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
  repeatGoal: number
  newWordsGoal: number
  fedToday: number
  repeatedToday: number
  repeatNow: Prisma.JsonValue | null
  totalWords: number
  escapes: number
  deaths: number
  bestTotalWords: number
  lastDayKey: string
  doneDayKey: string
  tzOffsetMinutes: number
  fedWords: Prisma.JsonValue
  godUnlocked: boolean
  // Стартовый забег: первые 10 слов — новые без повторений (см. FROG_BOOTSTRAP_*)
  bootstrap: boolean
  ritualQueue: Prisma.JsonValue
  ritualTotal: number
  ritualBurned: number
  // Разовая отсрочка полуночи (схема FrogEscape.extendMinutes): локальная
  // полночь дня наступает на N минут позже — компенсация сбоев сервера.
  extendMinutes: number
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
  // (`en` — слово на ИЗУЧАЕМОМ языке, ключ исторический — см. FrogFedWord);
  // статистика повторов c/w/streak/due/last — опциональная (старые слова без неё)
  return (row.fedWords as unknown[])
    .filter((w): w is FrogFedWord => {
      const item = w as FrogFedWord | null
      return Boolean(item) && typeof item?.ru === 'string' && typeof item?.en === 'string'
    })
    .map((w) => ({
      ru: String(w.ru),
      en: String(w.en),
      day: Number(w.day) || row.dayNumber,
      ...(Number.isFinite(Number(w.c)) ? { c: Number(w.c) } : {}),
      ...(Number.isFinite(Number(w.w)) ? { w: Number(w.w) } : {}),
      ...(Number.isFinite(Number(w.streak)) ? { streak: Number(w.streak) } : {}),
      ...(Number.isFinite(Number(w.due)) ? { due: Number(w.due) } : {}),
      ...(Number.isFinite(Number(w.last)) ? { last: Number(w.last) } : {}),
    }))
}

// Словарная запись → JSON для колонки fedWords: базовые поля всегда (ru/en/day),
// статистика повторов (c/w/streak/due/last) — только когда определена. Так
// перезапись словаря НИКОГДА не сбрасывает расписание повторов (раньше статистика
// терялась при каждом кормлении — и все слова разом становились «должными»).
function fedWordToJson(w: FrogFedWord): Prisma.InputJsonObject {
  return {
    ru: w.ru,
    en: w.en,
    day: w.day,
    ...(Number.isFinite(Number(w.c)) ? { c: Number(w.c) } : {}),
    ...(Number.isFinite(Number(w.w)) ? { w: Number(w.w) } : {}),
    ...(Number.isFinite(Number(w.streak)) ? { streak: Number(w.streak) } : {}),
    ...(Number.isFinite(Number(w.due)) ? { due: Number(w.due) } : {}),
    ...(Number.isFinite(Number(w.last)) ? { last: Number(w.last) } : {}),
  }
}

// Слово, предъявленное в ежедневном повторении (строка вида { ru, en, dir })
function repeatNowOf(row: FrogRow): FrogRepeatWord | null {
  const w = row.repeatNow as FrogRepeatWord | null | undefined
  if (!w || typeof w !== 'object') return null
  if (typeof w.ru !== 'string' || typeof w.en !== 'string') return null
  return { ru: w.ru, en: w.en, dir: w.dir === 'EN2RU' ? 'EN2RU' : 'RU2EN' }
}

// Повторная часть рациона выполнена? Пустой словарь — повторять нечего,
// повторная часть считается закрытой: новорождённая лягушка не должна умирать
// от того, что ей ещё нечего повторять.
function repeatsSatisfied(row: FrogRow): boolean {
  if (row.repeatGoal <= 0) return true
  if (fedWordsOf(row).length === 0) return true
  return row.repeatedToday >= row.repeatGoal
}

// Весь рацион дня закрыт (повторы + новые) — лягушка сыта, ждём Олю.
// god-режим рацион не закрывает: корми сколько влезет (день засчитывается
// в момент fedToday >= dailyNorm — как раньше).
function rationDoneOf(row: FrogRow): boolean {
  if (row.godUnlocked) return false
  return row.fedToday >= Math.max(0, row.newWordsGoal) && repeatsSatisfied(row)
}

// «Выпускной» стартового забега (bootstrap): когда стартовый день (10 новых
// слов без повторений) закрыт, цели переключаются на обычную схему —
// 10 повторов + 3 новых, флаг снимается. Обычные забеги возвращают пустой
// объект: мерж пустой записи ничего не меняет.
function bootstrapGraduation(row: FrogRow): Prisma.FrogEscapeUpdateInput {
  if (!row.bootstrap) return {}
  return {
    repeatGoal: FROG_DEFAULT_REPEAT_GOAL,
    newWordsGoal: FROG_DEFAULT_NEW_WORDS_GOAL,
    dailyNorm: frogDailyNormOf(FROG_DEFAULT_REPEAT_GOAL, FROG_DEFAULT_NEW_WORDS_GOAL),
    bootstrap: false,
  }
}

// Часовой пояс для расчётов: явное значение от клиента — приоритетно; иначе —
// сохранённый пояс лягушки (никаких дефолтных нулей: они сдвигали локальную
// полночь и убивали лягушек посреди дня). Игра привязана к ЛОКАЛЬНОМУ времени
// игрока.
function tzOf(explicit: number | undefined | null, fallback: number): number {
  if (explicit === undefined || explicit === null) return fallback
  const n = Number(explicit)
  return Number.isFinite(n) ? clampTz(n) : fallback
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
    repeatGoal: row.repeatGoal,
    newWordsGoal: row.newWordsGoal,
    fedToday: row.fedToday,
    repeatedToday: row.repeatedToday,
    repeatNow: repeatNowOf(row),
    repeatsDone: repeatsSatisfied(row),
    rationDone: row.alive && rationDoneOf(row),
    godUnlocked: Boolean(row.godUnlocked),
    totalWords: row.totalWords,
    escapes: row.escapes,
    deaths: row.deaths,
    bestTotalWords: row.bestTotalWords,
    fedWords: fedWordsOf(row),
    lastDayKey: row.lastDayKey,
    ritual: ritualDtoOf(row),
    extendMinutes: row.extendMinutes,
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
  dailyNorm: FROG_DEFAULT_REPEAT_GOAL + FROG_DEFAULT_NEW_WORDS_GOAL,
  repeatGoal: FROG_DEFAULT_REPEAT_GOAL,
  newWordsGoal: FROG_DEFAULT_NEW_WORDS_GOAL,
  fedToday: 0,
  repeatedToday: 0,
  repeatNow: null,
  repeatsDone: false,
  rationDone: false,
  godUnlocked: false,
  totalWords: 0,
  escapes: 0,
  deaths: 0,
  bestTotalWords: 0,
  fedWords: [],
  lastDayKey: '',
  ritual: null,
  extendMinutes: 0,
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
    repeatedToday: row.repeatedToday,
    repeatGoal: row.repeatGoal,
    newWordsGoal: row.newWordsGoal,
    dailyNorm: row.dailyNorm,
    totalWords: row.totalWords,
    bestTotalWords: row.bestTotalWords,
    escapes: row.escapes,
    deaths: row.deaths,
  }
}

/**
 * Закрыть вчерашний день при смене локального дня игрока.
 * Рацион выполнен (повторы + новые) → лягушка сбежала, открывается новый день.
 * Рацион не выполнен → Оля пришла, лягушка погибла от кринжа (весь забег сброс).
 * Пропуск нескольких дней: сначала побег (если рацион был выполнен), затем смерть
 * за пропущенный день — вернуться к живой лягушке после полного дня без пропусков нельзя.
 */
async function resolveDay(row: FrogRow, now: number): Promise<{ row: FrogRow; rollover: FrogRollover }> {
  // Отсрочка полуночи (extendMinutes): часы для смены дня отматываются назад
  // на N минут — «сегодня» держится дольше, и ролловер (суд дня) наступает
  // позже. Одноразово: при любом ролловере ниже extendMinutes сбрасывается в 0.
  const graceMs = Math.max(0, Math.min(24 * 60, Number(row.extendMinutes) || 0)) * 60_000
  const today = frogLocalDayKey(now - graceMs, row.tzOffsetMinutes)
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

  // День засчитан, если рацион закрыт. Главный источник правды — отметка
  // doneDayKey: она ставится В МОМЕНТ выполнения рациона и не зависит от
  // текущих счётчиков (счётчики смешивают дни, если смена дня «висела», и
  // меняют смысл при деплое новых правил — так лягушки умирали за давно
  // закрытые дни). Отметки нет (старые записи) — судим по счётчикам.
  // god-режим — по числу кормлений, как раньше.
  const markedDone = row.doneDayKey !== '' && row.doneDayKey === row.lastDayKey
  const dayDone = row.godUnlocked
    ? row.fedToday >= row.dailyNorm
    : markedDone || rationDoneOf(row)
  if (dayDone) {
    // Побег засчитан в момент выполнения рациона; полночь просто открывает новый день.
    const gapDays = dayGap(row.lastDayKey, today)
    if (gapDays <= 1) {
      // «Выпускной» стартового забега: bootstrap-день закрыт — цели переключаются
      // на обычную схему (10 повторов + 3 новых), и норма нового дня считается
      // уже по ВЫПУСКНЫМ целям (13), а не по стартовым (10).
      const grad = bootstrapGraduation(row)
      const nextNorm = row.bootstrap
        ? frogDailyNormOf(FROG_DEFAULT_REPEAT_GOAL, FROG_DEFAULT_NEW_WORDS_GOAL)
        : frogDailyNormOf(row.repeatGoal, row.newWordsGoal)
      const updated = await db.frogEscape.update({
        where: { id: row.id },
        data: {
          dayNumber: { increment: 1 },
          dailyNorm: nextNorm, // цели могли смениться — синхронизируем норму
          fedToday: 0,
          repeatedToday: 0,
          repeatNow: Prisma.JsonNull, // новый день — новые предложения слов
          doneDayKey: '', // новый день пока не выполнен
          escapes: { increment: 1 }, // успешный побег: счётчик растёт каждый выполненный день
          lastDayKey: today,
          extendMinutes: 0, // продление израсходовано — полночь снова в своё время
          ...grad,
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
        extendMinutes: 0,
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
      extendMinutes: 0,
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
  tzOffset?: number
}): Promise<{ state: FrogStateDto; rollover: FrogRollover; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const row = await resolveFrogRow(params.playerId, params.frogId)
  if (!row) {
    return { state: emptyFrogState(), rollover: { kind: 'none', fromNorm: 0, toNorm: 0 }, stats: toPublicPlayerDto(stats) }
  }
  // Часовой пояс: считается по ЛОКАЛЬНОМУ времени игрока. Клиент может прислать
  // свежий пояс — тогда запоминаем его; без явного значения используем
  // сохранённый (дефолтный 0 сдвигал полночь и убивал лягушек посреди дня).
  const tz = tzOf(params.tzOffset, row.tzOffsetMinutes)
  const current: FrogRow =
    row.tzOffsetMinutes !== tz
      ? { ...row, tzOffsetMinutes: tz }
      : row
  if (row.tzOffsetMinutes !== tz && params.tzOffset !== undefined) {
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

// ─── Кастомизация лягушки (имя/эмодзи/цвет/язык/цели рациона) ─────────────────

export async function customizeFrog(params: {
  playerId: string
  frogId: string
  frogName?: string
  emoji?: string
  color?: string
  lang?: string
  repeatGoal?: number // сколько верных повторов в день (0–100; 0 — без повторов)
  newWordsGoal?: number // сколько новых слов в день (0–50; 0 — только повторы)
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
  // Цели рациона: игрок сам решает, сколько повторных и новых слов в день.
  // Норма дня — производная (для отображения/god-режима), живёт синхронно.
  const repeatGoal = params.repeatGoal !== undefined ? clampGoal(params.repeatGoal, 0, 100) : null
  const newWordsGoal = params.newWordsGoal !== undefined ? clampGoal(params.newWordsGoal, 0, 50) : null
  if (repeatGoal !== null) data.repeatGoal = repeatGoal
  if (newWordsGoal !== null) data.newWordsGoal = newWordsGoal
  if (repeatGoal !== null || newWordsGoal !== null) {
    data.dailyNorm = frogDailyNormOf(
      repeatGoal ?? row.repeatGoal,
      newWordsGoal ?? row.newWordsGoal,
    )
  }
  const updated = await db.frogEscape.update({ where: { id: row.id }, data })
  return frogSummaryDto(updated)
}

function clampGoal(raw: number, min: number, max: number): number {
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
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
  tzOffset?: number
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
  const tzForNew = tzOf(params.tzOffset, 0)
  const cleanName = cleanFrogName(params.frogName)
  const lang = frogLangByCode(params.lang).code
  const emoji = params.emoji !== undefined ? cleanEmoji(params.emoji) : '🐸'
  const color = params.color !== undefined ? cleanColor(params.color) : ''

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
    // Перезапуск — по ЛОКАЛЬНОМУ времени игрока: свежий пояс от клиента
    // приоритетен, иначе — сохранённый пояс этой лягушки.
    const tz = tzOf(params.tzOffset, row.tzOffsetMinutes)
    const today = frogLocalDayKey(Date.now(), tz)
    const restarted = await db.frogEscape.update({
      where: { id: row.id },
      data: {
        frogName: cleanName,
        lang,
        emoji,
        color,
        alive: true,
        dayNumber: 1,
        // Забег стартует с нуля — первый день снова «стартовый»: 10 новых слов
        // без повторений (см. FROG_BOOTSTRAP_*), после его закрытия — обычная схема.
        repeatGoal: FROG_BOOTSTRAP_REPEAT_GOAL,
        newWordsGoal: FROG_BOOTSTRAP_NEW_WORDS_GOAL,
        dailyNorm: frogDailyNormOf(FROG_BOOTSTRAP_REPEAT_GOAL, FROG_BOOTSTRAP_NEW_WORDS_GOAL),
        bootstrap: true,
        fedToday: 0,
        repeatedToday: 0,
        repeatNow: Prisma.JsonNull,
        totalWords: 0,
        escapes: 0,
        doneDayKey: '',
        extendMinutes: 0, // рестарт — отсрочка прошлого забега не переживает новый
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
      // Стартовый день нового забега: первые 10 слов — НОВЫЕ без повторений;
      // когда день закрыт — цели переключаются на обычную схему (bootstrapGraduation)
      repeatGoal: FROG_BOOTSTRAP_REPEAT_GOAL,
      newWordsGoal: FROG_BOOTSTRAP_NEW_WORDS_GOAL,
      dailyNorm: frogDailyNormOf(FROG_BOOTSTRAP_REPEAT_GOAL, FROG_BOOTSTRAP_NEW_WORDS_GOAL),
      bootstrap: true,
      fedToday: 0,
      repeatedToday: 0,
      repeatNow: Prisma.JsonNull,
      totalWords: 0,
      escapes: 0,
      doneDayKey: '',
      lastDayKey: frogLocalDayKey(Date.now(), tzForNew),
      tzOffsetMinutes: tzForNew,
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
// реальное словосочетание) блокировалась навсегда. 6 часов: за это время игрок
// обычно и наиграется, и забудет пару — а отравленная запись не висит сутки.
const NEGATIVE_CACHE_TTL_MS = 6 * 60 * 60 * 1000

const LLM_TIMEOUT_MS = 12_000
const LLM_RETRY_TIMEOUT_MS = 10_000
// Батч: несколько пар одним запросом — главный ускоритель проверки
const LLM_BATCH_TIMEOUT_MS = 12_000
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
    '- Noun PLURAL forms are ACCEPTABLE as dictionary forms in both languages («ботинки», «штаны», «ножницы», "shoes", "jeans", "scissors") — treat them as base forms (ruLemma/wordLemma = true). Still reject grammatical case/verb inflections: Russian «столом», «делает», «красивую»; English "goes/going/went".',
    '- PROPER NOUNS are forbidden: first names (иван, анна, john), cities (москва, london), countries, months/days, brands, languages as names. Even if written in lowercase, recognize proper nouns and reject them. Common nouns (кот, city) are fine.',
    '- Abbreviations, made-up strings and gibberish are forbidden.',
    'Decide:',
    '1. ruExists: is this a real Russian word or set phrase? Slang and common-noun phrases are allowed; made-up strings are not.',
    `2. wordExists: is this a real ${target.name} word or set phrase?`,
    `3. isPair: is the ${target.name} entry a correct translation of the Russian entry in at least one common meaning? Synonyms and close equivalents are OK; unrelated words are not.`,
    '4. ruLemma: is the RUSSIAN entry a dictionary base form — noun in singular OR PLURAL (ботинки are fine), verb infinitive, adjective masculine singular? «столом»/«делает» are NOT.',
    '5. wordLemma: is the TARGET entry a dictionary base form — noun singular OR PLURAL ("shoes" is fine), verb infinitive, base adjective? "goes"/"went" are NOT.',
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
    '- Noun PLURAL forms are ACCEPTABLE as dictionary forms in both languages («ботинки», "shoes", "jeans") — treat them as base forms (ruLemma/wordLemma = true). Still reject grammatical case/verb inflections («столом», «делает", "goes/going/went").',
    '- PROPER NOUNS are forbidden: first names (иван, анна, john), cities (москва, london), countries, months/days, brands, languages as names. Even if written in lowercase, recognize proper nouns and reject them. Common nouns are fine.',
    '- Abbreviations, made-up strings and gibberish are forbidden.',
    'For EACH pair decide: ruExists (real Russian word/phrase?), wordExists (real word/phrase in the target language?), isPair (correct translation in at least one common meaning; synonyms OK), ruLemma (Russian entry a base noun form — singular or PLURAL — verb infinitive, base adjective?), wordLemma (target entry likewise: plural nouns OK), properNoun (either entry a proper noun?).',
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

// Компактная пометка кэша из вердикта (нужна для воспроизведения вердикта из кэша).
// Негативные — с версией алгоритма (см. NEG_CACHE_VERSION).
function noteOfVerdict(v: PairVerdict): string {
  if (v.verdict === 'valid') return ''
  if (v.verdict === 'bad_pair') return negNote('bad_pair')
  if (v.verdict === 'down') return 'проверка недоступна'
  if (v.message.includes('собственные')) return negNote('proper')
  if (v.message.includes('начальной форме')) return negNote('lemma')
  return negNote('not_word')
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

// ─── Версионирование негативного кэша ────────────────────────────────────────
// Правила проверки меняются (регистр/ё, множественные формы, Wikidata-родство,
// Википедия-langlink). Старые негативные вердикты сняты СТАРОЙ логикой — после
// деплоя они обязаны перепроверяться, а не душить нормальные пары сутки подряд.
// Поэтому негативная запись несёт версию алгоритма: не совпала — запись
// выбрасывается и пара проверяется заново. Положительные не версионированы:
// принятая пара не портится от улучшений проверки.
// v4 — добавлена обратная проверка перевода по en.wiktionary (Russian-строки
// в Translations изучаемого слова). Старые «Перевод не подходит» сняты
// старой логикой: после деплоя пара «пока — bye» обязана перепровериться.
const NEG_CACHE_VERSION = 'v4'
type NegCode = 'not_word' | 'bad_pair' | 'proper' | 'lemma'

function negNote(code: NegCode): string {
  return `${NEG_CACHE_VERSION}|${code}`
}

const NEG_MESSAGES: Record<NegCode, { verdict: 'not_word' | 'bad_pair'; message: string }> = {
  not_word: { verdict: 'not_word', message: 'Такого слова не существует!' },
  // Подсказывать перевод нельзя — игрок должен вспомнить его сам
  bad_pair: { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' },
  proper: {
    verdict: 'not_word',
    message: 'Имена собственные не подходят: лягушка ест нарицательные слова (кот, а не Иван)!',
  },
  lemma: {
    verdict: 'not_word',
    message: 'Лягушка ест слова только в начальной форме: делать, а не «делает»; стол, а не «столом»!',
  },
}

// Вердикт из кэша пар (или null — кэша нет/устарел). Негативный вердикт не вечный:
// через несколько часов перепроверяем заново. Записи чужой версии выбрасываются
// сразу — правила проверки стали строже/умнее, старым отказам веры нет.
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
  if (!cached.note.startsWith(`${NEG_CACHE_VERSION}|`)) {
    // Легаси-отказ (снятый старыми правилами) — выкидываем и перепроверяем
    await db.frogWordPair.delete({ where: { id: cached.id } }).catch(() => undefined)
    return null
  }
  const code = cached.note.slice(NEG_CACHE_VERSION.length + 1) as NegCode
  const msg = NEG_MESSAGES[code] ?? NEG_MESSAGES.not_word
  return { verdict: msg.verdict, message: msg.message }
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

  // Офлайн-гонка стартует ВСЕГДА одновременно с LLM-запросом: раньше она
  // ждала таймаута LLM (до 40 секунд на Render — слова «проверялись» по
  // полминуты). Теперь офлайн-вердикты созревают параллельно, и батч
  // завершается, как только готов источник хоть для всех пар.
  const offlinePromise = Promise.all(
    toCheck.map((it) => offlineValidatePair(it.ru, it.word, it.lang).catch(() => null)),
  )

  let answers: (LlmPairAnswer | null)[]
  if (llmDeadRecently()) {
    // LLM считаем мёртвым после недавнего полного провала (Render): не платим
    // таймаут заново — вердикты дадит офлайн-гонка, запущенная выше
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

  // Офлайн ждём ТОЛЬКО если у каких-то пар нет LLM-ответа (иначе при живом
  // и быстром LLM батч простаивал бы в ожидании Викисловаря зря)
  const offlineResults = answers.some((a) => a === null) ? await offlinePromise : null
  await Promise.all(
    toCheck.map(async (item, k) => {
      const answer = answers[k]
      if (answer) {
        let verdict = await finalizeVerdict(answer, item)
        if (verdict.verdict === 'bad_pair') {
          // Упрямый отказ модели перепроверяем офлайн-гонкой (она запущена
          // всегда и, возможно, уже успела подтвердить пару — «пока — bye»)
          const off = (offlineResults ?? (await offlinePromise))?.[k]
          if (off) verdict = off
        }
        void cachePair(item, verdict.verdict === 'valid', noteOfVerdict(verdict))
        out[uncachedIdx[k]] = verdict
        return
      }
      const off = offlineResults?.[k]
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

// Варианты написания слова для проверки существования. Викисловари (en/de/fr…)
// ЧУВСТВИТЕЛЬНЫ К РЕГИСТРУ ПЕРВОЙ БУКВЫ: страницы «monday» нет, а «Monday» есть
// ($wgCapitalLinks=false), у немецких существительных заглавная обязательна
// («hund» → «Hund»). Для кириллицы добавляем ё-варианты: игроки пишут «небоскреб»,
// а страница называется «небоскрёб».
function titleVariants(title: string): string[] {
  const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
  const out = new Set<string>([title, cap(title)])
  if (/[а-яё]/i.test(title) && (title.includes('е') || title.includes('ё'))) {
    const toYo = title.replaceAll('е', 'ё')
    const toYe = title.replaceAll('ё', 'е')
    out.add(cap(toYo))
    out.add(cap(toYe))
  }
  return [...out]
}

// Проверка существования по ЛЮБОМУ из вариантов написания. Сеть важнее «мисс»:
// если хоть один запрос упал, но явного «страницы нет» по всем нет — возвращаем
// null (воркер повторит тик), чтобы не убивать реальные слова из-за таймаута.
async function wiktionaryHasPageLoose(host: string, title: string): Promise<boolean | null> {
  const variants = titleVariants(title).slice(0, 4)
  const results = await Promise.all(variants.map((v) => wiktionaryHasPage(host, v)))
  if (results.some((r) => r === true)) return true
  if (results.some((r) => r === null)) return null
  return false
}

// Слово или устойчивое словосочетание: сначала ищем страницу целиком, для
// словосочетаний — если её нет, требуем существования каждого слова.
// Варианты регистра/ё проверяются на каждом уровне (см. titleVariants).
async function wiktionaryHasWord(host: string, text: string): Promise<boolean | null> {
  const whole = await wiktionaryHasPageLoose(host, text)
  if (whole !== null && whole) return true
  if (whole === null) return null
  const parts = text.split(/[ -]+/).filter((w) => w.length > 1)
  if (parts.length <= 1) return whole
  const checks = await Promise.all(parts.map((p) => wiktionaryHasPageLoose(host, p)))
  if (checks.some((c) => c === null)) return null
  return checks.every(Boolean)
}

// Английские (и не только) множественные формы → базовая форма для сравнения
// со словарными переводами: «shoes» → «shoe», «boots» → «boot», «classes» → «class».
// Викисловарь в Перевод-блоке перечисляет ТОЛЬКО базовые формы, а игроки пишут
// «ботинки — shoes» постоянно: без толерантности пара отлетала с «Перевод не подходит».
function deplural(word: string): string {
  if (word.length <= 3) return word
  if (word.endsWith('ies')) return word.slice(0, -3) + 'y'
  if (/(ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2)
  if (/[^s]s$/.test(word)) return word.slice(0, -1)
  return word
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

// Родители сущности (P279 «подкласс» + P31 «частный случай») из Wikidata:
// «обувь» и «shoes» — разные сущности (Q161928 footwear vs Q22676 shoe), но
// shoe ЯВЛЯЕТСЯ ПОДВИДОМ footwear — прямое пересечение их не ловит.
// Ограничение: один хоп, чтобы не склеивать всё со всем (красный/оранжевый
// оба «цвета», но ни один не подвид другого — такая пара останется отклонённой).
async function wikidataParents(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  try {
    const url =
      'https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims' +
      `&languages=en&ids=${encodeURIComponent(ids.slice(0, 6).join('|'))}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKIDATA_TIMEOUT_MS),
      headers: { 'User-Agent': FROG_UA },
    })
    if (!res.ok) return []
    const data = (await res.json()) as {
      entities?: Record<string, { claims?: Record<string, { mainsnak?: { datavalue?: { value?: { id?: string } } } }[]> }>
    }
    const out = new Set<string>()
    for (const ent of Object.values(data.entities ?? {})) {
      for (const prop of ['P279', 'P31']) {
        for (const claim of ent.claims?.[prop] ?? []) {
          const id = claim.mainsnak?.datavalue?.value?.id
          if (typeof id === 'string') out.add(id)
        }
      }
    }
    return [...out]
  } catch {
    return []
  }
}

// Нормализация для словарного сравнения: нижний регистр, ё→е, снятие
// комбинируемых акцентов-ударений. Викисловарь пишет «пока́» с ударением
// (U+0301 после «а») — без снятия «пока́» не сравнилась бы с «пока».
function dictNorm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .trim()
}

// Секции «Перевод» страницы русского слова: сырые куски вики-текста каждого
// блока (у омонимов блоков несколько — перевод годится из любого).
// null — сеть не ответила (воркер повторит тик); [] — страница есть, но секции
// для этого языка нет (проверить перевод нечем).
// Страница ищется с ё-вариантом: игрок пишет «небоскреб», а в Викисловаре
// статья называется «небоскрёб» (action=parse сам redirects не перебирает ё).
async function ruWiktionaryTranslationSections(ru: string, lang: string): Promise<string[] | null> {
  try {
    const fetchSections = async (title: string): Promise<string[] | null | 'miss'> => {
      const url =
        'https://ru.wiktionary.org/w/api.php?action=parse&format=json&prop=wikitext' +
        `&redirects=1&page=${encodeURIComponent(title)}`
      const res = await fetch(url, {
        signal: AbortSignal.timeout(WIKTIONARY_TIMEOUT_MS),
        headers: { 'User-Agent': FROG_UA },
      })
      if (!res.ok) return null
      const data = (await res.json()) as { parse?: { wikitext?: { '*': string } } }
      const wikitext = data.parse?.wikitext?.['*'] ?? ''
      if (!wikitext) return 'miss' // страницы нет (редиректы не помогли)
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
    }
    const titles = ru.includes('е') ? [ru, ru.replaceAll('е', 'ё')] : [ru]
    let last: string[] | null | 'miss' = null
    for (const title of titles) {
      last = await fetchSections(title)
      if (last !== null && last !== 'miss') return last // секторы найдены
      if (last === null) return null // сеть не ответила — не теряем пару
      // 'miss' — пробуем следующий вариант написания (ё)
    }
    return last === 'miss' ? null : last // «страницы нет вообще» трактуем как сбой сети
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

// Проверка перевода по «Перевод»-блоку русского слова (с плюральной
// толерантностью: «shoes» сравнивается и с «shoe»):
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
    targets.add(deplural(norm))
  }
  const wordNorm = dictNorm(word)
  const candidates = new Set<string>([wordNorm, wordNorm.replace(/[\s-]+/g, ''), deplural(wordNorm)])
  candidates.add(deplural(wordNorm).replace(/[\s-]+/g, ''))
  const hit = [...candidates].some((c) => targets.has(c))
  return hit ? true : false
}

// ─── Википедия: межъязыковая ссылка как последний аргумент перевода ──────────
// Викисловарь в Перевод-блоке перечисляет НЕ ВСЕ синонимы: у «обувь» секция en
// содержит только «footwear», а игрок сдал «shoes». Википедия связывает понятия:
// ru-статья «Обувь» имеет en-langlink «Footwear», а «shoes» на en.wikipedia
// редиректится в «Shoe» — сравниваем канонические названия статей.
//   true      — оба слова ведут в одну статью (перевод подтверждён)
//   false     — обе статьи найдены, но это разные понятия (перевод отвергнут)
//   null      — статьи/языка нет, сеть не ответила — судить нечем
const WIKIPEDIA_TIMEOUT_MS = 6_000

async function ruWikipediaLanglink(ru: string, lang: string): Promise<string | null> {
  try {
    const fetchOne = async (title: string): Promise<string | null | 'miss'> => {
      const url =
        'https://ru.wikipedia.org/w/api.php?action=query&prop=langlinks&format=json&redirects=1' +
        `&lllimit=500&lllang=${encodeURIComponent(lang)}&titles=${encodeURIComponent(title)}`
      const res = await fetch(url, {
        signal: AbortSignal.timeout(WIKIPEDIA_TIMEOUT_MS),
        headers: { 'User-Agent': FROG_UA },
      })
      if (!res.ok) return null
      const data = (await res.json()) as {
        query?: { pages?: Record<string, { missing?: string; langlinks?: ({ lang: string; title?: string; '*': string })[] }> }
      }
      const pages = Object.values(data.query?.pages ?? {})
      if (pages.length === 0) return 'miss'
      if (pages.some((p) => p.missing)) return 'miss'
      for (const p of pages) {
        for (const ll of p.langlinks ?? []) {
          const t = ll.title ?? ll['*']
          if (t) return t
        }
      }
      return 'miss' // статьи нет (или межъязыковой ссылки нет)
    }
    const titles = ru.includes('е') ? [ru, ru.replaceAll('е', 'ё')] : [ru]
    for (const title of titles) {
      const r = await fetchOne(title)
      if (typeof r === 'string') return r
      if (r === null) return null // сеть не ответила
      // 'miss' — пробуем следующий вариант
    }
    return null
  } catch {
    return null
  }
}

// Каноническое название статьи <lang>.wikipedia.org для слова (редиректы
// разворачиваются: «shoes» → «Shoe»); null — статьи нет или сеть не ответила
async function wikipediaResolvedTitle(lang: string, term: string): Promise<string | null> {
  try {
    const url =
      `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1` +
      `&titles=${encodeURIComponent(term)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKIPEDIA_TIMEOUT_MS),
      headers: { 'User-Agent': FROG_UA },
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { missing?: string; title?: string }> }
    }
    const pages = Object.values(data.query?.pages ?? {})
    if (pages.length === 0) return null
    for (const p of pages) {
      if (!p.missing && p.title) return p.title
    }
    return null
  } catch {
    return null
  }
}

async function wikipediaLanglinkConfirm(ru: string, word: string, lang: string): Promise<boolean | null> {
  const [link, title] = await Promise.all([ruWikipediaLanglink(ru, lang), wikipediaResolvedTitle(lang, word)])
  if (link === null || title === null) return null
  return dictNorm(link) === dictNorm(title)
}

// Обратная проверка перевода по en.wiktionary — последний шанс после Википедии.
// ru-Викисловарь неполон: в Перевод-блоке «пока» для en перечислены только
// while/till/so far — «bye» там НЕТ, и верная пара отлетала с «Перевод не
// подходит». А en-статья «bye» честно перечисляет Russian: пока, бай-бай,
// чао… Ищем Russian-строки в Translations-блоках статьи изучаемого слова
// (en.wiktionary — крупнейший, статьи есть и для неанглийских слов).
// Только ПОЗИТИВНАЯ: отсутствие слова в en-Translations — не отказ (словари
// неполны в обе стороны), поэтому в обратную сторону подтверждение — редкий
// подарок, а не основание для вердикта.
//   true  — русское слово стоит в Russian-переводах изучаемого слова
//   false — подтвердить не удалось (страницы/секции/слова нет — НЕ отказ)
//   null  — сеть не ответила (воркер повторит тик)
async function reverseTranslationConfirm(ru: string, word: string): Promise<boolean | null> {
  try {
    const url =
      'https://en.wiktionary.org/w/api.php?action=parse&format=json&prop=wikitext' +
      `&redirects=1&page=${encodeURIComponent(word)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKTIONARY_TIMEOUT_MS),
      headers: { 'User-Agent': FROG_UA },
    })
    if (!res.ok) return null
    const data = (await res.json()) as { parse?: { wikitext?: { '*': string } } }
    const wikitext = data.parse?.wikitext?.['*'] ?? ''
    if (!wikitext) return false // статьи нет — подтвердить нечем
    // Translations-блоки: у омонимов их несколько (bye — существительное и
    // междометие); русский перевод годится из любого блока
    const russianSegments: string[] = []
    for (const chunk of wikitext.split(/^=+\s*Translations\s*=+\s*$/m).slice(1)) {
      const endMatch = chunk.search(/^=[^=]/m) // следующий заголовок любого уровня
      const block = endMatch >= 0 ? chunk.slice(0, endMatch) : chunk
      // строка-пуля «* Russian: {{t+|ru|пока}}, ...» (Old Russian / Russian
      // Sign Language не совпадают — двоеточие стоит сразу после «Russian»)
      for (const m of block.matchAll(/\*\s*Russian\s*:\s*([^\n]+)/gi)) {
        russianSegments.push(m[1])
      }
    }
    if (russianSegments.length === 0) return false
    const targets = new Set<string>()
    for (const raw of extractWikiWords(russianSegments.join(' '))) {
      const norm = dictNorm(raw)
      targets.add(norm)
      targets.add(norm.replace(/[\s-]+/g, ''))
      targets.add(deplural(norm))
      targets.add(deplural(norm).replace(/[\s-]+/g, ''))
    }
    const ruNorm = dictNorm(ru)
    const candidates = new Set<string>([
      ruNorm,
      ruNorm.replace(/[\s-]+/g, ''),
      deplural(ruNorm),
      deplural(ruNorm).replace(/[\s-]+/g, ''),
    ])
    // однобуквенные русские слова («я», «в») через обратную проверку не
    // подтверждаем — слишком легко поймать случайный шум
    return [...candidates].some((c) => c.length > 1 && targets.has(c))
  } catch {
    return null
  }
}

// Офлайн-проверка пары (без LLM). Экспортируется и для воркера: когда LLM
// недоступен, он проверяет весь батч ПАРАЛЛЕЛЬНО здесь.
//
// Ступени (первая же подтвердившая — вердикт):
//   0. Существование обоих слов (Викисловарь, регистр/ё-варианты).
//   1. Wikidata: ОБЩАЯ сущность («кошка» и «gato» = Q146) ИЛИ родство в один
//      хоп (shoe Q22676 — подвид footwear Q161928 «обувь»; ботинки Q3203538 →
//      shoe Q22676). Это ловит синонимы, которых нет в Перевод-блоке.
//   2. Перевод-блок русского слова (с плюральной толерантностью «shoes»≈«shoe»).
//   3. Википедия-langlink: ru-статья слова и статья слова на языке лягушки
//      ведут в одно название (редиректы разворачиваются).
//   4. Обратный перевод: en-статья изучаемого слова в Translations перечисляет
//      русское слово («bye» → Russian: пока…). ru-Викисловарь неполон —
//      в Перевод-блоке «пока» слова «bye» нет вовсе.
//   5. Блок есть, но слово не подтвердил никто (и Википедия с обратным
//      переводом молчат) — bad_pair; секции перевода нет вовсе / фразы без
//      страниц — принимаем по существованию.
export async function offlineValidatePair(ru: string, word: string, lang: string): Promise<PairVerdict | null> {
  const [ruWhole, ruOk, wordOk] = await Promise.all([
    wiktionaryHasPageLoose('ru.wiktionary.org', ru),
    wiktionaryHasWord('ru.wiktionary.org', ru),
    wiktionaryHasWord(`${lang}.wiktionary.org`, word),
  ])
  if (ruOk === null || wordOk === null) return null // сеть тоже недоступна
  if (!ruOk || !wordOk) {
    void cachePair({ ru, word, lang }, false, negNote('not_word'))
    return { verdict: 'not_word', message: 'Такого слова не существует!' }
  }

  // Перевод №1: Wikidata — общая сущность или подвид/частный случай в один хоп
  const [ruIds, wordIds] = await Promise.all([wikidataQIds(ru, 'ru'), wikidataQIds(word, lang)])
  const ruIdSet = new Set(ruIds)
  const wordIdSet = new Set(wordIds)
  const direct = ruIds.some((id) => wordIdSet.has(id))
  if (!direct && ruIds.length > 0 && wordIds.length > 0) {
    const [ruParents, wordParents] = await Promise.all([wikidataParents(ruIds), wikidataParents(wordIds)])
    const related =
      ruParents.some((p) => wordIdSet.has(p)) || wordParents.some((p) => ruIdSet.has(p))
    if (related) {
      void cachePair({ ru, word, lang }, true, 'офлайн-проверка')
      return { verdict: 'valid' }
    }
  }
  if (direct) {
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
    if (hasWord === false || hasWord === 'nodata') {
      // Блок перевода не подтвердил: пробуем Википедию (связывает синонимы:
      // «обувь» → en-langlink «Footwear», «shoes» → редирект «Shoe»)
      const wiki = await wikipediaLanglinkConfirm(ru, word, lang)
      if (wiki === true) {
        void cachePair({ ru, word, lang }, true, 'офлайн-проверка')
        return { verdict: 'valid' }
      }
      if (wiki === false || hasWord === false) {
        // Последний шанс перед отказом — обратный перевод по en.wiktionary:
        // ru-Перевод-блок неполон («bye» у «пока» в нём отсутствует, а в
        // en-статье «bye» Russian: пока, бай-бай — есть)
        const reverse = await reverseTranslationConfirm(ru, word)
        if (reverse === true) {
          void cachePair({ ru, word, lang }, true, 'офлайн-проверка')
          return { verdict: 'valid' }
        }
        if (reverse === null) return null // сеть не ответила — не теряем пару
        // Оба слова существуют, но перевод не подтвердился никем:
        // «небоскреб — perro» (обе статьи есть — и это разные понятия)
        void cachePair({ ru, word, lang }, false, negNote('bad_pair'))
        return { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
      }
      // wiki === null и секции перевода для языка нет вовсе: судить нечем —
      // доверяем существованию обоих слов (старое поведение для 'nodata')
    }
    if (hasWord === null) {
      // Сеть не ответила посреди проверки — вердикта нет, воркер повторит тик
      return null
    }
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
    let verdict = await finalizeVerdict(answer, { ru, word, lang })
    // Упрямый «Перевод не подходит» от модели (два запроса подряд) — не финал:
    // LLM капризничает и на заведомо верных парах («книга — libro»,
    // «пока — bye»). Офлайн-пайплайн (Wikidata/Перевод-блок/Википедия/обратный
    // перевод) перепроверяет — если он подтвердил, верим ему, а не модели.
    if (verdict.verdict === 'bad_pair') {
      const offline = await offlineValidatePair(ru, word, lang).catch(() => null)
      if (offline) verdict = offline
    }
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
  tzOffset?: number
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

  // Сколько НОВЫХ слов сегодня ещё можно скормить. god-режим снимает лимит;
  // у обычной лягушки лимит — новая часть рациона (newWordsGoal), повторы
  // идут отдельным потоком (лгушка сама предлагает слова из списка)
  let slots = current.godUnlocked
    ? Number.MAX_SAFE_INTEGER
    : Math.max(0, Math.max(0, current.newWordsGoal) - current.fedToday)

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
      rejected.push({
        a,
        b,
        status: 'INVALID',
        message:
          current.repeatGoal > 0 && current.repeatedToday < current.repeatGoal && fedWordsOf(current).length > 0
            ? 'Новые слова на сегодня закончились! Повтори слова из списка — лягушка ждёт свои повторные.'
            : 'Новые слова на сегодня закончились — лягушка сыта и ждёт прихода Оли.',
      })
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

  // Пары встали в очередь — будим фоновый воркер (ленивый старт + немедленный
  // тик: не ждём ближайшего интервала, пара берётся в проверку за миллисекунды)
  if (queued.length > 0) {
    const { ensureFrogCheckWorker, kickFrogCheckWorker } = await import('./frog-check-worker')
    ensureFrogCheckWorker()
    kickFrogCheckWorker()
  }

  const message = queued.length === 0
    ? rationRejected > 0
      ? 'Новые слова на сегодня закончились — повторяй слова из списка!'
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
  tzOffset?: number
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
    // Новая часть рациона: лимит по newWordsGoal (повторы идут отдельно). god-режим
    // снимает лимит новых слов (но не влияет на повторы).
    if (!freshDay.godUnlocked && freshDay.fedToday >= Math.max(0, freshDay.newWordsGoal)) {
      return {
        status: 'INVALID',
        note: freshDay.repeatGoal > 0 && freshDay.repeatedToday < freshDay.repeatGoal
          ? 'Новые слова на сегодня закончились! Повтори слова из списка — лягушка ждёт свои повторные.'
          : 'Новые слова на сегодня закончились — лягушка сыта и ждёт прихода Оли.',
        owned: true,
      }
    }
    const nextFed: Prisma.InputJsonValue[] = [
      // Статистика повторов существующих слов СОХРАНЯЕМ (c/w/streak/due/last):
      // раньше перезапись стирала её — расписание повторов сбрасывалось при каждом
      // кормлении, и одни и те же слова ходили по кругу день за днём.
      ...eatenNow.map(fedWordToJson),
      // Только что скормленное слово — со сроком НА ЗАВТРА: в тот же день, когда
      // слово появилось, оно для повторения не предлагается (раньше отсутствующий
      // due трактовался как «должно с 1-го дня», и свежую пару сразу давали повторить).
      { ru: check.ru, en: check.word, day: freshDay.dayNumber, due: freshDay.dayNumber + 1 },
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
      // Единый прогресс слова: скормленное слово появляется в словаре игрока
      // (уровень 1, ближайший повтор через 30 сек). Не фатально для кормления.
      void ensureWordStudied(check.playerId, current.lang, check.word)
      break
    }
  }
  if (!updated) {
    return { status: 'INVALID', note: 'Не удалось применить слово — попробуй ещё раз.', owned: true }
  }

  // Рацион дня закрыт этим словом (новые + повторы) — ставим отметку выполнения:
  // смена дня будет судить по ней, а не по счётчикам (честно при «висевшей»
  // смене дня и деплоях новых правил).
  if (!updated.godUnlocked && updated.fedToday >= Math.max(0, current.newWordsGoal) && repeatsSatisfied(current)) {
    await db.frogEscape
      .update({
        where: { id: updated.id },
        data: { doneDayKey: frogLocalDayKey(Date.now(), current.tzOffsetMinutes) },
      })
      .catch(() => undefined)
  }

  // Разблокированный режим (god-кнопка): выполненный день засчитывается сразу.
  // Мержим «выпускной» стартового забега: если bootstrap-день закрылся god-режимом,
  // цели тоже переключаются на обычную схему (иначе repeatGoal=0 висел бы вечно).
  if (updated.godUnlocked && updated.fedToday >= updated.dailyNorm) {
    const grad = bootstrapGraduation(current)
    await db.frogEscape.update({
      where: { id: updated.id },
      data: {
        dayNumber: { increment: 1 },
        fedToday: 0,
        repeatedToday: 0,
        repeatNow: Prisma.JsonNull,
        escapes: { increment: 1 },
        ...grad,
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

// День забега и «съедено сегодня» по общему числу слов словаря: ищем первый день,
// чья КУМУЛЯТИВНАЯ норма (повторы + новые цели игрока) покрывает n слов.
// Норма теперь фиксированная (без «+1 каждый день»), поэтому день = n / норма.
export function frogDayFromTotalWords(
  n: number,
  norm = FROG_DEFAULT_REPEAT_GOAL + FROG_DEFAULT_NEW_WORDS_GOAL,
): { dayNumber: number; fedToday: number; dailyNorm: number } {
  const perDay = Math.max(1, norm)
  const dayNumber = Math.max(1, Math.ceil(n / perDay))
  const cumulative = (dayNumber - 1) * perDay
  return { dayNumber, fedToday: Math.max(0, n - cumulative), dailyNorm: perDay }
}

// Переразметка дней скормленных слов под новый забег: слова идут по порядку,
// каждый день вмещает ровно «норма» слов (как если бы их скормили заново).
// Статистика повторов слов сохраняется — она нужна планировщику повторений.
function redistributeFedDays(words: FrogFedWord[], norm = FROG_DEFAULT_REPEAT_GOAL + FROG_DEFAULT_NEW_WORDS_GOAL): FrogFedWord[] {
  const perDay = Math.max(1, norm)
  const out: FrogFedWord[] = []
  let day = 1
  let capacity = perDay
  for (const w of words) {
    while (capacity <= 0) {
      day++
      capacity = perDay
    }
    out.push({ ...w, day })
    capacity--
  }
  return out
}

// Воскрешение: оставшиеся слова словаря становятся новым забегом. Новых слов
// сегодня докармливать не нужно — день начинается уже сытым по новой части,
// повторы предлагаются сразу.
async function resurrectFrog(row: FrogRow, tz: number): Promise<FrogRow> {
  const kept = fedWordsOf(row)
  const total = kept.length
  const norm = frogDailyNormOf(row.repeatGoal, row.newWordsGoal)
  const { dayNumber, fedToday } = frogDayFromTotalWords(total, norm)
  const fedWords = redistributeFedDays(kept, norm)
  return db.frogEscape.update({
    where: { id: row.id },
    data: {
      alive: true,
      dayNumber,
      dailyNorm: norm,
      fedToday,
      repeatedToday: 0,
      repeatNow: Prisma.JsonNull,
      totalWords: total,
      fedWords: fedWords as unknown as Prisma.InputJsonValue,
      lastDayKey: frogLocalDayKey(Date.now(), tz),
      ritualQueue: [],
      ritualTotal: 0,
      ritualBurned: 0,
      extendMinutes: 0, // воскрешение — новая жизнь начинается ровно в полночь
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
  tzOffset?: number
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
  const tz = tzOf(params.tzOffset, row.tzOffsetMinutes)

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
        // Статистика повторов уцелевших слов сохраняется (сгоревшее слово исчезает
        // вместе со своей статистикой — оно вычтено фильтром выше)
        fedWords: keptFed.map(fedWordToJson) as unknown as Prisma.InputJsonValue,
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

// ─── Ежедневное повторение слов (повторная часть рациона) ────────────────────
// Лягушка сама предлагает слово из списка игрока: проблемные — чаще (ошибки
// поднимают приоритет, из-за ошибки слово возвращается уже завтра), верные
// ответы растягивают интервал (серия 1→2→4→8→16 дней — как в ГалИНКЕ).
// Верный ответ — +1 к повторам дня и XP; ошибка — повтор НЕ засчитан, лягушка
// сразу даёт ДРУГОЕ слово; пропуск — без штрафа.

// Ключ пары для сопоставления словарных записей (порядок сторон не важен)
function repeatWordKey(w: { ru: string; en: string }): string {
  return `${squashKey(w.ru)}|${squashKey(w.en)}`
}

// Вес слова в выборе повторения: больше вес — чаще показывается. Ошибочные
// (w), просроченные (due позади дня) и давно не показанные (last/day далеко)
// слова поднимаются в приоритете — честная ротация вместо «одних и тех же слов
// изо дня в день».
function repeatWordWeight(w: FrogFedWord, dayNumber: number): number {
  const sinceShown = w.last !== undefined ? dayNumber - w.last : dayNumber - w.day + 1
  return (
    1 +
    (w.w ?? 0) * 1.5 + // ошибочные — чаще
    Math.max(0, dayNumber - (w.due ?? 1)) * 1.5 + // просроченные — чаще
    Math.min(5, Math.max(0, sinceShown)) // давно не показанные — чаще
  )
}

// Взвешенный случайный выбор (Math.random): слово с весом 3 выпадает втрое
// чаще слова с весом 1
function weightedPick(list: FrogFedWord[], dayNumber: number): FrogFedWord | null {
  if (list.length === 0) return null
  const weights = list.map((w) => repeatWordWeight(w, dayNumber))
  let roll = Math.random() * weights.reduce((sum, weight) => sum + weight, 0)
  for (let i = 0; i < list.length; i++) {
    roll -= weights[i]
    if (roll <= 0) return list[i]
  }
  return list[list.length - 1]
}

// Выбор следующего слова для предъявления — ВЗВЕШЕННАЯ РОТАЦИЯ, в три группы:
//   1) должные, ещё не показанные сегодня (due <= день и last !== день) — основная;
//   2) должные, уже показанные сегодня (last === день) — когда все должные показаны;
//   3) недолжные (due > день) — фолбэк (что-то предложить всегда, как раньше).
// Внутри группы решает вес: ошибочные, просроченные и давно не показанные — чаще.
// excludeKey — слово, которое только что было на экране (ошибка/пропуск):
// даём ДРУГОЕ слово, если есть из чего выбрать.
function pickRepeatWord(pool: FrogFedWord[], dayNumber: number, excludeKey?: string): FrogFedWord | null {
  const candidates = excludeKey ? pool.filter((w) => repeatWordKey(w) !== excludeKey) : pool
  if (candidates.length === 0) return null
  const dueNotShownToday = candidates.filter((w) => (w.due ?? 1) <= dayNumber && w.last !== dayNumber)
  const dueShownToday = candidates.filter((w) => (w.due ?? 1) <= dayNumber && w.last === dayNumber)
  const notDue = candidates.filter((w) => (w.due ?? 1) > dayNumber)
  return (
    weightedPick(dueNotShownToday, dayNumber) ??
    weightedPick(dueShownToday, dayNumber) ??
    weightedPick(notDue, dayNumber)
  )
}

// Случайная сторона предъявления: то русское — вводи перевод, то иностранное —
// вводи русский (как в обряде)
function randomRepeatDir(): FrogRepeatDir {
  return Math.random() < 0.5 ? 'RU2EN' : 'EN2RU'
}

// Омоглифы: автозамена/не та раскладка вставляют русские буквы, визуально
// неотличимые от латинских («livеs» с кириллической «е») — сравниваем и так
const REPEAT_HOMOGLYPHS: Record<string, string> = {
  а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', к: 'k', м: 'm', о: 'o', р: 'p', т: 't', х: 'x', у: 'y',
}
function homoglyphKey(s: string): string {
  return squashKey(s.replace(/[авсенкмортху]/g, (ch) => REPEAT_HOMOGLYPHS[ch] ?? ch))
}

export interface FrogRepeatActionParams {
  playerId: string
  name?: string
  avatar?: string
  tzOffset?: number
  frogId?: string | null
  op: 'answer' | 'skip' | 'next'
  answer?: string
}

export async function frogRepeatAction(params: FrogRepeatActionParams): Promise<FrogRepeatResult> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
  })
  const dtoStats = toPublicPlayerDto(stats)
  const row = await resolveFrogRow(params.playerId, params.frogId)
  if (!row) {
    return { status: 'DEAD', message: 'Сначала заведи лягушку!', wasCorrect: null, expected: null, word: null, state: null, stats: dtoStats }
  }
  const { row: current } = await resolveDay(row, Date.now())
  const stateDto = frogStateDto(current)
  if (!current.alive) {
    return { status: 'DEAD', message: 'Лягушка погибла от кринжа! Начни новый забег или проведи обряд.', wasCorrect: null, expected: null, word: null, state: stateDto, stats: dtoStats }
  }
  if (rationDoneOf(current)) {
    return { status: 'RATION_DONE', message: '🍽️ Рацион выполнен — лягушка сыта и ждёт прихода Оли.', wasCorrect: null, expected: null, word: null, state: stateDto, stats: dtoStats }
  }

  const pool = fedWordsOf(current)
  if (pool.length === 0) {
    return {
      status: 'EMPTY',
      message: 'Сначала покорми лягушку новыми словами — повторять пока нечего.',
      wasCorrect: null,
      expected: null,
      word: null,
      state: stateDto,
      stats: dtoStats,
    }
  }
  if (repeatsSatisfied(current)) {
    return { status: 'DONE', message: '✅ Повторы на сегодня выполнены! Остались только новые слова.', wasCorrect: null, expected: null, word: null, state: stateDto, stats: dtoStats }
  }

  // ── Ответ на предъявленное слово ──
  if (params.op === 'answer') {
    const presented = repeatNowOf(current)
    if (!presented) {
      // Ничего не предъявлено (перезагрузка/устаревший клиент) — предъявляем слово
      const next = pickRepeatWord(pool, current.dayNumber)
      const word = next ? { ru: next.ru, en: next.en, dir: randomRepeatDir() } : null
      const updated = await db.frogEscape.update({
        where: { id: current.id },
        data: { repeatNow: word ? (word as unknown as Prisma.InputJsonValue) : Prisma.JsonNull },
      })
      return { status: 'STARTED', message: 'Слово предъявлено — введи перевод.', wasCorrect: null, expected: null, word, state: frogStateDto(updated), stats: dtoStats }
    }

    const dirRuToTarget = presented.dir !== 'EN2RU'
    const expected = dirRuToTarget ? presented.en : presented.ru
    const answerRaw = String(params.answer ?? '')
    if (!answerRaw.trim()) {
      return { status: 'STARTED', message: dirRuToTarget ? 'Перевод — словами языка лягушки.' : 'Перевод — кириллицей.', wasCorrect: null, expected: null, word: presented, state: stateDto, stats: dtoStats }
    }
    const given = dirRuToTarget ? normWordSide(answerRaw) : normRuSide(answerRaw)
    if (!given) {
      return { status: 'STARTED', message: dirRuToTarget ? 'Перевод — словами языка лягушки.' : 'Перевод — кириллицей.', wasCorrect: null, expected: null, word: presented, state: stateDto, stats: dtoStats }
    }
    let correct = squashKey(given) === squashKey(expected) || homoglyphKey(given) === homoglyphKey(expected)
    if (!correct) {
      // Синонимы: проверяем пару как при кормлении. Проверка недоступна — ответ
      // НЕ считается ошибкой (повтор повтору рознь): попробуй ещё раз позже.
      const verdict = dirRuToTarget
        ? await validatePair(presented.ru, given, current.lang)
        : await validatePair(given, presented.en, current.lang)
      if (verdict.verdict === 'down') {
        return { status: 'STARTED', message: verdict.message, wasCorrect: null, expected: null, word: presented, state: stateDto, stats: dtoStats }
      }
      correct = verdict.verdict === 'valid'
    }

    // Обновляем статистику слова в словаре забега (CAS не нужен: поле правит
    // только владелец с этой же лягушки, конкурентные повторы одной пары — миска одна)
    const presentedKey = repeatWordKey(presented)
    const nextPool = pool.map((w) => {
      if (repeatWordKey(w) !== presentedKey) return w
      if (correct) {
        const streak = (w.streak ?? 0) + 1
        return {
          ...w,
          c: (w.c ?? 0) + 1,
          streak,
          // Верный ответ растягивает интервал: слово показывают РЕЖЕ
          due: current.dayNumber + frogRepeatIntervalDays(streak),
          // Отметка «показано сегодня» — для честной ротации
          last: current.dayNumber,
        }
      }
      // Ошибка: серия обнуляется, слово вернётся уже завтра (и — в первую очередь)
      return { ...w, w: (w.w ?? 0) + 1, streak: 0, due: current.dayNumber + 1, last: current.dayNumber }
    })
    // fedWordToJson: базовые поля всегда, статистика — только когда есть
    // (перезапись не сбрасывает расписание слов, которых повтор не касался)
    const nextPoolJson = nextPool.map(fedWordToJson) as unknown as Prisma.InputJsonValue

    if (!correct) {
      // Единый прогресс слова: детерминированный провал (очки в ноль / уровень −1)
      void punishWordMistake(params.playerId, current.lang, presented.en)
      // Ошибка: повтор НЕ засчитан — даём ДРУГОЕ слово (ошибочное исключаем из
      // выбора, если есть альтернативы; вернётся уже сегодня позже или завтра)
      const next = pickRepeatWord(pool, current.dayNumber, presentedKey)
      const nextWord = next ? { ru: next.ru, en: next.en, dir: randomRepeatDir() } : null
      const updated = await db.frogEscape.update({
        where: { id: current.id },
        data: {
          fedWords: nextPoolJson,
          repeatNow: nextWord ? (nextWord as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      })
      return {
        status: 'WRONG',
        message: `Неверно — правильный ответ: «${expected}». Повтор не засчитан, лягушка даёт другое слово!`,
        wasCorrect: false,
        expected,
        word: nextWord,
        state: frogStateDto(updated),
        stats: dtoStats,
      }
    }

    // Верный ответ: +1 повтор дня + XP; повторы закончились — предъявление снимаем
    const repeatedToday = current.repeatedToday + 1
    const repeatsNowDone = repeatedToday >= current.repeatGoal
    const nextWord = repeatsNowDone
      ? null
      : (() => {
          const next = pickRepeatWord(nextPool, current.dayNumber, presentedKey)
          return next ? { ru: next.ru, en: next.en, dir: randomRepeatDir() } : null
        })()
    const updated = await db.frogEscape.update({
      where: { id: current.id },
      data: {
        fedWords: nextPoolJson,
        repeatedToday,
        repeatNow: nextWord ? (nextWord as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        // Повторы закрыли рацион дня (новые уже скормлены) — отметка выполнения
        ...(repeatsNowDone &&
        !current.godUnlocked &&
        current.fedToday >= Math.max(0, current.newWordsGoal)
          ? { doneDayKey: frogLocalDayKey(Date.now(), current.tzOffsetMinutes) }
          : {}),
      },
    })
    await db.playerStats
      .update({
        where: { id: params.playerId },
        data: { xp: { increment: FROG_XP_PER_REPEAT }, totalXp: { increment: FROG_XP_PER_REPEAT }, lastSeen: new Date() },
      })
      .catch(() => undefined)
    // Единый прогресс слова: верный повтор в «Побеге» = +1 балл (уровень растёт —
    // слово реже попадается). Не фатально для повтора.
    void creditWordRepeat(params.playerId, current.lang, presented.en)
    return {
      status: repeatsNowDone ? 'DONE' : 'CORRECT',
      message: repeatsNowDone ? `✅ Верно! Повторы на сегодня выполнены (${repeatedToday} из ${current.repeatGoal})!` : `✓ Верно! Повтор ${repeatedToday} из ${current.repeatGoal}.`,
      wasCorrect: true,
      expected,
      word: nextWord,
      state: frogStateDto(updated),
      stats: dtoStats,
    }
  }

  // ── Пропуск (без штрафа) или «дай слово» ──
  const presented = repeatNowOf(current)
  const excludeKey = params.op === 'skip' && presented ? repeatWordKey(presented) : undefined
  const next = pickRepeatWord(pool, current.dayNumber, excludeKey)
  const nextWord = next ? { ru: next.ru, en: next.en, dir: randomRepeatDir() } : null
  // Показанное слово помечаем «показано сегодня» (last = день): без отметки
  // пропуск/перелистывание не отодвигали бы слово — лягушка предлагала бы его снова
  const presentedPoolJson = presented
    ? (pool
        .map((w) => (repeatWordKey(w) === repeatWordKey(presented) ? { ...w, last: current.dayNumber } : w))
        .map(fedWordToJson) as unknown as Prisma.InputJsonValue)
    : undefined
  const updated = await db.frogEscape.update({
    where: { id: current.id },
    data: {
      repeatNow: nextWord ? (nextWord as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      ...(presentedPoolJson ? { fedWords: presentedPoolJson } : {}),
    },
  })
  return {
    status: 'STARTED',
    message: nextWord ? 'Новое слово — введи перевод.' : 'Слов больше нет — повторы на сегодня закрыты!',
    wasCorrect: null,
    expected: null,
    word: nextWord,
    state: frogStateDto(updated),
    stats: dtoStats,
  }
}

// ─── Удаление лягушки (владелец или god) ─────────────────────────────────────
// Удаляем лягушку целиком: строку забега и её очередь проверок слов (FrogWordCheck
// не связана FK — чистим вручную, иначе мусор висит в воркере). Необратимо.
async function deleteFrogRow(row: { id: string }): Promise<void> {
  await db.frogWordCheck.deleteMany({ where: { frogId: row.id } })
  await db.frogEscape.delete({ where: { id: row.id } })
}

export async function deleteFrog(params: { playerId: string; frogId: string }): Promise<void> {
  const row = await db.frogEscape.findUnique({ where: { id: params.frogId } })
  if (!row || row.playerId !== params.playerId) {
    throw new FrogError('Лягушка не найдена')
  }
  await deleteFrogRow(row)
}

// ─── God-операции с лягушкой другого игрока ──────────────────────────────
// Вызывается из /api/frog/god (права проверяются там):
//   • rename — сменить имя лягушки любому игроку (активной/первой);
//   • unlock/lock — снять/вернуть дневной лимит: при unlock выполненные дни
//     засчитываются сразу, и игрок вводит первые 10 слов, потом 11, 12 и т.д. подряд;
//   • extend — одноразовая отсрочка +1 час: судный день (ролловер) наступает
//     не в 00:00, а в 01:00 — успеет закрыть рацион «сегодня». На следующий
//     день НЕ действует: при любом ролловере extendMinutes сбрасывается в 0;
//   • cancel_extend — отменить отсрочку до её срабатывания;
//   • resurrect — мгновенное воскрешение погибшей лягушки (без обряда);
//   • delete — удалить лягушку целиком (забег, слова, очередь проверок).
export type FrogGodActionResult =
  | { ok: true; state: FrogStateDto }
  | { ok: false; error: string }

export async function godFrogAction(params: {
  targetPlayerId: string
  action: 'rename' | 'unlock' | 'lock' | 'extend' | 'cancel_extend' | 'resurrect' | 'delete'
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
  if (params.action === 'extend') {
    if (!row.alive) {
      return { ok: false, error: 'Лягушка погибла — отсрочка не спасёт. Сначала «Воскресить».' }
    }
    const updated = await db.frogEscape.update({
      where: { id: row.id },
      data: { extendMinutes: FROG_EXTEND_MINUTES },
    })
    return { ok: true, state: frogStateDto(updated) }
  }
  if (params.action === 'cancel_extend') {
    const updated = await db.frogEscape.update({
      where: { id: row.id },
      data: { extendMinutes: 0 },
    })
    return { ok: true, state: frogStateDto(updated) }
  }
  if (params.action === 'resurrect') {
    if (row.alive) return { ok: true, state: frogStateDto(row) } // уже жива
    const updated = await resurrectFrog(row, tzOf(undefined, row.tzOffsetMinutes))
    return { ok: true, state: frogStateDto(updated) }
  }
  if (params.action === 'delete') {
    await deleteFrogRow(row)
    // Лягушки больше нет — возвращаем её последнее состояние как памятку;
    // клиент после такого ответа перезагружает список лягушек.
    return { ok: true, state: frogStateDto(row) }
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
