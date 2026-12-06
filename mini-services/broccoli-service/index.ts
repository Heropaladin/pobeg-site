// броуГалли (экс-«БРОкколи диета от Галлины») — кооперативная мини-игра на 2 игроков (tower defense).
// Два игрока останавливают выпечку на конвеерах, вводя перевод слова.
// Каждая булочка, доехавшая до лягушки: +1000 ккал. 30 000 ккал — ожирение и проигрыш.
// Пережить все волны — победа.
//
// Подключение: io('/?XTransformPort=3004') через шлюз, path '/' — НЕ менять.

import { createServer, type Server as HttpServer } from 'http'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Server } from 'socket.io'
import { isTextAnswerCorrect } from './answer-match'

const PORT = 3004

// ---------------------------------------------------------------------------
// Константы баланса (можно переопределить env для быстрых тестов)
// ---------------------------------------------------------------------------

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
// Порт Next-приложения: в standalone-режиме всегда 3000; при встраивании в
// server.js (Render) весь сервер слушает $PORT — API доступен на нём же.
const APP_PORT = Number(process.env.APP_INTERNAL_PORT || process.env.PORT || 3000)
const UNITS_API_BASE = `http://localhost:${APP_PORT}/api`
const FETCH_TIMEOUT_MS = 15_000
const TICK_MS = 150
const COUNTDOWN_MS = 3_000
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000
const ROOM_MAX_AGE_MS = 3 * 60 * 60 * 1000
const FINISHED_TTL_MS = 30 * 60 * 1000
const DISCONNECT_GRACE_MS = 45_000 // ждём переподключения (телефон в фоне, обрыв сети)
const WRONG_COOLDOWN_MS = 400

const MAX_CALORIES = Number(process.env.BROCCOLI_MAX_CAL ?? 30_000)
const CAL_PER_PASTRY = 1000
const TOTAL_WAVES = Math.max(1, Math.min(30, Number(process.env.BROCCOLI_WAVES ?? 10)))

// Выпечки в волне: волна 1 → 4, волна 10 → 12 (legacy-кривая — для комнат
// без кастомного «слов в волне», восстановленных со старым снапшотом)
const WAVE_COUNTS = [4, 5, 6, 6, 7, 8, 9, 10, 11, 12]
const BASE_TRAVEL_MS = 15_000 // дефолт: волна 1 едет до лягушки 15 секунд
const INTERMISSION_MS = 3_500

// Сложность: 3 базовых пресета (клиент может прислать и полностью свои значения,
// всё клампится на сервере). wordsPerWave — выпечек в волне; lanes — конвееры
// (2/4/6); baseTravelMs — время первой волны до центра; speedupPercent —
// на столько % быстрее каждая следующая волна.
const DIFFICULTY_PRESETS = {
  easy: { wordsPerWave: 4, lanes: 2, baseTravelMs: 22_000, speedupPercent: 8 },
  medium: { wordsPerWave: 6, lanes: 4, baseTravelMs: 15_000, speedupPercent: 10 },
  hard: { wordsPerWave: 9, lanes: 6, baseTravelMs: 11_000, speedupPercent: 14 },
}

// Спавн: интервал между словами привязан ко времени поездки — слова равномерно
// заполняют конвееры, как бы ни менялась скорость от волны к волне.
const SPAWN_TRAVEL_SHARE = 0.26 // интервал ≈ 26% времени поездки
const SPAWN_MIN_MS = 1_200 // пол плотности: слова не чаще чем раз в 1.2с
const SPAWN_MAX_MS = 5_200 // потолок: лёгкий режим не превращается в засыпание
const TRAVEL_FLOOR_MS = 3_000 // булочка не едет быстрее 3с — успеть прочитать

// Зазор на конвеере: новое слово ставится на линию только если ближайшее слово
// на ней уже проехало MIN_LANE_GAP арены — слова не слипаются и не идут подряд.
// 0.75 покрывает чип до 30cqw на горизонтальном конвеере (центры дальше
// полширины двух чипов: 0.30/0.47 = 0.64 + запас) и высоту wrapper'а
// с эмодзи и 3-строчным чипом (~81px) на вертикали десктопа 4:3:
// 0.75 × 0.47 × 0.75 = 92px арены — эмодзи и текст не перекрываются.
const MIN_LANE_GAP = 0.75
const LANE_RETRY_MS = 600 // если все линии заняты — повторяем через полсекунды

// Rubber-banding: живая подстройка под текущую игру.
const RUBBER_ACTIVE_LIMIT = 6 // столько булочек одновременно на арене — притормозим спавн
const RUBBER_PAUSE_MS = 1_800 // передышка при заторе, чтобы разгрести лавину
const PERFECT_WAVE_MUL = 0.93 // волна без единой потери → следующая чуть плотнее
const STRUGGLE_WAVE_MUL = 1.12 // много съедено → волну поласковее
const STRUGGLE_EATEN = 3 // порог «игрокам тяжело» (съеденных за волну)
const HARD_INTERVAL_FLOOR_MS = 1_500 // абсолютный пол интервала с учётом бонусов

const PASTRY_EMOJI = ['🥐', '🧁', '🍩', '🍪', '🥖', '🍰', '🥨', '🎂']

// XP за игру: каждая спасённая булочка = 1 XP (начисляется в основном приложении)
const XP_PER_SAVED = 1

// Адаптивные веса слов: на правильные ответы слово попадается реже,
// на пропуски (лягуха съела) — чаще, чтобы проблемные слова тренировались.
const WEIGHT_MIN = 0.3 // пол веса «выученного» слова
const WEIGHT_MAX = 3 // потолок веса «проблемного» слова
const WEIGHT_DOWN = 0.55 // множитель за правильный ответ
const WEIGHT_UP = 1.5 // множитель за пропуск

// ---------------------------------------------------------------------------
// Типы
// ---------------------------------------------------------------------------

// Дорожки нумеруются по кругу от верхней (0) по часовой: угол дорожки =
// lane * 360 / lanes. Поддерживаются 2, 4 или 6 конвееров (настройка комнаты).
type Lane = number
type Difficulty = 'easy' | 'medium' | 'hard' | 'custom'
type Ack = (response: Record<string, unknown>) => void

interface GameWord {
  term: string
  translation: string // варианты склеены через «|» — isTextAnswerCorrect засчитает любой
}

// Разделители вариантов перевода в поле редактора: запятая, точка с запятой,
// «|», а также « / » (слэш с пробелами; «и/или» без пробелов не трогаем).
const TRANSLATION_SPLIT_RE = /[,;|]|\s\/\s/g

