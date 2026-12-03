import { NextRequest, NextResponse } from 'next/server'
import { feedFrog } from '@/lib/server/frog'

// POST /api/frog/feed — скормить пару «русское — английское» слово.
// Сервер сам проверяет алфавит, повторы и существование слов (LLM + кэш),
// начисляет +2 XP и пишет слово в словарный запас забега.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const result = await feedFrog({
      playerId,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      ru: String(body.ru ?? ''),
      en: String(body.en ?? ''),
      tzOffset: Number(body.tzOffset ?? 0),
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось скормить слово' },
      { status: 500 },
    )
  }
}
