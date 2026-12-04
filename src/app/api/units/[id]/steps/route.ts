import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import type { LessonStepBody, LessonStepKind } from '@/lib/types'

// ─── Шаги урока юнита (Task 2-a: редактор юнитов для учителя) ─────────────────

const STEP_KINDS: LessonStepKind[] = ['INTRO', 'THEORY', 'QUIZ', 'VOCABULARY', 'VOCAB_TEST', 'BLOCKS']

// Значения body по умолчанию: у каждого kind своя минимальная структура,
// чтобы шаг сразу открывался в уроке без ошибок рендера
function defaultBodyFor(kind: LessonStepKind): LessonStepBody {
  switch (kind) {
    case 'INTRO':
      return { objectives: [], applications: [] }
    case 'THEORY':
      return { sections: [] }
    case 'QUIZ':
      return { questionIds: [] }
    case 'VOCAB_TEST':
      return { words: [] }
    case 'BLOCKS':
      return { blocks: [] }
    case 'VOCABULARY':
    default:
      return {}
  }
}

// GET /api/units/[id]/steps — список шагов юнита в порядке order
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const steps = await db.lessonStep.findMany({
      where: { unitId: id },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    })
    return NextResponse.json({ steps })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить шаги урока' }, { status: 500 })
  }
}

// POST /api/units/[id]/steps — создать шаг: { kind, title, subtitle?, body?, order? }
// Если order не задан — шаг ставится последним (max(order) + 1). Только god.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const kind = String(body.kind ?? '')
    if (!STEP_KINDS.includes(kind as LessonStepKind)) {
      return NextResponse.json({ error: 'Неверный тип шага' }, { status: 400 })
    }
    const title = String(body.title ?? '').trim()
    if (!title) {
      return NextResponse.json({ error: 'Укажите название шага' }, { status: 400 })
    }
    const subtitle = String(body.subtitle ?? '').trim().slice(0, 200)

    // body: переданный JSON или структура по умолчанию для этого kind
    const rawBody = body.body !== undefined ? body.body : defaultBodyFor(kind as LessonStepKind)
    if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'body должен быть JSON-объектом' }, { status: 400 })
    }

    const unit = await db.unit.findUnique({ where: { id } })
    if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })

    // order: явное значение или «последним»
    let order: number
    if (body.order !== undefined) {
      order = Math.max(0, Math.floor(Number(body.order) || 0))
    } else {
      const last = await db.lessonStep.findFirst({
        where: { unitId: id },
        orderBy: { order: 'desc' },
        select: { order: true },
      })
      order = (last?.order ?? -1) + 1
    }

    const step = await db.lessonStep.create({
      data: { unitId: id, kind, title, subtitle, body: rawBody, order },
    })
    return NextResponse.json({ step }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось создать шаг урока' }, { status: 500 })
  }
}
