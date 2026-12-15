import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { normalizeUsername } from '@/lib/server/auth'
import { GOD_USERNAME } from '@/lib/server/god'

// ─── Удаление работы ИЗ СПИСКА «Домашки» (мягкое) ────────────────────────────────
// DELETE /api/homework/[id]  { playerId }
// Запись НЕ удаляется из базы: обнуляется только видимость в списке
//   • учитель (аккаунт Li) → teacherDeletedAt — работа исчезает ИЗ ЕГО СПИСКА,
//     но у ученика всё остаётся: его текст, статус, ревью, оценка;
//   • ученик (владелец) → studentDeletedAt — работа исчезает ИЗ ЕГО СПИСКА,
//     проделанная работа и ревью преподавателя сохраняются.
// Вернуть в список можно, продолжив работу: повторная сдача или новое ревью
// сбрасывают флаги, и запись снова появляется у обеих сторон.

export const dynamic = 'force-dynamic'

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) {
      return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    }

    const submission = await db.homeworkSubmission.findUnique({ where: { id } })
    if (!submission) {
      return NextResponse.json({ error: 'Работа не найдена' }, { status: 404 })
    }

    const me = await db.playerStats.findUnique({ where: { id: playerId }, select: { username: true } })
    const isTeacher = normalizeUsername(me?.username ?? '') === GOD_USERNAME

    if (isTeacher) {
      // Учитель убирает работу из своего списка — работа ученика не трогается
      await db.homeworkSubmission.update({
        where: { id },
        data: { teacherDeletedAt: new Date() },
      })
      return NextResponse.json({ ok: true, scope: 'teacher' })
    }

    if (submission.studentId === playerId) {
      // Ученик убирает свою работу из списка — проделанная работа сохраняется
      await db.homeworkSubmission.update({
        where: { id },
        data: { studentDeletedAt: new Date() },
      })
      return NextResponse.json({ ok: true, scope: 'student' })
    }

    return NextResponse.json({ error: 'Удалять из списка может учитель или владелец работы' }, { status: 403 })
  } catch (e) {
    console.error('[homework/delete] не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось убрать работу из списка' }, { status: 500 })
  }
}
