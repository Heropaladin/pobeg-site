import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// DELETE /api/questions/[id]
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    await db.question.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить вопрос' }, { status: 500 })
  }
}

// PATCH /api/questions/[id] — правка вопроса. Поддерживаем аудио-поля:
// { audioUrl } — свой звук вместо синтеза речи, { audioText } — фраза для робота, { imageUrl }.
// Пустая строка у audioUrl/imageUrl сбрасывает значение.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const body = (await req.json()) as Partial<Record<'audioUrl' | 'audioText' | 'imageUrl', unknown>>
    const data: { audioUrl?: string; audioText?: string; imageUrl?: string } = {}
    for (const key of ['audioUrl', 'audioText', 'imageUrl'] as const) {
      const value = body[key]
      if (typeof value !== 'string') continue
      data[key] = value.trim().slice(0, 1000)
    }
    if (!Object.keys(data).length) {
      return NextResponse.json({ error: 'Нет полей для обновления' }, { status: 400 })
    }
    const question = await db.question.update({ where: { id }, data })
    return NextResponse.json({ question })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить вопрос' }, { status: 500 })
  }
}
