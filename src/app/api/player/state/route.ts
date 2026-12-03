import { NextRequest, NextResponse } from 'next/server'
import { avatarGenFromReq, ensurePlayer, toPublicPlayerDto, tzFromReq } from '@/lib/server/players'
import { getFrogSummaries } from '@/lib/server/frog-summary'

// GET /api/player/state?playerId=... — состояние кошелька/рейтинга игрока.
// frogs — все лягушки игрока (карточки в профиле).
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  const name = req.nextUrl.searchParams.get('name') ?? undefined
  const avatar = req.nextUrl.searchParams.get('avatar') ?? undefined
  try {
    const { stats, promoted } = await ensurePlayer({ id: playerId, name, avatar, avatarGen: avatarGenFromReq(req), tzOffset: tzFromReq(req) })
    const frogs = await getFrogSummaries(playerId)
    return NextResponse.json({
      stats: {
        ...toPublicPlayerDto(stats),
        promoted,
        serverNowMs: Date.now(),
        frogs,
      },
    })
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
    const playerId = String(body.playerId ?? '')
    const { stats, promoted } = await ensurePlayer({
      id: playerId,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      tzOffset: tzFromReq(req),
    })
    const frogs = await getFrogSummaries(playerId)
    return NextResponse.json({
      stats: {
        ...toPublicPlayerDto(stats),
        promoted,
        serverNowMs: Date.now(),
        frogs,
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 400 },
    )
  }
}
