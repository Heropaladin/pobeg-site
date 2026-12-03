import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// POST /api/units/[id]/grammar — добавить правило (только god)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const title = String(body.title ?? '').trim()
    const explanation = String(body.explanation ?? '').trim()
    if (!title || !explanation) {
      return NextResponse.json({ error: 'Нужны заголовок и объяснение' }, { status: 400 })
    }
    const unit = await db.unit.findUnique({ where: { id } })
    if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })
    const rawExamples = Array.isArray(body.examples) ? body.examples : []
    const examples = rawExamples
      .map((e: { text?: unknown; translation?: unknown }) => ({
        text: String(e?.text ?? '').trim(),
        translation: String(e?.translation ?? '').trim(),
      }))
      .filter((e: { text: string }) => e.text)
    const base = await db.grammarRule.count({ where: { unitId: id } })
    const rule = await db.grammarRule.create({
      data: { unitId: id, title, explanation, examples, order: base },
    })
    return NextResponse.json({ rule }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось добавить правило' }, { status: 500 })
  }
}
