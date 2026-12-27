import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  computeVerdict,
  effectivePick,
  isExamAnswerCorrect,
  nextAttemptGate,
  parseSections,
  pickExamQuestions,
  sectionTitle,
  toPublicQuestion,
  type ExamQuestionPublic,
  type SectionStat,
  type UnitExamQuestion,
} from '@/lib/server/unit-exams'

// ─── Попытка экзамена юнита: старт и сдача ────────────────────────────────────
// POST /api/units/[id]/exam/attempt { action: 'start', playerId }
//   → врата кулдауна; выбор вопросов (анти-повтор: сначала не показанные,
//     потом реже всего выпадавшие); создаётся попытка in_progress.
//     Вопросы уходят БЕЗ эталонов — проверка на сервере.
// POST /api/units/[id]/exam/attempt { action: 'submit', playerId, attemptId, answers }
//   → серверная проверка, статистика по секциям, разбор с эталонами, врата
//     следующей попытки.

interface StartResult {
  attemptId: string
  passPercent: number
  sections: {
    key: string
    title: string
    pick: number
    minCorrect: number
    questions: ExamQuestionPublic[]
  }[]
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: unitId } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const playerId = String(body?.playerId ?? '').trim()
  if (!playerId) return NextResponse.json({ error: 'Нужен playerId' }, { status: 400 })

  try {
    const exam = await db.unitExam.findUnique({ where: { unitId } })
    if (!exam) return NextResponse.json({ error: 'Экзамен юнита ещё не создан' }, { status: 404 })
    const sections = parseSections(exam.sections).filter((s) => s.questions.length > 0)
    if (sections.length === 0) {
      return NextResponse.json({ error: 'В экзамене пока нет вопросов — учитель ещё готовит его' }, { status: 400 })
    }

    const history = await db.unitExamAttempt.findMany({
      where: { examId: exam.id, playerId, status: 'submitted' },
      orderBy: [{ createdAt: 'asc' }],
      select: { passed: true, createdAt: true, percent: true, questionIds: true },
    })

    if (body?.action === 'start') return startAttempt(exam, sections, playerId, history)
    if (body?.action === 'submit') return submitAttempt(exam, playerId, body, history)
    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 })
  } catch (e) {
    console.error('unit exam attempt error', e)
    return NextResponse.json({ error: 'Не удалось обработать попытку экзамена' }, { status: 500 })
  }
}

// ── СТАРТ: врата кулдауна → выбор вопросов → запись in_progress ──────────────

async function startAttempt(
  exam: { id: string; passPercent: number; sections: unknown },
  sections: ReturnType<typeof parseSections>,
  playerId: string,
  history: { passed: boolean; createdAt: Date; percent: number; questionIds: unknown }[],
): Promise<NextResponse> {
  const gate = nextAttemptGate(history)
  if (!gate.canStart) {
    return NextResponse.json(
      {
        error: `Следующая попытка будет доступна через ${gate.cooldownLabel}`,
        cooldownRemainingMs: gate.cooldownRemainingMs,
        cooldownLabel: gate.cooldownLabel,
      },
      { status: 423 },
    )
  }

  // Счётчик появлений каждого вопроса в прошлых попытках игрока (анти-повтор)
  const usage = new Map<string, number>()
  for (const h of history) {
    const ids = Array.isArray(h.questionIds) ? h.questionIds.filter((x): x is string => typeof x === 'string') : []
    for (const qid of ids) usage.set(qid, (usage.get(qid) ?? 0) + 1)
  }

  const picked: { key: string; title: string; pick: number; minCorrect: number; questions: UnitExamQuestion[] }[] = []
  const allIds: string[] = []
  for (const section of sections) {
    const need = effectivePick(section)
    const questions = pickExamQuestions(section.questions, need, usage)
    picked.push({ key: section.key, title: sectionTitle(section.key), pick: need, minCorrect: section.minCorrect, questions })
    for (const q of questions) allIds.push(q.id)
  }

  const created = await db.unitExamAttempt.create({
    data: {
      examId: exam.id,
      playerId,
      status: 'in_progress',
      questionIds: allIds,
      answers: [],
    },
    select: { id: true },
  })

  const result: StartResult = {
    attemptId: created.id,
    passPercent: exam.passPercent,
    sections: picked.map((s) => ({
      key: s.key,
      title: s.title,
      pick: s.pick,
      minCorrect: s.minCorrect,
      questions: s.questions.map(toPublicQuestion),
    })),
  }
  return NextResponse.json(result)
}