// Разбирает строку перевода на отдельные варианты (без пустых и дублей)
function translationVariants(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of String(raw ?? '').split(TRANSLATION_SPLIT_RE)) {
    const v = part.trim().replace(/\s+/g, ' ')
    const key = v.toLowerCase()
    if (!v || seen.has(key)) continue
    seen.add(key)
    out.push(v)
  }
  return out
}

// Варианты в «|»-виде для проверки ответа
function joinVariants(raw: string, extraAlts: string[] = []): string {
  const all = [...translationVariants(raw), ...extraAlts.map((a) => a.trim()).filter(Boolean)]
  const seen = new Set<string>()
  const uniq: string[] = []
  for (const v of all) {
    const key = v.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    uniq.push(v)
  }
  return uniq.join('|')
}

// Красивый вид вариантов для всплывающих подсказок: «больной / болен»
function prettyTranslation(v: string): string {
  return String(v ?? '').split('|').filter(Boolean).join(' / ')
}

// --- обмен с основным приложением (server-to-server) ------------------------
async function apiPost(path: string, body: unknown, timeoutMs = 8000): Promise<{ ok: boolean; data: any }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${UNITS_API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, data }
  } finally {
    clearTimeout(timer)
  }
}

interface BroccoliPlayer {
  playerId: string
  name: string
  avatar: string
  frame: string // рамка аватара из магазина (для панелей в углах арены)
  level: number // уровень игрока на момент входа (для панелей в углах арены)
  slot: 1 | 2
  socketId: string
  destroyed: number
  wrongAt: number // последний неверный ответ (антиспам)
  xpAwarded: boolean // XP за спасённые булочки уже начислен (защита от двойного начисления)
}

interface Pastry {
  id: string
  term: string
  translation: string
  wordIdx: number // индекс слова в room.words — для адаптивных весов
  lane: Lane
  emoji: string
  spawnedAt: number
  travelMs: number
}

interface RoomSettings {
  courseName: string
  courseEmoji: string
  unitTitles: string[]
  totalWaves: number
  difficulty: Difficulty // пресет сложности или «свой» режим
  wordsPerWave: number // выпечек в волне (0 → legacy-кривая)
  lanes: number // конвееры: 2 | 4 | 6
  baseTravelMs: number // время первой волны доехать до центра
  speedupPercent: number // на сколько % быстрее каждая следующая волна
}

interface Room {
  code: string
  status: 'WAITING' | 'ACTIVE' | 'FINISHED'
  settings: RoomSettings
  words: GameWord[]
  wordWeights: number[] // адаптивный вес каждого слова (выше — чаще попадается)
  bag: number[] // перемешанные индексы слов — без повторов, пока не кончатся
  players: BroccoliPlayer[]
  pastries: Pastry[]
  calories: number
  wave: number // 0 — до старта, 1..N — во время игры
  waveState: 'idle' | 'spawning' | 'clearing' | 'intermission'
  spawnedInWave: number
  nextSpawnAt: number
  intermissionUntil: number
  eatenInWave: number // съедено лягухой в текущей волне (rubber-band)
  perfectStreak: number // волн подряд без потерь
  intervalMul: number // множитель интервала спавна текущей волны (rubber-band)
  throttled: boolean // включён анти-затор (слишком много булочек на арене)
  pastrySeq: number
  startedAt?: number
  finishedAt?: number
  outcome: 'victory' | 'obesity' | null
  epoch: number
  createdAt: number
}

// ---------------------------------------------------------------------------
// In-memory state
// ---------------------------------------------------------------------------

const rooms = new Map<string, Room>()
const socketSessions = new Map<string, { code: string; playerId: string }>()

// ---------------------------------------------------------------------------
// HTTP + socket.io
//
// Два режима запуска:
// 1) standalone (bun index.ts, старый z.ai-шлюз): собственный httpServer на
//    порту 3004, автостарт в конце файла, path '/' (пути гейтвейта).
// 2) embedded (SOCKET_EMBEDDED=1, server.js на Render): вызывающий передаёт
//    готовый socket.io `io`, уже прикреплённый к ТОМУ ЖЕ http-серверу, что и
//    Next.js — один порт на всё (Render-совместимость).
// Логика обработчиков и снапшоты комнат в обоих режимах идентичны.
// ---------------------------------------------------------------------------

export interface BroccoliServiceOptions {
  httpServer?: HttpServer
  io?: Server
}

export function startBroccoliService(opts: BroccoliServiceOptions = {}) {
  const httpServer: HttpServer | undefined = opts.io ? undefined : opts.httpServer ?? createServer()
  const io = opts.io ?? new Server(httpServer!, {
    path: '/',
    cors: { origin: '*', methods: ['GET', 'POST'] },
    pingTimeout: 60_000,
    pingInterval: 25_000,
  })

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function safeAck(ack: unknown, ok: boolean, error?: string, data?: Record<string, unknown>): void {
  if (typeof ack !== 'function') return
  try {
    if (ok) ack({ ok: true, ...(data ?? {}) })
    else ack({ ok: false, error })
  } catch (err) {
    console.error('[broccoli] failed to send ack:', err)
  }
}

function generateRoomCode(): string {
  let code = ''
  do {
    code = ''
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]
    }
  } while (rooms.has(code))
  return code
}

// Список дорожек комнаты (2, 4 или 6)
function laneIds(lanes: number): Lane[] {
  const n = lanes === 2 || lanes === 6 ? lanes : 4
  return Array.from({ length: n }, (_, i) => i)
}

// Сколько выпечки в волне: кастом «слов в волне» или legacy-кривая
function waveCountFor(room: Room, wave: number): number {
  if (room.settings.wordsPerWave >= 1) return room.settings.wordsPerWave
  if (wave <= WAVE_COUNTS.length) return WAVE_COUNTS[wave - 1]
  return Math.min(14, 4 + Math.floor(wave * 0.85))
}

// Время поездки волны: базовое время, каждая следующая волна быстрее на
// speedupPercent (сложные проценты: 15с → +10% → 13.5с → 12.15с …), пол 3с
function travelMsFor(room: Room, wave: number): number {
  const base = room.settings.baseTravelMs > 0 ? room.settings.baseTravelMs : BASE_TRAVEL_MS
  const speedup = room.settings.speedupPercent > 0 ? room.settings.speedupPercent / 100 : 0
  return Math.max(TRAVEL_FLOOR_MS, Math.round(base * Math.pow(1 - speedup, Math.max(0, wave - 1))))
}

