import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// DELETE /api/words/[id]
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    await db.word.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить слово' }, { status: 500 })
  }
}

// PATCH /api/words/[id] — правка слова. Пока поддерживаем только аудио:
// { audioUrl: "/audio/xxx.mp3" } — свой звук вместо синтеза речи; "" — убрать аудио.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const body = (await req.json()) as { audioUrl?: unknown }
    if (typeof body.audioUrl !== 'string') {
      return NextResponse.json({ error: 'Ожидается поле audioUrl (строка)' }, { status: 400 })
    }
    const audioUrl = body.audioUrl.trim().slice(0, 500)
    const word = await db.word.update({ where: { id }, data: { audioUrl } })
    return NextResponse.json({ word })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить слово' }, { status: 500 })
  }
}
