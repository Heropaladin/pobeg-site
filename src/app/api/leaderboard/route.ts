import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// GET /api/leaderboard?mode=rating|weekly|xp — таблица лидеров
const MODES = ['rating', 'weekly', 'xp'] as const

export async function GET(req: NextRequest) {
  const mode = MODES.includes((req.nextUrl.searchParams.get('mode') ?? 'rating') as (typeof MODES)[number])
    ? (req.nextUrl.searchParams.get('mode') ?? 'rating')
    : 'rating'

  const orderBy =
    mode === 'weekly' ? { weeklyPoints: 'desc' as const } : mode === 'xp' ? { totalXp: 'desc' as const } : { rating: 'desc' as const }

  const players = await db.playerStats.findMany({
    // Показываем только тех, кто уже проявил активность (иначе на доске шум из «пустых» профилей)
    where: { OR: [{ rating: { gt: 0 } }, { totalXp: { gt: 0 } }, { weeklyPoints: { gt: 0 } }, { bips: { gt: 0 } }] },
    orderBy: [orderBy, { wins: 'desc' as const }],
    take: 50,
  })

  // Булочки Галлины у лидеров (для бейджа 🥐)
  const ids = players.map((p) => p.id)
  const bunCounts = ids.length ? await db.galinasBun.groupBy({ by: ['playerId'], where: { playerId: { in: ids } }, _count: { _all: true } }) : []
  const bunsById = new Map(bunCounts.map((b) => [b.playerId, b._count._all]))

  return NextResponse.json({
    mode,
    players: players.map((p, i) => ({
      rank: i + 1,
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      xp: p.xp,
      totalXp: p.totalXp,
      rating: p.rating,
      wins: p.wins,
      losses: p.losses,
      ties: p.ties,
      duels: p.wins + p.losses + p.ties,
      streak: p.streak,
      bestStreak: p.bestStreak,
      bestSpeedrun: p.bestSpeedrun,
      weeklyPoints: p.weeklyPoints,
      league: p.league,
      studyStreak: p.studyStreak,
      bips: p.bips,
      bunsCount: bunsById.get(p.id) ?? 0,
      lastSeen: p.lastSeen,
    })),
  })
}
