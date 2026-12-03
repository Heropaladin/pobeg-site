import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { recordUnitTombstone } from '@/lib/server/content-tombstone'
import type { GrammarRule, Question, Unit, Word } from '@prisma/client'
import type { LessonStepBody, LessonStepItem, LessonStepKind } from '@/lib/types'

type UnitWithMaterials = Unit & {
  course: { id: string; name: string; emoji: string; speechLang: string }
  words: Word[]
  grammar: GrammarRule[]
  questions: Question[]
  steps: { id: string; order: number; kind: string; title: string; subtitle: string; body: unknown }[]
}

const KINDS: LessonStepKind[] = ['INTRO', 'THEORY', 'QUIZ', 'VOCABULARY', 'VOCAB_TEST']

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

  const steps = unit.steps.length > 0 ? unit.steps.map(toStepItem) : composeFallbackSteps(unit)
  // stepsAreFallback: шаги собраны автоматически из контента, в базе их нет.
  // Редактор по этому флагу материализует их при первом открытии — иначе создание
  // первого шага «прятало» бы весь авто-урок (в базе появился бы 1 шаг вместо 7).
  const stepsAreFallback = unit.steps.length === 0
  return NextResponse.json({ unit: { ...unit, steps }, stepsAreFallback })
}

// PATCH на юнит больше не существует: правки метаданных юнита выполняет
// редактор через POST /api/courses/[id]/units и DELETE; живой код не слал PATCH.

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
