import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// GET /api/units/[id] — юнит с материалами (для страницы урока и редактора)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const unit = await db.unit.findUnique({
    where: { id },
    include: {
      course: { select: { id: true, name: true, emoji: true, speechLang: true } },
      words: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
      grammar: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
      questions: { orderBy: [{ createdAt: 'asc' }] },
    },
  })
  if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })
  return NextResponse.json({ unit })
}

// PATCH /api/units/[id]
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const body = await req.json()
    const data: Record<string, unknown> = {}
    if (body.title !== undefined) data.title = String(body.title).trim()
    if (body.subtitle !== undefined) data.subtitle = String(body.subtitle).slice(0, 200)
    if (body.order !== undefined) data.order = Number(body.order) || 0
    const unit = await db.unit.update({ where: { id }, data })
    return NextResponse.json({ unit })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить юнит' }, { status: 500 })
  }
}

// DELETE /api/units/[id]
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    await db.unit.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить юнит' }, { status: 500 })
  }
}