// Относительная скорость волны (для HUD): во сколько раз быстрее первой волны
function speedMulFor(room: Room, wave: number): number {
  const base = room.settings.baseTravelMs > 0 ? room.settings.baseTravelMs : BASE_TRAVEL_MS
  return Math.max(1, Math.round((base / travelMsFor(room, wave)) * 100) / 100)
}

// Интервал между словами: доля времени поездки с rubber-band множителем —
// слова равномерно распределяются по конвеерам на любой скорости
function spawnIntervalFor(room: Room, wave: number, intervalMul = 1): number {
  const base = Math.min(
    SPAWN_MAX_MS,
    Math.max(SPAWN_MIN_MS, Math.round(travelMsFor(room, wave) * SPAWN_TRAVEL_SHARE)),
  )
  return Math.round(Math.max(HARD_INTERVAL_FLOOR_MS, base * intervalMul))
}

// Слова из юнитов: server-to-server запрос к основному приложению
async function fetchWordsForUnits(unitIds: string[]): Promise<{
  words: GameWord[]
  unitTitles: string[]
  courseName: string
  courseEmoji: string
} | null> {
  const words: GameWord[] = []
  const unitTitles: string[] = []
  let courseName = ''
  let courseEmoji = ''
  for (const unitId of unitIds) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    try {
      const res = await fetch(`${UNITS_API_BASE}/units/${encodeURIComponent(unitId)}`, {
        signal: controller.signal,
      })
      if (!res.ok) throw new Error(`units API HTTP ${res.status}`)
      const data = await res.json()
      const unit = data?.unit
      if (!unit) throw new Error('units API: пустой ответ')
      unitTitles.push(String(unit.title ?? ''))
      if (!courseName) {
        courseName = String(unit.course?.name ?? '')
        courseEmoji = String(unit.course?.emoji ?? '')
      }
      const list = Array.isArray(unit.words) ? unit.words : []
      for (const w of list) {
        const term = String(w?.term ?? '').trim()
        const translation = String(w?.translation ?? '').trim()
        const joined = joinVariants(translation)
        if (term && joined) words.push({ term, translation: joined })
      }
    } catch (err) {
      console.error(`[broccoli] failed to fetch unit ${unitId}:`, err)
      return null
    } finally {
      clearTimeout(timer)
    }
  }
  return { words, unitTitles, courseName, courseEmoji }
}

