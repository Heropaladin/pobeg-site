import { NextRequest, NextResponse } from 'next/server'
import { ensurePlayer, toPublicPlayerDto } from '@/lib/server/players'

// GET /api/player/state?playerId=... — состояние кошелька/рейтинга игрока
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  const name = req.nextUrl.searchParams.get('name') ?? undefined
  const avatar = req.nextUrl.searchParams.get('avatar') ?? undefined
  try {
    const { stats, promoted } = await ensurePlayer({ id: playerId, name, avatar })
    return NextResponse.json({ stats: { ...toPublicPlayerDto(stats), promoted } })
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
    return NextResponse.json({ stats: { ...toPublicPlayerDto(stats), promoted } })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 400 },
    )
  }
}
