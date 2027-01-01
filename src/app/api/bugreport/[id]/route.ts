import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── Баг-репорты: god-операции с одним репортом ────────────────────────────────
// PATCH  /api/bugreport/[id]  { status: 'new' | 'fixed' } — пометить исправленным
//      / вернуть в «новые» (только god, заголовки x-god-user/x-god-pass)
// DELETE /api/bugreport/[id] — удалить репорт из списка (разобрались — мусор долой)
//
// Пометка «исправлено» пишет АВТОРУ репорта системное сообщение (DbMeta
// «sysmsg:<playerId>», тот же механизм, что и god-панель): игрок увидит диалог
// «баг исправлен» при следующем входе. Сообщения копятся — если у игрока уже
// ждёт непрочитанное, новое дописывается снизу. Возврат в «новые» ничего не шлёт.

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

    // Уведомление автору: репорт помечен «исправлено» → при следующем входе
    // игрока высветится диалог. Гости (playerId пуст) уведомлений не получают —
    // их репорт всё равно ни к какому профилю не привязан.
    let notified = false
    if (status === 'fixed' && report.playerId) {
      const snippet = report.message.trim().slice(0, 80)
      const notice = `🛠 Твой баг-репорт исправлен!${snippet ? `\n«${snippet}${report.message.length > 80 ? '…' : ''}»` : ''}\nСпасибо, что сообщил — если проблема ещё воспроизводится, отправь репорт снова.`
      try {
        const existing = await db.dbMeta.findUnique({ where: { id: `sysmsg:${report.playerId}` } })
        // Копим: несколько исправленных репортов придут одним диалогом
        const value = existing?.value ? `${existing.value}\n\n${notice}` : notice
        await db.dbMeta.upsert({
          where: { id: `sysmsg:${report.playerId}` },
          create: { id: `sysmsg:${report.playerId}`, value },
          update: { value },
        })
        notified = true
      } catch (notifyError) {
        // Уведомление не критично для статуса репорта: логируем и отвечаем ок
        console.error('[bugreport] не удалось отправить уведомление автору:', notifyError instanceof Error ? notifyError.message : notifyError)
      }
    }

    return NextResponse.json({ ok: true, status: report.status, notified })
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
