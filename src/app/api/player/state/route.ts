import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureDbEpoch } from '@/lib/server/db-epoch'
import { avatarGenFromReq, ensurePlayer, toPublicPlayerDto, tzFromReq } from '@/lib/server/players'
import { getFrogSummary } from '@/lib/server/frog-summary'
import type { FrogSummary } from '@/lib/frog'

// GET /api/player/state?playerId=... — состояние кошелька/рейтинга игрока.
// Вместе со статистикой отдаём dbEpoch (маркер файла БД): клиент хранит его в
// бэкапе и по смене эпохи понимает, что база пересоздавалась (деплой) — профиль
// нужно восстановить из localStorage-бэкапа.
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  const name = req.nextUrl.searchParams.get('name') ?? undefined
  const avatar = req.nextUrl.searchParams.get('avatar') ?? undefined
  try {
    // Читаем «сырую» строку ДО ensurePlayer: тот обновляет lastSeen при каждом
    // обращении, а клиенту для детекта сброса базы нужен именно прежний штамп.
    const raw = await db.playerStats.findUnique({
      where: { id: playerId },
      select: { lastSeen: true },
    })
    const { stats, promoted } = await ensurePlayer({ id: playerId, name, avatar, avatarGen: avatarGenFromReq(req), tzOffset: tzFromReq(req) })
    const frog: FrogSummary | null = await getFrogSummary(playerId)
    return NextResponse.json({
      stats: {
        ...toPublicPlayerDto(stats),
        promoted,
        serverNowMs: Date.now(),
        rowLastSeenMs: raw?.lastSeen.getTime(),
        dbEpoch: await ensureDbEpoch(),
        frog,
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 400 },
    )
  }
}

// POST /api/player/state — то же самое, но телом (удобно клиенту)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '')
    // Сырой lastSeen до ensurePlayer — см. комментарий в GET
    const raw = await db.playerStats.findUnique({
      where: { id: playerId },
      select: { lastSeen: true },
    })
    const { stats, promoted } = await ensurePlayer({
      id: playerId,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      tzOffset: tzFromReq(req),
    })
    const frog: FrogSummary | null = await getFrogSummary(playerId)
    return NextResponse.json({
      stats: {
        ...toPublicPlayerDto(stats),
        promoted,
        serverNowMs: Date.now(),
        rowLastSeenMs: raw?.lastSeen.getTime(),
        dbEpoch: await ensureDbEpoch(),
        frog,
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 400 },
    )
  }
}
