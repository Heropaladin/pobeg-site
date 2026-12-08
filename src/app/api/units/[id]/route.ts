import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { recordUnitTombstone } from '@/lib/server/content-tombstone'
import { unitLessonSteps } from '@/lib/lesson-content'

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
  return NextResponse.json({ unit: { ...unit, steps, ...neighbors }, stepsAreFallback })
}

// PATCH /api/units/[id] — правка метаданных юнита (заголовок/подзаголовок) прямо
// со страницы урока в режиме редактора. Только god.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  const body = (await req.json().catch(() => null)) as { title?: unknown; subtitle?: unknown } | null
  if (!body) return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })
  const title = String(body.title ?? '').trim()
  const subtitle = String(body.subtitle ?? '').trim().slice(0, 200)
  if (!title) return NextResponse.json({ error: 'Название юнита не может быть пустым' }, { status: 400 })
  try {
    const unit = await db.unit.update({ where: { id }, data: { title: title.slice(0, 160), subtitle } })
    return NextResponse.json({ ok: true, unit: { id: unit.id, title: unit.title, subtitle: unit.subtitle } })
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
