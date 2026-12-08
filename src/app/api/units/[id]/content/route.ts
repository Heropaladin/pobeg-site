import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { mergeTaskStepsIntoTheories, normalizeUnitContent } from '@/lib/lesson-content'

// PUT /api/units/[id]/content — сохранение ВСЕГО блочного контента юнита
// (шаги + блоки) в колонку Unit.content (JSONB). Отправляется одной кнопкой
// «Сохранить» из блочного редактора (unit-content-editor.tsx). Только god.
// Битые блоки/шаги выкидываются санитизацией normalizeUnitContent.
// Перед записью контент СХЛОПЫВАЕТСЯ в структуру «топик + под-топики»:
// шаги из одних заданий (тест/сборка/ввод) прикрепляются под-темами к
// предыдущей теории (mergeTaskStepsIntoTheories) — даже если клиент был
// старый/откатил правку, в базе хранится объединённая структура.

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  const body = (await req.json().catch(() => null)) as { content?: unknown } | null
  if (!body) return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })

  const normalized = normalizeUnitContent(body.content)
  if (!normalized.steps.length) {
    return NextResponse.json({ error: 'В юните должен остаться хотя бы один шаг' }, { status: 400 })
  }
  // Теория = топик, задания = под-топики: шаги из одних заданий прикрепляются
  // к предыдущему шагу перед записью (идемпотично — повторное слияние ничего
  // не меняет, число слитых шагов возвращаем для диагностики)
  const { content, merged } = mergeTaskStepsIntoTheories(normalized)

  try {
    const unit = await db.unit.update({
      where: { id },
      data: { content: JSON.parse(JSON.stringify(content)) as Prisma.InputJsonValue },
      select: { id: true },
    })
    return NextResponse.json({ ok: true, unitId: unit.id, content, merged })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить контент юнита' }, { status: 500 })
  }
}

// GET /api/units/[id]/content — блочный контент юнита (JSONB) для редактора
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const unit = await db.unit.findUnique({ where: { id }, select: { content: true } })
  if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })
  return NextResponse.json({ content: normalizeUnitContent(unit.content) })
}
