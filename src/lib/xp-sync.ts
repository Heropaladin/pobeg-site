'use client'

// ─── Гарантированная доставка XP и прогресса на сервер ──────────────────────
// Проблема: api.earnXp в соло/спринте завершался .catch(() => undefined) —
// при сбое сети или сервера XP и рекорды ТИХО терялись: игрок видел «+120 XP»
// на экране итогов, а кошелёк на сервере так и не пополнялся.
//
// Решение (три гарантии):
//  1. Не глотаем ошибку и не применяем фейковые статы: локальный профиль
//     обновляется ТОЛЬКО applyServerStats() после успешного ответа сервера.
//  2. Неудачное событие сохраняется в localStorage (очередь) и повторяется
//     движком раз в 1 секунду, при возврате сети (online) и видимой вкладке —
//     пока сервер не подтвердит начисление.
//  3. Ретраи идемпотентны: каждое событие несёт постоянный eventId; сервер
//     хранит журнал XpEvent и не задваивает уже начисленное событие.
//
// Статус для игрока: плашка «Отправляем прогресс… / Нет связи — повтор
// отправки… / Прогресс доставлен» (см. components/duel/xp-sync-banner.tsx),
// состояние живёт в useSyncStatus (sync-status.ts).

import { ApiError, api } from './api'
import { applyServerStats, usePlayer, type ServerStats } from './player'
import { useSyncStatus } from './sync-status'
import { flushStudyDayQueue, studyQueueSize } from './study-day-queue'

// ─── Классификация ошибок отправки ───────────────────────────────────
// Сервер ответил 4xx (кроме 429) — отказ по существу: ретрай бессмыслен,
// событие снимается с очереди (зомби-события больше не ретраятся вечно).
// Сеть недоступна / 5xx / 429 — временный сбой: событие остаётся в очереди
// и доставляется при восстановлении (движок тикает раз в секунду).
function isDefinitiveRejection(e: unknown): boolean {
  const status = e instanceof ApiError ? e.status : undefined
  return status !== undefined && status >= 400 && status < 500 && status !== 429
}

export interface PendingXp {
  id: string // eventId — ключ идемпотентности на сервере (журнал XpEvent)
  at: string // ISO — когда событие встало в очередь (диагностика)
  payload: {
    playerId: string
    name?: string
    avatar?: string
    xp: number
    source?: 'solo' | 'speedrun'
    speedrunScore?: number
  }
}

const QUEUE_KEY = 'galina:xp-queue-v1'

function readQueue(): PendingXp[] {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return Array.isArray(parsed)
      ? (parsed as PendingXp[]).filter((x) => x && x.id && x.payload && typeof x.payload.xp === 'number')
      : []
  } catch {
    return []
  }
}

function writeQueue(items: PendingXp[]): void {
  try {
    // Хвост очереди свежее — храним последние 100 событий
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-100)))
  } catch {
    // localStorage недоступен — остаётся мгновенная отправка без ретраев
  }
}

export function xpQueueSize(): number {
  if (typeof window === 'undefined') return 0
  return readQueue().length
}

function reportCounts(): void {
  useSyncStatus.getState().setCounts({ pendingXp: xpQueueSize(), pendingStudy: studyQueueSize() })
}

function makeEventId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

// ─── Плановый рефреш профиля (итог дуэли: сервис уже посчитал результат) ─────
// Запрос playerState с ретраями: пока сервер не подтвердит состояние, плашка
// показывает «повтор отправки». Дедлайн — движок перестаёт пытаться через N мс.
let refreshDeadline = 0

export function requestStatsRefresh(seconds = 30): void {
  refreshDeadline = Date.now() + Math.max(5, seconds) * 1000
  ensureEngine()
}

// Разовый запрос с внутренними ретраями (раз в секунду, до maxAttempts).
// Возвращает подтверждённые сервером статы или бросает ошибку — вызывающий
// код применяет их сам (например, тост о повышении лиги в дуэлях).
export async function refreshServerStatsRetried(maxAttempts = 20): Promise<ServerStats> {
  ensureEngine()
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      useSyncStatus.getState().setPhase('sending')
      const p = usePlayer.getState().profile
      const res = await api.playerState({ id: p.id, name: p.name, avatar: p.avatar })
      applyServerStats(res.stats)
      useSyncStatus.getState().setPhase('idle')
      useSyncStatus.getState().pulseDelivered()
      return res.stats
    } catch (e) {
      // Отказ по существу (например, пустой playerId): ретраи не помогут —
      // раньше цикл крутился все 20 попыток вхолостую
      if (isDefinitiveRejection(e)) throw e
      useSyncStatus.getState().setPhase('waiting')
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
  useSyncStatus.getState().setPhase('waiting')
  throw new Error('Сервер недоступен: не удалось подтвердить прогресс')
}

