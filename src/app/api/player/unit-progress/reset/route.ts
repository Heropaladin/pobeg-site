import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Сброс прогресса юнита: кнопка «Начать заново» на плашке юнита ─────────────
// POST /api/player/unit-progress/reset { playerId, unitId }
// Чистит UnitProgress (пройден/ошибки/слова юнита) и LessonProgress (прогресс
// шагов урока: решённые задания, очереди штрафных, страницы). Прогресс СЛОВ в
// SRS (WordProgress) и «работа над ошибками» не трогаются — они живут своей
// жизнью вне юнита. История попыток юнита (UnitAttempt) сохраняется.

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { playerId?: unknown; unitId?: unknown } | null
    const playerId = String(body?.playerId ?? '').trim()
    const unitId = String(body?.unitId ?? '').trim()
    if (!playerId || !unitId) return NextResponse.json({ error: 'Нужны playerId и unitId' }, { status: 400 })

    const [unitProgressDeleted, lessonProgressDeleted] = await db.$transaction([
      db.unitProgress.deleteMany({ where: { playerId, unitId } }),
      db.lessonProgress.deleteMany({ where: { playerId, unitId } }),
    ])

    return NextResponse.json({
      ok: true,
      deleted: { unitProgress: unitProgressDeleted.count, lessonProgress: lessonProgressDeleted.count },
    })
  } catch (e) {
    console.error('unit-progress reset error', e)
    return NextResponse.json({ error: 'Не удалось сбросить прогресс юнита' }, { status: 500 })
  }
}
