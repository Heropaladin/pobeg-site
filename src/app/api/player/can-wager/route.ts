import { NextRequest, NextResponse } from 'next/server'
import { canWager } from '@/lib/server/players'

// POST /api/player/can-wager — проверка, хватает ли XP на ставку (использует duel-service)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const res = await canWager({
      playerId: String(body.playerId ?? ''),
      amount: Number(body.amount ?? 0),
    })
    return NextResponse.json(res)
  } catch {
    return NextResponse.json({ ok: false, xp: 0 }, { status: 200 })
  }
}
