import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { normalizeUsername } from '@/lib/server/auth'
import { GOD_USERNAME } from '@/lib/server/god'

// ─── Домашние задания: список работ + сдача работы ───────────────────────────────
//
// GET /api/homework?playerId=… — список «папки Домашка»:
//   • учитель (аккаунт Li): ВСЕ присланные работы (новые сверху) + mode 'teacher';
//   • ученик: только свои работы + mode 'student'.
//   counts — счётчики бейджа значка: pendingTeacher (ждут проверки) и
//   newStudent (работы, возвращённые с ревью и ещё не открытые учеником).
//
// POST /api/homework — сдача работы из блока «Задание» урока:
//   { playerId, blockId, unitId, unitTitle?, taskTitle, taskInstructions?, kind?, text }
//   Одна запись на пару (блок, ученик): повторная сдача обновляет её же
//   (история в одном поле), статус возвращается в «submitted» — работа снова
//   попадает в бейдж учителя. Ревью прошлой проверки сохраняется ниже.

export const dynamic = 'force-dynamic'

function serialize(row: {
  id: string
  blockId: string
  unitId: string
  unitTitle: string
  taskTitle: string
  taskInstructions: string
  kind: string
  studentId: string
  studentName: string
  studentAvatar: string
  studentText: string
  reviewHtml: string
  reviewComment: string
  grade: string
  status: string
  submittedAt: Date
  reviewedAt: Date | null
  studentReadAt: Date | null
  updatedAt: Date
}) {
  return {
    id: row.id,
    blockId: row.blockId,
    unitId: row.unitId,
    unitTitle: row.unitTitle,
    taskTitle: row.taskTitle,
    taskInstructions: row.taskInstructions,
    kind: row.kind === 'essay' ? ('essay' as const) : ('translation' as const),
    studentId: row.studentId,
    studentName: row.studentName,
    studentAvatar: row.studentAvatar,
    studentText: row.studentText,
    reviewHtml: row.reviewHtml,
    reviewComment: row.reviewComment,
    grade: row.grade,
    status: row.status === 'returned' ? ('returned' as const) : ('submitted' as const),
    submittedAt: row.submittedAt.toISOString(),
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    studentReadAt: row.studentReadAt ? row.studentReadAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function GET(req: NextRequest) {
  const playerId = String(req.nextUrl.searchParams.get('playerId') ?? '').trim()
  if (!playerId) {
    return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  }
  try {
    const me = await db.playerStats.findUnique({ where: { id: playerId }, select: { username: true } })
    const isTeacher = normalizeUsername(me?.username ?? '') === GOD_USERNAME

    const submissions = await db.homeworkSubmission.findMany({
      where: isTeacher
        ? { teacherDeletedAt: null } // убранное учителем из списка не показываем (запись в базе жива)
        : { studentId: playerId, studentDeletedAt: null },
      orderBy: [{ updatedAt: 'desc' }],
      take: 300,
    })

    const [pendingTeacher, newStudent] = await Promise.all([
      db.homeworkSubmission.count({ where: { status: 'submitted', teacherDeletedAt: null } }),
      db.homeworkSubmission.count({
        where: { studentId: playerId, status: 'returned', studentReadAt: null, studentDeletedAt: null },
      }),
    ])

    return NextResponse.json({
      mode: isTeacher ? 'teacher' : 'student',
      submissions: submissions.map(serialize),
      counts: { pendingTeacher, newStudent },
    })
  } catch (e) {
    console.error('[homework] GET не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось загрузить домашние задания' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    const blockId = String(body.blockId ?? '').trim()
    const unitId = String(body.unitId ?? '').trim()
    const text = String(body.text ?? '').slice(0, 20000)
    if (!playerId || !blockId || !unitId || !text.trim()) {
      return NextResponse.json({ error: 'Заполните работу перед отправкой' }, { status: 400 })
    }

    const me = await db.playerStats.findUnique({ where: { id: playerId }, select: { name: true, avatar: true } })
    if (!me) {
      return NextResponse.json({ error: 'Профиль не найден — обновите страницу' }, { status: 404 })
    }

    const data = {
      unitTitle: String(body.unitTitle ?? '').slice(0, 300),
      taskTitle: String(body.taskTitle ?? '').slice(0, 300),
      taskInstructions: String(body.taskInstructions ?? '').slice(0, 4000),
      kind: body.kind === 'essay' ? 'essay' : 'translation',
      studentText: text,
      studentName: me.name,
      studentAvatar: me.avatar,
      // Повторная сдача: снова на проверку; прошлые ревью остаются в записи
      // (история в одном поле), бейдж учителя загорается заново. Работа вернётся
      // и в списки тех, кто успел убрать её оттуда: новая версия — новое событие.
      status: 'submitted',
      submittedAt: new Date(),
      studentReadAt: new Date(),
      teacherDeletedAt: null,
      studentDeletedAt: null,
    }

    const submission = await db.homeworkSubmission.upsert({
      where: { blockId_studentId: { blockId, studentId: playerId } },
      create: {
        blockId,
        unitId,
        studentId: playerId,
        ...data,
      },
      update: data,
    })

    return NextResponse.json({ submission: serialize(submission) })
  } catch (e) {
    console.error('[homework] POST не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось отправить работу' }, { status: 500 })
  }
}