// ── САБМИТ: проверка ответов сервером → статистика + разбор ───────────────────

async function submitAttempt(
  exam: { id: string; passPercent: number; sections: unknown },
  playerId: string,
  body: Record<string, unknown>,
  history: { passed: boolean; createdAt: Date; percent: number; questionIds: unknown }[],
): Promise<NextResponse> {
  const attemptId = String(body.attemptId ?? '').trim()
  if (!attemptId) return NextResponse.json({ error: 'Нужен attemptId' }, { status: 400 })

  const attempt = await db.unitExamAttempt.findUnique({ where: { id: attemptId } })
  if (!attempt || attempt.examId !== exam.id || attempt.playerId !== playerId) {
    return NextResponse.json({ error: 'Попытка не найдена' }, { status: 404 })
  }
  if (attempt.status !== 'in_progress') {
    return NextResponse.json({ error: 'Эта попытка уже завершена' }, { status: 409 })
  }

  const sections = parseSections(exam.sections)
  const pickedIds = new Set(
    Array.isArray(attempt.questionIds) ? (attempt.questionIds as string[]).filter((x) => typeof x === 'string') : [],
  )

  // Ответы игрока: Record<questionId, string> → нормализуем в карту
  const rawAnswers = (body.answers ?? {}) as Record<string, unknown>
  const answers = new Map<string, string>()
  for (const [qid, val] of Object.entries(rawAnswers)) {
    if (!pickedIds.has(qid)) continue
    const s = String(val ?? '')
    answers.set(qid, s)
  }

  // Проверка по секциям
  const stats: SectionStat[] = []
  const review: {
    questionId: string
    sectionKey: string
    prompt: string
    passage: string
    mode: 'choice' | 'text'
    options: string[]
    given: string
    expected: string
    correct: boolean
    explanation: string
  }[] = []
  let correct = 0
  let total = 0

  for (const section of sections) {
    const sectionQuestions = section.questions.filter((q) => pickedIds.has(q.id))
    let sectionCorrect = 0
    for (const q of sectionQuestions) {
      const given = answers.get(q.id) ?? ''
      const ok = isExamAnswerCorrect(given, q)
      if (ok) sectionCorrect++
      total++
      review.push({
        questionId: q.id,
        sectionKey: section.key,
        prompt: q.prompt,
        passage: q.passage,
        mode: q.mode,
        options: q.options,
        given,
        expected: q.answer,
        correct: ok,
        explanation: q.explanation,
      })
    }
    correct += sectionCorrect
    stats.push({
      key: section.key,
      title: sectionTitle(section.key),
      correct: sectionCorrect,
      total: sectionQuestions.length,
      minCorrect: section.minCorrect,
      passed: sectionQuestions.length === 0 ? true : sectionCorrect >= section.minCorrect,
    })
  }

  const verdict = computeVerdict(stats, total, correct, exam.passPercent)

  const answersJson = [...answers.entries()].map(([questionId, answer]) => ({ questionId, answer }))

  await db.unitExamAttempt.update({
    where: { id: attempt.id },
    data: {
      status: 'submitted',
      answers: answersJson as unknown as import('@prisma/client').Prisma.InputJsonValue,
      correct,
      total,
      percent: verdict.percent,
      passed: verdict.passed,
      sectionStats: stats as unknown as import('@prisma/client').Prisma.InputJsonValue,
      submittedAt: new Date(),
    },
  })

  // Врата следующей попытки (после этой)
  const gate = nextAttemptGate([
    ...history,
    { passed: verdict.passed, createdAt: new Date(), percent: verdict.percent },
  ])

  return NextResponse.json({
    attempt: {
      id: attempt.id,
      correct,
      total,
      percent: verdict.percent,
      passed: verdict.passed,
      createdAt: attempt.createdAt.toISOString(),
    },
    passPercent: exam.passPercent,
    sections: stats,
    review,
    nextGate: gate,
  })
}
