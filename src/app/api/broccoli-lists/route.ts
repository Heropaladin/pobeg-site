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

// GET /api/broccoli-lists — все пользовательские списки (с количеством слов)
export async function GET() {
  const lists = await db.broccoliList.findMany({
    orderBy: [{ updatedAt: 'desc' }],
    include: { _count: { select: { words: true } } },
  })
  return NextResponse.json({
    lists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      emoji: l.emoji,
      wordsCount: l._count.words,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
    })),
  })
}

// POST /api/broccoli-lists — создать список с словами
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const name = String(body?.name ?? '').trim().slice(0, 60)
    if (!name) return NextResponse.json({ error: 'Введите название списка' }, { status: 400 })

    const rawWords = Array.isArray(body?.words) ? body.words : []
    const words = rawWords.map(normPair).filter((w): w is { term: string; translation: string } => w !== null)
    if (words.length === 0) {
      return NextResponse.json({ error: 'Добавьте хотя бы одно слово с переводом' }, { status: 400 })
    }

    const emojiRaw = String(body?.emoji ?? '').trim()
    const emoji = emojiRaw.length > 0 && emojiRaw.length <= 8 ? emojiRaw : '🥦'

    const list = await db.broccoliList.create({
      data: {
        name,
        emoji,
        words: { create: words.map((w, i) => ({ term: w.term, translation: w.translation, order: i })) },
      },
      include: { _count: { select: { words: true } } },
    })
    return NextResponse.json({
      list: {
        id: list.id,
        name: list.name,
        emoji: list.emoji,
        wordsCount: list._count.words,
        createdAt: list.createdAt,
        updatedAt: list.updatedAt,
      },
    })
  } catch (err) {
    console.error('[broccoli-lists] create failed:', err)
    return NextResponse.json({ error: 'Не удалось создать список' }, { status: 500 })
  }
}
