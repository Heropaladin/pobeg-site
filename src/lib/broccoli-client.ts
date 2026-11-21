'use client'

import { io, Socket } from 'socket.io-client'

// Клиент кооп-мини-игры «броуГалли» (экс-«БРОкколи диета от Галлины»).
// Подключение через шлюз: ВСЕГДА io('/?XTransformPort=3004'), path '/'.

export interface BroccoliPlayerInfo {
  id: string
  name: string
  avatar: string
  level?: number // для панелей игроков в углах арены
}

export interface BroccoliLobbyPlayer {
  playerId: string
  name: string
  avatar: string
  level?: number
  slot: 1 | 2
  destroyed: number
  xp?: number // XP за спасённые булочки (1 XP за булочку)
}

export interface BroccoliRoomSettings {
  courseName: string
  courseEmoji: string
  unitTitles: string[]
  totalWaves: number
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
  lane: 0 | 1 | 2 | 3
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
  speedMul: number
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
  lane: 0 | 1 | 2 | 3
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

  connect(onReady?: () => void, onLost?: () => void) {
    if (this.socket) return
    this.socket = io('/?XTransformPort=3004', {
      transports: ['websocket', 'polling'],
      forceNew: true,
      reconnection: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 1000,
      timeout: 10000,
    })
    this.socket.on('connect', () => onReady?.())
    this.socket.on('disconnect', () => onLost?.())
    this.socket.on('connect_error', () => onLost?.())
  }

  private emitAck<T extends Ack>(event: string, payload: unknown, timeoutMs = 20000): Promise<T> {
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

  // Источник слов для комнаты: юниты курса или пользовательский список
  async create(
    source: { unitIds?: string[]; listId?: string },
    player: BroccoliPlayerInfo,
  ): Promise<{ code: string }> {
    const res = await this.emitAck<{ ok: true; code: string }>('broccoli:create', { ...source, player })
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
