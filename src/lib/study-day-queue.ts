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

// Сколько бипок ждёт догрузки (для индикатора в UI)
export function pendingStudyDayCount(): number {
  return readQueue().length
}

export interface FlushResult {
  sent: number
  left: number
  counted: number // сколько из отправленных реально дали бипку
}

// ДОтправить все накопленные бипки. Сбои остаются в очереди до следующего
// запуска flush — бипка не теряется, пока сервер недоступен. Имя/аватар
// подставляем текущие (сервер сам пропатчит профиль, если они менялись).
export async function flushStudyDayQueue(
  onCounted?: (streak: number) => void,
): Promise<FlushResult> {
  const items = readQueue()
  if (items.length === 0) return { sent: 0, left: 0, counted: 0 }

  const profile = usePlayer.getState().profile
  let sent = 0
  let counted = 0
  const remaining: PendingStudyDay[] = []

  for (const item of items) {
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
      applyServerStats(res.stats)
    } catch {
      remaining.push(item) // сервер снова недоступен — повторим позже
    }
  }

  writeQueue(remaining)
  return { sent, left: remaining.length, counted }
}
