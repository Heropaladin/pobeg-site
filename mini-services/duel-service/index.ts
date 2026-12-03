import { createServer, type Server as HttpServer } from 'http'
import { Server } from 'socket.io'
import { isTextAnswerCorrect, normalizeAnswer } from './answer-match'

const PORT = 3003

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
// Порт Next-приложения: в standalone-режиме всегда 3000; при встраивании в
// server.js (Render) весь сервер слушает $PORT — API доступен на нём же.
const APP_PORT = Number(process.env.APP_INTERNAL_PORT || process.env.PORT || 3000)
const QUESTIONS_API_URL = `http://localhost:${APP_PORT}/api/questions/generate`
const PLAYER_API_BASE = `http://localhost:${APP_PORT}/api`
const FETCH_TIMEOUT_MS = 15_000
const COUNTDOWN_MS = 3_000
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000 // every 10 minutes
const ROOM_MAX_AGE_MS = 3 * 60 * 60 * 1000 // rooms older than 3 hours
const FINISHED_TTL_MS = 30 * 60 * 1000 // FINISHED rooms older than 30 minutes
const EMOTE_COOLDOWN_MS = 1200
const MAX_WAGER = 200
const DISCONNECT_GRACE_MS = 15_000 // сколько ждём переподключения перед удалением/поражением

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type QuestionType = 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
type QuestionTopic = 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION'
type Slot = 1 | 2
type WinnerSlot = 'p1' | 'p2' | 'tie'

interface RawQuestion {
  id: string
  type: QuestionType
  topic: QuestionTopic
  prompt: string
  options: string[] | null
  correctAnswer: string
  explanation?: string | null
  audioText?: string | null
  audioUrl?: string | null
  imageUrl?: string | null
}

interface CreateSettingsPayload {
  courseId: string
  unitIds: string[]
  totalQuestions: number
  timePerQuestion: number
  distribution: Record<string, number>
  wager: number
}

interface RoomSettings extends CreateSettingsPayload {
  courseName: string
  courseEmoji: string
  speechLang: string
  unitTitles: string[]
  totalQuestions: number // actual (clamped to questions.length)
  timePerQuestion: number
}

interface PlayerAnswer {
  index: number
  answer: string
  correct: boolean
}

interface Player {
  playerId: string
  name: string
  avatar: string
  slot: Slot
  socketId: string
  index: number
  score: number
  correctCount: number
  finished: boolean
  finishedAt?: number
  questionStartAt: number
  answers: PlayerAnswer[]
  ready: boolean // нажал ли «Готов» в лобби
}

interface SummaryEntry {
  index: number
  prompt: string
  topic: string
  correctAnswer: string
  p1?: { answer: string; correct: boolean }
  p2?: { answer: string; correct: boolean }
}

interface Room {
  code: string
  status: 'WAITING' | 'ACTIVE' | 'FINISHED'
  settings: RoomSettings
  questions: RawQuestion[]
  players: Player[]
  createdAt: number
  startedAt?: number
  finishedAt?: number
  epoch: number // incremented on leave/disconnect, invalidates scheduled auto-start
  summary: SummaryEntry[]
  startScheduled: boolean // оба нажали «Готов» — отсчёт запущен
  rematchCode?: string // комната-реванш, созданная из этой дуэли
}

type Ack = (response: Record<string, unknown>) => void

// ---------------------------------------------------------------------------
// In-memory state
// ---------------------------------------------------------------------------

const rooms = new Map<string, Room>()
// socketId -> session, used to resolve `disconnect` back to room/player
const socketSessions = new Map<string, { code: string; playerId: string }>()
// playerId -> timestamp of last emote (rate limit)
const emoteCooldowns = new Map<string, number>()

// ---------------------------------------------------------------------------
// HTTP + socket.io server
//
// Два режима запуска:
// 1) standalone (bun index.ts, старый z.ai-шлюз): собственный httpServer на
//    порту 3003, автостарт в конце файла, path '/' (пути гейтвейта).
// 2) embedded (SOCKET_EMBEDDED=1, server.js на Render): вызывающий передаёт
//    готовый socket.io `io`, уже прикреплённый к ТОМУ ЖЕ http-серверу, что и
//    Next.js — один порт на всё, что совместимо с single-port хостингами.
// Логика обработчиков в обоих режимах идентична.
// ---------------------------------------------------------------------------

export interface DuelServiceOptions {
  httpServer?: HttpServer
  io?: Server
}

