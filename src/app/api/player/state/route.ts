import { NextRequest, NextResponse } from 'next/server'
import { ensurePlayer, type PlayerStatsDto } from '@/lib/server/players'

function toDto(s: {
  id: string
  name: string
  avatar: string
  xp: number
  totalXp: number
  rating: number
  wins: number
  losses: number
  ties: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  weeklyPoints: number
  league: number
  owned: unknown
  studyStreak?: number
  bestStudyStreak?: number
  bips?: number
  bunsEarned?: number
}, promoted: boolean) {
  const dto: PlayerStatsDto & { promoted: boolean } = {
    id: s.id,
    name: s.name,
    avatar: s.avatar,
    xp: s.xp,
    totalXp: s.totalXp,
    rating: s.rating,
    wins: s.wins,
    losses: s.losses,
    ties: s.ties,
    streak: s.streak,
    bestStreak: s.bestStreak,
    bestSpeedrun: s.bestSpeedrun,
    weeklyPoints: s.weeklyPoints,
    league: s.league,
    owned: Array.isArray(s.owned) ? (s.owned as string[]) : [],
    studyStreak: s.studyStreak ?? 0,
    bestStudyStreak: s.bestStudyStreak ?? 0,
    bips: s.bips ?? 0,
    bunsEarned: s.bunsEarned ?? 0,
    promoted,
  }
  return dto
}

// GET /api/player/state?playerId=... — состояние кошелька/рейтинга игрока
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  const name = req.nextUrl.searchParams.get('name') ?? undefined
  const avatar = req.nextUrl.searchParams.get('avatar') ?? undefined
  try {
    const { stats, promoted } = await ensurePlayer({ id: playerId, name, avatar })
    return NextResponse.json({ stats: toDto(stats, promoted) })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 400 },
    )
  }
}

// POST /api/player/state — то же самое, но телом (удобно клиенту)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const { stats, promoted } = await ensurePlayer({
      id: String(body.playerId ?? ''),
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
    })
    return NextResponse.json({ stats: toDto(stats, promoted) })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 400 },
    )
  }
}
