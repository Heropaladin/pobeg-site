import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── ГалИНКИ: payload тренировки ────────────────────────────────────────────────
// GET /api/decks/[id]/train?playerId=… — всё, что нужно тренажёру одним запросом:
//   • карточки колоды со словами и SRS-параметрами (уезжают в IndexedDB);
//   • пул переводов ТОГО ЖЕ языка для дистракторов (правило безопасности:
//     в японском тесте не должно быть испанских слов — фильтруем на сервере).

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim()
  const { id } = await params
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  try {
    const deck = await db.deck.findFirst({
      where: { id, userId: playerId },
      select: { id: true, name: true, language: true },
    })
    if (!deck) return NextResponse.json({ error: 'Колода не найдена' }, { status: 404 })

    // Слова без перевода в тест не попадают: правильный вариант был бы пустой кнопкой
    const items = await db.deckItem.findMany({
      where: { deckId: id, vocabulary: { translation: { not: '' } } },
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
          },
        },
      },
    })

    // Пул дистракторов: слова того же языка с переводом. Без лимита — словарь
    // языка на сотни слов, JSON лёгкий (id, перевод), зато дистракторы всегда живые.
    const pool = await db.vocabulary.findMany({
      where: { language: deck.language, translation: { not: '' } },
      select: { id: true, translation: true },
      orderBy: { createdAt: 'asc' },
    })

    return NextResponse.json({
      deck,
      items: items.map((it) => ({
        id: it.id,
        masteryLevel: it.masteryLevel,
        levelProgress: it.levelProgress,
        srsInterval: it.srsInterval,
        srsDue: it.srsDue ? it.srsDue.getTime() : 0,
        word: it.vocabulary.word,
        translation: it.vocabulary.translation,
        transcription: it.vocabulary.transcription,
        audioUrl: it.vocabulary.audioUrl,
        imageUrl: it.vocabulary.imageUrl,
      })),
      pool: pool.map((p) => ({ id: p.id, translation: p.translation })),
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить тренировку' }, { status: 500 })
  }
}