export function startDuelService(opts: DuelServiceOptions = {}) {
  const httpServer: HttpServer | undefined = opts.io ? undefined : opts.httpServer ?? createServer()
  const io = opts.io ?? new Server(httpServer!, {
    path: '/',
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    pingTimeout: 60000,
    pingInterval: 25000,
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
    console.error('[duel] failed to send ack:', err)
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

function evaluateAnswer(question: RawQuestion, answer: string): boolean {
  if (question.type === 'TEXT_INPUT') {
    // Мягкая проверка: регистр, пунктуация, апострофы, полная/краткая форма (i am = i'm),
    // порядок строк не важен, эталон может содержать варианты через "|".
    return isTextAnswerCorrect(String(answer ?? ''), String(question.correctAnswer ?? ''))
  }
  // MULTIPLE_CHOICE / LISTENING: совпадение варианта с поправкой на регистр/пунктуацию
  return normalizeAnswer(String(answer ?? '')) === normalizeAnswer(String(question.correctAnswer ?? ''))
}

function sanitizeQuestions(room: Room) {
  return room.questions.map((q, index) => ({
    id: q.id,
    index,
    type: q.type,
    topic: q.topic,
    prompt: q.prompt,
    options: q.options ?? null,
    audioText: q.audioText ?? null,
    audioUrl: q.audioUrl ?? null,
    imageUrl: q.imageUrl ?? null,
    speechLang: room.settings.speechLang,
  }))
}

function lobbyPayload(room: Room) {
  return {
    code: room.code,
    status: room.status,
    settings: {
      courseName: room.settings.courseName,
      courseEmoji: room.settings.courseEmoji,
      unitTitles: room.settings.unitTitles,
      totalQuestions: room.settings.totalQuestions,
      timePerQuestion: room.settings.timePerQuestion,
      wager: room.settings.wager,
    },
    players: room.players.map((p) => ({
      slot: p.slot,
      playerId: p.playerId,
      name: p.name,
      avatar: p.avatar,
      ready: p.ready,
    })),
  }
}

function emitLobby(room: Room): void {
  io.to(room.code).emit('duel:lobby', { room: lobbyPayload(room) })
}

function pushSummaryEntry(room: Room, index: number, player: Player, answer: string, correct: boolean): void {
  const question = room.questions[index]
  if (!question) return
  let entry = room.summary.find((s) => s.index === index)
  if (!entry) {
    entry = {
      index,
      prompt: question.prompt,
      topic: question.topic,
      correctAnswer: question.correctAnswer,
    }
    room.summary.push(entry)
  }
  const side = player.slot === 1 ? 'p1' : 'p2'
  entry[side] = { answer, correct }
}

function computeWinnerSlot(room: Room): WinnerSlot {
  const p1 = room.players.find((p) => p.slot === 1)
  const p2 = room.players.find((p) => p.slot === 2)
  if (!p1 || !p2) {
    const only = p1 ?? p2
    return only ? (only.slot === 1 ? 'p1' : 'p2') : 'tie'
  }
  if (p1.score > p2.score) return 'p1'
  if (p2.score > p1.score) return 'p2'
  return 'tie'
}

function buildResultsPayload(room: Room, winnerSlot: WinnerSlot, forfeit?: boolean) {
  return {
    winnerSlot,
    ...(forfeit ? { forfeit: true } : {}),
    players: [...room.players]
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({
        slot: p.slot,
        playerId: p.playerId,
        name: p.name,
        avatar: p.avatar,
        score: p.score,
        correctCount: p.correctCount,
        finished: p.finished,
      })),
    summary: room.summary,
    settings: {
      courseName: room.settings.courseName,
      courseEmoji: room.settings.courseEmoji,
      unitTitles: room.settings.unitTitles,
      totalQuestions: room.settings.totalQuestions,
      timePerQuestion: room.settings.timePerQuestion,
      wager: room.settings.wager,
      startedAt: room.startedAt,
      finishedAt: room.finishedAt,
    },
  }
}

function finishDuel(
  room: Room,
  opts: { forfeit?: boolean; winnerSlot?: WinnerSlot; targetSocketId?: string } = {},
): void {
  room.status = 'FINISHED'
  room.finishedAt = Date.now()
  room.epoch += 1 // invalidate anything still scheduled for this room
  const winnerSlot = opts.winnerSlot ?? computeWinnerSlot(room)
  const payload = buildResultsPayload(room, winnerSlot, opts.forfeit)
  if (opts.targetSocketId) {
    io.to(opts.targetSocketId).emit('duel:results', payload)
  } else {
    io.to(room.code).emit('duel:results', payload)
  }
  console.log(
    `[duel] results code=${room.code} winnerSlot=${winnerSlot}${opts.forfeit ? ' (forfeit)' : ''}`,
  )
  // Отчёт о дуэли в основное приложение: XP, рейтинг, лиги, серии, расчёт ставки
  void reportDuelToStats(room, winnerSlot)
}

// --- обмен с основным приложением (server-to-server) ------------------------
async function apiPost(path: string, body: unknown, timeoutMs = 8000): Promise<{ ok: boolean; data: any }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${PLAYER_API_BASE}${path}`, {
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

async function reportDuelToStats(room: Room, winnerSlot: WinnerSlot): Promise<void> {
  if (room.players.length < 2) return
  const p1 = room.players.find((p) => p.slot === 1)
  const p2 = room.players.find((p) => p.slot === 2)
  if (!p1 || !p2) return
  const body = {
    p1: { id: p1.playerId, name: p1.name, avatar: p1.avatar },
    p2: { id: p2.playerId, name: p2.name, avatar: p2.avatar },
    winnerSlot,
    wager: room.settings.wager,
  }
  // Ретраи обязательны: это ЕДИНСТВЕННЫЙ шанс записать итог дуэли (XP, ранг,
  // ставка, соперничество) в базу. Раньше была одна попытка fire-and-forget —
  // если Next в момент финиша перезапускался или база моргала, результат
  // дуэли терялся навсегда, хотя оба игрока его видели на экране.
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await apiPost('/player/duel', body)
      if (res.ok) {
        console.log(`[duel] stats reported code=${room.code} wager=${body.wager} (attempt ${attempt})`)
        return
      }
      console.error(`[duel] stats report failed (attempt ${attempt}):`, JSON.stringify(res.data))
    } catch (err) {
      console.error(`[duel] stats report error (attempt ${attempt}):`, err)
    }
    if (attempt < 5) await new Promise((r) => setTimeout(r, attempt * 2000))
  }
  console.error(`[duel] НЕ УДАЛОСЬ записать итог дуэли ${room.code} после 5 попыток — результат потерян`)
}

async function checkWager(playerId: string, amount: number): Promise<{ ok: boolean; xp?: number }> {
  if (amount <= 0) return { ok: true }
  try {
    const res = await apiPost('/player/can-wager', { playerId, amount })
    const data = res.data ?? {}
    if (res.ok && data.ok) return { ok: true, xp: data.xp }
    return { ok: false, xp: data.xp }
  } catch {
    return { ok: false }
  }
}

/**
 * Shared logic for duel:answer / duel:timeout.
 * Assumes all validation already passed.
 */
function applyAnswer(
  room: Room,
  player: Player,
  rawAnswer: string,
  isTimeout: boolean,
): { correct: boolean; correctAnswer: string; explanation: string | null; scoreGained: number } {
  const question = room.questions[player.index]
  const answer = isTimeout ? '' : String(rawAnswer ?? '')
  const correct = isTimeout ? false : evaluateAnswer(question, answer)

  let scoreGained = 0
  if (correct) {
    const elapsed = Date.now() - player.questionStartAt
    const timeLeftMs = Math.max(0, room.settings.timePerQuestion * 1000 - elapsed)
    scoreGained =
      100 + Math.round((50 * timeLeftMs) / (room.settings.timePerQuestion * 1000))
  }

  player.score += scoreGained
  if (correct) player.correctCount += 1
  player.answers.push({ index: player.index, answer, correct })

  const answeredIndex = player.index
  player.index += 1
  player.questionStartAt = Date.now()
  if (player.index >= room.questions.length) {
    player.finished = true
    player.finishedAt = Date.now()
  }

  pushSummaryEntry(room, answeredIndex, player, answer, correct)

  return {
    correct,
    correctAnswer: question.correctAnswer,
    explanation: question.explanation ?? null,
    scoreGained,
  }
}

function emitOpponentProgress(room: Room, player: Player): void {
  const other = room.players.find((p) => p.slot !== player.slot)
  if (!other) return
  io.to(other.socketId).emit('duel:opponentProgress', {
    index: player.index,
    score: player.score,
    correctCount: player.correctCount,
    finished: player.finished,
  })
}

// ---------------------------------------------------------------------------
// Question fetching (server-to-server from the main Next.js app)
// ---------------------------------------------------------------------------

async function fetchQuestions(settings: CreateSettingsPayload): Promise<any> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(QUESTIONS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: settings.courseId,
        unitIds: settings.unitIds,
        totalQuestions: settings.totalQuestions,
        timePerQuestion: settings.timePerQuestion,
        distribution: settings.distribution,
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(`questions API responded with HTTP ${response.status}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}

// ---------------------------------------------------------------------------
// Auto-start scheduling (guarded by room epoch)
// ---------------------------------------------------------------------------

// Старт дуэли: оба игрока нажали «Готов» → отсчёт 3-2-1 → вопросы
function scheduleStart(room: Room): void {
  if (room.startScheduled) return // уже считаем
  room.startScheduled = true
  const epoch = room.epoch

  // Тикающий отсчёт: 3 → 2 → 1 → старт (каждую секунду новое событие)
  const ticks = [3, 2, 1]
  const timers: ReturnType<typeof setTimeout>[] = []
  ticks.forEach((sec, i) => {
    timers.push(
      setTimeout(() => {
        const current = rooms.get(room.code)
        if (!current || current.epoch !== epoch) return // room cancelled/reset meanwhile
        if (current.status !== 'WAITING' || current.players.length !== 2) return
        io.to(current.code).emit('duel:countdown', { seconds: sec })
      }, i * 1_000),
    )
  })

  timers.push(
    setTimeout(() => {
    const current = rooms.get(room.code)
    if (!current || current.epoch !== epoch) return // room cancelled/reset meanwhile
    if (current.status !== 'WAITING' || current.players.length !== 2) return

    current.status = 'ACTIVE'
    current.startScheduled = false
    const startedAt = Date.now()
    current.startedAt = startedAt
    for (const p of current.players) p.questionStartAt = startedAt
    io.to(current.code).emit('duel:start', {
      questions: sanitizeQuestions(current),
      totalQuestions: current.settings.totalQuestions,
      timePerQuestion: current.settings.timePerQuestion,
      startedAt,
    })
    console.log(`[duel] started code=${current.code} questions=${current.settings.totalQuestions}`)
  }, COUNTDOWN_MS))
}

// ---------------------------------------------------------------------------
// Leave / disconnect logic
// ---------------------------------------------------------------------------

function leaveRoom(code: string, playerId: string, socketId?: string): void {
  const room = rooms.get(code)
  if (!room) return
  const player = room.players.find((p) => p.playerId === playerId)
  if (!player) return
  // Stale session (player already rejoined from another socket) — ignore.
  if (socketId && player.socketId && player.socketId !== socketId) return

  // Помечаем игрока отключённым и даём ему DISCONNECT_GRACE_MS на переподключение.
  // Мобильные браузеры и фоновые вкладки рвут websocket — не выкидываем игрока сразу.
  player.socketId = ''
  console.log(`[duel] socket lost code=${room.code} playerId=${playerId} (grace ${DISCONNECT_GRACE_MS}ms)`)

  // Если игрок ждал в лобби и отвалился — снимаем ожидание старта
  if (room.status === 'WAITING') {
    room.epoch += 1
    room.startScheduled = false
  }

  setTimeout(() => {
    const cur = rooms.get(code)
    if (!cur) return
    const p = cur.players.find((x) => x.playerId === playerId)
    if (!p) return
    if (p.socketId !== '') return // переподключился и снова в комнате

    if (cur.status === 'WAITING') {
      cur.epoch += 1
      cur.startScheduled = false
      cur.players = cur.players.filter((x) => x.playerId !== playerId)
      // Новый соперник — готовность оставшихся сбрасываем
      for (const p of cur.players) p.ready = false
      console.log(`[duel] player left lobby code=${cur.code} playerId=${playerId}`)
      if (cur.players.length === 0) {
        rooms.delete(cur.code)
        console.log(`[duel] room deleted (empty lobby) code=${cur.code}`)
      } else {
        emitLobby(cur)
      }
      return
    }

    if (cur.status === 'ACTIVE' && !p.finished) {
      // Поражение по покиданию: вышедший сохраняет счёт, соперник побеждает
      cur.epoch += 1
      p.finished = true
      p.finishedAt = Date.now()
      console.log(`[duel] forfeit code=${cur.code} playerId=${playerId}`)
      const remaining = cur.players.find((x) => x.playerId !== playerId)
      if (remaining) {
        io.to(remaining.socketId).emit('duel:opponentLeft', {
          reason: 'Соперник покинул дуэль',
        })
        const remainingWinnerSlot: WinnerSlot = remaining.slot === 1 ? 'p1' : 'p2'
        finishDuel(cur, {
          forfeit: true,
          winnerSlot: remainingWinnerSlot,
          targetSocketId: remaining.socketId,
        })
      } else {
        cur.status = 'FINISHED'
        cur.finishedAt = Date.now()
        console.log(`[duel] room closed (last player left) code=${cur.code}`)
      }
    }
  }, DISCONNECT_GRACE_MS)
}

function registerSession(socketId: string, code: string, playerId: string): void {
  socketSessions.set(socketId, { code, playerId })
}

// ---------------------------------------------------------------------------
// Socket handlers
// ---------------------------------------------------------------------------

io.on('connection', (socket) => {
  console.log(`[duel] socket connected id=${socket.id}`)

  // --- duel:create ---------------------------------------------------------
  socket.on('duel:create', async (payload: any, ack: Ack) => {
    try {
      const settings = payload?.settings
      const player = payload?.player

      if (!settings || typeof settings !== 'object') {
        return safeAck(ack, false, 'Некорректные настройки дуэли')
      }
      if (!Array.isArray(settings.unitIds) || settings.unitIds.length === 0) {
        return safeAck(ack, false, 'Список юнитов не может быть пустым')
      }
      if (
        !Number.isFinite(settings.totalQuestions) ||
        settings.totalQuestions < 1 ||
        settings.totalQuestions > 200
      ) {
        return safeAck(ack, false, 'totalQuestions должен быть числом от 1 до 200')
      }
      if (
        !Number.isFinite(settings.timePerQuestion) ||
        settings.timePerQuestion < 5 ||
        settings.timePerQuestion > 120
      ) {
        return safeAck(ack, false, 'timePerQuestion должен быть числом от 5 до 120')
      }
      if (!player || typeof player.id !== 'string' || player.id.trim() === '') {
        return safeAck(ack, false, 'Некорректные данные игрока')
      }
      if (
        typeof player.name !== 'string' ||
        player.name.trim().length < 1 ||
        player.name.trim().length > 24
      ) {
        return safeAck(ack, false, 'Имя игрока должно быть от 1 до 24 символов')
      }
      if (typeof player.avatar !== 'string') {
        return safeAck(ack, false, 'Некорректные данные игрока')
      }
      const wagerRaw = Number(settings.wager ?? 0)
      const wager = Number.isFinite(wagerRaw) ? Math.max(0, Math.min(MAX_WAGER, Math.floor(wagerRaw))) : 0
      if (wager > 0) {
        const check = await checkWager(String(player.id), wager)
        if (!check.ok) {
          return safeAck(ack, false, `Недостаточно XP для ставки: нужно ${wager} XP`)
        }
      }

      const createSettings: CreateSettingsPayload = {
        courseId: String(settings.courseId ?? ''),
        unitIds: settings.unitIds.map((u: any) => String(u)),
        totalQuestions: settings.totalQuestions,
        timePerQuestion: settings.timePerQuestion,
        distribution:
          settings.distribution && typeof settings.distribution === 'object'
            ? settings.distribution
            : {},
        wager,
      }

      let generated: any
      try {
        generated = await fetchQuestions(createSettings)
      } catch (err) {
        console.error('[duel] failed to fetch questions:', err)
        return safeAck(
          ack,
          false,
          'Не удалось собрать вопросы. Проверьте, что основное приложение запущено.',
        )
      }

      const questions: RawQuestion[] = Array.isArray(generated?.questions)
        ? generated.questions
        : []
      if (questions.length < 1) {
        console.error('[duel] questions API returned no questions')
        return safeAck(
          ack,
          false,
          'Не удалось собрать вопросы. Проверьте, что основное приложение запущено.',
        )
      }

      const totalQuestions = Math.min(createSettings.totalQuestions, questions.length)
      const code = generateRoomCode()
      const now = Date.now()

      const room: Room = {
        code,
        status: 'WAITING',
        createdAt: now,
        epoch: 0,
        summary: [],
        startScheduled: false,
        questions,
        settings: {
          ...createSettings,
          totalQuestions,
          courseName: String(generated?.course?.name ?? ''),
          courseEmoji: String(generated?.course?.emoji ?? ''),
          speechLang: String(generated?.course?.speechLang ?? ''),
          unitTitles: (Array.isArray(generated?.units) ? generated.units : []).map((u: any) =>
            String(u?.title ?? ''),
          ),
        },
        players: [
          {
            playerId: String(player.id),
            name: player.name.trim(),
            avatar: player.avatar,
            slot: 1,
            socketId: socket.id,
            index: 0,
            score: 0,
            correctCount: 0,
            finished: false,
            questionStartAt: now,
            answers: [],
            ready: false,
          },
        ],
      }

      rooms.set(code, room)
      registerSession(socket.id, code, room.players[0].playerId)
      socket.join(code)

      console.log(
        `[duel] room created code=${code} course="${room.settings.courseName}" ` +
          `questions=${questions.length} total=${totalQuestions}`,
      )
      safeAck(ack, true, undefined, { code })
    } catch (err) {
      console.error('[duel] duel:create failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:join -----------------------------------------------------------
  socket.on('duel:join', async (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const player = payload?.player

      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')

      // Rejoin (same playerId): refresh socket binding, no lobby reset.
      // Работает и для ACTIVE-комнаты: реконнект после обрыва связи.
      const playerId = typeof player?.id === 'string' ? player.id : ''
      const existing = playerId !== '' ? room.players.find((p) => p.playerId === playerId) : undefined
      if (existing) {
        existing.socketId = socket.id
        socket.join(room.code)
        registerSession(socket.id, room.code, existing.playerId)
        console.log(`[duel] player rejoined code=${room.code} playerId=${existing.playerId}`)
        // Если матч уже идёт — отправляем состояние этому сокету
        if (room.status === 'ACTIVE') {
          safeAck(ack, true, undefined, { rejoined: true })
          socket.emit('duel:lobby', { room: lobbyPayload(room) })
        } else {
          safeAck(ack, true)
          emitLobby(room)
        }
        return
      }

      if (room.players.length >= 2) return safeAck(ack, false, 'В дуэли уже два игрока')

      if (!player || typeof player.id !== 'string' || player.id.trim() === '') {
        return safeAck(ack, false, 'Некорректные данные игрока')
      }
      if (
        typeof player.name !== 'string' ||
        player.name.trim().length < 1 ||
        player.name.trim().length > 24
      ) {
        return safeAck(ack, false, 'Имя игрока должно быть от 1 до 24 символов')
      }
      if (typeof player.avatar !== 'string') {
        return safeAck(ack, false, 'Некорректные данные игрока')
      }

      // Ставка: у присоединяющегося должно хватить XP
      if (room.settings.wager > 0) {
        const check = await checkWager(String(player.id), room.settings.wager)
        if (!check.ok) {
          return safeAck(
            ack,
            false,
            `Для этой дуэли нужна ставка ${room.settings.wager} XP, а у вас недостаточно средств`,
          )
        }
      }

      const newPlayer: Player = {
        playerId: String(player.id),
        name: player.name.trim(),
        avatar: player.avatar,
        // Слот берём свободный: важно для реванша, где создатель мог быть слотом 2
        slot: room.players.some((p) => p.slot === 1) ? 2 : 1,
        socketId: socket.id,
        index: 0,
        score: 0,
        correctCount: 0,
        finished: false,
        questionStartAt: Date.now(),
        answers: [],
        ready: false,
      }
      room.players.push(newPlayer)
      registerSession(socket.id, room.code, newPlayer.playerId)
      socket.join(room.code)

      console.log(
        `[duel] player joined code=${room.code} playerId=${newPlayer.playerId} name="${newPlayer.name}" slot=${newPlayer.slot}`,
      )

      // Дуэль НЕ стартует автоматически: оба игрока нажимают «Готов» в лобби.
      emitLobby(room)

      safeAck(ack, true)
    } catch (err) {
      console.error('[duel] duel:join failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:ready ----------------------------------------------------------
  // Игрок нажимает «Готов» в лобби. Когда оба готовы — запускаем отсчёт.
  socket.on('duel:ready', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')
      if (room.status !== 'WAITING') return safeAck(ack, false, 'Дуэль уже началась')

      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в дуэли')

      if (room.startScheduled) {
        return safeAck(ack, false, 'Дуэль уже начинается')
      }

      player.ready = Boolean(payload?.ready)
      console.log(`[duel] ready code=${room.code} playerId=${player.playerId} ready=${player.ready}`)

      emitLobby(room)

      const bothReady =
        room.players.length === 2 && room.players.every((p) => p.ready)
      if (bothReady) {
        scheduleStart(room)
      }
      safeAck(ack, true)
    } catch (err) {
      console.error('[duel] duel:ready failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:updatePlayer ---------------------------------------------------
  // Игрок успел сменить ник/аватар в лобби — обновляем и показываем сопернику
  socket.on('duel:updatePlayer', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')
      if (room.status !== 'WAITING') return safeAck(ack, false, 'Дуэль уже началась')

      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в дуэли')

      const name = typeof payload?.name === 'string' ? payload.name.trim() : ''
      if (name.length >= 1 && name.length <= 24) {
        player.name = name
      }
      if (typeof payload?.avatar === 'string' && payload.avatar.length <= 8) {
        player.avatar = payload.avatar
      }
      console.log(`[duel] player updated code=${room.code} playerId=${player.playerId} name="${player.name}"`)

      emitLobby(room)
      safeAck(ack, true)
    } catch (err) {
      console.error('[duel] duel:updatePlayer failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:rematch --------------------------------------------------------
  // Реванш: создаём новую комнату с теми же настройками и вопросами,
  // второй игрок получает событие duel:rematchWaiting и попадает в лобби автоматически.
  socket.on('duel:rematch', async (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')
      if (room.status !== 'FINISHED') return safeAck(ack, false, 'Дуэль ещё не завершена')

      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в дуэли')

      // Реванш уже создавали — возвращаем ту же новую комнату
      if (room.rematchCode) {
        const existing = rooms.get(room.rematchCode)
        if (existing && existing.status === 'WAITING') {
          if (!existing.players.some((p) => p.playerId === player.playerId)) {
            // Например, первый запрос не дошёл — добавляем как нового игрока
            if (existing.players.length < 2) {
              if (existing.settings.wager > 0) {
                const check = await checkWager(player.playerId, existing.settings.wager)
                if (!check.ok) return safeAck(ack, false, `Недостаточно XP для ставки: нужно ${existing.settings.wager} XP`)
              }
              existing.players.push({
                playerId: player.playerId,
                name: player.name,
                avatar: player.avatar,
                slot: existing.players.some((p) => p.slot === 1) ? 2 : 1,
                socketId: socket.id,
                index: 0,
                score: 0,
                correctCount: 0,
                finished: false,
                questionStartAt: Date.now(),
                answers: [],
                ready: false,
              })
              registerSession(socket.id, existing.code, player.playerId)
              socket.join(existing.code)
              emitLobby(existing)
            }
          } else {
            const me = existing.players.find((p) => p.playerId === player.playerId)
            if (me) me.socketId = socket.id
            registerSession(socket.id, existing.code, player.playerId)
            socket.join(existing.code)
            emitLobby(existing)
          }
          return safeAck(ack, true, undefined, { code: existing.code })
        }
        room.rematchCode = undefined
      }

      // Ставка: у просителя реванша должно хватить XP (второй проверится при входе)
      if (room.settings.wager > 0) {
        const check = await checkWager(player.playerId, room.settings.wager)
        if (!check.ok) {
          return safeAck(ack, false, `Недостаточно XP для ставки: нужно ${room.settings.wager} XP`)
        }
      }

      const newCode = generateRoomCode()
      const now = Date.now()
      const newRoom: Room = {
        code: newCode,
        status: 'WAITING',
        createdAt: now,
        epoch: 0,
        summary: [],
        startScheduled: false,
        questions: room.questions, // те же вопросы — реванш на равных условиях
        settings: { ...room.settings },
        players: [
          {
            playerId: player.playerId,
            name: player.name,
            avatar: player.avatar,
            slot: player.slot,
            socketId: socket.id,
            index: 0,
            score: 0,
            correctCount: 0,
            finished: false,
            questionStartAt: now,
            answers: [],
            ready: false,
          },
        ],
      }
      rooms.set(newCode, newRoom)
      room.rematchCode = newCode
      registerSession(socket.id, newCode, player.playerId)
      socket.join(newCode)

      console.log(`[duel] rematch created code=${newCode} from=${room.code} by=${player.playerId}`)

      // Зовём соперника: его клиент сам присоединится к новой комнате
      const other = room.players.find((p) => p.playerId !== player.playerId)
      if (other && other.socketId) {
        io.to(other.socketId).emit('duel:rematchWaiting', { code: newCode, from: player.name })
      }

      emitLobby(newRoom)
      safeAck(ack, true, undefined, { code: newCode })
    } catch (err) {
      console.error('[duel] duel:rematch failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:answer ---------------------------------------------------------
  socket.on('duel:answer', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')
      if (room.status !== 'ACTIVE') return safeAck(ack, false, 'Дуэль не активна')

      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в дуэли')
      if (player.finished) return safeAck(ack, false, 'Вы уже завершили дуэль')
      if (payload?.index !== player.index) {
        return safeAck(ack, false, 'Неактуальный вопрос')
      }

      const result = applyAnswer(room, player, String(payload?.answer ?? ''), false)

      console.log(
        `[duel] answer code=${room.code} playerId=${player.playerId} index=${payload.index} ` +
          `correct=${result.correct} scoreGained=${result.scoreGained} score=${player.score}`,
      )

      safeAck(ack, true, undefined, {
        correct: result.correct,
        correctAnswer: result.correctAnswer,
        explanation: result.explanation,
        scoreGained: result.scoreGained,
        score: player.score,
        finished: player.finished,
        totalScore: player.score,
      })

      emitOpponentProgress(room, player)

      if (room.players.every((p) => p.finished)) {
        finishDuel(room)
      }
    } catch (err) {
      console.error('[duel] duel:answer failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:timeout --------------------------------------------------------
  socket.on('duel:timeout', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')
      if (room.status !== 'ACTIVE') return safeAck(ack, false, 'Дуэль не активна')

      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в дуэли')
      if (player.finished) return safeAck(ack, false, 'Вы уже завершили дуэль')
      if (payload?.index !== player.index) {
        return safeAck(ack, false, 'Неактуальный вопрос')
      }

      const result = applyAnswer(room, player, '', true)

      console.log(
        `[duel] timeout code=${room.code} playerId=${player.playerId} index=${payload.index} ` +
          `score=${player.score}`,
      )

      safeAck(ack, true, undefined, {
        correct: false,
        correctAnswer: result.correctAnswer,
        explanation: result.explanation,
        scoreGained: 0,
        score: player.score,
        finished: player.finished,
        totalScore: player.score,
      })

      emitOpponentProgress(room, player)

      if (room.players.every((p) => p.finished)) {
        finishDuel(room)
      }
    } catch (err) {
      console.error('[duel] duel:timeout failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:emote ----------------------------------------------------------
  // Быстрые реакции: пересылаем эмодзи сопернику с ограничением частоты
  socket.on('duel:emote', (payload: any, ack: Ack) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const room = code !== '' ? rooms.get(code) : undefined
      if (!room) return safeAck(ack, false, 'Дуэль не найдена')
      if (room.status === 'FINISHED') return safeAck(ack, false, 'Дуэль завершена')

      const player = room.players.find((p) => p.playerId === payload?.playerId)
      if (!player) return safeAck(ack, false, 'Игрок не найден в дуэли')

      const emoji = String(payload?.emoji ?? '').slice(0, 8)
      if (!emoji) return safeAck(ack, false, 'Пустая реакция')

      const now = Date.now()
      const last = emoteCooldowns.get(player.playerId) ?? 0
      if (now - last < EMOTE_COOLDOWN_MS) return safeAck(ack, false, 'Слишком часто — подождите секунду')
      emoteCooldowns.set(player.playerId, now)

      safeAck(ack, true)
      const other = room.players.find((p) => p.slot !== player.slot)
      if (other) {
        io.to(other.socketId).emit('duel:opponentEmote', { emoji, from: player.name })
      }
    } catch (err) {
      console.error('[duel] duel:emote failed:', err)
      safeAck(ack, false, 'Внутренняя ошибка сервера')
    }
  })

  // --- duel:leave ----------------------------------------------------------
  socket.on('duel:leave', (payload: any) => {
    try {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : ''
      const playerId = typeof payload?.playerId === 'string' ? payload.playerId : ''
      if (code === '' || playerId === '') return
      socketSessions.delete(socket.id)
      socket.leave(code)
      leaveRoom(code, playerId, socket.id)
    } catch (err) {
      console.error('[duel] duel:leave failed:', err)
    }
  })

  // --- disconnect ----------------------------------------------------------
  socket.on('disconnect', (reason) => {
    const session = socketSessions.get(socket.id)
    socketSessions.delete(socket.id)
    console.log(`[duel] socket disconnected id=${socket.id} reason=${reason}`)
    if (!session) return
    try {
      leaveRoom(session.code, session.playerId, socket.id)
    } catch (err) {
      console.error('[duel] disconnect handling failed:', err)
    }
  })

  socket.on('error', (err) => {
    console.error(`[duel] socket error id=${socket.id}:`, err)
  })
})

// ---------------------------------------------------------------------------
// Room cleanup: every 10 minutes, drop rooms older than 3 hours
// or FINISHED rooms older than 30 minutes.
// ---------------------------------------------------------------------------

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [code, room] of rooms) {
    const tooOld = now - room.createdAt > ROOM_MAX_AGE_MS
    const finishedTooLongAgo =
      room.status === 'FINISHED' &&
      typeof room.finishedAt === 'number' &&
      now - room.finishedAt > FINISHED_TTL_MS
    if (tooOld || finishedTooLongAgo) {
      rooms.delete(code)
      console.log(`[duel] room expired code=${code}`)
    }
  }
}, CLEANUP_INTERVAL_MS)
cleanupTimer.unref?.()

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

  if (httpServer) {
    httpServer.listen(PORT, () => {
      console.log(`duel-service running on port ${PORT}`)
    })

    // Graceful shutdown — только в standalone-режиме; при встраивании процессом
    // владеет server.js и он сам решает, как завершаться.
    const shutdown = (signal: string): void => {
      console.log(`[duel] received ${signal}, shutting down...`)
      cleanupTimer.unref?.()
      httpServer.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 2000).unref()
    }
    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
  }

  return io
}

// Автостарт только в standalone-режиме; при встраивании startDuelService({ io })
// вызывает server.js после выставления SOCKET_EMBEDDED=1.
if (process.env.SOCKET_EMBEDDED !== '1') {
  startDuelService()
}
