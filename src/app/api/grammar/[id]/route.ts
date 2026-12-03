import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// PATCH /api/grammar/[id] — правка правила из редактора юнита (Task 2-a, только god):
// title, explanation, examples ([{ text, translation }])
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = (await req.json()) as Record<string, unknown>
    const data: { title?: string; explanation?: string; examples?: { text: string; translation: string }[] } = {}

    if (body.title !== undefined) {
      const title = String(body.title ?? '').trim().slice(0, 200)
      if (!title) return NextResponse.json({ error: 'Заголовок не может быть пустым' }, { status: 400 })
      data.title = title
    }
    if (body.explanation !== undefined) {
      const explanation = String(body.explanation ?? '').trim().slice(0, 3000)
      if (!explanation) return NextResponse.json({ error: 'Объяснение не может быть пустым' }, { status: 400 })
      data.explanation = explanation
    }
    if (body.examples !== undefined) {
      const raw = Array.isArray(body.examples) ? body.examples : []
      const examples = raw
        .map((e: { text?: unknown; translation?: unknown }) => ({
          text: String(e?.text ?? '').trim().slice(0, 300),
          translation: String(e?.translation ?? '').trim().slice(0, 300),
        }))
        .filter((e: { text: string }) => e.text)
      data.examples = examples
    }

    if (!Object.keys(data).length) {
      return NextResponse.json({ error: 'Нет полей для обновления' }, { status: 400 })
    }

    const rule = await db.grammarRule.update({
      where: { id },
      data: { ...data, examples: data.examples ? (data.examples as unknown as Prisma.InputJsonValue) : undefined },
    })
    return NextResponse.json({ rule })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить правило' }, { status: 500 })
  }
}

// DELETE /api/grammar/[id] — удаление правила (только god)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    await db.grammarRule.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить правило' }, { status: 500 })
  }
}
