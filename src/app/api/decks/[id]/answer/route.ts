import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { applySrs, type SrsRating } from '@/lib/srs'
import { mirrorTrainerAnswer } from '@/lib/server/word-progress'

// ─── ГалИНКИ: ответ на карточку (SRS) ────────────────────────────────────────────
// POST /api/decks/[id]/answer { playerId, itemId, rating, lapseDrop? }
// rating: 'again' | 'hard' | 'good' | 'easy' — клиент считает его из времени ответа
// (см. ratingFromLatency в src/lib/srs.ts) и присылает готовым: сервер не знает,
// была ли нажата «Не знаю». Оценка применяется тем же алгоритмом applySrs, что и
// на клиенте (оптимистично), но серверная запись — правда: тренажёр сверится с ней
// при следующем запуске. Запрос уходит фоном (fire-and-forget).
// lapseDrop — жребий понижения уровня при провале: монету бросает клиент и присылает
// сюда, чтобы оптимистичный показ («уровень упал / остался») совпал с записью БД.

const RATINGS: SrsRating[] = ['again', 'hard', 'good', 'easy']

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = (await req.json()) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    const itemId = String(body.itemId ?? '').trim()
    const rating = String(body.rating ?? '').trim() as SrsRating
    const lapseDrop = typeof body.lapseDrop === 'boolean' ? body.lapseDrop : undefined
    const { id } = await params
    if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
    if (!itemId) return NextResponse.json({ error: 'Укажите itemId' }, { status: 400 })
    if (!RATINGS.includes(rating)) return NextResponse.json({ error: 'Неверная оценка ответа' }, { status: 400 })

    const deck = await db.deck.findFirst({ where: { id, userId: playerId }, select: { id: true } })
    if (!deck) return NextResponse.json({ error: 'Колода не найдена' }, { status: 404 })

    const item = await db.deckItem.findFirst({ where: { id: itemId, deckId: id } })
    if (!item) return NextResponse.json({ error: 'Слово не найдено в колоде' }, { status: 404 })

    const updated = applySrs(
      {
        masteryLevel: item.masteryLevel,
        levelProgress: item.levelProgress,
        srsInterval: item.srsInterval,
        srsDue: item.srsDue ? item.srsDue.getTime() : 0,
      },
      rating,
      Date.now(),
      lapseDrop,
    )

    const saved = await db.deckItem.update({
      where: { id: item.id },
      data: {
        masteryLevel: updated.masteryLevel,
        levelProgress: updated.levelProgress,
        srsInterval: updated.srsInterval,
        srsDue: new Date(updated.srsDue),
      },
      select: { id: true, masteryLevel: true, levelProgress: true, srsInterval: true, srsDue: true },
    })
    // Единый прогресс слова: те же SRS-поля зеркалятся в word_progress игрока —
    // словарь курса показывает уровни/баллы из всех систем (ГалИНКИ 1–3 балла
    // по скорости, Побег +1). Не фатально для ответа тренажёра.
    void mirrorTrainerAnswer(playerId, item.vocabularyId, updated, rating)
    return NextResponse.json({
      item: {
        id: saved.id,
        masteryLevel: saved.masteryLevel,
        levelProgress: saved.levelProgress,
        srsInterval: saved.srsInterval,
        srsDue: saved.srsDue.toISOString(),
      },
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить ответ' }, { status: 500 })
  }
}
