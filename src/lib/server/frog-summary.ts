import { db } from '@/lib/db'

// ─── Краткая сводка по лягушке для профиля игрока ─────────────────────────────
// Отдельный лёгкий модуль (только db): его импортируют и players.ts (публичный
// профиль), и роуты state — без циклических зависимостей с серверной логикой
// «Побега от Оли» (src/lib/server/frog.ts).

export interface FrogSummaryRow {
  frogName: string
  alive: boolean
  dayNumber: number
  totalWords: number
  bestTotalWords: number
  escapes: number
  deaths: number
}

export async function getFrogSummary(playerId: string): Promise<FrogSummaryRow | null> {
  try {
    const frog = await db.frogEscape.findUnique({
      where: { playerId },
      select: {
        frogName: true,
        alive: true,
        dayNumber: true,
        totalWords: true,
        bestTotalWords: true,
        escapes: true,
        deaths: true,
      },
    })
    return frog
  } catch {
    return null
  }
}
