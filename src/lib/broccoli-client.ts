'use client'

import { io, Socket } from 'socket.io-client'

// Клиент кооп-мини-игры «броуГалли» (экс-«БРОкколи диета от Галлины»).
// Подключение через шлюз: ВСЕГДА io('/?XTransformPort=3004'), path '/'.

export interface BroccoliPlayerInfo {
  id: string
  name: string
  avatar: string
  frame?: string // рамка аватара из магазина (для панелей в углах арены)
  level?: number // для панелей игроков в углах арены
}

export interface BroccoliLobbyPlayer {
  playerId: string
  name: string
  avatar: string
  frame?: string
  level?: number
  slot: 1 | 2
  destroyed: number
  xp?: number // XP за спасённые булочки (1 XP за булочку)
}

// Настройки комнаты: пресет сложности или полностью свои значения.
// Сервер клампит диапазоны: wordsPerWave 3–20, lanes 2/4/6, baseTravelSec 5–90,
// speedupPercent 0–40, totalWaves 3–30.
export interface BroccoliCreateSettings {
  difficulty: 'easy' | 'medium' | 'hard' | 'custom'
  wordsPerWave: number
  lanes: number
  baseTravelSec: number
  speedupPercent: number
  totalWaves: number
}

export interface BroccoliRoomSettings {
  courseName: string
  courseEmoji: string
  unitTitles: string[]
  totalWaves: number
  difficulty?: BroccoliCreateSettings['difficulty']
  wordsPerWave?: number
  lanes?: number
  baseTravelMs?: number
  speedupPercent?: number
}

export interface BroccoliLobby {
  code: string
  status: 'WAITING' | 'ACTIVE' | 'FINISHED'
  settings: BroccoliRoomSettings
  players: BroccoliLobbyPlayer[]
}

export interface BroccoliPastry {
  id: string
  term: string
  lane: number
  emoji: string
  spawnedAt: number
  travelMs: number
  progress: number
}

export interface BroccoliSnapshot {
  calories: number
  maxCalories: number
  calPerPastry: number
  wave: number
  totalWaves: number
  difficulty?: string
  lanes?: number // конвееров на арене (2/4/6)
  speedMul: number
  travelMs?: number // время поездки слова в текущей волне
  waveState: 'idle' | 'spawning' | 'clearing' | 'intermission'
  intermissionMsLeft: number
  spawnedInWave: number
  waveTotal: number
  spawnIntervalMs: number
  activeWords: number
  throttled: boolean
  pastries: BroccoliPastry[]
  players: BroccoliLobbyPlayer[]
  startedAt?: number
}

export interface BroccoliDestroyed {
  pastryId: string
  term: string
  translation: string
  byPlayerId: string
  byName: string
  lane: number
  progress: number
  destroyed: number
}

export interface BroccoliEaten {
  pastryId: string
  term: string
  translation: string
  calories: number
  maxCalories: number
}

export interface BroccoliWaveClear {
  clearedWave: number
  nextWave: number
  nextWaveSpeedMul: number
  nextWaveIntervalMs?: number
  perfect?: boolean
  breather?: boolean
  calories: number
}

export interface BroccoliResults {
  outcome: 'victory' | 'obesity'
  calories: number
  maxCalories: number
  wavesSurvived: number
  totalWaves: number
  totalDestroyed: number
  players: BroccoliLobbyPlayer[]
  settings: BroccoliRoomSettings
  finishedAt?: number
}

// Базовая форма ack-ответа socket.io
type Ack = { ok: boolean; error?: string }

export class BroccoliClient {
  private socket: Socket | null = null

  // Идемпотентное подключение: живой сокет не трогаем, умерший пересоздаём.
  // Так повторные вызовы (создание комнаты, старт игры) самолечат соединение
  // после падения/перезапуска игрового сервиса — не нужен рефреш страницы.
  connect(onReady?: () => void, onLost?: () => void) {
    if (this.socket?.connected) return
    if (this.socket) {
      this.socket.removeAllListeners()
      this.socket.disconnect()
      this.socket = null
    }
    this.socket = io('/?XTransformPort=3004', {
      transports: ['websocket', 'polling'],
      forceNew: true,
      reconnection: true,
      // Реконнект не сдаётся никогда: сервер может перезапуститься, но при
      // восстановлении игрок вернётся в матч автоматически (сервер поддерживает
      // rejoin, комнаты переживают рестарт через снапшот).
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
      timeout: 10000,
    })
    this.socket.on('connect', () => onReady?.())
    this.socket.on('disconnect', () => onLost?.())
    this.socket.on('connect_error', () => onLost?.())
  }

