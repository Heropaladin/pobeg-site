import { NextRequest, NextResponse } from 'next/server'
import { getFrogState } from '@/lib/server/frog'

// POST /api/frog/state — состояние лягушки + закрытие вчерашнего дня
// (побег при выполненной норме, смерть — при проваленной). Часовой пояс
// передаётся клиентом, дни считаются по календарю устройства игрока.
// frogId — какая именно лягушка (у игрока их несколько, по одной на язык);
// без frogId возвращается первая (самая старая).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const result = await getFrogState({
      playerId,
      frogId: body.frogId ? String(body.frogId) : undefined,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      tzOffset: body.tzOffset !== undefined && Number.isFinite(Number(body.tzOffset)) ? Number(body.tzOffset) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить состояние лягушки' },
      { status: 500 },
    )
  }
}
