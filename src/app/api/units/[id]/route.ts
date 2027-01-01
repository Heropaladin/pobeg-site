import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { recordUnitTombstone } from '@/lib/server/content-tombstone'
import { unitLessonSteps } from '@/lib/lesson-content'
import { ensureFourOptions } from '@/lib/distractors'
import { langFromSpeechLang } from '@/lib/langs'

// Соседи юнита по курсу (для кнопки «Следующий юнит» на экране завершения урока)
async function unitNeighbors(unitId: string, courseId: string): Promise<{ prevUnitId: string | null; nextUnitId: string | null }> {
  const siblings = await db.unit.findMany({
    where: { courseId },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    select: { id: true },
  })
  const idx = siblings.findIndex((u) => u.id === unitId)
  if (idx < 0) return { prevUnitId: null, nextUnitId: null }
  return { prevUnitId: siblings[idx - 1]?.id ?? null, nextUnitId: siblings[idx + 1]?.id ?? null }
}

// GET /api/units/[id] — юнит с материалами и шагами урока (для страницы урока и редактора)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const unit = await db.unit.findUnique({
    where: { id },
    include: {
      course: { select: { id: true, name: true, emoji: true, speechLang: true } },
      words: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
      grammar: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
      questions: { orderBy: [{ createdAt: 'asc' }] },
      steps: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
    },
  })
  if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })

  // ── Умные дистракторы для вопросов с выбором варианта (см. src/lib/distractors.ts):
  // вопросов с 3 слабыми вариантами («яблоко» против «дедушке было 90») много —
  // добираем до 4 похожих прямо на выдаче, чтобы урок и практика всегда давали
  // варианты, между которыми нужно подумать. Данные в БД не трогаем.
  const langCode = langFromSpeechLang(unit.course.speechLang)
  let distractorPool: string[] = unit.questions.map((q) => q.correctAnswer)
  try {
    if (langCode) {
      const vocab = await db.vocabulary.findMany({
        where: { language: langCode, translation: { not: '' } },
        select: { translation: true },
        take: 800,
      })
      distractorPool = [...distractorPool, ...vocab.map((v) => v.translation)]
    }
  } catch {
    // словарь недоступен — дистракторы собираются из эталонов вопросов юнита
  }
  const questions = unit.questions.map((q) => {
    if (q.type !== 'MULTIPLE_CHOICE' && q.type !== 'LISTENING') return q
    const rawOptions = Array.isArray(q.options) ? (q.options as string[]) : []
    const ensured = ensureFourOptions(q.correctAnswer, rawOptions, distractorPool)
    return ensured ? { ...q, options: ensured } : q
  })

  // Шаги урока: блочный контент → шаги из БД → авто-сборка из материалов
  // (та же функция, что и в серверной валидации «Завершить урок»)
  const contentUsable = Boolean(
    unit.content &&
    typeof unit.content === 'object' &&
    Array.isArray((unit.content as { steps?: unknown[] }).steps) &&
    (unit.content as { steps: { blocks?: unknown[] }[] }).steps.some(
      (s) => Array.isArray(s.blocks) && s.blocks.length > 0,
    ),
  )
  const [steps, neighbors] = await Promise.all([
    Promise.resolve(unitLessonSteps(unit)),
    unitNeighbors(id, unit.courseId),
  ])
  // stepsAreFallback: шаги собраны автоматически из контента, в базе их нет.
  // Редактор по этому флагу материализует их при первом открытии — иначе создание
  // первого шага «прятало» бы весь авто-урок (в базе появился бы 1 шаг вместо 7).
  const stepsAreFallback = !contentUsable && unit.steps.length === 0
  return NextResponse.json({ unit: { ...unit, questions, steps, ...neighbors }, stepsAreFallback })
}

// ─── Настройка практики юнита (учитель): лимит всего и по типам вопросов ──────
const PRACTICE_SECTIONS = ['listening', 'reading', 'vocabulary', 'grammar'] as const

// practiceConfig от учителя → безопасный JSON для БД:
//   null / мусор → сброс ограничения (SQL NULL, как у других nullable-Json полей);
//   объект       → чистим: total — целое 0..500 (не положительное — выбрасываем),
//                  bySection — по 4 секциям целое 0..100 (нули/мусор выбрасываем).
// Пустой результат чистки → тоже null (хранить нечего).
function sanitizePracticeConfig(raw: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return Prisma.JsonNull
  const src = raw as Record<string, unknown>
  const cleaned: { total?: number; bySection?: Record<string, number> } = {}
  const totalRaw = Number(src.total)
  if (Number.isFinite(totalRaw) && totalRaw > 0) cleaned.total = Math.min(500, Math.max(0, Math.round(totalRaw)))
  const byRaw = src.bySection
  if (byRaw && typeof byRaw === 'object' && !Array.isArray(byRaw)) {
    const bySection: Record<string, number> = {}
    for (const key of PRACTICE_SECTIONS) {
      const n = Number((byRaw as Record<string, unknown>)[key])
      if (Number.isFinite(n) && n > 0) bySection[key] = Math.min(100, Math.max(0, Math.round(n)))
    }
    if (Object.keys(bySection).length > 0) cleaned.bySection = bySection
  }
  if (Object.keys(cleaned).length === 0) return Prisma.JsonNull
  return cleaned as Prisma.InputJsonValue
}

// PATCH /api/units/[id] — правка метаданных юнита (заголовок/подзаголовок) прямо
// со страницы урока в режиме редактора + настройка практики (practiceConfig).
// Только god.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })

  const hasPractice = body.practiceConfig !== undefined
  const title = String(body.title ?? '').trim()
  const subtitle = String(body.subtitle ?? '').trim().slice(0, 200)
  // Настройка практики приходит отдельным запросом без заголовка — не требуем title
  if (!title && !hasPractice) return NextResponse.json({ error: 'Название юнита не может быть пустым' }, { status: 400 })

  const data: { title?: string; subtitle?: string; practiceConfig?: Prisma.InputJsonValue | typeof Prisma.JsonNull } = {}
  if (title) {
    data.title = title.slice(0, 160)
    data.subtitle = subtitle
  }
  if (hasPractice) data.practiceConfig = sanitizePracticeConfig(body.practiceConfig)

  try {
    const unit = await db.unit.update({ where: { id }, data })
    return NextResponse.json({
      ok: true,
      unit: { id: unit.id, title: unit.title, subtitle: unit.subtitle, practiceConfig: unit.practiceConfig ?? null },
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить юнит' }, { status: 500 })
  }
}

// DELETE /api/units/[id] — удаление юнита (только god)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    // Надгробие ДО удаления: клиентские бэкапы и слияние копий БД не воскресят юнит
    const doomed = await db.unit.findUnique({ where: { id }, select: { id: true, courseId: true, title: true } })
    if (doomed) await recordUnitTombstone(doomed)
    await db.unit.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить юнит' }, { status: 500 })
  }
}
