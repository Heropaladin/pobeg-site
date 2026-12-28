import { NextRequest, NextResponse } from 'next/server'
import { isAuthorizedGod } from '@/lib/server/god'
import { deleteTenseCard, updateTenseCard } from '@/lib/server/trainers'

// ─── Карточка тренажёра времён (правка/удаление — только god/Li) ──────────────
// PATCH  /api/trainers/tenses/[id] — поправить перевод/предложение/время/тип.
// DELETE /api/trainers/tenses/[id] — убрать карточку из пула.

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    if (!(await isAuthorizedGod(req, body.godUser, body.godPass))) {
      return NextResponse.json({ error: 'God-режим доступен только аккаунту Li' }, { status: 403 })
    }
    const card = await updateTenseCard({
      id,
      en: body.en !== undefined ? String(body.en) : undefined,
      ru: body.ru !== undefined ? String(body.ru) : undefined,
      tense: body.tense !== undefined ? String(body.tense) : undefined,
      sentenceType: body.sentenceType !== undefined ? String(body.sentenceType) : undefined,
    })
    if (!card) return NextResponse.json({ error: 'Карточка не найдена' }, { status: 404 })
    return NextResponse.json({ ok: true, card })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось сохранить карточку' },
      { status: 400 },
    )
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    if (!(await isAuthorizedGod(req, body.godUser, body.godPass))) {
      return NextResponse.json({ error: 'God-режим доступен только аккаунту Li' }, { status: 403 })
    }
    const ok = await deleteTenseCard(id)
    if (!ok) return NextResponse.json({ error: 'Карточка не найдена' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось удалить карточку' },
      { status: 400 },
    )
  }
}