// Слова из пользовательского списка броуГалли: server-to-server запрос
async function fetchWordsForList(listId: string): Promise<{
  words: GameWord[]
  listName: string
  listEmoji: string
} | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(`${UNITS_API_BASE}/broccoli-lists/${encodeURIComponent(listId)}`, {
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`broccoli-lists API HTTP ${res.status}`)
    const data = await res.json()
    const list = data?.list
    if (!list) throw new Error('broccoli-lists API: пустой ответ')
    const words: GameWord[] = []
    const rows = Array.isArray(list.words) ? list.words : []
    for (const w of rows) {
      const term = String(w?.term ?? '').trim()
      const translation = String(w?.translation ?? '').trim()
      const altsRaw = Array.isArray(w?.altTranslations) ? w.altTranslations : String(w?.altTranslations ?? '').split('|')
      const joined = joinVariants(translation, altsRaw.map((a: unknown) => String(a ?? '')))
      if (term && joined) words.push({ term, translation: joined })
    }
    return {
      words,
      listName: String(list.name ?? 'Мой список').trim() || 'Мой список',
      listEmoji: String(list.emoji ?? '🥦').trim() || '🥦',
    }
  } catch (err) {
    console.error(`[broccoli] failed to fetch broccoli list ${listId}:`, err)
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Следующее слово: взвешенный «мешок» — сложные слова (много пропусков) едут чаще,
// выученные (правильные ответы) — реже. Без повторов, пока мешок не опустеет,
// и по возможности не берём слово, которое уже едет по конвееру.
function refillBag(room: Room): void {
  const pool = room.words.map((_, i) => i)
  const out: number[] = []
  while (pool.length > 0) {
    const total = pool.reduce((s, i) => s + room.wordWeights[i], 0)
    let r = Math.random() * total
    let k = pool.length - 1
    for (let j = 0; j < pool.length; j++) {
      r -= room.wordWeights[pool[j]]
      if (r <= 0) {
        k = j
        break
      }
    }
    out.push(pool[k])
    pool.splice(k, 1)
  }
  room.bag = out
}

function pickWord(room: Room): { word: GameWord; idx: number } {
  if (room.bag.length === 0) refillBag(room)
  const activeTerms = new Set(room.pastries.map((p) => p.term))
  for (let tries = 0; tries < room.bag.length; tries++) {
    const idx = room.bag.shift() as number
    const word = room.words[idx]
    if (word && !activeTerms.has(word.term)) return { word, idx }
    room.bag.push(idx)
  }
  const idx = room.bag.shift() ?? 0
  return { word: room.words[idx] ?? room.words[0], idx }
}

// Слово отвечено правильно — будет попадаться реже
function dampWord(room: Room, idx: number): void {
  const w = room.wordWeights[idx] ?? 1
  room.wordWeights[idx] = Math.max(WEIGHT_MIN, w * WEIGHT_DOWN)
}

// Слово пропущено (лягуха съела) — будет попадаться чаще
function boostWord(room: Room, idx: number): void {
  const w = room.wordWeights[idx] ?? 1
  room.wordWeights[idx] = Math.min(WEIGHT_MAX, w * WEIGHT_UP)
}

// Линия с наибольшим свободным местом у входа: новое слово ставится только на
// ту полосу, где ближайшее слово уже проехало MIN_LANE_GAP арены.
// Возвращаем null, если свободных линий нет — спавн откладывается.
function pickLane(room: Room, now: number): Lane | null {
  const empty: Lane[] = []
  const usable: { lane: Lane; space: number }[] = []
  for (const lane of laneIds(room.settings.lanes)) {
    let nearest = Infinity
    for (const p of room.pastries) {
      if (p.lane !== lane) continue
      const progress = Math.min(1, (now - p.spawnedAt) / p.travelMs)
      if (progress < nearest) nearest = progress
    }
    if (nearest === Infinity) empty.push(lane)
    else if (nearest >= MIN_LANE_GAP) usable.push({ lane, space: nearest })
  }
  if (empty.length > 0) return empty[Math.floor(Math.random() * empty.length)]
  if (usable.length === 0) return null
  const maxSpace = Math.max(...usable.map((u) => u.space))
  const best = usable.filter((u) => u.space >= maxSpace - 0.05)
  return best[Math.floor(Math.random() * best.length)].lane
}

function spawnPastry(room: Room, now: number, lane: Lane): void {
  const { word, idx } = pickWord(room)
  room.pastrySeq += 1
  const pastry: Pastry = {
    id: `p${room.pastrySeq}-${now.toString(36)}`,
    term: word.term,
    translation: word.translation,
    wordIdx: idx,
    lane,
    emoji: PASTRY_EMOJI[Math.floor(Math.random() * PASTRY_EMOJI.length)],
    spawnedAt: now,
    travelMs: travelMsFor(room, room.wave),
  }
  room.pastries.push(pastry)
  room.spawnedInWave += 1
}

function playersPayload(room: Room) {
  return room.players.map((p) => ({
    playerId: p.playerId,
    name: p.name,
    avatar: p.avatar,
    frame: p.frame ?? '',
    level: p.level,
    slot: p.slot,
    destroyed: p.destroyed,
    xp: p.destroyed * XP_PER_SAVED,
  }))
}

function lobbyPayload(room: Room) {
  return {
    code: room.code,
    status: room.status,
    settings: room.settings,
    players: playersPayload(room),
  }
}

function emitLobby(room: Room): void {
  io.to(room.code).emit('broccoli:lobby', { room: lobbyPayload(room) })
}

function snapshotPayload(room: Room, now: number) {
  return {
    calories: room.calories,
    maxCalories: MAX_CALORIES,
    calPerPastry: CAL_PER_PASTRY,
    wave: room.wave,
    totalWaves: room.settings.totalWaves,
    difficulty: room.settings.difficulty,
    lanes: room.settings.lanes,
    speedMul: Number(speedMulFor(room, room.wave).toFixed(2)),
    travelMs: travelMsFor(room, room.wave),
    waveState: room.waveState,
    intermissionMsLeft:
      room.waveState === 'intermission' ? Math.max(0, room.intermissionUntil - now) : 0,
    spawnedInWave: room.spawnedInWave,
    waveTotal: waveCountFor(room, room.wave),
    spawnIntervalMs: spawnIntervalFor(room, room.wave, room.intervalMul),
    activeWords: room.pastries.length,
    throttled: room.throttled,
    pastries: room.pastries.map((p) => ({
      id: p.id,
      term: p.term,
      lane: p.lane,
      emoji: p.emoji,
      spawnedAt: p.spawnedAt,
      travelMs: p.travelMs,
      progress: Math.min(0.999, (now - p.spawnedAt) / p.travelMs),
    })),
    players: playersPayload(room),
    startedAt: room.startedAt,
  }
}

function emitState(room: Room): void {
  io.to(room.code).emit('broccoli:state', snapshotPayload(room, Date.now()))
}

// Начислить XP за спасённые булочки (1 XP за булочку) — server-to-server.
// xpAwarded защищает от двойного начисления (финиш + досрочный выход).
async function awardSavedXp(player: BroccoliPlayer): Promise<void> {
  if (player.xpAwarded || player.destroyed <= 0) return
  player.xpAwarded = true
  try {
    const res = await apiPost('/player/earn', {
      playerId: player.playerId,
      name: player.name,
      avatar: player.avatar,
      xp: player.destroyed * XP_PER_SAVED,
    })
    if (!res.ok) {
      player.xpAwarded = false // не начислится — разрешим повтор при следующем случае
      console.error(`[broccoli] xp award failed playerId=${player.playerId}:`, JSON.stringify(res.data))
    } else {
      console.log(`[broccoli] xp awarded playerId=${player.playerId} xp=${player.destroyed * XP_PER_SAVED}`)
    }
  } catch (err) {
    player.xpAwarded = false
    console.error(`[broccoli] xp award error playerId=${player.playerId}:`, err)
  }
}

function finishedPayload(room: Room) {
  return {
    outcome: room.outcome ?? 'obesity',
    calories: room.calories,
    maxCalories: MAX_CALORIES,
    wavesSurvived: room.outcome === 'victory' ? room.settings.totalWaves : room.wave,
    totalWaves: room.settings.totalWaves,
    totalDestroyed: room.players.reduce((acc, p) => acc + p.destroyed, 0),
    players: playersPayload(room),
    settings: room.settings,
    finishedAt: room.finishedAt,
  }
}

function finishGame(room: Room, outcome: 'victory' | 'obesity'): void {
  room.status = 'FINISHED'
  room.finishedAt = Date.now()
  room.outcome = outcome
  room.epoch += 1
  room.pastries = []
  room.waveState = 'idle'
  io.to(room.code).emit('broccoli:finished', finishedPayload(room))
  console.log(
    `[broccoli] finished code=${room.code} outcome=${outcome} calories=${room.calories}`,
  )
  // XP за каждую спасённую булочку — всем участникам, даже при ожирении
  for (const p of room.players) void awardSavedXp(p)
  markSnapshotDirty()
}

// --- основной игровой тик ---------------------------------------------------

function tickRoom(room: Room, now: number): void {
  if (room.status !== 'ACTIVE') return
  markSnapshotDirty() // во время игры состояние меняется каждый тик — снапшот свежий

  // Спавн волны: задержка между словами + зазор на линии + анти-затор
  if (room.waveState === 'spawning') {
    const total = waveCountFor(room, room.wave)
    if (room.spawnedInWave < total && now >= room.nextSpawnAt) {
      if (room.pastries.length >= RUBBER_ACTIVE_LIMIT) {
        // На арене скопилась лавина — даём игрокам время её разгрести
        room.nextSpawnAt = now + RUBBER_PAUSE_MS
        if (!room.throttled) {
          room.throttled = true
          console.log(`[broccoli] rubber-band: spawn paused code=${room.code} active=${room.pastries.length}`)
        }
      } else {
        const lane = pickLane(room, now)
        if (lane === null) {
          // Все линии заняты ближе MIN_LANE_GAP — ждём свободного места,
          // чтобы слова не шли вплотную друг к другу
          room.nextSpawnAt = now + LANE_RETRY_MS
        } else {
          room.throttled = false
          spawnPastry(room, now, lane)
          room.nextSpawnAt = now + spawnIntervalFor(room, room.wave, room.intervalMul)
        }
      }
    }
    if (room.spawnedInWave >= total) room.waveState = 'clearing'
  }

  // Движение выпечки: доехала — лягушка съедает
  const eaten: Pastry[] = []
  for (const p of room.pastries) {
    if (now - p.spawnedAt >= p.travelMs) eaten.push(p)
  }
  if (eaten.length > 0) {
    for (const p of eaten) {
      room.eatenInWave += 1
      room.calories += CAL_PER_PASTRY
      io.to(room.code).emit('broccoli:eaten', {
        pastryId: p.id,
        term: p.term,
        translation: prettyTranslation(p.translation),
        calories: room.calories,
        maxCalories: MAX_CALORIES,
      })
      console.log(`[broccoli] eaten code=${room.code} term="${p.term}" calories=${room.calories}`)
    }
    const eatenIds = new Set(eaten.map((p) => p.id))
    room.pastries = room.pastries.filter((p) => !eatenIds.has(p.id))
    // Слова, доехавшие до лягухи, — проблемные: пусть тренируются чаще
    for (const p of eaten) boostWord(room, p.wordIdx)
    if (room.calories >= MAX_CALORIES) {
      finishGame(room, 'obesity')
      return
    }
  }

  // Волна очищена → пауза → следующая волна, либо победа
  if (room.waveState === 'clearing' && room.pastries.length === 0) {
    if (room.wave >= room.settings.totalWaves) {
      finishGame(room, 'victory')
      return
    }
    // Rubber-band по итогам волны: идеально → чуть плотнее, тяжело → передышка
    const perfect = room.eatenInWave === 0
    let intervalMul = 1
    let breather = false
    if (perfect) {
      room.perfectStreak += 1
      intervalMul = PERFECT_WAVE_MUL - (room.perfectStreak - 1) * 0.04
    } else {
      room.perfectStreak = 0
      if (room.eatenInWave >= STRUGGLE_EATEN) {
        intervalMul = STRUGGLE_WAVE_MUL
        breather = true
      }
    }
    room.intervalMul = Number(Math.max(0.8, intervalMul).toFixed(3))
    room.waveState = 'intermission'
    room.intermissionUntil = now + (breather ? INTERMISSION_MS + 2_000 : INTERMISSION_MS)
    io.to(room.code).emit('broccoli:waveClear', {
      clearedWave: room.wave,
      nextWave: room.wave + 1,
      nextWaveSpeedMul: Number(speedMulFor(room, room.wave + 1).toFixed(2)),
      nextWaveIntervalMs: spawnIntervalFor(room, room.wave + 1, room.intervalMul),
      perfect,
      breather,
      calories: room.calories,
    })
  }
  if (room.waveState === 'intermission' && now >= room.intermissionUntil) {
    room.wave += 1
    room.waveState = 'spawning'
    room.spawnedInWave = 0
    room.eatenInWave = 0
    room.throttled = false
    room.nextSpawnAt = now
    console.log(`[broccoli] wave ${room.wave} started code=${room.code} speed=x${speedMulFor(room, room.wave).toFixed(2)}`)
  }

  emitState(room)
}

// Краш-устойчивость: исключение в одной комнате не должно ронять весь сервис —
// упавший тик логируется, остальные комнаты и следующие тики продолжают работать
const gameTimer = setInterval(() => {
  const now = Date.now()
  for (const room of rooms.values()) {
    try {
      tickRoom(room, now)
    } catch (err) {
      console.error(`[broccoli] tick failed code=${room.code}:`, err)
    }
  }
}, TICK_MS)
gameTimer.unref?.()

// ---------------------------------------------------------------------------
// Leave / disconnect
// ---------------------------------------------------------------------------

function registerSession(socketId: string, code: string, playerId: string): void {
  socketSessions.set(socketId, { code, playerId })
}

function leaveRoom(code: string, playerId: string, socketId?: string): void {
  const room = rooms.get(code)
  if (!room) return
  const player = room.players.find((p) => p.playerId === playerId)
  if (!player) return
  if (socketId && player.socketId && player.socketId !== socketId) return

  player.socketId = ''
  console.log(`[broccoli] socket lost code=${code} playerId=${playerId} (grace ${DISCONNECT_GRACE_MS}ms)`)

  // ВАЖНО: epoch здесь НЕ трогаем — короткий сетевой «блип» (переподключение через
  // шлюз) не должен отменять запущенный отсчёт старта. Если игрок действительно
  // ушёл — grace-таймер ниже снимет его с комнаты и поднимет epoch (отменив отсчёт
  // и ожидание второго игрока).

  setTimeout(() => {
    try {
      handleGraceExpiry(code, playerId)
    } catch (err) {
      console.error(`[broccoli] grace handling failed code=${code} playerId=${playerId}:`, err)
    }
  }, DISCONNECT_GRACE_MS)
}

// Grace-таймер истёк: игрок так и не вернулся — снимаем его с комнаты
function handleGraceExpiry(code: string, playerId: string): void {
  const cur = rooms.get(code)
  if (!cur) return
  const p = cur.players.find((x) => x.playerId === playerId)
  if (!p) return
  if (p.socketId !== '') return // переподключился
  const roomWasActive = cur.status === 'ACTIVE'

  cur.epoch += 1
  cur.players = cur.players.filter((x) => x.playerId !== playerId)
  markSnapshotDirty()

  // Выбывший посреди активной игры всё равно получает XP за уже спасённые булочки
  if (roomWasActive && p.destroyed > 0) void awardSavedXp(p)

  if (cur.players.length === 0) {
    rooms.delete(cur.code)
    markSnapshotDirty()
    console.log(`[broccoli] room deleted (empty) code=${cur.code}`)
    return
  }

  // Кооп: игра продолжается без выбывшего
  if (cur.status === 'WAITING') cur.epoch += 1
  emitLobby(cur)
  if (cur.status === 'ACTIVE') emitState(cur)
  console.log(`[broccoli] player left code=${cur.code} playerId=${playerId}`)
}

// ---------------------------------------------------------------------------
// Socket handlers
// ---------------------------------------------------------------------------

function validatePlayer(player: any): string | null {
  if (!player || typeof player.id !== 'string' || player.id.trim() === '') {
    return 'Некорректные данные игрока'
  }
  if (
    typeof player.name !== 'string' ||
    player.name.trim().length < 1 ||
    player.name.trim().length > 24
  ) {
    return 'Имя игрока должно быть от 1 до 24 символов'
  }
  if (typeof player.avatar !== 'string') return 'Некорректные данные игрока'
  // frame опционален (рамка аватара из магазина — для панелей в углах)
  if (player.frame !== undefined && typeof player.frame !== 'string') return 'Некорректные данные игрока'
  // level опционален (для панелей в углах): некорректное значение -> 1 на стороне сервера
  return null
}

io.on('connection', (socket) => {
  console.log(`[broccoli] socket connected id=${socket.id}`)

  // --- broccoli:create -----------------------------------------------------
  socket.on('broccoli:create', async (payload: any, ack: Ack) => {
    try {
      const playerError = validatePlayer(payload?.player)
      if (playerError) return safeAck(ack, false, playerError)
      const player = payload.player

      // Источник слов: свои списки (несколько сразу — listIds; слова смешиваются),
      // legacy listId или юниты курса (unitIds)
      const listIdsRaw: string[] = Array.isArray(payload?.listIds)
        ? payload.listIds.map((u: any) => String(u).trim()).filter(Boolean)
        : []
      const legacyListId = typeof payload?.listId === 'string' ? payload.listId.trim() : ''
      const unitIds: string[] = Array.isArray(payload?.unitIds)
        ? payload.unitIds.map((u: any) => String(u)).filter(Boolean)
        : []

      let words: GameWord[] = []

      // Сложность и настройки комнаты: пресет или полностью свои значения.
      // Сервер доверяет только диапазонам, не точным значениям клиента.
      const rawCfg = (payload?.settings ?? {}) as Record<string, unknown>
      const diffRaw = String(rawCfg.difficulty ?? 'medium')
      const difficulty: Difficulty =
        diffRaw === 'easy' || diffRaw === 'hard' || diffRaw === 'custom' ? diffRaw : 'medium'
      const preset = DIFFICULTY_PRESETS[difficulty === 'custom' ? 'medium' : difficulty]
      const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
        const n = Math.floor(Number(v))
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
      }
      const lanesRaw = clampNum(rawCfg.lanes, 2, 6, preset.lanes)
      const settings: RoomSettings = {
        courseName: '',
        courseEmoji: '',
        unitTitles: [],
        // Число волн задаёт создатель комнаты (3–30); без значения — глобальный дефолт
        totalWaves: clampNum(rawCfg.totalWaves, 3, 30, TOTAL_WAVES),
        difficulty,
        wordsPerWave: clampNum(rawCfg.wordsPerWave, 3, 20, preset.wordsPerWave),
        lanes: lanesRaw === 2 || lanesRaw === 6 ? lanesRaw : 4,
        baseTravelMs: clampNum(rawCfg.baseTravelSec, 5, 90, preset.baseTravelMs / 1000) * 1000,
        speedupPercent: clampNum(rawCfg.speedupPercent, 0, 40, preset.speedupPercent),
      }

      if (listIdsRaw.length > 0 || legacyListId !== '') {
        const ids = listIdsRaw.length > 0 ? listIdsRaw : [legacyListId]
        const listNames: string[] = []
        const seenTerms = new Set<string>()
        let firstEmoji = ''
        for (const id of ids) {
          const fetched = await fetchWordsForList(id)
          if (!fetched) {
            return safeAck(ack, false, 'Не удалось загрузить список слов. Проверьте, что основное приложение запущено.')
          }
          if (!firstEmoji) firstEmoji = fetched.listEmoji
          listNames.push(fetched.listName)
          for (const w of fetched.words) {
            const key = w.term.toLowerCase()
            if (seenTerms.has(key)) continue
            seenTerms.add(key)
            words.push(w)
          }
        }
        if (words.length < 5) {
          return safeAck(ack, false, 'В выбранных списках слишком мало слов (нужно минимум 5)')
        }
        settings.courseName = ids.length === 1 ? listNames[0] : `Мои списки × ${ids.length}`
        settings.courseEmoji = ids.length === 1 ? firstEmoji : '🥦'
        settings.unitTitles = listNames
      } else {
        if (unitIds.length === 0) return safeAck(ack, false, 'Выберите хотя бы один юнит или список слов')
        const fetched = await fetchWordsForUnits(unitIds)
        if (!fetched) {
          return safeAck(ack, false, 'Не удалось загрузить слова. Проверьте, что основное приложение запущено.')
        }
        if (fetched.words.length < 5) {
          return safeAck(ack, false, 'В выбранных юнитах слишком мало слов (нужно минимум 5)')
        }
        words = fetched.words
        settings.courseName = fetched.courseName
        settings.courseEmoji = fetched.courseEmoji
        settings.unitTitles = fetched.unitTitles
      }

      const code = generateRoomCode()
      const room: Room = {
        code,
        status: 'WAITING',
        settings,
        words,
        wordWeights: words.map(() => 1),
        bag: [],
        players: [
          {
            playerId: String(player.id),
            name: String(player.name).trim(),
            avatar: String(player.avatar),
            frame: typeof player.frame === 'string' ? player.frame : '',
            level: Math.max(1, Math.floor(Number(player.level) || 1)),
            slot: 1,
            socketId: socket.id,
            destroyed: 0,
            wrongAt: 0,
            xpAwarded: false,
          },
        ],
        pastries: [],
        calories: 0,
        wave: 0,
        waveState: 'idle',
        spawnedInWave: 0,
        nextSpawnAt: 0,
        intermissionUntil: 0,
        eatenInWave: 0,
        perfectStreak: 0,
        intervalMul: 1,
        throttled: false,
        pastrySeq: 0,
        startedAt: undefined,
        finishedAt: undefined,
        outcome: null,
        epoch: 0,
        createdAt: Date.now(),
      }
      rooms.set(code, room)
      markSnapshotDirty()
      registerSession(socket.id, code, room.players[0].playerId)
      socket.join(code)
      emitLobby(room)
      console.log(
        `[broccoli] room created code=${code} source=${listIdsRaw.length > 0 ? `lists=${listIdsRaw.length}` : legacyListId !== '' ? 'list=legacy' : `units=${unitIds.length}`} words=${room.words.length} difficulty=${difficulty} lanes=${settings.lanes} wordsPerWave=${settings.wordsPerWave} travel=${settings.baseTravelMs}ms speedup=${settings.speedupPercent}%`,
      )
      safeAck(ack, true, undefined, { code })
    } catch (err) {
      console.error('[broccoli] create failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- broccoli:join -------------------------------------------------------
  socket.on('broccoli:join', async (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Комната не найдена')
      const playerError = validatePlayer(payload?.player)
      if (playerError) return safeAck(ack, false, playerError)
      const player = payload.player
      const playerId = String(player.id)

      // Rejoin (переподключение): обновляем сокет
      const existing = room.players.find((p) => p.playerId === playerId)
      if (existing) {
        existing.socketId = socket.id
        registerSession(socket.id, room.code, existing.playerId)
        socket.join(room.code)
        console.log(`[broccoli] player rejoined code=${room.code} playerId=${existing.playerId}`)
        safeAck(ack, true, undefined, { rejoined: true, status: room.status })
        if (room.status === 'ACTIVE') {
          emitState(room)
        } else if (room.status === 'FINISHED') {
          // Рестарт сервиса: игрок вернулся в завершённый матч — отдаём итог заново
          socket.emit('broccoli:finished', finishedPayload(room))
        } else {
          emitLobby(room)
        }
        return
      }

      if (room.players.length >= 2) return safeAck(ack, false, 'В комнате уже два игрока')
      if (room.status === 'FINISHED') return safeAck(ack, false, 'Игра уже завершена — создайте новую')

      const newPlayer: BroccoliPlayer = {
        playerId,
        name: String(player.name).trim(),
        avatar: String(player.avatar),
        frame: typeof player.frame === 'string' ? player.frame : '',
        level: Math.max(1, Math.floor(Number(player.level) || 1)),
        slot: room.players.some((p) => p.slot === 1) ? 2 : 1,
        socketId: socket.id,
        destroyed: 0,
        wrongAt: 0,
        xpAwarded: false,
      }
      room.players.push(newPlayer)
      markSnapshotDirty()
      registerSession(socket.id, room.code, newPlayer.playerId)
      socket.join(room.code)
      emitLobby(room)
      if (room.status === 'ACTIVE') emitState(room)
      console.log(
        `[broccoli] player joined code=${room.code} playerId=${newPlayer.playerId} name="${newPlayer.name}"`,
      )
      safeAck(ack, true, undefined, { status: room.status })
    } catch (err) {
      console.error('[broccoli] join failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- broccoli:start ------------------------------------------------------
  socket.on('broccoli:start', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Комната не найдена')
      if (room.status !== 'WAITING') return safeAck(ack, false, 'Игра уже началась')
      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в комнате')

      room.epoch += 1
      const epoch = room.epoch
      console.log(`[broccoli] countdown code=${room.code} by=${player.playerId}`)
      safeAck(ack, true)

      const ticks = [3, 2, 1]
      ticks.forEach((sec, i) => {
        setTimeout(() => {
          const current = rooms.get(room.code)
          if (!current || current.epoch !== epoch) return
          if (current.status !== 'WAITING') return
          io.to(current.code).emit('broccoli:countdown', { seconds: sec })
        }, i * 1_000)
      })
      setTimeout(() => {
        const current = rooms.get(room.code)
        if (!current || current.epoch !== epoch) return
        if (current.status !== 'WAITING') return
        current.status = 'ACTIVE'
        current.startedAt = Date.now()
        current.wave = 1
        current.waveState = 'spawning'
        current.spawnedInWave = 0
        current.eatenInWave = 0
        current.perfectStreak = 0
        current.intervalMul = 1
        current.throttled = false
        current.nextSpawnAt = Date.now() + 600 // полсекунды до первого слова
        io.to(current.code).emit('broccoli:start', {
          startedAt: current.startedAt,
          totalWaves: current.settings.totalWaves,
          maxCalories: MAX_CALORIES,
        })
        console.log(`[broccoli] started code=${current.code}`)
      }, COUNTDOWN_MS)
    } catch (err) {
      console.error('[broccoli] start failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- broccoli:answer -----------------------------------------------------
  socket.on('broccoli:answer', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Комната не найдена')
      if (room.status !== 'ACTIVE') return safeAck(ack, false, 'Игра не активна')
      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в комнате')

      const answer = String(payload?.answer ?? '')
      if (!answer.trim()) return safeAck(ack, false, 'Пустой ответ')

      // Проверяем все булочки: правильный перевод любой из них засчитывается.
      // Приоритет — булочка, которая ближе всех к лягушке (максимальный прогресс).
      const now = Date.now()
      let target: Pastry | null = null
      let bestProgress = -1
      for (const p of room.pastries) {
        if (isTextAnswerCorrect(answer, p.translation)) {
          const progress = (now - p.spawnedAt) / p.travelMs
          if (progress > bestProgress) {
            bestProgress = progress
            target = p
          }
        }
      }

      if (!target) {
        // Неверный ответ: лёгкий антиспам
        if (now - player.wrongAt < WRONG_COOLDOWN_MS) {
          return safeAck(ack, false, 'Слишком быстро — подождите мгновение')
        }
        player.wrongAt = now
        return safeAck(ack, true, undefined, { correct: false })
      }

      // Булочка превращается в броуГалли
      room.pastries = room.pastries.filter((p) => p.id !== target.id)
      player.destroyed += 1
      // Слово угадано — оно знает своё: попадаться будет реже
      dampWord(room, target.wordIdx)
      const destroyedPayload = {
        pastryId: target.id,
        term: target.term,
        translation: prettyTranslation(target.translation),
        byPlayerId: player.playerId,
        byName: player.name,
        lane: target.lane,
        progress: bestProgress,
        destroyed: player.destroyed,
      }
      safeAck(ack, true, undefined, {
        correct: true,
        term: target.term,
        translation: prettyTranslation(target.translation),
        destroyed: player.destroyed,
      })
      io.to(room.code).emit('broccoli:destroyed', destroyedPayload)
      console.log(
        `[broccoli] destroyed code=${room.code} by=${player.name} term="${target.term}" total=${player.destroyed}`,
      )
    } catch (err) {
      console.error('[broccoli] answer failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- broccoli:leave ------------------------------------------------------
  socket.on('broccoli:leave', (payload: any) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const playerId = typeof payload?.playerId === 'string' ? payload.playerId : ''
      if (code === '' || playerId === '') return
      socketSessions.delete(socket.id)
      socket.leave(code)
      const room = rooms.get(code)
      if (!room) return
      // Явный выход: удаляем сразу, без grace-периода
      const leaver = room.players.find((p) => p.playerId === playerId)
      room.players = room.players.filter((p) => p.playerId !== playerId)
      markSnapshotDirty()
      // Выбывший посреди активной игры получает XP за уже спасённые булочки
      if (leaver && room.status === 'ACTIVE' && leaver.destroyed > 0) void awardSavedXp(leaver)
      if (room.players.length === 0) {
        rooms.delete(code)
        markSnapshotDirty()
        console.log(`[broccoli] room deleted code=${code} (last player left)`)
        return
      }
      room.epoch += 1
      emitLobby(room)
      if (room.status === 'ACTIVE') emitState(room)
    } catch (err) {
      console.error('[broccoli] leave failed:', err)
    }
  })

  // --- disconnect ----------------------------------------------------------
  socket.on('disconnect', (reason) => {
    const session = socketSessions.get(socket.id)
    socketSessions.delete(socket.id)
    console.log(`[broccoli] socket disconnected id=${socket.id} reason=${reason}`)
    if (!session) return
    try {
      leaveRoom(session.code, session.playerId, socket.id)
    } catch (err) {
      console.error('[broccoli] disconnect handling failed:', err)
    }
  })

  socket.on('error', (err) => {
    console.error(`[broccoli] socket error id=${socket.id}:`, err)
  })
})

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

const cleanupTimer = setInterval(() => {
  try {
    const now = Date.now()
    for (const [code, room] of rooms) {
      const tooOld = now - room.createdAt > ROOM_MAX_AGE_MS
      const finishedTooLongAgo =
        room.status === 'FINISHED' &&
        typeof room.finishedAt === 'number' &&
        now - room.finishedAt > FINISHED_TTL_MS
      if (tooOld || finishedTooLongAgo) {
        rooms.delete(code)
        markSnapshotDirty()
        console.log(`[broccoli] room expired code=${code}`)
      }
    }
  } catch (err) {
    console.error('[broccoli] cleanup failed:', err)
  }
}, CLEANUP_INTERVAL_MS)
cleanupTimer.unref?.()

// ---------------------------------------------------------------------------
// Персистентность комнат: переживаем рестарт процесса (падение/обновление).
// Активные комнаты каждые 3 секунды пишутся в JSON рядом с сервисом; при старте
// комнаты восстанавливаются, а все таймлайны сдвигаются на время простоя — игра
// продолжается с того же места, игроки переподключаются по коду комнаты.
// Без этого падение сервиса означало «восстановление соединения» у игроков
// навсегда: в деплое мини-сервис никто не перезапускает, комнаты живут в памяти.
// ---------------------------------------------------------------------------

const SNAPSHOT_PATH = join(serviceDir(), 'rooms-snapshot.json')
let snapshotDirty = false

function markSnapshotDirty(): void {
  snapshotDirty = true
}

// Папка сервиса: bun даёт import.meta.dir, TS его не знает — аккуратный фолбэк на cwd
function serviceDir(): string {
  const dir = (import.meta as unknown as { dir?: string }).dir
  return typeof dir === 'string' && dir !== '' ? dir : process.cwd()
}

function serializeRoom(room: Room): Room {
  return { ...room, players: room.players.map((p) => ({ ...p, socketId: '' })) }
}

const snapshotSaver = setInterval(() => {
  if (!snapshotDirty) return
  snapshotDirty = false
  try {
    const payload = JSON.stringify({
      savedAt: Date.now(),
      rooms: [...rooms.values()].map(serializeRoom),
    })
    writeFileSync(`${SNAPSHOT_PATH}.tmp`, payload)
    renameSync(`${SNAPSHOT_PATH}.tmp`, SNAPSHOT_PATH)
  } catch (err) {
    console.error('[broccoli] snapshot save failed:', err)
  }
}, 3_000)
snapshotSaver.unref?.()

function restoreRooms(): void {
  let raw: string
  try {
    raw = readFileSync(SNAPSHOT_PATH, 'utf8')
  } catch {
    return // снапшота нет — обычный первый старт
  }
  try {
    const data = JSON.parse(raw) as { savedAt?: number; rooms?: Room[] }
    if (!data || !Array.isArray(data.rooms)) return
    const now = Date.now()
    const downtime = Math.max(0, now - (data.savedAt ?? now))
    let restored = 0
    for (const room of data.rooms) {
      if (!room?.code || !Array.isArray(room.players) || !Array.isArray(room.words) || room.words.length === 0) continue
      if (now - room.createdAt > ROOM_MAX_AGE_MS) continue
      // Комнаты, сохранённые до появления настроек сложности: аккуратные дефолты
      room.settings = {
        ...room.settings,
        difficulty: room.settings.difficulty ?? 'medium',
        wordsPerWave: room.settings.wordsPerWave ?? 0,
        lanes: room.settings.lanes ?? 4,
        baseTravelMs: room.settings.baseTravelMs > 0 ? room.settings.baseTravelMs : BASE_TRAVEL_MS,
        speedupPercent: room.settings.speedupPercent ?? 0,
      }
      // Пауза на время простоя: игра продолжается ровно с места обрыва
      room.createdAt += downtime
      if (typeof room.startedAt === 'number') room.startedAt += downtime
      if (typeof room.finishedAt === 'number') room.finishedAt += downtime
      if (room.intermissionUntil > 0) room.intermissionUntil += downtime
      if (room.nextSpawnAt > 0) room.nextSpawnAt += downtime
      for (const p of room.pastries ?? []) p.spawnedAt += downtime
      for (const p of room.players) {
        p.socketId = ''
        if (typeof p.frame !== 'string') p.frame = ''
      }
      rooms.set(room.code, room)
      restored += 1
    }
    if (restored > 0) {
      snapshotDirty = true
      console.log(`[broccoli] restored ${restored} room(s) after restart (downtime ${downtime}ms)`)
    }
  } catch (err) {
    console.error('[broccoli] snapshot restore failed:', err)
  }
}
restoreRooms()

// Глобальные страховки: никакая неожиданная ошибка не убивает процесс.
process.on('uncaughtException', (err) => {
  console.error('[broccoli] uncaughtException (продолжаем жить):', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[broccoli] unhandledRejection (продолжаем жить):', reason)
})

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

  if (httpServer) {
    httpServer.listen(PORT, () => {
      console.log(`broccoli-service running on port ${PORT}`)
    })

    // Graceful shutdown — только в standalone-режиме; при встраивании процессом
    // владеет server.js.
    const shutdown = (signal: string): void => {
      console.log(`[broccoli] received ${signal}, shutting down...`)
      gameTimer.unref?.()
      httpServer.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 2000).unref()
    }
    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
  }

  return io
}

// Автостарт только в standalone-режиме; при встраивании startBroccoliService({ io })
// вызывает server.js после выставления SOCKET_EMBEDDED=1.
if (process.env.SOCKET_EMBEDDED !== '1') {
  startBroccoliService()
}
