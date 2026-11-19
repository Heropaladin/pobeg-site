import { NextRequest, NextResponse } from 'next/server'
import { recordStudyDay } from '@/lib/server/players'

// POST /api/player/study-streak — отметить учебный день (юнит пройден).
// Один день = одна бипка; стрик в 30 бипок подряд выдаёт булочку Галлины.
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      playerId?: string
      name?: string
      avatar?: string
      unitId?: string
    }
    const result = await recordStudyDay({
      playerId: String(body.playerId ?? ''),
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      unitId: body.unitId ? String(body.unitId) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось отметить учебный день' },
      { status: 400 },
    )
  }
}
