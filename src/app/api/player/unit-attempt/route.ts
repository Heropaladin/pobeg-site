import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Попытка прохождения юнита: сохранение + прошлая лучшая попытка ───────────
// POST /api/player/unit-attempt { playerId, unitId, correct, wrong, mistakes? }
// Экран завершения урока сравнивает результат с ЛУЧШЕЙ прошлой попыткой и
// подсвечивает: лучше — зелёным, хуже — красным, поровну — серым.
//
// mistakes — разбор ошибок попытки (клик по плашке юнита в «Истории» профиля
// показывает: что спрашивали, что ответил ученик, что было правильно):
// [{ prompt: string, your: string, correct: string }]

const MAX_MISTAKES = 40

type MistakeRow = { prompt: string; your: string; correct: string }

function sanitizeMistakes(raw: unknown): MistakeRow[] {
  if (!Array.isArray(raw)) return []
  const out: MistakeRow[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const prompt = String(rec.prompt ?? '').trim().slice(0, 300)
    const your = String(rec.your ?? '').trim().slice(0, 300)
    const correct = String(rec.correct ?? '').trim().slice(0, 300)
    if (!prompt) continue
    const key = `${prompt.toLowerCase()}|${your.toLowerCase()}`
    if (seen.has(key)) continue // одна и та же ошибка 10 раз — одна строка
    seen.add(key)
    out.push({ prompt, your, correct })
    if (out.length >= MAX_MISTAKES) break
  }
  return out
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const playerId = String(body?.playerId ?? '').trim()
  const unitId = String(body?.unitId ?? '').trim()
  if (!playerId || !unitId) return NextResponse.json({ error: 'Укажите playerId и unitId' }, { status: 400 })

  const correct = Math.max(0, Math.round(Number(body?.correct ?? 0)) || 0)
  const wrong = Math.max(0, Math.round(Number(body?.wrong ?? 0)) || 0)
  const total = correct + wrong
  const percent = total > 0 ? Math.min(100, Math.round((correct / total) * 100)) : 0
  const mistakes = sanitizeMistakes(body?.mistakes)

  try {
    const prevBest = await db.unitAttempt.findFirst({
      where: { playerId, unitId },
      orderBy: [{ percent: 'desc' }, { createdAt: 'desc' }],
      select: { correct: true, wrong: true, percent: true },
    })
    const saved = await db.unitAttempt.create({
      data: { playerId, unitId, correct, wrong, percent, mistakes },
      select: { id: true, correct: true, wrong: true, percent: true, createdAt: true },
    })
    return NextResponse.json({
      attempt: {
        id: saved.id,
        correct: saved.correct,
        wrong: saved.wrong,
        percent: saved.percent,
        createdAt: saved.createdAt.toISOString(),
      },
      prevBest: prevBest ?? null,
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить попытку' }, { status: 500 })
  }
}

// GET /api/player/unit-attempt?playerId=…&unitId=… — последние попытки юнита
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  const unitId = req.nextUrl.searchParams.get('unitId')?.trim() || ''
  if (!playerId || !unitId) return NextResponse.json({ error: 'Укажите playerId и unitId' }, { status: 400 })
  try {
    const attempts = await db.unitAttempt.findMany({
      where: { playerId, unitId },
      orderBy: [{ createdAt: 'desc' }],
      take: 20,
      select: { id: true, correct: true, wrong: true, percent: true, createdAt: true },
    })
    return NextResponse.json({
      attempts: attempts.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить попытки' }, { status: 500 })
  }
}
