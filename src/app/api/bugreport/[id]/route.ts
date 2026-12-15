import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── Баг-репорты: god-операции с одним репортом ────────────────────────────────
// PATCH  /api/bugreport/[id]  { status: 'new' | 'fixed' } — пометить исправленным
//      / вернуть в «новые» (только god, заголовки x-god-user/x-god-pass)
// DELETE /api/bugreport/[id] — удалить репорт из списка (разобрались — мусор долой)

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthorizedGod(req))) {
    return NextResponse.json({ error: 'Только преподаватель может менять статус репортов' }, { status: 403 })
  }
  try {
    const { id } = await params
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const status = body.status === 'fixed' ? 'fixed' : 'new'
    const report = await db.bugReport.update({
      where: { id },
      data: { status, fixedAt: status === 'fixed' ? new Date() : null },
    })
    return NextResponse.json({ ok: true, status: report.status })
  } catch (e) {
    console.error('[bugreport] PATCH не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось изменить статус репорта' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthorizedGod(req))) {
    return NextResponse.json({ error: 'Только преподаватель может удалять репорты' }, { status: 403 })
  }
  try {
    const { id } = await params
    await db.bugReport.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[bugreport] DELETE не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось удалить репорт' }, { status: 500 })
  }
}
