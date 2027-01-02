import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureBugReportTable, isMissingTableError } from '@/lib/server/db-persistence'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── Скриншот баг-репорта (только god) ──────────────────────────────────────────
// GET /api/bugreport/[id]/screenshot → { dataUrl } — data-URL картинки (JPEG/PNG/WebP),
// сжатой на клиенте отправителя ещё до отправки (~150 КБ). Картинка лежит В САМОЙ
// строке репорта: DELETE репорта удаляет её вместе с сообщением — отдельной уборки
// не нужно. Скриншот вынесен из списка /api/bugreport, чтобы поллинг бейджа и
// обновления списка не таскали мегабайты картинок на каждый запрос.

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Скриншот видит god (все репорты) ИЛИ автор репорта (свой: ?playerId=…).
  const { id } = await params
  const god = await isAuthorizedGod(req)
  const minePlayerId = req.nextUrl.searchParams.get('playerId')?.trim().slice(0, 100) ?? ''
  try {
    let row: { screenshot: string; playerId: string } | null
    try {
      row = await db.bugReport.findUnique({ where: { id }, select: { screenshot: true, playerId: true } })
    } catch (e) {
      if (!isMissingTableError(e)) throw e
      await ensureBugReportTable()
      row = await db.bugReport.findUnique({ where: { id }, select: { screenshot: true, playerId: true } })
    }
    if (!god && !(minePlayerId && row && row.playerId === minePlayerId)) {
      return NextResponse.json({ error: 'Скриншот репорта доступен только преподавателю' }, { status: 403 })
    }
    if (!row || !row.screenshot) {
      return NextResponse.json({ error: 'Скриншот не найден' }, { status: 404 })
    }
    return NextResponse.json({ dataUrl: row.screenshot })
  } catch (e) {
    console.error('[bugreport] GET screenshot не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось загрузить скриншот' }, { status: 500 })
  }
}
