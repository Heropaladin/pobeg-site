import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Прогресс игрока по юнитам (для меню юнитов) ──────────────────────────────
// GET  /api/player/unit-progress?playerId=… → карта unitId → { completed, totalErrors, wordsDone }
// POST /api/player/unit-progress { playerId, unitId, errors?, correctWordIds?, completed? }
//      → атомарный upsert: ошибки копятся, слова объединяются, completed не сбрасывается.
//
// Слова объединяются через union: если слово хоть раз отвечено верно в тесте слов,
// оно навсегда считается освоенным (43/72 растёт с каждым прохождением).

function normalizeIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const x of raw) {
    const s = String(x ?? '').trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 5000)
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  if (!playerId) return NextResponse.json({ error: 'Нужен playerId' }, { status: 400 })
  const rows = await db.unitProgress.findMany({ where: { playerId } })
  const progress: Record<string, { completed: boolean; totalErrors: number; wordsDone: string[] }> = {}
  for (const r of rows) {
    const ids = Array.isArray(r.correctWordIds) ? (r.correctWordIds as string[]) : []
    progress[r.unitId] = { completed: r.completed, totalErrors: r.totalErrors, wordsDone: ids }
  }
  return NextResponse.json({ progress })
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      playerId?: unknown
      unitId?: unknown
      errors?: unknown
      correctWordIds?: unknown
      completed?: unknown
    }
    const playerId = String(body.playerId ?? '')
    const unitId = String(body.unitId ?? '')
    if (!playerId || !unitId) return NextResponse.json({ error: 'Нужны playerId и unitId' }, { status: 400 })
    const errors = Math.max(0, Math.min(1000, Math.floor(Number(body.errors) || 0)))
    const wordIds = normalizeIds(body.correctWordIds)
    const completed = body.completed === true

    const existing = await db.unitProgress.findUnique({
      where: { playerId_unitId: { playerId, unitId } },
    })

    if (!existing) {
      const created = await db.unitProgress.create({
        data: {
          playerId,
          unitId,
          completed,
          totalErrors: errors,
          correctWordIds: wordIds,
        },
      })
      return NextResponse.json({
        ok: true,
        progress: {
          completed: created.completed,
          totalErrors: created.totalErrors,
          wordsDone: Array.isArray(created.correctWordIds) ? (created.correctWordIds as string[]) : [],
        },
      })
    }

    // Слияние: ошибки +=, слова — объединение, completed — не сбрасываем
    const mergedIds = normalizeIds([
      ...(Array.isArray(existing.correctWordIds) ? (existing.correctWordIds as string[]) : []),
      ...wordIds,
    ])
    const updated = await db.unitProgress.update({
      where: { id: existing.id },
      data: {
        totalErrors: existing.totalErrors + errors,
        correctWordIds: mergedIds,
        completed: existing.completed || completed,
      },
    })
    return NextResponse.json({
      ok: true,
      progress: {
        completed: updated.completed,
        totalErrors: updated.totalErrors,
        wordsDone: Array.isArray(updated.correctWordIds) ? (updated.correctWordIds as string[]) : [],
      },
    })
  } catch (e) {
    console.error('unit-progress error', e)
    return NextResponse.json({ error: 'Не удалось сохранить прогресс юнита' }, { status: 500 })
  }
}
