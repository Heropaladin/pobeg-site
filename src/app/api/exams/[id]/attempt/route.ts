import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { awardLanguageLevel } from '@/lib/server/exams'
import { languageLevelLabel } from '@/lib/language-levels'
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

// ─── Попытка экзамена на уровень: старт и сдача ───────────────────────────────
// POST /api/exams/[id]/attempt { action: 'start', playerId }
//   → врата кулдауна; выбор вопросов по секциям (анти-повтор: сначала не
//     показанные, потом реже всего выпадавшие); создаётся попытка in_progress.
//     Вопросы уходят БЕЗ эталонов — проверка на сервере.
// POST /api/exams/[id]/attempt { action: 'submit', playerId, attemptId, answers }
//   → серверная проверка, статистика по секциям, разбор с эталонами, врата
//     следующей попытки; при сдаче — присвоение языкового уровня.

interface StartResult {
  attemptId: string
  passPercent: number
  total: number
  sections: {
    key: string
    title: string
    pick: number
    minCorrect: number
    questions: ExamQuestionPublic[]
  }[]
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const playerId = String(body?.playerId ?? '').trim()
  if (!playerId) return NextResponse.json({ error: 'Нужен playerId' }, { status: 400 })

  try {
    const exam = await db.exam.findUnique({ where: { id } })
    if (!exam) return NextResponse.json({ error: 'Экзамен не найден' }, { status: 404 })
    const sections = parseSections(exam.sections).filter((s) => s.questions.length > 0)
    if (sections.length === 0) {
      return NextResponse.json({ error: 'В экзамене пока нет вопросов — учитель ещё готовит его' }, { status: 400 })
    }

    const history = await db.examAttempt.findMany({
      where: { examId: exam.id, playerId, status: 'submitted' },
      orderBy: [{ createdAt: 'asc' }],
      select: { passed: true, createdAt: true, percent: true, questionIds: true },
    })

    if (body?.action === 'start') return startAttempt(exam, sections, playerId, history)
    if (body?.action === 'submit') return submitAttempt(exam, playerId, body, history)
    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 })
  } catch (e) {
    console.error('exam attempt error', e)
    return NextResponse.json({ error: 'Не удалось обработать попытку экзамена' }, { status: 500 })
  }
}

// ── СТАРТ: врата кулдауна → выбор вопросов → запись in_progress ──────────────

async function startAttempt(
  exam: { id: string; passPercent: number },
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

  const created = await db.examAttempt.create({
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
    total: allIds.length,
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

// ── САБМИТ: проверка ответов сервером → статистика + разбор + уровень ─────────

async function submitAttempt(
  exam: { id: string; passPercent: number; language: string; code: string; sections: unknown },
  playerId: string,
  body: Record<string, unknown>,
  history: { passed: boolean; createdAt: Date; percent: number; questionIds: unknown }[],
): Promise<NextResponse> {
  const attemptId = String(body.attemptId ?? '').trim()
  if (!attemptId) return NextResponse.json({ error: 'Нужен attemptId' }, { status: 400 })

  const attempt = await db.examAttempt.findUnique({ where: { id: attemptId } })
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

  // Ответы игрока: Record<questionId, string> → нормализуем в карту (только выпавшие вопросы)
  const rawAnswers = (body.answers ?? {}) as Record<string, unknown>
  const answers = new Map<string, string>()
  for (const [qid, val] of Object.entries(rawAnswers)) {
    if (!pickedIds.has(qid)) continue
    answers.set(qid, String(val ?? ''))
  }

  // Лучшая ПРОШЛАЯ попытка (до этой, исключая текущую): максимум по проценту —
  // запрашиваем ДО обновления текущей попытки, чтобы она не попала в выборку
  const prevBestRow = await db.examAttempt.findFirst({
    where: { examId: exam.id, playerId, status: 'submitted', id: { not: attempt.id } },
    orderBy: [{ percent: 'desc' }, { createdAt: 'desc' }],
    select: { correct: true, total: true, percent: true, passed: true },
  })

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

  await db.examAttempt.update({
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

  // Сдача → присвоить языковой уровень (только вверх)
  let levelAwarded: string | null = null
  if (verdict.passed) {
    levelAwarded = await awardLanguageLevel(playerId, exam.language, exam.code)
  }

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
    prevBest: prevBestRow
      ? { correct: prevBestRow.correct, total: prevBestRow.total, percent: prevBestRow.percent, passed: prevBestRow.passed }
      : null,
    levelAwarded: levelAwarded ? { code: levelAwarded, label: languageLevelLabel(levelAwarded) } : null,
  })
}

// GET /api/exams/[id]/attempt?playerId=… — история попыток игрока (последние 20)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  try {
    const attempts = await db.examAttempt.findMany({
      where: { examId: id, playerId },
      orderBy: [{ createdAt: 'desc' }],
      take: 20,
      select: { id: true, correct: true, total: true, percent: true, passed: true, createdAt: true },
    })
    return NextResponse.json({
      attempts: attempts.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить попытки' }, { status: 500 })
  }
}
