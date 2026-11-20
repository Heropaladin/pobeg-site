import { NextRequest, NextResponse } from 'next/server'
import { getRivalrySummary } from '@/lib/server/rivalry'

// GET /api/player/rivalry?playerId=... — сводка соперничества в дуэлях:
// список соперников (дневной счёт побед/поражений, желанные бипки за цикл,
// до конца 7-дневного цикла, выигранные булочки) + булочки-желания.
export async function GET(req: NextRequest) {
  try {
    const playerId = String(req.nextUrl.searchParams.get('playerId') ?? '').trim()
    if (!playerId) {
      return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    }
    const summary = await getRivalrySummary(playerId)
    return NextResponse.json(summary)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить соперничество' },
      { status: 500 },
    )
  }
}
