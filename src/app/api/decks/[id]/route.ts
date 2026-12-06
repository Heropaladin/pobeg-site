import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── ГалИНКИ: одна колода ────────────────────────────────────────────────────────
// GET    /api/decks/[id]?playerId=… — колода + слова с SRS-прогрессом
// DELETE /api/decks/[id]?playerId=… — удалить колоду (слова удалятся каскадом)

/** Владелец колоды: не-владельцу отдаём 404 (колода «не существует») */
async function loadOwnDeck(deckId: string, playerId: string) {
  return db.deck.findFirst({
    where: { id: deckId, userId: playerId },
    select: { id: true, userId: true, name: true, language: true, createdAt: true },
  })
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim()
  const { id } = await params
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  try {
    const deck = await loadOwnDeck(id, playerId)
    if (!deck) return NextResponse.json({ error: 'Колода не найдена' }, { status: 404 })
    const items = await db.deckItem.findMany({
      where: { deckId: id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        masteryLevel: true,
        levelProgress: true,
        srsInterval: true,
        srsDue: true,
        vocabulary: {
          select: {
            id: true,
            word: true,
            translation: true,
            transcription: true,
            audioUrl: true,
            imageUrl: true,
            language: true,
          },
        },
      },
    })
    return NextResponse.json({
      deck: { id: deck.id, name: deck.name, language: deck.language, createdAt: deck.createdAt.toISOString() },
      items: items.map((it) => ({
        id: it.id,
        masteryLevel: it.masteryLevel,
        levelProgress: it.levelProgress,
        srsInterval: it.srsInterval,
        srsDue: it.srsDue ? it.srsDue.toISOString() : null,
        vocabulary: it.vocabulary,
      })),
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить колоду' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim()
  const { id } = await params
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  try {
    const deck = await loadOwnDeck(id, playerId)
    if (!deck) return NextResponse.json({ error: 'Колода не найдена' }, { status: 404 })
    await db.deck.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить колоду' }, { status: 500 })
  }
}
