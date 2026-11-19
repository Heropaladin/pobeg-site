import { NextRequest, NextResponse } from 'next/server'
import { listBuns, updateBunGift } from '@/lib/server/players'

// GET /api/player/buns?playerId=... — булочки Галлины игрока
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  try {
    const buns = await listBuns(playerId)
    return NextResponse.json({ buns })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить булочки' },
      { status: 500 },
    )
  }
}

// PATCH /api/player/buns — обменять булочку на подарок (вписать/изменить желание)
export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      playerId?: string
      bunId?: string
      giftText?: string
      giftState?: string
    }
    if (!body.playerId || !body.bunId) {
      return NextResponse.json({ error: 'playerId и bunId обязательны' }, { status: 400 })
    }
    const state = body.giftState === 'RECEIVED' ? 'RECEIVED' : body.giftState === 'WISH' ? 'WISH' : undefined
    const bun = await updateBunGift({
      playerId: String(body.playerId),
      bunId: String(body.bunId),
      giftText: body.giftText !== undefined ? String(body.giftText) : undefined,
      giftState: state,
    })
    return NextResponse.json({ bun })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось обновить булочку' },
      { status: 400 },
    )
  }
}
