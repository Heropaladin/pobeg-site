import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { awardLanguageLevel } from '@/lib/server/exams'
import { languageLevelLabel } from '@/lib/language-levels'

// ─── Попытка экзамена: сохранение результата + присвоение уровня при сдаче ────
// POST /api/exams/[id]/attempt { playerId, correct, total }
// Возвращает { attempt, prevBest, levelAwarded } — prevBest нужна экрану
// результата для подсветки «лучше/хуже/поровну» против прошлой лучшей попытки.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const playerId = String(body?.playerId ?? '').trim()
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })

  try {
    const exam = await db.exam.findUnique({ where: { id } })
    if (!exam) return NextResponse.json({ error: 'Экзамен не найден' }, { status: 404 })

    const correct = Math.max(0, Math.round(Number(body?.correct ?? 0)) || 0)
    const total = Math.max(0, Math.round(Number(body?.total ?? 0)) || 0)
    const percent = total > 0 ? Math.min(100, Math.max(0, Math.round((correct / total) * 100))) : 0
    const passed = total > 0 && percent >= exam.passPercent

    // Лучшая ПРОШЛАЯ попытка (до этой): максимум по проценту
    const prevBest = await db.examAttempt.findFirst({
      where: { examId: exam.id, playerId },
      orderBy: [{ percent: 'desc' }, { createdAt: 'desc' }],
      select: { correct: true, total: true, percent: true, passed: true },
    })

    const saved = await db.examAttempt.create({
      data: { examId: exam.id, playerId, correct, total, percent, passed },
      select: { id: true, correct: true, total: true, percent: true, passed: true, createdAt: true },
    })

    let levelAwarded: string | null = null
    if (passed) {
      levelAwarded = await awardLanguageLevel(playerId, exam.language, exam.code)
    }

    return NextResponse.json({
      attempt: {
        id: saved.id,
        correct: saved.correct,
        total: saved.total,
        percent: saved.percent,
        passed: saved.passed,
        createdAt: saved.createdAt.toISOString(),
      },
      prevBest: prevBest
        ? { correct: prevBest.correct, total: prevBest.total, percent: prevBest.percent, passed: prevBest.passed }
        : null,
      levelAwarded: levelAwarded ? { code: levelAwarded, label: languageLevelLabel(levelAwarded) } : null,
      passPercent: exam.passPercent,
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить попытку' }, { status: 500 })
  }
}

// GET /api/exams/[id]/attempt?playerId=… — история попыток игрока (последние 20)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  try {
    const attempts = await db.examAttempt.findMany({
      where: { examId: id, playerId },
      orderBy: [{ createdAt: 'desc' }],
      take: 20,
      select: { id: true, correct: true, total: true, percent: true, passed: true, createdAt: true },
    })
    return NextResponse.json({
      attempts: attempts.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить попытки' }, { status: 500 })
  }
}
