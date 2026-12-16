import { NextRequest, NextResponse } from 'next/server'
import { createFrogRun, FrogError } from '@/lib/server/frog'

// POST /api/frog/create — заводим лягушку.
//   • без frogId: НОВАЯ ДОПОЛНИТЕЛЬНАЯ лягушка (у игрока их до 8 — по одной на
//     язык, забеги независимы). lang/emoji/color — язык изучения и кастомизация
//     иконки быстрого выбора.
//   • с frogId: рестарт конкретной лягушки — обычный после смерти или force-бросок
//     живой (забег завершается как смерть, рекорды остаются).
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
      tzOffset: body.tzOffset !== undefined && Number.isFinite(Number(body.tzOffset)) ? Number(body.tzOffset) : undefined,
      force: body.force === true,
      frogId: body.frogId ? String(body.frogId) : undefined,
      lang: body.lang !== undefined ? String(body.lang) : undefined,
      emoji: body.emoji !== undefined ? String(body.emoji) : undefined,
      color: body.color !== undefined ? String(body.color) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Не удалось начать забег'
    return NextResponse.json(
      { error: message },
      { status: e instanceof FrogError ? 400 : 500 },
    )
  }
}
