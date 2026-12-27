import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'
import {
  nextAttemptGate,
  parseSections,
  sanitizeSections,
  sectionTitle,
  type AttemptGate,
} from '@/lib/server/unit-exams'

// ─── Экзамен юнита: конфигурация учителя + статус игрока ──────────────────────
// GET    /api/units/[id]/exam?playerId=…            — метаданные (без ответов) + врата попытки
// GET    /api/units/[id]/exam?god=1                 — ПОЛНЫЙ конфиг с эталонами (только владелец)
// POST   /api/units/[id]/exam  { title, description, sections, passPercent } — сохранить (god)
// DELETE /api/units/[id]/exam                       — удалить экзамен с попытками (god)

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  const godView = req.nextUrl.searchParams.get('god') === '1'

  try {
    const exam = await db.unitExam.findUnique({ where: { unitId: id } })
    if (!exam) return NextResponse.json({ exam: null, status: null })

    const sections = parseSections(exam.sections)

    // god-вью: полный конфиг с эталонами для редактора (чтение эталонов — тоже привилегия владельца)
    if (godView) {
      if (!(await isAuthorizedGod(req))) {
        return NextResponse.json({ error: 'Редактор экзамена доступен только владельцу' }, { status: 403 })
      }
      return NextResponse.json({
        exam: {
          id: exam.id,
          unitId: exam.unitId,
          title: exam.title,
          description: exam.description,
          passPercent: exam.passPercent,
          sections,
        },
        status: null,
      })
    }

    // Статус игрока: врата попытки по отправленным попыткам
    let status: AttemptGate | null = null
    if (playerId) {
      const attempts = await db.unitExamAttempt.findMany({
        where: { examId: exam.id, playerId, status: 'submitted' },
        orderBy: [{ createdAt: 'asc' }],
        select: { passed: true, createdAt: true, percent: true },
      })
      status = nextAttemptGate(
        attempts.map((a) => ({ passed: a.passed, createdAt: a.createdAt, percent: a.percent })),
      )
    }

    return NextResponse.json({
      exam: {
        id: exam.id,
        unitId: exam.unitId,
        title: exam.title,
        description: exam.description,
        passPercent: exam.passPercent,
        sections: sections.map((s) => ({
          key: s.key,
          title: sectionTitle(s.key),
          pick: s.pick,
          minCorrect: s.minCorrect,
          poolSize: s.questions.length,
        })),
      },
      status,
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить экзамен' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await isAuthorizedGod(req)
  if (!gate) return NextResponse.json({ error: 'Правки доступны только владельцу (god-режим аккаунта Li)' }, { status: 403 })
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })

  const unit = await db.unit.findUnique({ where: { id }, select: { id: true } })
  if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })

  const sections = sanitizeSections(body.sections)
  const passPercentRaw = Number(body.passPercent)
  const passPercent = Number.isFinite(passPercentRaw) ? Math.min(100, Math.max(10, Math.round(passPercentRaw))) : 80

  try {
    const saved = await db.unitExam.upsert({
      where: { unitId: id },
      create: {
        unitId: id,
        title: String(body.title ?? '').trim().slice(0, 160),
        description: String(body.description ?? '').trim().slice(0, 2000),
        passPercent,
        sections: sections as unknown as import('@prisma/client').Prisma.InputJsonValue,
      },
      update: {
        title: String(body.title ?? '').trim().slice(0, 160),
        description: String(body.description ?? '').trim().slice(0, 2000),
        passPercent,
        sections: sections as unknown as import('@prisma/client').Prisma.InputJsonValue,
      },
    })
    return NextResponse.json({ ok: true, id: saved.id })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить экзамен' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await isAuthorizedGod(req)
  if (!gate) return NextResponse.json({ error: 'Правки доступны только владельцу (god-режим аккаунта Li)' }, { status: 403 })
  const { id } = await params
  try {
    await db.unitExam.delete({ where: { unitId: id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить экзамен' }, { status: 500 })
  }
}
