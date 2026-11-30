import { NextRequest, NextResponse } from 'next/server'
import { snapshotGzipped } from '@/lib/server/remote-backup'

// ─── Выдача живого снапшота базы по требованию ───────────────────────────────
// Направление реверс-бэкапа: песочница доступна из интернета и САМА тянет
// снапшот с прода (прод пушить в песочницу не может — у песочницы нет
// публичного URL, а прод публичен). Прод по запросу с токеном отдаёт свежий
// VACUUM INTO + gzip своей активной базы.
const BACKUP_TOKEN = 'galina-remote-backup-7f3k9v2'

export async function GET(req: NextRequest) {
  try {
    if (req.headers.get('x-galina-backup-token') !== BACKUP_TOKEN) {
      return NextResponse.json({ error: 'Токен не подошёл' }, { status: 401 })
    }
    const snap = await snapshotGzipped()
    if (!snap) {
      return NextResponse.json({ error: 'База не читается' }, { status: 503 })
    }
    return new NextResponse(new Uint8Array(snap.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': 'attachment; filename="prod-live.db.gz"',
        'Cache-Control': 'no-store',
        'X-Galina-Plain-Size': String(snap.plainSize),
      },
    })
  } catch (e) {
    console.error('[remote-dump] не удался:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось снять снапшот' }, { status: 500 })
  }
}
