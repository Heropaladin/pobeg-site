'use client'

// ─── Бэкап лягушки («Побег от Оли») в localStorage ───────────────────────────
// Лягушка живёт в БД сервера строкой FrogEscape. При деплое с перезаливкой БД
// строка исчезала, и игрок заново заводил лягушку и заново кормил все слова.
// Теперь клиент после каждого ответа сервера снимает снапшот состояния
// лягушки; если сервер отвечает exists:false (база пересоздана), клиент
// отправляет бэкап — сервер восстанавливает лягушку со всем словарём забега,
// именем, днями и рекордами.

import type { FrogStateDto } from './frog'

const FROG_KEY = 'galina:frog-v1'

export interface FrogBackup {
  v: 1
  savedAt: string // ISO-время снятия снапшота (клиентские часы)
  playerId: string
  state: {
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
    fedWords: { ru: string; en: string; day: number }[]
  }
}

function readRaw(): FrogBackup | null {
  try {
    const raw = window.localStorage.getItem(FROG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as FrogBackup
    if (!parsed || parsed.v !== 1 || typeof parsed.playerId !== 'string') return null
    if (!parsed.state || typeof parsed.state !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

// Снапшот лягушки ЭТОГО игрока (на одном устройстве могут играть по очереди
// разные профили — чужой бэкап восстанавливать нельзя).
export function readFrogBackup(playerId: string): FrogBackup | null {
  const backup = readRaw()
  if (!backup || backup.playerId !== playerId) return null
  return backup
}

// Сохранять имеет смысл только существующую лягушку: exists:false означал бы
// стирание бэкапа пустым ответом (сервер потерял базу — а бэкап как раз нужен).
export function captureFrogBackup(playerId: string, state: FrogStateDto): void {
  if (!state || !state.exists) return
  try {
    const backup: FrogBackup = {
      v: 1,
      savedAt: new Date().toISOString(),
      playerId,
      state: {
        frogName: String(state.frogName ?? '').slice(0, 60),
        alive: Boolean(state.alive),
        dayNumber: Math.max(1, Math.floor(Number(state.dayNumber) || 1)),
        dailyNorm: Math.max(1, Math.floor(Number(state.dailyNorm) || 10)),
        fedToday: Math.max(0, Math.floor(Number(state.fedToday) || 0)),
        totalWords: Math.max(0, Math.floor(Number(state.totalWords) || 0)),
        escapes: Math.max(0, Math.floor(Number(state.escapes) || 0)),
        deaths: Math.max(0, Math.floor(Number(state.deaths) || 0)),
        bestTotalWords: Math.max(0, Math.floor(Number(state.bestTotalWords) || 0)),
        lastDayKey: String(state.lastDayKey ?? ''),
        // FrogStateDto не несёт пояс (сервер хранит его сам) — читаем поле
        // «по возможности»: старые серверы могли отдавать его в state
        tzOffsetMinutes: Math.floor(
          Number((state as { tzOffsetMinutes?: number }).tzOffsetMinutes ?? 0) || 0,
        ),
        fedWords: Array.isArray(state.fedWords)
          ? state.fedWords.slice(-3000).map((w) => ({
              ru: String(w?.ru ?? '').slice(0, 40),
              en: String(w?.en ?? '').slice(0, 40),
              day: Math.max(1, Math.floor(Number(w?.day) || 1)),
            }))
          : [],
      },
    }
    window.localStorage.setItem(FROG_KEY, JSON.stringify(backup))
  } catch {
    // localStorage недоступен (приватный режим/переполнение) — играем без бэкапа
  }
}
