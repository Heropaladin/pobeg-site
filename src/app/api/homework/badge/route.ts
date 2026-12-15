import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { normalizeUsername } from '@/lib/server/auth'
import { GOD_USERNAME } from '@/lib/server/god'

// ─── Лёгкий бейдж домашних заданий (поллинг значка «Домашка») ────────────────────
// GET /api/homework/badge?playerId=… → { pendingTeacher, newStudent, isTeacher }
//   • учитель: pendingTeacher — сколько работ ждут проверки;
//   • ученик: newStudent — работы, возвращённые с ревью и ещё не открытые.
// Счётчик маленький, запрос лёгкий — годится для опроса раз в 15 секунд.

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const playerId = String(req.nextUrl.searchParams.get('playerId') ?? '').trim()
  if (!playerId) {
    return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  }
  try {
    const me = await db.playerStats.findUnique({ where: { id: playerId }, select: { username: true } })
    const isTeacher = normalizeUsername(me?.username ?? '') === GOD_USERNAME

    const [pendingTeacher, newStudent] = await Promise.all([
      isTeacher
        ? db.homeworkSubmission.count({ where: { status: 'submitted', teacherDeletedAt: null } })
        : Promise.resolve(0),
      db.homeworkSubmission.count({
        where: { studentId: playerId, status: 'returned', studentReadAt: null, studentDeletedAt: null },
      }),
    ])

    return NextResponse.json({ pendingTeacher, newStudent, isTeacher })
  } catch (e) {
    console.error('[homework/badge] не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ pendingTeacher: 0, newStudent: 0, isTeacher: false })
  }
}
