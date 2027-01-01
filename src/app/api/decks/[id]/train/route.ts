import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── ГалИНКИ: payload тренировки ────────────────────────────────────────────────
// GET /api/decks/[id]/train?playerId=… — всё, что нужно тренажёру одним запросом:
//   • карточки колоды со словами и SRS-параметрами (уезжают в IndexedDB);
//   • пул переводов ТОГО ЖЕ языка для дистракторов (правило безопасности:
//     в японском тесте не должно быть испанских слов — фильтруем на сервере).
//
// ЯЗЫК ОЗВУЧКИ И ПУЛА — ЯЗЫК СЛОВ КОЛОДЫ, а не ярлык колоды: ученик мог создать
// колоду с дефолтным «es» и добавить туда английские слова юнита — тогда тренажёр
// читал английские слова испанским голосом (быстро и неразборчиво, репорт игрока).
// Считаем язык фактических слов и отдаём его в deck.language: клиент озвучивает
// speechLangFor(language), пул дистракторов тоже собирается по этому языку.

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
            language: true,
          },
        },
      },
    })

    // ── Фактический язык слов колоды: самый частый language среди слов ──
    // Слова без языка ('') в голосовании не участвуют; пустой результат —
    // остаётся ярлык колоды (старое поведение).
    const langTally = new Map<string, number>()
    for (const it of items) {
      const l = (it.vocabulary.language ?? '').trim()
      if (!l) continue
      langTally.set(l, (langTally.get(l) ?? 0) + 1)
    }
    let effective = deck.language.trim()
    let best = 0
    for (const [l, n] of langTally) {
      if (n > best) {
        best = n
        effective = l
      }
    }

    // Пул дистракторов: слова того же языка, что и СЛОВА КОЛОДЫ, с переводом.
    // Без лимита — словарь языка на сотни слов, JSON лёгкий (id, перевод),
    // зато дистракторы всегда живые.
    const pool = await db.vocabulary.findMany({
      where: { language: effective, translation: { not: '' } },
      select: { id: true, translation: true },
      orderBy: { createdAt: 'asc' },
    })

    return NextResponse.json({
      deck: { ...deck, language: effective },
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
