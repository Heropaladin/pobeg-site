import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

// ─── Детальный прогресс урока по шагам (LessonProgress) ───────────────────────
// GET  /api/player/lesson-progress?playerId=…&unitId=… → { steps: { [stepId]: data } }
// POST /api/player/lesson-progress { playerId, unitId, stepId, data }
//      → upsert: клиент шлёт ПОЛНОЕ состояние шага после каждого события
//      (решено задание, ошибка, потреблён штрафной, перелистнута страница).
//      Благодаря этому перезагрузка страницы возвращает ученика ровно туда,
//      где он остановился: решённые задания не сбрасываются, штрафные
//      перепрохождения и их 30-секундные таймеры не теряются.
//
// data — StoredStepProgress (см. src/lib/lesson-progress.ts):
// { completed: boolean, solvedTasks: string[], penaltyDone: string[],
//   queue: { kind: 'penalty'|'retry'|'revisit', blockId: string, dueAt: number|null }[],
//   pageIndex: number }

function strList(raw: unknown, maxItems: number): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const x of raw) {
    const s = String(x ?? '').trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, maxItems)
}

function sanitizeQueue(raw: unknown): { kind: 'penalty' | 'retry' | 'revisit'; blockId: string; dueAt: number | null }[] {
  if (!Array.isArray(raw)) return []
  const out: { kind: 'penalty' | 'retry' | 'revisit'; blockId: string; dueAt: number | null }[] = []
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue
    const q = item as Record<string, unknown>
    const kind = q.kind === 'penalty' ? 'penalty' : q.kind === 'revisit' ? 'revisit' : 'retry'
    const blockId = String(q.blockId ?? '').trim().slice(0, 80)
    if (!blockId) continue
    const dueAtRaw = Number(q.dueAt)
    const dueAt = Number.isFinite(dueAtRaw) && dueAtRaw > 0 ? Math.min(Math.floor(dueAtRaw), Date.now() + 24 * 3600_000) : null
    out.push({ kind, blockId, dueAt })
  }
  return out
}

function sanitizeData(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const d = raw as Record<string, unknown>
  const pageIndexRaw = Number(d.pageIndex)
  const quizAnsweredRaw = Number(d.quizAnswered)
  const quizCorrectRaw = Number(d.quizCorrect)
  return {
    completed: d.completed === true,
    solvedTasks: strList(d.solvedTasks, 3000),
    penaltyDone: strList(d.penaltyDone, 500),
    queue: sanitizeQueue(d.queue),
    pageIndex: Number.isInteger(pageIndexRaw) && pageIndexRaw >= 0 ? Math.min(pageIndexRaw, 500) : 0,
    // Legacy-тесты (QUIZ/VOCAB_TEST): защита от сброса прогресса при возврате к шагу
    quizAnswered: Number.isInteger(quizAnsweredRaw) && quizAnsweredRaw >= 0 ? Math.min(quizAnsweredRaw, 9999) : 0,
    quizCorrect: Number.isInteger(quizCorrectRaw) && quizCorrectRaw >= 0 ? Math.min(quizCorrectRaw, 9999) : 0,
  }
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  const unitId = req.nextUrl.searchParams.get('unitId') ?? ''
  if (!playerId || !unitId) return NextResponse.json({ error: 'Нужны playerId и unitId' }, { status: 400 })
  try {
    const rows = await db.lessonProgress.findMany({ where: { playerId, unitId } })
    const steps: Record<string, unknown> = {}
    for (const r of rows) steps[r.stepId] = r.data
    return NextResponse.json({ steps })
  } catch (e) {
    console.error('lesson-progress GET error', e)
    return NextResponse.json({ error: 'Не удалось загрузить прогресс урока' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      playerId?: unknown
      unitId?: unknown
      stepId?: unknown
      data?: unknown
    } | null
    const playerId = String(body?.playerId ?? '').trim()
    const unitId = String(body?.unitId ?? '').trim()
    const stepId = String(body?.stepId ?? '').trim().slice(0, 80)
    const data = sanitizeData(body?.data)
    if (!playerId || !unitId || !stepId || !data) {
      return NextResponse.json({ error: 'Нужны playerId, unitId, stepId и data' }, { status: 400 })
    }
    const saved = await db.lessonProgress.upsert({
      where: { playerId_unitId_stepId: { playerId, unitId, stepId } },
      create: { playerId, unitId, stepId, data: data as Prisma.InputJsonValue },
      update: { data: data as Prisma.InputJsonValue },
    })
    return NextResponse.json({ ok: true, data: saved.data })
  } catch (e) {
    console.error('lesson-progress POST error', e)
    return NextResponse.json({ error: 'Не удалось сохранить прогресс урока' }, { status: 500 })
  }
}
