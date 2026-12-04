import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// ─── Правка/удаление шага урока (Task 2-a: редактор юнитов, только god) ───────

const STEP_KINDS = ['INTRO', 'THEORY', 'QUIZ', 'VOCABULARY', 'VOCAB_TEST', 'BLOCKS']

// PATCH /api/steps/[id] — правка шага: { title?, subtitle?, kind?, body? }
// body — JSON-объект, структура зависит от kind (см. src/lib/types.ts: LessonStepBody)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const data: {
      title?: string
      subtitle?: string
      kind?: string
      body?: Prisma.InputJsonValue
    } = {}

    if (body.title !== undefined) {
      const title = String(body.title ?? '').trim()
      if (!title) return NextResponse.json({ error: 'Название шага не может быть пустым' }, { status: 400 })
      data.title = title
    }
    if (body.subtitle !== undefined) {
      data.subtitle = String(body.subtitle ?? '').trim().slice(0, 200)
    }
    if (body.kind !== undefined) {
      const kind = String(body.kind)
      if (!STEP_KINDS.includes(kind)) {
        return NextResponse.json({ error: 'Неверный тип шага' }, { status: 400 })
      }
      data.kind = kind
    }
    if (body.body !== undefined) {
      const rawBody = body.body
      if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        return NextResponse.json({ error: 'body должен быть JSON-объектом' }, { status: 400 })
      }
      // Проверено выше: это объект — приводим к типу JSON-поля Prisma
      data.body = rawBody as Prisma.InputJsonValue
    }

    if (!Object.keys(data).length) {
      return NextResponse.json({ error: 'Нет полей для обновления' }, { status: 400 })
    }

    const step = await db.lessonStep.update({ where: { id }, data })
    return NextResponse.json({ step })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить шаг урока' }, { status: 500 })
  }
}

// DELETE /api/steps/[id] — удалить шаг (порядок остальных не трогаем: gaps не мешают,
// а пересортировка идёт отдельным вызовом reorder по полному списку id). Только god.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    await db.lessonStep.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить шаг урока' }, { status: 500 })
  }
}
