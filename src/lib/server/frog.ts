import { db } from '@/lib/db'
import type { Prisma } from '@prisma/client'
import { ensurePlayer, toPublicPlayerDto, type PlayerStatsDto } from './players'
import {
  FROG_DAILY_BASE,
  FROG_XP_PER_WORD,
  frogLocalDayKey,
  frogNormForDay,
  type FrogFedWord,
  type FrogRitualDir,
  type FrogRitualDto,
  type FrogRitualStatus,
  type FrogRitualWord,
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
    ritual: ritualDtoOf(row),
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
  ritual: null,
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
}): Promise<{ state: FrogStateDto; rollover: FrogRollover; stats: PlayerStatsDto }> {
  const { stats } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    tzOffset: params.tzOffset,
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
    // ── Атомарное создание без INSERT-гонки ──
    // Раньше: findUnique→create — гонка двух параллельных первых запросов (две
    // вкладки) делала INSERT с одним playerId дважды, второй падал с 23505/P2002
    // (duplicate key) и писал ошибку в лог Supabase. upsert({ where: { playerId } })
    // тоже не спасает: Prisma нативный ON CONFLICT компилирует только для where
    // по первичному ключу @id, а по вторичному уникальному полю — фолбэк
    // SELECT→INSERT, под гонкой всё ещё дублирующий INSERT.
    // Решение: createMany + skipDuplicates — это ОДИН атомарный INSERT …
    // ON CONFLICT DO NOTHING (без указания цели — ловит конфликт по любому
    // уникальному индексу): дубликат невозможен ни при какой конкуренции,
    // проигравший гонку просто вернёт уже заведённую живую лягушку.
    await db.frogEscape.createMany({
      data: [
        {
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
          // Явно задаём JSON-колонку обряда: SQLite-дефолт [] материализуется пустой
          // строкой, на которой типизированные чтения падают (см. normalizeJsonColumns)
          ritualQueue: [],
        },
      ],
      skipDuplicates: true,
    })
    const created = await db.frogEscape.findUniqueOrThrow({ where: { playerId: params.playerId } })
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

function cleanFrogName(raw: string): string {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  return (s || 'Лягушка').slice(0, 60)
}

// ─── Восстановление лягушки из клиентского бэкапа ────────────────────────────
// Вызывается, когда у игрока в БД ещё нет лягушки (файл базы пересоздан деплоем),
// а клиент прислал сохранённый снапшот. Все поля чистятся и зажимаются в разумные
// пределы: бэкап приходит из localStorage, доверять ему полностью нельзя.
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
  /** Оба слова — словарные начальные формы (инфинитив, им. падеж ед.ч., базовая форма) */
  ruLemma: boolean
  enLemma: boolean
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
    'You are a strict bilingual dictionary validator for a language-learning game.',
    'A player claims this vocabulary pair: RUSSIAN word/phrase -> ENGLISH word/phrase.',
    `RUSSIAN: "${ru}"`,
    `ENGLISH: "${en}"`,
    'The input is usually a single word, but it can also be a legitimate multi-word expression (e.g. collocations, set phrases like "морской котик" -> "seal", "временный комитет" -> "interim committee", "morning star"). Judge the expression as a whole, not word by word.',
    'STRICT RULES of this game:',
    '- Only DICTIONARY BASE FORMS are accepted. Russian: nouns in singular nominative ("стол", NOT "столом", "столы", "стола"), verbs in infinitive ("делать", NOT "делает", "делал", "делая"), adjectives in masculine singular ("красивый", NOT "красивая", "красивому"). English: verb base form ("go", NOT "goes", "going", "went"), noun singular ("cat", NOT "cats"), adjective base ("big", NOT "bigger").',
    '- PROPER NOUNS are forbidden: first names (иван, анна, john), cities (москва, london), countries, months/days, brands, languages as names. Even if written in lowercase, recognize proper nouns and reject them. Common nouns (кот, city) are fine.',
    '- Abbreviations, made-up strings and gibberish are forbidden.',
    'Decide:',
    '1. ruExists: is this a real Russian word or set phrase? Slang and common-noun phrases are allowed; made-up strings are not.',
    '2. enExists: is this a real English word or set phrase?',
    '3. isPair: is the English entry a correct translation of the Russian entry in at least one common meaning? Synonyms and close equivalents are OK; unrelated words are not.',
    '4. ruLemma: is the RUSSIAN entry in dictionary base form (see STRICT RULES)?',
    '5. enLemma: is the ENGLISH entry in dictionary base form?',
    '6. properNoun: is either entry a proper noun?',
    'Never reveal or suggest the correct translation — the player must recall it themselves.',
    strictJson
      ? 'Reply with ONLY a JSON object and nothing else: {"ruExists":boolean,"enExists":boolean,"isPair":boolean,"ruLemma":boolean,"enLemma":boolean,"properNoun":boolean}'
      : 'Answer with a tiny JSON object: {"ruExists":boolean,"enExists":boolean,"isPair":boolean,"ruLemma":boolean,"enLemma":boolean,"properNoun":boolean} — no prose, no markdown fences.',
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
      // Поля строгих правил: старые ответы LLM без них считаем «мягкими»
      // (начальная форма ок, имя собственное не обнаружено)
      ruLemma: raw.ruLemma === undefined ? true : bool(raw.ruLemma),
      enLemma: raw.enLemma === undefined ? true : bool(raw.enLemma),
      properNoun: bool(raw.properNoun),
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

// ─── Офлайн-проверка без LLM (Wiktionary) ─────────────────────────────────────
// Нужна на хостингах, где Z.ai-SDK недоступен (Render и любой другой VPS):
// LLM-валидация там падала с «Проверка слов недоступна», и лягушка умирала.
// Фолбэк: проверяем существование слов через открытые API Викисловаря
// (ru.wiktionary.org для русского, en.wiktionary.org для английского).
// Это лучшая проверка «слово существует», но строгие правила (начальная форма,
// запрет имён собственных) в офлайне не определить — это делает LLM, когда доступен.

const WIKTIONARY_TIMEOUT_MS = 6_000

async function wiktionaryHasPage(host: string, title: string): Promise<boolean | null> {
  try {
    const url = `https://${host}/w/api.php?action=query&format=json&redirects=1&titles=${encodeURIComponent(title)}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(WIKTIONARY_TIMEOUT_MS),
      // Wikimedia требует описательный User-Agent с контактами — без него 403
      headers: {
        'User-Agent': 'PobegFrogGame/1.0 (https://github.com/Heropaladin/pobeg-site; frog-word-validator)',
      },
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

async function offlineValidatePair(ru: string, en: string): Promise<PairVerdict | null> {
  const [ruOk, enOk] = await Promise.all([
    wiktionaryHasWord('ru.wiktionary.org', ru),
    wiktionaryHasWord('en.wiktionary.org', en),
  ])
  if (ruOk === null || enOk === null) return null // сеть тоже недоступна
  if (ruOk && enOk) {
    await db.frogWordPair.create({ data: { ru, en, valid: true, note: 'офлайн-проверка' } }).catch(() => undefined)
    return { verdict: 'valid' }
  }
  await db.frogWordPair.create({ data: { ru, en, valid: false, note: 'слово не найдено (офлайн)' } }).catch(() => undefined)
  return { verdict: 'not_word', message: 'Такого слова не существует!' }
}

// Проверка пары: кэш → LLM → офлайн-фолбэк (Wiktionary) → кэширование результата
export async function validatePair(ru: string, en: string): Promise<PairVerdict> {
  const cached = await db.frogWordPair.findUnique({
    where: { ru_en: { ru, en } },
  }).catch(() => null)
  if (cached) {
    if (cached.valid) return { verdict: 'valid' }
    // Негативный вердикт не вечный: через сутки перепроверяем.
    const age = Date.now() - cached.createdAt.getTime()
    if (age > NEGATIVE_CACHE_TTL_MS) {
      await db.frogWordPair.delete({ where: { id: cached.id } }).catch(() => undefined)
    } else if (cached.note.includes('перевод')) {
      // Подсказывать перевод нельзя — игрок должен вспомнить его сам
      return { verdict: 'bad_pair', message: 'Перевод не подходит. Исправь пару и попробуй снова.' }
    } else if (cached.note.includes('имя собственное')) {
      return { verdict: 'not_word', message: 'Имена собственные не подходят: лягушка ест нарицательные слова (кот, а не Иван)!' }
    } else if (cached.note.includes('начальная форма')) {
      return { verdict: 'not_word', message: 'Лягушка ест слова только в начальной форме: делать, а не «делает»; стол, а не «столом»!' }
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

  // Строгие правила: имя собственное или не начальная форма — отказ с понятной причиной
  if (answer && answer.ruExists && answer.enExists && answer.isPair) {
    if (answer.properNoun) {
      await db.frogWordPair.create({ data: { ru, en, valid: false, note: 'имя собственное' } }).catch(() => undefined)
      return {
        verdict: 'not_word',
        message: 'Имена собственные не подходят: лягушка ест нарицательные слова (кот, а не Иван)!',
      }
    }
    if (!answer.ruLemma || !answer.enLemma) {
      await db.frogWordPair.create({ data: { ru, en, valid: false, note: 'не начальная форма' } }).catch(() => undefined)
      return {
        verdict: 'not_word',
        message: 'Лягушка ест слова только в начальной форме: делать, а не «делает»; стол, а не «столом»!',
      }
    }
    await db.frogWordPair
      .create({ data: { ru, en, valid: true, note: '' } })
      .catch(() => undefined)
    return { verdict: 'valid' }
  }

  // LLM недоступен (нет конфига/сети/таймауты) — офлайн-проверка через Викисловарь
  if (!answer) {
    const offline = await offlineValidatePair(ru, en).catch(() => null)
    if (offline) return offline
    return {
      verdict: 'down',
      message: 'Проверка слов недоступна. Лягушка подождёт — попробуй скормить слово чуть позже.',
    }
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

// ─── Обряд воскрешения ──────────────────────────────────────────────────────────────
// Лягушка погибла — игрок может вспомнить скормленные слова и вернуть питомца.
// Слова предлагаются по одному вразнобой (случайный порядок и направление:
// то русское — вводи английский, то английское — вводи русский). Верный ответ
// спасает слово, ошибка — СЖИГАЕТ его навсегда (скормить заново можно будет
// позже, как новое слово). Когда очередь пуста, лягушка воскрешается, а день
// забега вычисляется из оставшихся слов: столько дней они «покрывают» по нормам
// (день 1 — 10 слов, день 2 — еще 11, день 3 — еще 12…), с того дня игрок и
// продолжает: 30 слов → день 3 с 30/33, осталось скормить 3 до сыта.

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
    where: { playerId: row.playerId },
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
}

export interface FrogRitualActionResult {
  status: FrogRitualStatus
  message: string
  state: FrogStateDto | null
  stats: PlayerStatsDto | null
}

// Нормализация ответа игрока — как в normalizePair, но для одной стороны.
// Пробелы сохраняем («морской котик» — легитимное слово), регистр и ё→е приводим.
function normRuSide(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[«»"'.,!?;:()]+/g, '')
    .replaceAll('ё', 'е')
    .replace(/\s+/g, ' ')
    .trim()
}
function normEnSide(raw: string): string {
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
  const row = await db.frogEscape.findUnique({ where: { playerId: params.playerId } })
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
      where: { playerId: params.playerId },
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
      where: { playerId: params.playerId },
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
  const dirRuToEn = current.dir !== 'EN2RU'
  const given = dirRuToEn ? normEnSide(answerRaw) : normRuSide(answerRaw)
  if (!given) {
    return { status: 'STARTED', message: dirRuToEn ? 'Перевод — латиницей.' : 'Перевод — кириллицей.', state: frogStateDto(row), stats: dtoStats }
  }
  const expected = dirRuToEn ? current.en : current.ru
  let correct = squashKey(given) === squashKey(expected)
  if (!correct) {
    // Синонимы: проверяем пару как при кормлении. LLM недоступен — слово НЕ горит
    // (проверка вернёт «down», игрок попробует еще раз позже).
    const verdict = dirRuToEn
      ? await validatePair(current.ru, given)
      : await validatePair(given, current.en)
    if (verdict.verdict === 'down') {
      return { status: 'VALIDATION_DOWN', message: verdict.message, state: frogStateDto(row), stats: dtoStats }
    }
    correct = verdict.verdict === 'valid'
  }

  const nextQueue = queue.slice(1)
  if (!correct) {
    // Слово сгорает: выбрасываем из словаря забега НАВСЕГДА (и из очереди обряда)
    const burnedRu = current.ru
    const burnedEn = current.en
    const keptFed = fedWordsOf(row).filter((w) => !(squashKey(w.ru) === squashKey(burnedRu) && squashKey(w.en) === squashKey(burnedEn)))
    const updated = await db.frogEscape.update({
      where: { playerId: params.playerId },
      data: {
        fedWords: keptFed.map((w) => ({ ru: w.ru, en: w.en, day: w.day })) as unknown as Prisma.InputJsonValue,
        ritualQueue: nextQueue as unknown as Prisma.InputJsonValue,
        ritualBurned: { increment: 1 },
      },
    })
    if (nextQueue.length === 0) {
      const revived = await resurrectFrog(updated, tz)
      return { status: 'RESURRECTED', message: `Обряд завершен! «${burnedEn}» сгорело, но лягушка воскресла.`, state: frogStateDto(revived), stats: dtoStats }
    }
    return {
      status: 'BURNED',
      message: `Слово «${dirRuToEn ? burnedRu : burnedEn}» сгорело в пламени обряда!`,
      state: frogStateDto(updated),
      stats: dtoStats,
    }
  }

  // Слово спасено: убираем из очереди (в словаре оно и остаётся)
  const updated = await db.frogEscape.update({
    where: { playerId: params.playerId },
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
