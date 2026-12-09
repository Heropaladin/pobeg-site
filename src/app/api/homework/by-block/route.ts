import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Работа ученика по блоку «Задание» (для формы в уроке) ──────────────────────
// GET /api/homework/by-block?blockId=…&playerId=…
// Возвращает СВОЮ работу по этому блоку (или null): форма в уроке подставляет
// сохранённый текст, статус проверки и ревью преподавателя.

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const blockId = String(req.nextUrl.searchParams.get('blockId') ?? '').trim()
  const playerId = String(req.nextUrl.searchParams.get('playerId') ?? '').trim()
  if (!blockId || !playerId) {
    return NextResponse.json({ error: 'blockId и playerId обязательны' }, { status: 400 })
  }
  try {
    const row = await db.homeworkSubmission.findUnique({
      where: { blockId_studentId: { blockId, studentId: playerId } },
    })
    return NextResponse.json({
      submission: row
        ? {
            id: row.id,
            blockId: row.blockId,
            unitId: row.unitId,
            unitTitle: row.unitTitle,
            taskTitle: row.taskTitle,
            taskInstructions: row.taskInstructions,
            kind: row.kind === 'essay' ? 'essay' : 'translation',
            studentId: row.studentId,
            studentName: row.studentName,
            studentAvatar: row.studentAvatar,
            studentText: row.studentText,
            reviewHtml: row.reviewHtml,
            reviewComment: row.reviewComment,
            grade: row.grade,
            status: row.status === 'returned' ? 'returned' : 'submitted',
            submittedAt: row.submittedAt.toISOString(),
            reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
            studentReadAt: row.studentReadAt ? row.studentReadAt.toISOString() : null,
            updatedAt: row.updatedAt.toISOString(),
          }
        : null,
    })
  } catch (e) {
    console.error('[homework/by-block] не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ submission: null })
  }
}
