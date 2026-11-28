import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// GET /api/courses — список курсов с юнитами и счётчиками
export async function GET() {
  const courses = await db.course.findMany({
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    include: {
      units: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        include: { _count: { select: { words: true, grammar: true, questions: true } } },
      },
    },
  })

  return NextResponse.json({
    courses: courses.map((c) => ({
      id: c.id,
      name: c.name,
      emoji: c.emoji,
      speechLang: c.speechLang,
      description: c.description,
      units: c.units.map((u) => ({
        id: u.id,
        title: u.title,
        subtitle: u.subtitle,
        order: u.order,
        wordsCount: u._count.words,
        grammarCount: u._count.grammar,
        questionsCount: u._count.questions,
      })),
    })),
  })
}

// POST /api/courses — создать курс (только god)
export async function POST(req: NextRequest) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  try {
    const body = await req.json()
    const name = String(body.name ?? '').trim()
    if (!name) {
      return NextResponse.json({ error: 'Укажите название курса' }, { status: 400 })
    }
    const count = await db.course.count()
    const course = await db.course.create({
      data: {
        name,
        emoji: String(body.emoji || '🌍').slice(0, 8),
        speechLang: String(body.speechLang || 'es-ES'),
        description: String(body.description || '').slice(0, 300),
        order: count,
      },
    })
    return NextResponse.json({ course }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось создать курс' }, { status: 500 })
  }
}
