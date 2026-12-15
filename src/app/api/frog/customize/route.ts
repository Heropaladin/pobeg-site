import { NextRequest, NextResponse } from 'next/server'
import { customizeFrog, FrogError } from '@/lib/server/frog'

// POST /api/frog/customize — кастомизация лягушки: имя, эмодзи иконки быстрого
// выбора, цвет кружка, язык изучения. Быстрое различение лягушек разных языков:
// у каждой свой эмодзи/цвет + флаг языка в переключателе.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    const frogId = String(body.frogId ?? '').trim()
    if (!playerId || !frogId) {
      return NextResponse.json({ error: 'playerId и frogId обязательны' }, { status: 400 })
    }
    const frog = await customizeFrog({
      playerId,
      frogId,
      frogName: body.frogName !== undefined ? String(body.frogName) : undefined,
      emoji: body.emoji !== undefined ? String(body.emoji) : undefined,
      color: body.color !== undefined ? String(body.color) : undefined,
      lang: body.lang !== undefined ? String(body.lang) : undefined,
      // Цели рациона: игрок сам задаёт, сколько повторных и новых слов в день
      repeatGoal: body.repeatGoal !== undefined ? Number(body.repeatGoal) : undefined,
      newWordsGoal: body.newWordsGoal !== undefined ? Number(body.newWordsGoal) : undefined,
    })
    return NextResponse.json({ ok: true, frog })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Не удалось настроить лягушку'
    return NextResponse.json(
      { error: message },
      { status: e instanceof FrogError ? 400 : 500 },
    )
  }
}
