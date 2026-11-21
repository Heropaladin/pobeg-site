import { NextResponse } from 'next/server'
import { ensureDbEpoch } from '@/lib/server/db-epoch'

// GET /api/db-epoch — текущая «эпоха» базы данных (см. src/lib/server/db-epoch.ts).
// Клиент хранит её в бэкапе «Моих списков» и по смене эпохи понимает,
// что база пересоздавалась (деплой) — и надо восстановить списки из бэкапа.

export async function GET() {
  try {
    const epoch = await ensureDbEpoch()
    return NextResponse.json({ epoch })
  } catch (e) {
    console.error('[db-epoch] failed:', e)
    return NextResponse.json({ error: 'Не удалось получить эпоху базы' }, { status: 500 })
  }
}
