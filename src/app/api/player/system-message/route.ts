import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Системные сообщения игроку (одноразовые) ────────────────────────────────
// Сообщение кладётся в DbMeta под ключом «sysmsg:<playerId>» (вручную или
// скриптом); клиент при запуске приложения забирает его, показывает диалогом
// и подтверждает показ (POST) — ключ удаляется, сообщение больше не всплывает.
// GET /api/player/system-message?playerId=... — непрочитанное сообщение (или null)
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  try {
    const row = await db.dbMeta.findUnique({ where: { id: `sysmsg:${playerId}` } })
    return NextResponse.json({ message: row?.value ?? null })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить системное сообщение' },
      { status: 400 },
    )
  }
}

// POST /api/player/system-message { playerId } — подтвердить показ (сообщение
// удаляется: на следующем входе не высветится снова)
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { playerId?: string }
    const playerId = String(body.playerId ?? '')
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    await db.dbMeta.deleteMany({ where: { id: `sysmsg:${playerId}` } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось подтвердить сообщение' },
      { status: 400 },
    )
  }
}
