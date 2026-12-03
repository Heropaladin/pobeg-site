import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// POST /api/courses/[id]/units — создать юнит (только god)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const title = String(body.title ?? '').trim()
    if (!title) return NextResponse.json({ error: 'Укажите название юнита' }, { status: 400 })
    const course = await db.course.findUnique({ where: { id } })
    if (!course) return NextResponse.json({ error: 'Курс не найден' }, { status: 404 })
    const count = await db.unit.count({ where: { courseId: id } })
    const unit = await db.unit.create({
      data: {
        courseId: id,
        title,
        subtitle: String(body.subtitle || '').slice(0, 200),
        order: count,
      },
    })
    return NextResponse.json({ unit }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось создать юнит' }, { status: 500 })
  }
}
