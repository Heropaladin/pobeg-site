'use client'

// ─── Защита профиля игрока от сброса серверной базы ──────────────────────────
// При деплое серверная база пересоздаётся: XP-кошелёк, бипки, стрики, ранг,
// булочки Галлины и их желания пропадают. Снапшот серверной статистики хранится
// в localStorage и заливается обратно на сервер (/api/player/restore), если
// серверная строка профиля пересоздана ПОСЛЕ последнего бэкапа — это верный
// признак того, что база была сброшена.

import type { ServerStats } from './player'

const STATS_KEY = 'galina:player-stats-v1'
const BUNS_KEY = 'galina:player-buns-v1'

export interface BunBackup {
  index: number
  giftText: string
  giftState: string // WISH | RECEIVED
}

interface StatsBackup {
  v: 1
  savedAt: string
  savedServerMs?: number // серверное время снятия бэкапа (stats.serverNowMs) — не зависит от часов устройства
  lastStudyDay: string
  stats: ServerStats
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage недоступен — работаем без бэкапа
  }
}

// Запомнить снапшот серверной статистики (вызывается после каждого успешного
// ответа /api/player/state — бэкап всегда свежий)
export function captureStatsBackup(stats: ServerStats): void {
  if (!stats || typeof stats.id !== 'string' || !stats.id) return
  const serverNowMs = Math.floor(Number(stats.serverNowMs) || 0)
  // Серверные часы надёжнее клиентских. Если ответ без serverNowMs (spend/earn и
  // другие старые эндпоинты) — наследуем штамп предыдущего бэкапа: иначе покупка,
  // сделанная между двумя playerState, «обезглавит» бэкап и не переживёт деплой.
  const prev = readJson<StatsBackup>(STATS_KEY)
  const carried = Math.floor(Number(prev?.savedServerMs) || 0)
  const stamp = serverNowMs > 0 ? serverNowMs : carried > 0 ? carried : undefined
  const backup: StatsBackup = {
    v: 1,
    savedAt: new Date().toISOString(),
    savedServerMs: stamp,
    lastStudyDay: String(stats.lastStudyDay ?? ''),
    stats,
  }
  writeJson(STATS_KEY, backup)
}

export function readStatsBackup(): StatsBackup | null {
  const backup = readJson<StatsBackup>(STATS_KEY)
  if (!backup || backup.v !== 1 || !backup.stats) return null
  return backup
}

// Запомнить склад булочек (с желаниями) — вызывается после ответа /api/player/buns.
// Защита от «самоуничтожения» бэкапа: если сервер только что потерял данные
// (деплой) и отдал пустые желания, прежний бэкап желаний НЕ затираем —
// объединяем по номеру слота, предпочитая непустые тексты.
export function captureBunsBackup(buns: { index: number; giftText: string; giftState: string }[]): void {
  if (!Array.isArray(buns)) return
  const slim = buns
    .filter((b) => b && Number.isFinite(b.index))
    .map((b) => ({ index: Math.floor(b.index), giftText: String(b.giftText ?? ''), giftState: String(b.giftState ?? 'WISH') }))
  const prev = readBunsBackup()
  if (prev.length > 0 && slim.length > 0) {
    const merged = new Map(prev.map((b) => [b.index, { ...b }]))
    for (const b of slim) {
      const old = merged.get(b.index)
      if (!old) {
        merged.set(b.index, b)
        continue
      }
      // берём более «богатый» вариант: серверный, если он не пустее прежнего
      if (b.giftText.trim().length >= old.giftText.trim().length) merged.set(b.index, b)
    }
    writeJson(BUNS_KEY, [...merged.values()].sort((a, b) => a.index - b.index))
    return
  }
  writeJson(BUNS_KEY, slim)
}

export function readBunsBackup(): BunBackup[] {
  const buns = readJson<BunBackup[]>(BUNS_KEY)
  return Array.isArray(buns) ? buns : []
}

// Признак сброса базы. Два независимых сигнала:
// 1) серверная строка создана ПОЗЖЕ бэкапа — база пересоздавалась с нуля
//    (классический деплой с пустой базой);
// 2) серверная строка «застыла»: её lastSeen сильно старше бэкапа — база
//    откатилась к старой копии (деплой перезаливает проект вместе с db-файлом,
//    и createdAt остаётся старым — первый сигнал не срабатывает).
// Запас 90 с — на задержки запросов и разницу часов клиент/сервер (сравниваем
// только серверные штампы, клиентские часы в расчёт не идут).
export function shouldRestoreStats(stats: ServerStats): boolean {
  const backup = readStatsBackup()
  if (!backup) return false

  // Сигнал 2: серверная строка старше бэкапа по серверным часам
  const savedServerMs = Math.floor(Number(backup.savedServerMs) || 0)
  const rowSeenMs = Math.floor(Number(stats.rowLastSeenMs) || 0)
  if (savedServerMs > 0 && rowSeenMs > 0 && rowSeenMs < savedServerMs - 90_000) return true

  // Сигнал 1: строка пересоздана после бэкапа
  if (!stats.createdAt) return false
  const createdMs = Date.parse(stats.createdAt)
  const savedMs = Date.parse(backup.savedAt)
  if (!Number.isFinite(createdMs) || !Number.isFinite(savedMs)) return false
  return createdMs > savedMs + 2000
}
