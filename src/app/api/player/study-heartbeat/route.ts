import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Сердцебиение занятий (вкладка «Статистика» профиля) ───────────────────────
// POST /api/player/study-heartbeat { playerId, day, seconds }
// Клиент раз в минуту, пока приложение открыто и вкладка видимая, присылает
// +60 секунд к календарному дню УЧЕНИКА (YYYY-MM-DD, местный календарь —
// тот же localDay, что и у бипок). Одна строка на игрока и день (upsert).
// Данные читает GET /api/player/study-stats: себе и god-аккаунту (Li).

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    const day = String(body.day ?? '').trim()
    if (!playerId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return NextResponse.json({ error: 'Нужны playerId и день YYYY-MM-DD' }, { status: 400 })
    }
    // Одно сердцебиение = 1–1800 секунд (обычно 60); защита от абсурдных значений
    const seconds = Math.max(1, Math.min(1800, Math.round(Number(body.seconds ?? 60)) || 60))
    const exists = await db.playerStats.findUnique({ where: { id: playerId }, select: { id: true } })
    if (!exists) return NextResponse.json({ error: 'Профиль не найден' }, { status: 404 })

    const row = await db.studyDayLog.upsert({
      where: { playerId_day: { playerId, day } },
      create: { playerId, day, seconds },
      update: { seconds: { increment: seconds } },
    })
    // Суточный потолок 20 часов — защита от сбойных клиентов, раздувающих счётчик
    if (row.seconds > 20 * 3600) {
      const capped = await db.studyDayLog.update({ where: { id: row.id }, data: { seconds: 20 * 3600 } })
      return NextResponse.json({ ok: true, seconds: capped.seconds, capped: true })
    }
    return NextResponse.json({ ok: true, seconds: row.seconds })
  } catch (e) {
    console.error('[study-heartbeat]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось записать время занятия' }, { status: 500 })
  }
}
