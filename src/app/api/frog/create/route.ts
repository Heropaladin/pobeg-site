import { NextRequest, NextResponse } from 'next/server'
import { createFrogRun } from '@/lib/server/frog'

// POST /api/frog/create — новый забег: выбор имени лягушки.
// Если лягушка жива, новый забег не заводится (возвращается текущая) —
// кроме случая force: игрок бросает живую лягушку ради новой (забег
// завершается как смерть, рекорды остаются).
// После смерти этот же вызов рестартует забег: слова/день/норма сбрасываются,
// рекорды (deaths, bestTotalWords) остаются.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const result = await createFrogRun({
      playerId,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      frogName: String(body.frogName ?? ''),
      tzOffset: Number(body.tzOffset ?? 0),
      force: body.force === true,
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось начать забег' },
      { status: 500 },
    )
  }
}
