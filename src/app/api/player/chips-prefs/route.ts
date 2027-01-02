import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Состав граф-капсул профиля (какие чипсы показывать) ─────────────────────
// Выбор игрока хранится на сервере в DbMeta «chips:<playerId>» — тогда его видно
// на всех устройствах, а god-режим может править состав капсул ЧУЖОГО профиля
// (клик по чипсу убирает, «плюсик в квадрате» возвращает убранные обратно).
//
// GET  /api/player/chips-prefs?playerId=…  → { shown: string[], hidden: string[] } | null
// POST /api/player/chips-prefs { playerId, shown, hidden }
//   shown  — капсулы, включённые ВРУЧНУЮ (в том числе нулевые);
//   hidden — капсулы, убранные вручную (ненулевые больше не показываются).

export const dynamic = 'force-dynamic'

const keyOf = (playerId: string) => `chips:${playerId}`

function clampIds(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[\w-]{1,40}$/.test(x)))].slice(0, 50)
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  try {
    const row = await db.dbMeta.findUnique({ where: { id: keyOf(playerId) } })
    if (!row) return NextResponse.json({ prefs: null })
    try {
      const parsed = JSON.parse(row.value) as { shown?: unknown; hidden?: unknown }
      return NextResponse.json({ prefs: { shown: clampIds(parsed.shown), hidden: clampIds(parsed.hidden) } })
    } catch {
      return NextResponse.json({ prefs: null })
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось загрузить набор капсул' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const value = JSON.stringify({ shown: clampIds(body.shown), hidden: clampIds(body.hidden) })
    await db.dbMeta.upsert({
      where: { id: keyOf(playerId) },
      create: { id: keyOf(playerId), value },
      update: { value },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось сохранить набор капсул' }, { status: 500 })
  }
}
