import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { effectiveBunsEarned } from '@/lib/server/players'

// GET /api/leaderboard?mode=ranked|rating|xp — таблица лидеров
const MODES = ['ranked', 'rating', 'xp'] as const

export async function GET(req: NextRequest) {
  const requested = req.nextUrl.searchParams.get('mode') ?? 'ranked'
  const mode = (MODES as readonly string[]).includes(requested) ? requested : 'ranked'

  const orderBy =
    mode === 'xp'
      ? ([{ totalXp: 'desc' as const }, { wins: 'desc' as const }])
      : mode === 'rating'
        ? ([{ rating: 'desc' as const }, { wins: 'desc' as const }])
        : // Ранговый ладдер: лига → дивизион → LP → скрытый mmr
          ([{ rankLeague: 'desc' as const }, { rankDiv: 'desc' as const }, { lp: 'desc' as const }, { mmr: 'desc' as const }, { wins: 'desc' as const }])

  const players = await db.playerStats.findMany({
    // Показываем только тех, кто уже проявил активность (иначе на доске шум из «пустых» профилей)
    where: { OR: [{ rating: { gt: 0 } }, { totalXp: { gt: 0 } }, { lp: { gt: 0 } }, { mmr: { gt: 0 } }, { bips: { gt: 0 } }] },
    orderBy,
    take: 50,
  })

  // Булочки Галлины у лидеров: заработанные булочки (не сбрасываются при обрыве стрика)
  const bunsById = new Map(players.map((p) => [p.id, effectiveBunsEarned(p)]))

  return NextResponse.json({
    mode,
    players: players.map((p, i) => {
      const promoBestOf = Number(p.promoBestOf) || 0
      return {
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
        league: p.rankLeague, // совместимость со старыми клиентами
        rankLeague: p.rankLeague,
        rankDiv: p.rankDiv,
        lp: p.lp,
        mmr: p.mmr,
        demotionShield: p.demotionShield,
        promo: promoBestOf === 3 || promoBestOf === 5 ? { bestOf: promoBestOf, wins: p.promoWins, losses: p.promoLosses } : null,
        studyStreak: p.studyStreak,
        bips: p.bips,
        bunsCount: bunsById.get(p.id) ?? 0,
        lastSeen: p.lastSeen,
      }
    }),
  })
}
