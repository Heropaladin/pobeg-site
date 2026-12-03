import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// GET /api/player/units-progress?playerId=... — учебный прогресс по курсам:
// сколько уникальных юнитов пройдено в каждом курсе и сколько юнитов в курсе всего.
// Все курсы (включая только что созданные) приходят списком — графа курса
// появляется сразу, даже если юнитов ещё 0.
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId') ?? ''
  try {
    const player = await db.playerStats.findUnique({
      where: { id: playerId },
      select: { unitsDone: true },
    })
    const unitsDone: string[] = Array.isArray(player?.unitsDone) ? (player.unitsDone as string[]) : []

    const courses = await db.course.findMany({
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true, emoji: true, _count: { select: { units: true } } },
    })

    // Пройденные юниты группируем по курсу (несуществующие id просто не попадут)
    const doneUnits = unitsDone.length
      ? await db.unit.findMany({ where: { id: { in: unitsDone } }, select: { id: true, courseId: true } })
      : []
    const doneByCourse = new Map<string, number>()
    for (const u of doneUnits) {
      doneByCourse.set(u.courseId, (doneByCourse.get(u.courseId) ?? 0) + 1)
    }

    return NextResponse.json({
      total: doneUnits.length,
      courses: courses.map((c) => ({
        courseId: c.id,
        name: c.name,
        emoji: c.emoji,
        done: doneByCourse.get(c.id) ?? 0,
        total: c._count.units,
      })),
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить прогресс по курсам' }, { status: 500 })
  }
}
