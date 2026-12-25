import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { toExamDto } from '@/lib/server/exams'

// ─── Экзамен [id]: вопросы для прохождения + правка/удаление (god) ────────────

// GET /api/exams/[id]?playerId=… — карточка экзамена с допуском и ВОПРОСАМИ.
// Вопросы отдаются целиком (как в уроках: проверка ответа на клиенте).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  try {
    const row = await db.exam.findUnique({ where: { id } })
    if (!row) return NextResponse.json({ error: 'Экзамен не найден' }, { status: 404 })
    const questionIds = Array.isArray(row.questionIds) ? row.questionIds.filter((x): x is string => typeof x === 'string') : []
    const questions = questionIds.length
      ? await db.question.findMany({
          where: { id: { in: questionIds } },
          select: {
            id: true,
            type: true,
            topic: true,
            prompt: true,
            options: true,
            correctAnswer: true,
            explanation: true,
            audioText: true,
            audioUrl: true,
            imageUrl: true,
          },
        })
      : []
    // Сохраняем порядок вопросов, заданный учителем
    const byId = new Map(questions.map((q) => [q.id, q]))
    const ordered = questionIds.map((qid) => byId.get(qid)).filter((q): q is (typeof questions)[number] => Boolean(q))
    const exam = await toExamDto(row, playerId)
    return NextResponse.json({ exam, questions: ordered })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить экзамен' }, { status: 500 })
  }
}

// DELETE /api/exams/[id] — удалить экзамен (god)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    await db.exam.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить экзамен' }, { status: 500 })
  }
}
