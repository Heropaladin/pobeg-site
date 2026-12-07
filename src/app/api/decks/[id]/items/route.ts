import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── ГалИНКИ: слова в колоде ─────────────────────────────────────────────────────
// POST   /api/decks/[id]/items — добавить слова (vocabularyIds), дубликаты тихо
//        пропускаются (@@unique deckId+vocabularyId); новые карточки «пора показывать»
// DELETE /api/decks/[id]/items?playerId=…&itemId=… — убрать слово из колоды
//        (само слово словаря не трогаем — оно может жить в других колодах)

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = (await req.json()) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    const { id } = await params
    if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
    const deck = await db.deck.findFirst({ where: { id, userId: playerId }, select: { id: true } })
    if (!deck) return NextResponse.json({ error: 'Колода не найдена' }, { status: 404 })

    const vocabularyIds = Array.isArray(body.vocabularyIds)
      ? [...new Set((body.vocabularyIds as unknown[]).map((v) => String(v).trim()).filter(Boolean))].slice(0, 300)
      : []
    if (vocabularyIds.length === 0) return NextResponse.json({ error: 'Не выбраны слова' }, { status: 400 })

    const result = await db.deckItem.createMany({
      data: vocabularyIds.map((vocabularyId) => ({
        deckId: id,
        vocabularyId,
        srsDue: new Date(), // новые слова «пора показывать» сразу
        masteryLevel: 1,
        levelProgress: 0,
      })),
      skipDuplicates: true,
    })
    return NextResponse.json({ added: result.count })
  } catch {
    return NextResponse.json({ error: 'Не удалось добавить слова в колоду' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const playerId = req.nextUrl.searchParams.get('playerId')?.trim()
    const itemId = req.nextUrl.searchParams.get('itemId')?.trim()
    // Массовое удаление (топик юнита одним кликом): vocabularyIds=,id,id
    const vocabularyIdsRaw = req.nextUrl.searchParams.get('vocabularyIds')?.trim() ?? ''
    const { id } = await params
    if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
    const deck = await db.deck.findFirst({ where: { id, userId: playerId }, select: { id: true } })
    if (!deck) return NextResponse.json({ error: 'Колода не найдена' }, { status: 404 })

    if (vocabularyIdsRaw) {
      const vocabularyIds = [...new Set(vocabularyIdsRaw.split(',').map((v) => v.trim()).filter(Boolean))].slice(0, 300)
      if (vocabularyIds.length === 0) return NextResponse.json({ error: 'Укажите слова' }, { status: 400 })
      const result = await db.deckItem.deleteMany({ where: { deckId: id, vocabularyId: { in: vocabularyIds } } })
      return NextResponse.json({ ok: true, removed: result.count })
    }

    if (!itemId) return NextResponse.json({ error: 'Укажите itemId' }, { status: 400 })
    await db.deckItem.deleteMany({ where: { id: itemId, deckId: id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось убрать слово из колоды' }, { status: 500 })
  }
}
