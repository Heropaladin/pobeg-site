import { NextRequest, NextResponse } from 'next/server'
import { getTrainerStats, recordTrainerAnswer } from '@/lib/server/trainers'

// ─── Статистика ответов тренажёров (адаптивная повторяемость) ──────────────────
// GET  /api/trainers/stats?playerId=…&kind=tense|kana — сводка по заданиям.
// POST { playerId, kind, key, correct } — записать ответ: ошибки копятся и
//        поднимают вес задания при выборе следующего (ошибаться — показывать чаще).

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  const kind = req.nextUrl.searchParams.get('kind')?.trim() ?? ''
  if (!playerId || !kind) {
    return NextResponse.json({ error: 'Нужны playerId и kind' }, { status: 400 })
  }
  try {
    const stats = await getTrainerStats(playerId, kind)
    return NextResponse.json({ ok: true, stats })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить статистику' },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    await recordTrainerAnswer({
      playerId: String(body.playerId ?? ''),
      kind: String(body.kind ?? ''),
      key: String(body.key ?? ''),
      correct: body.correct === true,
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось записать ответ' },
      { status: 400 },
    )
  }
}
