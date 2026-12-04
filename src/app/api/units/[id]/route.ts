import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { recordUnitTombstone } from '@/lib/server/content-tombstone'
import { contentToStepItems, normalizeUnitContent } from '@/lib/lesson-content'
import type { GrammarRule, Question, Unit, Word } from '@prisma/client'
import type { LessonStepBody, LessonStepItem, LessonStepKind } from '@/lib/types'

type UnitWithMaterials = Unit & {
  course: { id: string; name: string; emoji: string; speechLang: string }
  words: Word[]
  grammar: GrammarRule[]
  questions: Question[]
  steps: { id: string; order: number; kind: string; title: string; subtitle: string; body: unknown }[]
}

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

const KINDS: LessonStepKind[] = ['INTRO', 'THEORY', 'QUIZ', 'VOCABULARY', 'VOCAB_TEST', 'BLOCKS']

function toStepItem(raw: { id: string; order: number; kind: string; title: string; subtitle: string; body: unknown }): LessonStepItem {
  const kind = KINDS.includes(raw.kind as LessonStepKind) ? (raw.kind as LessonStepKind) : 'THEORY'
  return {
    id: raw.id,
    order: raw.order,
    kind,
    title: raw.title,
    subtitle: raw.subtitle,
    body: (raw.body ?? {}) as LessonStepBody,
  }
}

// Для юнитов без сохранённых шагов собираем урок автоматически из их контента:
// обзор → правила грамматики → проверка → слова и фразы
function composeFallbackSteps(unit: Omit<UnitWithMaterials, 'steps'>): LessonStepItem[] {
  const steps: LessonStepItem[] = []

  const objectives: string[] = []
  if (unit.words.length > 0) {
    objectives.push(`Запомнить ${unit.words.length} слов/фраз юнита и научиться слышать их`)
  }
  for (const g of unit.grammar) {
    objectives.push(`Разобрать правило: ${g.title}`)
  }
  if (unit.questions.length > 0) {
    objectives.push(`Проверить себя на ${unit.questions.length} вопросах`)
  }
  if (objectives.length === 0) {
    objectives.push('Познакомиться с темой юнита')
  }
  steps.push({
    id: 'fallback-intro',
    order: 0,
    kind: 'INTRO',
    title: 'Обзор юнита',
    subtitle: 'Короткий обзор урока',
    body: {
      objectives,
      applications: [
        'В практике юнита: эти слова и правила сразу встретятся в вопросах после урока',
        'В дуэлях: быстрые вопросы на скорость помогут закрепить материал',
        'В реальной жизни: чтение, письмо и разговор на языке курса',
      ],
    },
  })

  let order = 1
  for (const g of unit.grammar) {
    steps.push({
      id: `fallback-grammar-${g.id}`,
      order: order++,
      kind: 'THEORY',
      title: g.title,
      subtitle: 'Грамматика',
      body: {
        sections: [
          {
            paragraphs: [g.explanation],
            examples: Array.isArray(g.examples) ? (g.examples as { text: string; translation?: string }[]) : [],
          },
        ],
      },
    })
  }

  if (unit.questions.length > 0) {
    steps.push({
      id: 'fallback-quiz',
      order: order++,
      kind: 'QUIZ',
      title: 'Проверка',
      subtitle: 'Ответьте на вопросы юнита',
      body: { questionIds: unit.questions.map((q) => q.id), intro: 'Пройдите проверку, чтобы завершить урок.' },
    })
  }

  if (unit.words.length > 0) {
    steps.push({
      id: 'fallback-vocab',
      order: order++,
      kind: 'VOCABULARY',
      title: 'Слова и фразы юнита',
      subtitle: 'Нажмите на 🔊, чтобы прослушать',
      body: {},
    })
  }

  return steps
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

  // Блочный контент юнита (JSONB Unit.content, Notion-стиль) имеет приоритет:
  // редактор сохраняет урок целиком сюда, страница урока рендерит шаги-блоки отсюда.
  // Используем его, если хотя бы один шаг содержит блоки (иначе — legacy-шаги).
  const content = normalizeUnitContent(unit.content)
  const contentUsable = content.steps.some((s) => s.blocks.length > 0)
  const [steps, neighbors] = await Promise.all([
    Promise.resolve(
      contentUsable
        ? contentToStepItems(content)
        : unit.steps.length > 0
          ? unit.steps.map(toStepItem)
          : composeFallbackSteps(unit),
    ),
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
