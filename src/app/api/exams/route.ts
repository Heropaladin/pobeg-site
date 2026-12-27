import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { toExamDto } from '@/lib/server/exams'
import { LANGUAGE_LEVELS } from '@/lib/language-levels'
import { parseSections, sanitizeSections, sectionTitle } from '@/lib/server/unit-exams'

// ─── Экзамены на языковой уровень: список + создание (god) ────────────────────

// GET /api/exams?playerId=…&language=… — все экзамены (опционально по языку)
// с проверкой допуска игрока (порог слов, обязательные юниты, текущий уровень).
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  const language = req.nextUrl.searchParams.get('language')?.trim() || ''
  try {
    const rows = await db.exam.findMany({
      where: language ? { language } : undefined,
      orderBy: [{ language: 'asc' }, { order: 'asc' }, { createdAt: 'asc' }],
    })
    const exams: (import('@/lib/server/exams').ExamDto & {
      sections: { key: string; title: string; pick: number; minCorrect: number; poolSize: number }[]
    })[] = []
    for (const row of rows) {
      const dto = await toExamDto(row, playerId)
      // Метаданные секций (без эталонов): ключ, заголовок, выборка и размер пула
      const sections = parseSections(row.sections).map((s) => ({
        key: s.key,
        title: sectionTitle(s.key),
        pick: s.pick,
        minCorrect: s.minCorrect,
        poolSize: s.questions.length,
      }))
      // Секции с пулами → считаем вопросы как сумму фактических выборок на попытку;
      // иначе остаётся legacy-подсчёт по questionIds (уже сделан в toExamDto)
      if (sections.some((s) => s.poolSize > 0)) {
        dto.questionCount = sections.reduce((acc, s) => acc + Math.min(s.pick, s.poolSize), 0)
      }
      exams.push({ ...dto, sections })
    }
    return NextResponse.json({ exams, levels: LANGUAGE_LEVELS })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить экзамены' }, { status: 500 })
  }
}

// POST /api/exams — создать/обновить экзамен (только god; уникальность language+code)
export async function POST(req: NextRequest) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })

  const language = String(body.language ?? '').trim().slice(0, 10)
  const code = String(body.code ?? '').trim().slice(0, 20)
  if (!language || !code) return NextResponse.json({ error: 'Укажите язык и уровень экзамена' }, { status: 400 })
  if (!LANGUAGE_LEVELS.some((l) => l.code === code)) {
    return NextResponse.json({ error: 'Неизвестный код уровня' }, { status: 400 })
  }

  const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback
    return Math.min(max, Math.max(min, n))
  }
  const strArr = (v: unknown, max: number): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 60)).slice(0, max)
      : []

  try {
    // Секции с собственными пулами вопросов (как в экзамене юнита):
    // санитизируем присланное учителем и храним в JSONB рядом с legacy questionIds
    const sections = sanitizeSections(body.sections) as unknown as import('@prisma/client').Prisma.InputJsonValue
    const exam = await db.exam.upsert({
      where: { language_code: { language, code } },
      create: {
        language,
        code,
        title: String(body.title ?? '').trim().slice(0, 160),
        description: String(body.description ?? '').trim().slice(0, 2000),
        unitIds: strArr(body.unitIds, 50),
        minWords: clampInt(body.minWords, 0, 10_000, 80),
        minWordLevel: clampInt(body.minWordLevel, 1, 5, 2),
        questionIds: strArr(body.questionIds, 200),
        sections,
        passPercent: clampInt(body.passPercent, 10, 100, 80),
        order: clampInt(body.order, 0, 1000, 0),
      },
      update: {
        title: String(body.title ?? '').trim().slice(0, 160),
        description: String(body.description ?? '').trim().slice(0, 2000),
        unitIds: strArr(body.unitIds, 50),
        minWords: clampInt(body.minWords, 0, 10_000, 80),
        minWordLevel: clampInt(body.minWordLevel, 1, 5, 2),
        questionIds: strArr(body.questionIds, 200),
        sections,
        passPercent: clampInt(body.passPercent, 10, 100, 80),
        order: clampInt(body.order, 0, 1000, 0),
      },
    })
    return NextResponse.json({ ok: true, exam: { id: exam.id } })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить экзамен' }, { status: 500 })
  }
}
