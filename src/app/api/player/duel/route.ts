import { NextRequest, NextResponse } from 'next/server'
import { avatarGenFromReq, reportDuel, tzFromReq } from '@/lib/server/players'

// POST /api/player/duel — отчёт duel-service об итогах дуэли:
// статистика, рейтинг, серии, недельные очки, расчёт ставки (победитель забирает банк).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const p1 = body?.p1
    const p2 = body?.p2
    if (!p1?.id || !p2?.id) {
      return NextResponse.json({ error: 'Нужны оба игрока' }, { status: 400 })
    }
    const result = await reportDuel({
      p1: { id: String(p1.id), name: String(p1.name ?? 'Игрок'), avatar: String(p1.avatar ?? '🦙'), avatarGen: avatarGenFromReq(req) },
      p2: { id: String(p2.id), name: String(p2.name ?? 'Игрок'), avatar: String(p2.avatar ?? '🦙'), avatarGen: avatarGenFromReq(req) },
      tzOffset: tzFromReq(req),
      winnerSlot: body.winnerSlot === 'p1' || body.winnerSlot === 'p2' || body.winnerSlot === 'tie'
        ? body.winnerSlot
        : 'tie',
      wager: Number(body.wager ?? 0),
    })
    return NextResponse.json({ ok: true, p1: result.p1, p2: result.p2 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось зафиксировать дуэль' },
      { status: 500 },
    )
  }
}