// ─── Гарантированная отправка XP ─────────────────────────────────────────────
// Сразу пробуем доставить; при сбое событие ложится в очередь и доставляется
// движком. В любом случае ошибку наружу НЕ бросаем: ответственность на движке,
// игрок видит состояние по плашке.
export async function sendXpGuaranteed(payload: PendingXp['payload']): Promise<void> {
  const eventId = makeEventId()
  ensureEngine()
  try {
    useSyncStatus.getState().setPhase('sending')
    const res = await api.earnXp({ ...payload, eventId })
    // Сервер подтвердил начисление — только теперь его статы в локальный профиль
    applyServerStats(res.stats)
    useSyncStatus.getState().setPhase('idle')
    useSyncStatus.getState().pulseDelivered()
    return
  } catch (e) {
    if (isDefinitiveRejection(e)) {
      // Сервер отказал по существу (невалидный payload): в очередь не кладём —
      // вечный ретрай отвергнутого события только вешал бы плашку «нет связи»
      console.warn('[xp-sync] XP отклонён сервером, повторов не будет:', e instanceof Error ? e.message : e)
      useSyncStatus.getState().setPhase('idle')
      return
    }
    // Сеть/сервер недоступны: сохраняем событие (тот же eventId!) и повторяем
    const items = readQueue().filter((x) => x.id !== eventId)
    items.push({ id: eventId, at: new Date().toISOString(), payload })
    writeQueue(items)
    reportCounts()
    useSyncStatus.getState().setPhase('waiting')
  }
}

// ─── Движок доставки: тик раз в 1 секунду ────────────────────────────────────
let engineStarted = false
let engineBusy = false

// Инициализация при запуске приложения (app.tsx): тикающий движок ретраев +
// честные счётчики очередей в плашке статуса
export function initXpSync(): void {
  ensureEngine()
}

function ensureEngine(): void {
  if (engineStarted || typeof window === 'undefined') return
  engineStarted = true

  window.setInterval(() => void engineTick(), 1000)
  window.addEventListener('online', () => void engineTick())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void engineTick()
  })
  reportCounts()
}

async function engineTick(): Promise<void> {
  if (engineBusy) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    useSyncStatus.getState().setPhase('waiting')
    return
  }
  const xpItems = readQueue()
  const studyLeft = studyQueueSize()
  const wantRefresh = refreshDeadline > Date.now()
  reportCounts()

  if (xpItems.length === 0 && studyLeft === 0 && !wantRefresh) {
    useSyncStatus.getState().setPhase('idle')
    return
  }
  // Отправляем только на видимой вкладке — фоновую iOS-вкладку браузер всё
  // равно заморозит, а висящий запрос только мешает
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return

  engineBusy = true
  useSyncStatus.getState().setPhase('sending')
  try {
    // 1) Очередь XP: по одному событию, каждое — со своим eventId (идемпотентно).
    //    Сбой = сервер недоступен: прекращаем попытку, всё остаётся в очереди.
    let delivered = 0
    let failed = false
    for (const item of xpItems) {
      try {
        const res = await api.earnXp({ ...item.payload, eventId: item.id })
        applyServerStats(res.stats)
        delivered += 1
        const rest = readQueue().filter((x) => x.id !== item.id)
        writeQueue(rest)
        reportCounts()
      } catch (e) {
        // Сервер отказал по существу (нет игрока, невалидный payload) — событие
        // снимается с очереди: раньше такие «зомби» ретраились каждую секунду
        // вечно, держа плашку «Нет связи» бесконечно.
        if (isDefinitiveRejection(e)) {
          writeQueue(readQueue().filter((x) => x.id !== item.id))
          reportCounts()
          console.warn('[xp-sync] событие отклонено сервером, снято с очереди:', item.id, e instanceof Error ? e.message : e)
          continue
        }
        // Сеть/5xx/429: сервер не подтвердил — прекращаем тик, повтор через секунду
        failed = true
        break
      }
    }
    if (delivered > 0 && !failed) useSyncStatus.getState().pulseDelivered()

    // 2) Бипки (очередь учебных дней) — тот же движок, тот же ритм ретраев
    if (!failed && studyLeft > 0) {
      await flushStudyDayQueue()
    }

    // 3) Плановый рефреш профиля (итог дуэли) — когда очереди пусты
    if (!failed && xpItems.length === 0 && studyLeft === 0 && wantRefresh) {
      try {
        const p = usePlayer.getState().profile
        const res = await api.playerState({ id: p.id, name: p.name, avatar: p.avatar })
        applyServerStats(res.stats)
        refreshDeadline = 0
        useSyncStatus.getState().setPhase('idle')
        useSyncStatus.getState().pulseDelivered()
        return
      } catch {
        // дедлайн остаётся — следующий тик повторит
      }
    }

    useSyncStatus.getState().setPhase(failed || xpQueueSize() + studyQueueSize() > 0 ? 'waiting' : 'idle')
  } finally {
    engineBusy = false
  }
}
