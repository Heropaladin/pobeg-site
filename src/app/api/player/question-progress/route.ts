import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Прогресс игрока по вопросам (умная выдача практики) ──────────────────────
// GET  /api/player/question-progress?playerId=…&unitIds=a,b,c
//      → статистика по вопросам указанных юнитов (seen/correct/error/streak).
// POST /api/player/question-progress { playerId, results: [{ questionId, correct }] }
//      → отчёт после практики: seenCount растёт всегда, верные — серия и счётчик,
//        ошибки — errorCount + сброс серии + метка lastWrongAt.

// GET: прогресс по вопросам юнитов. QuestionProgress хранится БЕЗ FK на вопрос
// (вопрос могут удалить), поэтому сначала берём id вопросов юнитов, затем их
// прогресс.
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  if (!playerId) return NextResponse.json({ error: 'Нужен playerId' }, { status: 400 })
  const unitIds = (req.nextUrl.searchParams.get('unitIds') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 200)
  try {
    if (unitIds.length === 0) return NextResponse.json({ progress: [] })
    const questionRows = await db.question.findMany({
      where: { unitId: { in: unitIds } },
      select: { id: true },
    })
    const ids = questionRows.map((q) => q.id)
    if (ids.length === 0) return NextResponse.json({ progress: [] })
    const rows = await db.questionProgress.findMany({
      where: { playerId, questionId: { in: ids } },
    })
    return NextResponse.json({
      progress: rows.map((r) => ({
        questionId: r.questionId,
        seenCount: r.seenCount,
        correctCount: r.correctCount,
        errorCount: r.errorCount,
        correctStreak: r.correctStreak,
        lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
        lastWrongAt: r.lastWrongAt?.toISOString() ?? null,
      })),
    })
  } catch (e) {
    console.error('question-progress GET error', e)
    return NextResponse.json({ error: 'Не удалось загрузить прогресс вопросов' }, { status: 500 })
  }
}

// POST: отчёт о результатах практики (до 200 вопросов за раз).
// Upsert по паре (playerId, questionId); выполняем параллельно — дубликаты в
// списке безопасны (конфликт уникальной пары глотается .catch).
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { playerId?: unknown; results?: unknown } | null
  const playerId = String(body?.playerId ?? '').trim()
  const rawResults = Array.isArray(body?.results) ? (body?.results as unknown[]) : []
  if (!playerId || rawResults.length === 0) return NextResponse.json({ ok: true })

  const results = rawResults
    .slice(0, 200)
    .map((r) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : null))
    .filter((r): r is Record<string, unknown> => r !== null)
    .map((r) => ({ questionId: String(r.questionId ?? '').trim().slice(0, 60), correct: Boolean(r.correct) }))
    .filter((r) => r.questionId.length > 0)
  if (results.length === 0) return NextResponse.json({ ok: true })

  const now = new Date()
  try {
    await Promise.all(
      results.map((r) =>
        db.questionProgress
          .upsert({
            where: { playerId_questionId: { playerId, questionId: r.questionId } },
            create: {
              playerId,
              questionId: r.questionId,
              seenCount: 1,
              correctCount: r.correct ? 1 : 0,
              errorCount: r.correct ? 0 : 1,
              correctStreak: r.correct ? 1 : 0,
              lastSeenAt: now,
              lastWrongAt: r.correct ? null : now,
            },
            update: {
              seenCount: { increment: 1 },
              correctCount: r.correct ? { increment: 1 } : undefined,
              errorCount: r.correct ? undefined : { increment: 1 },
              correctStreak: r.correct ? { increment: 1 } : { set: 0 },
              lastSeenAt: now,
              ...(r.correct ? {} : { lastWrongAt: now }),
            },
          })
          .catch(() => undefined),
      ),
    )
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('question-progress POST error', e)
    return NextResponse.json({ error: 'Не удалось сохранить прогресс' }, { status: 500 })
  }
}
