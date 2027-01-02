import { db } from '@/lib/db'

// ─── Краткая сводка по лягушкам для профиля игрока ────────────────────────────
// Отдельный лёгкий модуль (только db): его импортируют и players.ts (публичный
// профиль), и роуты state — без циклических зависимостей с серверной логикой
// «Побега от Оли» (src/lib/server/frog.ts).

export interface FrogSummaryRow {
  frogId: string
  frogName: string
  lang: string
  emoji: string
  color: string
  alive: boolean
  dayNumber: number
  fedToday: number
  dailyNorm: number
  totalWords: number
  bestTotalWords: number
  escapes: number
  deaths: number
  /** God-режим: дневной лимит снят (кнопка «снять лимит» уже нажата) */
  godUnlocked?: boolean
}

// У игрока НЕСКОЛЬКО лягушек (по одной на язык) — возвращаем все, от старой к новой
export async function getFrogSummaries(playerId: string): Promise<FrogSummaryRow[]> {
  try {
    const frogs = await db.frogEscape.findMany({
      where: { playerId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        frogName: true,
        lang: true,
        emoji: true,
        color: true,
        alive: true,
        dayNumber: true,
        fedToday: true,
        dailyNorm: true,
        totalWords: true,
        bestTotalWords: true,
        escapes: true,
        deaths: true,
        godUnlocked: true,
      },
    })
    return frogs.map((f) => ({
      frogId: f.id,
      frogName: f.frogName,
      lang: f.lang,
      emoji: f.emoji,
      color: f.color,
      alive: f.alive,
      dayNumber: f.dayNumber,
      fedToday: f.fedToday,
      dailyNorm: f.dailyNorm,
      totalWords: f.totalWords,
      bestTotalWords: f.bestTotalWords,
      escapes: f.escapes,
      deaths: f.deaths,
      godUnlocked: f.godUnlocked,
    }))
  } catch {
    return []
  }
}
