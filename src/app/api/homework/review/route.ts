import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── Ревью преподавателя: правки, комментарий, оценка → отсылка ученику ─────────
// POST /api/homework/review
//   { submissionId, reviewHtml, reviewComment?, grade? }
// Доступ закрыт god-режимом: заголовки x-god-user/x-god-pass (аккаунт Li)
// прикладываются клиентом автоматически, сервер сверяет пароль со scrypt-хешем.
// Работа получает status='returned' и уезжает ученику: в его «Домашке» появится
// бейдж «работа проверена», а на странице работы — правки, комментарий и оценка
// под его собственным текстом (история в одном поле).

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  if (!(await isAuthorizedGod(req))) {
    return NextResponse.json(
      { error: 'Проверять работы может только преподаватель (аккаунт Li)' },
      { status: 403 },
    )
  }
  try {
    const body = (await req.json()) as Record<string, unknown>
    const submissionId = String(body.submissionId ?? '').trim()
    if (!submissionId) {
      return NextResponse.json({ error: 'submissionId обязателен' }, { status: 400 })
    }

    const existing = await db.homeworkSubmission.findUnique({ where: { id: submissionId } })
    if (!existing) {
      return NextResponse.json({ error: 'Работа не найдена' }, { status: 404 })
    }

    const submission = await db.homeworkSubmission.update({
      where: { id: submissionId },
      data: {
        reviewHtml: String(body.reviewHtml ?? '').slice(0, 60000),
        reviewComment: String(body.reviewComment ?? '').slice(0, 4000),
        grade: String(body.grade ?? '').slice(0, 50),
        status: 'returned',
        reviewedAt: new Date(),
        // Бейдж ученика загорается заново: работа вернулась с ревью.
        // Если ученик успел убрать работу из своего списка — возвращаем её туда:
        // новое ревью — новое событие, прятать его от ученика нельзя.
        studentReadAt: null,
        studentDeletedAt: null,
      },
    })

    return NextResponse.json({
      submission: {
        ...submission,
        submittedAt: submission.submittedAt.toISOString(),
        reviewedAt: submission.reviewedAt ? submission.reviewedAt.toISOString() : null,
        studentReadAt: submission.studentReadAt ? submission.studentReadAt.toISOString() : null,
        updatedAt: submission.updatedAt.toISOString(),
        createdAt: submission.createdAt.toISOString(),
      },
    })
  } catch (e) {
    console.error('[homework/review] не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось отправить ревью' }, { status: 500 })
  }
}
