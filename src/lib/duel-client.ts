'use client'

import { io, Socket } from 'socket.io-client'

// Клиент дуэлей. Подключаемся через шлюз: ВСЕГДА io('/?XTransformPort=3003'), path '/'.

export interface DuelPlayerInfo {
  id: string
  name: string
  avatar: string
}

export interface DuelSettings {
  courseId: string
  unitIds: string[]
  totalQuestions: number
  timePerQuestion: number
  distribution: Record<string, number>
  wager?: number
}

export interface LobbyPlayer {
  slot: 1 | 2
  playerId: string
  name: string
  avatar: string
  ready: boolean
}

export interface LobbyState {
  code: string
  status: 'WAITING' | 'ACTIVE' | 'FINISHED'
  settings: {
    courseName: string
    courseEmoji: string
    unitTitles: string[]
    totalQuestions: number
    timePerQuestion: number
    wager?: number
  }
  players: LobbyPlayer[]
}

export interface DuelQuestion {
  id: string
  index: number
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
  topic: 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION'
  prompt: string
  options: string[] | null
  audioText: string
  audioUrl?: string | null
  imageUrl?: string | null
  speechLang: string
}

export interface AnswerAck {
  ok: boolean
  correct: boolean
  correctAnswer: string
  explanation: string
  scoreGained: number
  score: number
  finished: boolean
}

export interface OpponentProgress {
  index: number
  score: number
  correctCount: number
  finished: boolean
}

export interface SummaryRow {
  index: number
  prompt: string
  topic: string
  correctAnswer: string
  p1: { answer: string; correct: boolean }
  p2: { answer: string; correct: boolean }
}

export interface DuelResults {
  winnerSlot: 'p1' | 'p2' | 'tie'
  forfeit?: boolean
  players: { slot: 1 | 2; playerId: string; name: string; avatar: string; score: number; correctCount: number; finished: boolean }[]
  summary: SummaryRow[]
  settings: {
    courseName: string
    courseEmoji: string
    unitTitles: string[]
    totalQuestions: number
    timePerQuestion: number
    wager?: number
    startedAt?: number
    finishedAt?: number
  }
}

// Базовая форма ack-ответа socket.io (без index-сигнатуры, чтобы подходили интерфейсы)
type Ack = { ok: boolean; error?: string }

export class DuelClient {
  private socket: Socket | null = null

  connect(onReady?: () => void, onLost?: () => void) {
    if (this.socket) return
    this.socket = io('/?XTransformPort=3003', {
      transports: ['websocket', 'polling'],
      forceNew: true,
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      timeout: 10000,
    })
    this.socket.on('connect', () => onReady?.())
    this.socket.on('disconnect', () => onLost?.())
    this.socket.on('connect_error', () => onLost?.())
  }

  private emitAck<T extends Ack>(event: string, payload: unknown, timeoutMs = 25000): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.socket.connected) {
        reject(new Error('Нет соединения с сервером дуэлей'))
        return
      }
      const timer = setTimeout(() => reject(new Error('Сервер дуэлей не отвечает')), timeoutMs)
      this.socket.emit(event, payload, (res: T) => {
        clearTimeout(timer)
        if (res && res.ok === false) reject(new Error(res.error || 'Ошибка дуэли'))
        else resolve(res)
      })
    })
  }

  async create(settings: DuelSettings, player: DuelPlayerInfo): Promise<{ code: string }> {
    const res = await this.emitAck<{ ok: true; code: string }>('duel:create', { settings, player })
    return { code: res.code }
  }

  async join(code: string, player: DuelPlayerInfo): Promise<void> {
    await this.emitAck('duel:join', { code: code.trim().toUpperCase(), player })
  }

  // «Готов» в лобби: когда оба нажмут — сервер начнёт отсчёт
  async ready(code: string, playerId: string, ready: boolean): Promise<void> {
    await this.emitAck('duel:ready', { code, playerId, ready }, 5000)
  }

  // Смена ника/аватара прямо в лобби — соперник увидит обновление
  async updateSelf(code: string, playerId: string, patch: { name?: string; avatar?: string }): Promise<void> {
    await this.emitAck('duel:updatePlayer', { code, playerId, ...patch }, 5000)
  }

  // Реванш: новая комната с теми же настройками, соперника позовём автоматически
  async rematch(code: string, playerId: string): Promise<{ code: string }> {
    const res = await this.emitAck<{ ok: true; code: string }>('duel:rematch', { code, playerId })
    return { code: res.code }
  }

  async emote(code: string, playerId: string, emoji: string): Promise<void> {
    await this.emitAck('duel:emote', { code, playerId, emoji }, 5000)
  }

  async answer(code: string, playerId: string, index: number, answer: string): Promise<AnswerAck> {
    return this.emitAck<AnswerAck>('duel:answer', { code, playerId, index, answer })
  }

  async timeout(code: string, playerId: string, index: number): Promise<AnswerAck> {
    return this.emitAck<AnswerAck>('duel:timeout', { code, playerId, index })
  }

  leave(code: string, playerId: string) {
    this.socket?.emit('duel:leave', { code, playerId })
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

export function generatePlayerId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'pl-' + Math.random().toString(36).slice(2, 10)
}
