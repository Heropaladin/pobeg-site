import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { recordCourseTombstone } from '@/lib/server/content-tombstone'

// GET /api/courses/[id] — курс с юнитами и счётчиками
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const course = await db.course.findUnique({
    where: { id },
    include: {
      units: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        include: { _count: { select: { words: true, grammar: true, questions: true } } },
      },
    },
  })
  if (!course) return NextResponse.json({ error: 'Курс не найден' }, { status: 404 })
  return NextResponse.json({
    course: {
      id: course.id,
      name: course.name,
      emoji: course.emoji,
      speechLang: course.speechLang,
      description: course.description,
      units: course.units.map((u) => ({
        id: u.id,
        title: u.title,
        subtitle: u.subtitle,
        order: u.order,
        wordsCount: u._count.words,
        grammarCount: u._count.grammar,
        questionsCount: u._count.questions,
      })),
    },
  })
}

// PATCH /api/courses/[id] — переименовать и т.п. (только god)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const data: Record<string, unknown> = {}
    if (body.name !== undefined) data.name = String(body.name).trim()
    if (body.emoji !== undefined) data.emoji = String(body.emoji).slice(0, 8)
    if (body.speechLang !== undefined) data.speechLang = String(body.speechLang)
    if (body.description !== undefined) data.description = String(body.description).slice(0, 300)
    const course = await db.course.update({ where: { id }, data })
    return NextResponse.json({ course })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить курс' }, { status: 500 })
  }
}

// DELETE /api/courses/[id] — удалить курс вместе с юнитами (только god)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    // Надгробия ДО удаления (курс + все юниты): бэкапы клиента и зеркала БД
    // не воскресят ни курс, ни его юниты по старым id/названиям
    const doomed = await db.course.findUnique({ where: { id }, include: { units: { select: { id: true, title: true } } } })
    if (doomed) await recordCourseTombstone({ id: doomed.id, name: doomed.name, units: doomed.units })
    await db.course.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить курс' }, { status: 500 })
  }
}
