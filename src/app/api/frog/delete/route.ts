import { NextRequest, NextResponse } from 'next/server'
import { deleteFrog, FrogError } from '@/lib/server/frog'

// POST /api/frog/delete — удалить лягушку из «Побега» (владелец; god-путь идёт
// через /api/frog/god action=delete). Необратимо: вместе со строкой забега
// удаляются слова и очередь проверок (FrogWordCheck).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '').trim()
    const frogId = String(body.frogId ?? '').trim()
    if (!playerId || !frogId) {
      return NextResponse.json({ error: 'playerId и frogId обязательны' }, { status: 400 })
    }
    await deleteFrog({ playerId, frogId })
    return NextResponse.json({ ok: true })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Не удалось удалить лягушку'
    return NextResponse.json(
      { error: message },
      { status: e instanceof FrogError ? 400 : 500 },
    )
  }
}
