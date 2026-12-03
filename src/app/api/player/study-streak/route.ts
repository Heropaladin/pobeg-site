import { NextRequest, NextResponse } from 'next/server'
import { avatarGenFromReq, recordStudyDay } from '@/lib/server/players'

// POST /api/player/study-streak — отметить учебный день (юнит пройден).
// Один день = одна бипка; стрик в 30 бипок подряд выдаёт булочку Галлины.
// bip: false — засчитать только юнит без бипки (дозасчитывание задним числом).
// localDay/tzOffset — локальный календарный день и часовой пояс ученика (стрик
// считается по календарю ученика; старые клиенты без них работают по UTC).
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      playerId?: string
      name?: string
      avatar?: string
      unitId?: string
      bip?: boolean
      localDay?: string
      tzOffset?: number
    }
    const result = await recordStudyDay({
      playerId: String(body.playerId ?? ''),
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      unitId: body.unitId ? String(body.unitId) : undefined,
      bip: body.bip === false ? false : true,
      localDay: body.localDay ? String(body.localDay) : undefined,
      tzOffset: Number.isFinite(Number(body.tzOffset)) ? Number(body.tzOffset) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось отметить учебный день' },
      { status: 400 },
    )
  }
}
