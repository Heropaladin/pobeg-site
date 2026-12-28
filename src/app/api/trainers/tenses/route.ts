import { NextRequest, NextResponse } from 'next/server'
import { isAuthorizedGod } from '@/lib/server/god'
import { createTenseCard, listTenseCards } from '@/lib/server/trainers'

// ─── Пул предложений тренажёра времён ─────────────────────────────────────────
// GET  /api/trainers/tenses        — список карточек (публично: ученикам нужен пул).
// POST /api/trainers/tenses        — добавить карточку (только god/Li):
//      { tense, sentenceType, ru, en } — en обычно подсказан автоматически
//      (src/lib/tense-guess.ts) и поправлен учителем.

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
    if (!(await isAuthorizedGod(req, body.godUser, body.godPass))) {
      return NextResponse.json({ error: 'God-режим доступен только аккаунту Li' }, { status: 403 })
    }
    const card = await createTenseCard({
      tense: String(body.tense ?? ''),
      sentenceType: String(body.sentenceType ?? 'affirmative'),
      ru: String(body.ru ?? ''),
      en: String(body.en ?? ''),
    })
    return NextResponse.json({ ok: true, card })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось добавить карточку' },
      { status: 400 },
    )
  }
}
