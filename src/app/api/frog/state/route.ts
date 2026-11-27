import { NextRequest, NextResponse } from 'next/server'
import { getFrogState } from '@/lib/server/frog'

// POST /api/frog/state — состояние лягушки + закрытие вчерашнего дня
// (побег при выполненной норме, смерть — при проваленной). Часовой пояс
// передаётся клиентом, дни считаются по календарю устройства игрока.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const result = await getFrogState({
      playerId,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      tzOffset: Number(body.tzOffset ?? 0),
      // Бэкап лягушки с устройства: если база пересоздана (exists:false),
      // сервер восстановит лягушку со словарём и рекордами из бэкапа.
      backup: body.backup && typeof body.backup === 'object' ? body.backup : null,
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить состояние лягушки' },
      { status: 500 },
    )
  }
}
