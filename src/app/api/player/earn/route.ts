import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { avatarGenFromReq, earnXp, tzFromReq } from '@/lib/server/players'

// POST /api/player/earn — начисление XP (соло, спринт)
//
// Статусы ошибок принципиальны для клиентской очереди xp-sync:
//  400 — отказ по существу (нет игрока, неверные данные): ретрай бессмыслен,
//       клиент снимает событие с очереди;
//  503 — база/инфраструктура недоступна (PrismaClientInitializationError):
//       клиент обязан продолжать ретраи, XP не теряется.
// Раньше любая ошибка возвращала 400 — при недоступной базе очередь клиента
// считала события «отклонёнными» и теряла XP.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { stats, promoted } = await earnXp({
      playerId: String(body.playerId ?? ''),
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      tzOffset: tzFromReq(req),
      xp: Number(body.xp ?? 0),
      speedrunScore: body.speedrunScore !== undefined ? Number(body.speedrunScore) : undefined,
      // eventId клиента: ретраи очереди xp-sync не задваивают начисление
      eventId: body.eventId ? String(body.eventId) : undefined,
      source: body.source ? String(body.source) : undefined,
    })
    return NextResponse.json({ stats, promoted })
  } catch (e) {
    if (e instanceof Prisma.PrismaClientInitializationError) {
      return NextResponse.json(
        { error: 'База данных недоступна, повторите отправку' },
        { status: 503 },
      )
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось начислить XP' },
      { status: 400 },
    )
  }
}
