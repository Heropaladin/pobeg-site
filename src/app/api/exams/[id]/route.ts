import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod, isAuthorizedGod } from '@/lib/server/god'
import { toExamDto } from '@/lib/server/exams'
import { parseSections, sectionTitle } from '@/lib/server/unit-exams'

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []
}

// ─── Экзамен [id]: карточка + секции + правка/удаление (god) ──────────────────

// GET /api/exams/[id]?playerId=…            — DTO с допуском + метаданные секций
//                                             (без эталонов) + legacy-вопросы.
// GET /api/exams/[id]?god=1                 — ПОЛНЫЙ конфиг секций с эталонами
//                                             (только владелец; для редактора).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  const godView = req.nextUrl.searchParams.get('god') === '1'
  try {
    const row = await db.exam.findUnique({ where: { id } })
    if (!row) return NextResponse.json({ error: 'Экзамен не найден' }, { status: 404 })

    // god-вью: полный конфиг с эталонами — читают эталоны только владельцем
    if (godView) {
      if (!(await isAuthorizedGod(req))) {
        return NextResponse.json({ error: 'Редактор экзамена доступен только владельцу' }, { status: 403 })
      }
      return NextResponse.json({
        exam: {
          id: row.id,
          language: row.language,
          code: row.code,
          title: row.title,
          description: row.description,
          passPercent: row.passPercent,
          minWords: row.minWords,
          minWordLevel: row.minWordLevel,
          unitIdList: strArr(row.unitIds),
          sections: parseSections(row.sections),
        },
      })
    }

    // Обычное чтение: DTO с допуском + метаданные секций (без эталонов)
    const sections = parseSections(row.sections).map((s) => ({
      key: s.key,
      title: sectionTitle(s.key),
      pick: s.pick,
      minCorrect: s.minCorrect,
      poolSize: s.questions.length,
    }))
    const exam = await toExamDto(row, playerId)
    const examWithSections = { ...exam, sections }
    // Секции с пулами → вопрос = сумма фактических выборок на попытку;
    // иначе остаётся legacy-подсчёт по questionIds (уже сделан в toExamDto)
    if (sections.some((s) => s.poolSize > 0)) {
      examWithSections.questionCount = sections.reduce((acc, s) => acc + Math.min(s.pick, s.poolSize), 0)
    }

    // Legacy-вопросы (плоский список questionIds) — обратная совместимость старых
    // экзаменов без секций. Вопросы отдаются целиком (как в уроках: проверка
    // ответа на клиенте).
    const questionIds = strArr(row.questionIds)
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
    return NextResponse.json({ exam: examWithSections, questions: ordered })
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