  // Ручное немедленное переподключение (кнопка «Вернуться в игру» на оверлее):
  // авто-реконнект мог ещё ждать своей попытки — дёргаем его прямо сейчас
  reconnectNow() {
    if (this.socket && !this.socket.connected) this.socket.connect()
  }

  // Ждём установления соединения (после переподключения): если сокет жив — мгновенно,
  // если в процессе — до timeoutMs; таймаут/ошибка → понятное исключение
  private waitForConnection(timeoutMs = 10000): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.socket?.connected) {
        resolve()
        return
      }
      if (!this.socket) {
        reject(new Error('Нет соединения с игровым сервером'))
        return
      }
      const cleanup = () => {
        clearTimeout(timer)
        this.socket?.off('connect', onOk)
        this.socket?.off('disconnect', onFail)
        this.socket?.off('connect_error', onFail)
      }
      const onOk = () => {
        cleanup()
        resolve()
      }
      const onFail = () => {
        cleanup()
        reject(new Error('Нет соединения с игровым сервером'))
      }
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error('Игровой сервер не отвечает'))
      }, timeoutMs)
      this.socket.on('connect', onOk)
      this.socket.on('disconnect', onFail)
      this.socket.on('connect_error', onFail)
    })
  }

  private async emitAck<T extends Ack>(event: string, payload: unknown, timeoutMs = 20000): Promise<T> {
    // Самолечение соединения: если сокет умер — ждём переподключение, затем шлём
    await this.waitForConnection(10000)
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.socket.connected) {
        reject(new Error('Нет соединения с игровым сервером'))
        return
      }
      const timer = setTimeout(() => reject(new Error('Игровой сервер не отвечает')), timeoutMs)
      this.socket.emit(event, payload, (res: T) => {
        clearTimeout(timer)
        if (res && res.ok === false) reject(new Error(res.error || 'Ошибка игры'))
        else resolve(res)
      })
    })
  }

  // Источник слов для комнаты: юниты курса, свои списки (несколько сразу — слова
  // смешиваются в общий пул) или один список по legacy-id. settings — сложность
  // и кастомные параметры (слов в волне, дорожки, время, ускорение).
  async create(
    source: { unitIds?: string[]; listIds?: string[]; listId?: string },
    player: BroccoliPlayerInfo,
    settings?: BroccoliCreateSettings,
  ): Promise<{ code: string }> {
    const res = await this.emitAck<{ ok: true; code: string }>('broccoli:create', {
      ...source,
      player,
      settings,
    })
    return { code: res.code }
  }

  async join(code: string, player: BroccoliPlayerInfo): Promise<{ status?: string; rejoined?: boolean }> {
    const res = await this.emitAck<{ ok: true; status?: string; rejoined?: boolean }>('broccoli:join', {
      code: code.trim().toUpperCase(),
      player,
    })
    return { status: res.status, rejoined: res.rejoined }
  }

  async start(code: string, playerId: string): Promise<void> {
    await this.emitAck('broccoli:start', { code, playerId }, 5000)
  }

  async answer(code: string, playerId: string, answer: string): Promise<{ correct: boolean; term?: string; translation?: string }> {
    const res = await this.emitAck<{
      ok: true
      correct: boolean
      term?: string
      translation?: string
    }>('broccoli:answer', { code, playerId, answer })
    return { correct: res.correct, term: res.term, translation: res.translation }
  }

  leave(code: string, playerId: string) {
    this.socket?.emit('broccoli:leave', { code, playerId })
  }

  disconnect() {
    this.socket?.disconnect()
    this.socket = null
  }

  on(event: string, handler: (...args: unknown[]) => void) {
    this.socket?.on(event, handler as never)
  }

  off(event: string, handler: (...args: unknown[]) => void) {
    this.socket?.off(event, handler as never)
  }

  get connected() {
    return Boolean(this.socket?.connected)
  }
}
