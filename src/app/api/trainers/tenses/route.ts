import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { createTenseCard, listTenseCards } from '@/lib/server/trainers'

// ─── Пул предложений тренажёра времён ─────────────────────────────────────────
// GET  /api/trainers/tenses — список карточек (публично: ученикам нужен пул).
// POST /api/trainers/tenses — добавить карточку. ЗАПРОС ИГРОКОВ: добавлять может
//      КАЖДЫЙ, не только god — { tense, sentenceType, ru, en, playerId }.
//      en обычно подсказан автоматически (src/lib/tense-guess.ts) и поправлен.
//      Карточка запоминает автора (playerId → имя): свои карточки он сможет
//      править и удалять; god — любые.

export async function GET() {
  try {
    const cards = await listTenseCards()
    return NextResponse.json({ ok: true, cards })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить пул времён' },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    // Автор обязателен: пул общий, но добавляем всегда от имени игрока
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'Нужен playerId (войдите в аккаунт)' }, { status: 400 })
    const player = await db.playerStats.findUnique({ where: { id: playerId }, select: { name: true } })
    if (!player) return NextResponse.json({ error: 'Профиль не найден — обновите страницу' }, { status: 400 })
    const card = await createTenseCard({
      tense: String(body.tense ?? ''),
      sentenceType: String(body.sentenceType ?? 'affirmative'),
      ru: String(body.ru ?? ''),
      en: String(body.en ?? ''),
      author: { id: playerId, name: player.name },
    })
    return NextResponse.json({ ok: true, card })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось добавить карточку' },
      { status: 400 },
    )
  }
}
