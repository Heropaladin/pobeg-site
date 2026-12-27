import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// GET /api/courses?playerId=… — список курсов с юнитами и счётчиками.
// Для каждого юнита — инфо об экзамене юнита (сколько вопросов в пуле/на
// попытке) и, если передан playerId, персональный статус (сдан/попытки/лучший).
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  const courses = await db.course.findMany({
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    include: {
      units: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        include: { _count: { select: { words: true, grammar: true, questions: true } } },
      },
    },
  })

  // Экзамены юнитов: сколько вопросов взято на попытку (pick по непустым секциям)
  const examRows = await db.unitExam.findMany({ select: { id: true, unitId: true, sections: true } })
  const examByUnit = new Map<string, { total: number; passed: boolean; attempts: number; bestPercent: number }>()
  for (const row of examRows) {
    const sections = Array.isArray(row.sections) ? (row.sections as { pick?: number; questions?: unknown[] }[]) : []
    const total = sections.reduce((acc, s) => acc + (Array.isArray(s?.questions) && s.questions.length > 0 ? Math.max(1, Math.min(20, Number(s.pick) || 9)) : 0), 0)
    examByUnit.set(row.unitId, { total, passed: false, attempts: 0, bestPercent: 0 })
  }
  // Персональный статус экзаменов (если игрок передан): сдан / попытки / лучший %
  if (playerId && examRows.length > 0) {
    const unitByExamId = new Map(examRows.map((e) => [e.id, e.unitId]))
    const attempts = await db.unitExamAttempt.findMany({
      where: { playerId, examId: { in: examRows.map((e) => e.id) }, status: 'submitted' },
      select: { examId: true, passed: true, percent: true },
    })
    for (const a of attempts) {
      const uid = unitByExamId.get(a.examId)
      if (!uid) continue
      const entry = examByUnit.get(uid)
      if (!entry) continue
      entry.attempts += 1
      entry.passed = entry.passed || a.passed
      entry.bestPercent = Math.max(entry.bestPercent, a.percent)
    }
  }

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
        exam: examByUnit.get(u.id) ?? null,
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
