import { NextRequest, NextResponse } from 'next/server'
import { listFrogs } from '@/lib/server/frog'

// GET /api/frog/list?playerId=… — все лягушки игрока (переключатель в «Побеге»
// и карточки в профиле): id, имя, язык, кастомизация иконки, состояние забега.
export async function GET(req: NextRequest) {
  try {
    const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const frogs = await listFrogs(playerId)
    return NextResponse.json({ ok: true, frogs })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить список лягушек' },
      { status: 500 },
    )
  }
}
