import { NextRequest, NextResponse } from 'next/server'
import { avatarGenFromReq, spendXp, tzFromReq } from '@/lib/server/players'

// POST /api/player/spend — покупка предмета магазина за XP
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { stats, promoted } = await spendXp({
      playerId: String(body.playerId ?? ''),
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      tzOffset: tzFromReq(req),
      itemId: String(body.itemId ?? ''),
      cost: Number(body.cost ?? 0),
    })
    return NextResponse.json({ stats, promoted })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось совершить покупку' },
      { status: 400 },
    )
  }
}
