import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// Нормализация пары «слово — перевод»: трим + лимиты длины
function normPair(raw: unknown): { term: string; translation: string } | null {
  if (!raw || typeof raw !== 'object') return null
  const term = String((raw as { term?: unknown }).term ?? '').trim().slice(0, 120)
  const translation = String((raw as { translation?: unknown }).translation ?? '').trim().slice(0, 160)
  if (!term || !translation) return null
  return { term, translation }
}

function toSummary(l: { id: string; name: string; emoji: string; createdAt: Date; updatedAt: Date; _count: { words: number } }) {
  return {
    id: l.id,
    name: l.name,
    emoji: l.emoji,
    wordsCount: l._count.words,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  }
}

// GET /api/broccoli-lists/[id] — список со всеми словами (для редактора и broccoli-service)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const list = await db.broccoliList.findUnique({
    where: { id },
    include: { words: { orderBy: [{ order: 'asc' }, { id: 'asc' }] }, _count: { select: { words: true } } },
  })
  if (!list) return NextResponse.json({ error: 'Список не найден' }, { status: 404 })
  return NextResponse.json({
    list: {
      ...toSummary(list),
      words: list.words.map((w) => ({ id: w.id, term: w.term, translation: w.translation })),
    },
  })
}

// PATCH /api/broccoli-lists/[id] — переименовать и/или заменить набор слов
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const body = await req.json()
    const data: Record<string, unknown> = {}

    if (body.name !== undefined) {
      const name = String(body.name).trim().slice(0, 60)
      if (!name) return NextResponse.json({ error: 'Название не может быть пустым' }, { status: 400 })
      data.name = name
    }
    if (body.emoji !== undefined) {
      const emoji = String(body.emoji).trim()
      data.emoji = emoji.length > 0 && emoji.length <= 8 ? emoji : '🥦'
    }

    if (Array.isArray(body.words)) {
      const words = body.words.map(normPair).filter((w): w is { term: string; translation: string } => w !== null)
      if (words.length === 0) {
        return NextResponse.json({ error: 'В списке должно остаться хотя бы одно слово' }, { status: 400 })
      }
      data.words = {
        deleteMany: {},
        create: words.map((w, i) => ({ term: w.term, translation: w.translation, order: i })),
      }
    }

    const list = await db.broccoliList.update({
      where: { id },
      data,
      include: { _count: { select: { words: true } } },
    })
    return NextResponse.json({ list: toSummary(list) })
  } catch (err) {
    console.error('[broccoli-lists] update failed:', err)
    return NextResponse.json({ error: 'Не удалось обновить список' }, { status: 500 })
  }
}

// DELETE /api/broccoli-lists/[id]
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    await db.broccoliList.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[broccoli-lists] delete failed:', err)
    return NextResponse.json({ error: 'Не удалось удалить список' }, { status: 500 })
  }
}
