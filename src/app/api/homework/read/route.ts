import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Ученик открыл возвращённую работу — бейдж «Домашки» гаснет ──────────────────
// POST /api/homework/read { submissionId, playerId }
// Обновляем studentReadAt только у СВОЕЙ работы: чужие submissionId ученику
// не приносят бейджа и проверка владельца не даст закрыть чужую метку.

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>
    const submissionId = String(body.submissionId ?? '').trim()
    const playerId = String(body.playerId ?? '').trim()
    if (!submissionId || !playerId) {
      return NextResponse.json({ error: 'submissionId и playerId обязательны' }, { status: 400 })
    }

    const existing = await db.homeworkSubmission.findUnique({ where: { id: submissionId } })
    if (!existing) {
      return NextResponse.json({ error: 'Работа не найдена' }, { status: 404 })
    }
    if (existing.studentId !== playerId) {
      return NextResponse.json({ error: 'Это не ваша работа' }, { status: 403 })
    }

    await db.homeworkSubmission.update({
      where: { id: submissionId },
      data: { studentReadAt: new Date() },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[homework/read] не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось отметить прочтение' }, { status: 500 })
  }
}
