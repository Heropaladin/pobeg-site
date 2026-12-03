'use client'

// ─── Очередь недоставленных учебных дней (бипок) ─────────────────────────────
// Проблема: бипка отправляется на сервер один раз, и при сбое сети/сервера
// запрос молча терялся (.catch(() => undefined)) — игрок «получил бипку»
// локально, но сервер её никогда не записал: бипки не прибавились, стрик
// на булочке 0/30, «заходил вчера». Теперь неудачная отметка дня сохраняется
// в localStorage и автоматически дОтправляется при запуске приложения,
// возврате на вкладку и перед каждой новой бипкой.

import { api } from './api'
import { applyServerStats, usePlayer } from './player'
import { useSyncStatus } from './sync-status'

export interface PendingStudyDay {
  key: string // дедупликация: игрок + юнит/бипка + день
  at: string // ISO — когда встало в очередь (диагностика)
  payload: {
    playerId: string
    unitId?: string
    bip?: boolean
    localDay: string
    tzOffset: number
  }
}

const QUEUE_KEY = 'galina:study-day-queue-v1'

function readQueue(): PendingStudyDay[] {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return Array.isArray(parsed) ? (parsed as PendingStudyDay[]).filter((x) => x && x.key && x.payload) : []
  } catch {
    return []
  }
}

function writeQueue(items: PendingStudyDay[]): void {
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-40)))
  } catch {
    // localStorage недоступен — очереди нет, бипки живут одним запросом
  }
}

// Ключ дедупликации: один и тот же день/юнит не ставим дважды (сервер всё
// равно не задвоит бипку за день, но очередь не должна распухать)
export function studyDayKey(payload: {
  playerId: string
  unitId?: string
  bip?: boolean
  localDay: string
}): string {
  return `${payload.playerId}|${payload.unitId ?? ''}|${payload.bip === false ? 'unit' : 'bip'}|${payload.localDay}`
}

// Поставить неотправленную бипку в очередь (вызывается из .catch)
export function queueStudyDay(payload: {
  playerId: string
  unitId?: string
  bip?: boolean
  localDay: string
  tzOffset: number
}): void {
  if (!payload.playerId) return
  const key = studyDayKey(payload)
  const items = readQueue().filter((x) => x.key !== key)
  items.push({ key, at: new Date().toISOString(), payload })
  writeQueue(items)
}

export interface FlushResult {
  sent: number
  left: number
  counted: number // сколько из отправленных реально дали бипку
}

// Размер очереди для плашки статуса синхронизации (чистое чтение, без запросов)
export function studyQueueSize(): number {
  if (typeof window === 'undefined') return 0
  return readQueue().length
}

// Отразить размер очереди в общем статусе (плашка «нет сети / повтор отправки»)
export function reportStudyQueueSize(): void {
  useSyncStatus.getState().setCounts({ pendingStudy: studyQueueSize() })
}

// Защита от параллельных сливов (движок xp-sync + синк в app.tsx): второй
// вызов не отправляет те же бипки повторно, а просто ждёт следующего тика.
let flushing = false

// ДОтправить все накопленные бипки. Сбои остаются в очереди до следующего
// запуска flush — бипка не теряется, пока сервер недоступен. Имя/аватар
// подставляем текущие (сервер сам пропатчит профиль, если они менялись).
export async function flushStudyDayQueue(
  onCounted?: (streak: number) => void,
): Promise<FlushResult> {
  const items = readQueue()
  useSyncStatus.getState().setCounts({ pendingStudy: items.length })
  if (items.length === 0) return { sent: 0, left: 0, counted: 0 }
  if (flushing) return { sent: 0, left: items.length, counted: 0 }

  flushing = true
  const profile = usePlayer.getState().profile
  let sent = 0
  let counted = 0
  const remaining: PendingStudyDay[] = []

  try {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!
      try {
        const res = await api.recordStudyDay({
          ...item.payload,
          playerId: item.payload.playerId || profile.id,
          name: profile.name,
          avatar: profile.avatar,
        })
        sent += 1
        if (res.countedToday) {
          counted += 1
          onCounted?.(res.streak)
        }
        // Сервер подтвердил — только теперь применяем его статы (никаких фейковых)
        applyServerStats(res.stats)
      } catch {
        // Сервер недоступен: этот элемент и все последующие остаются в очереди
        // (порядок сохранён) — повторим на следующем тике (раз в 1с)
        remaining.push(...items.slice(i))
        break
      }
    }
  } finally {
    flushing = false
    writeQueue(remaining)
    useSyncStatus.getState().setCounts({ pendingStudy: remaining.length })
    if (remaining.length === 0 && sent > 0) useSyncStatus.getState().pulseDelivered()
  }

  return { sent, left: remaining.length, counted }
}
