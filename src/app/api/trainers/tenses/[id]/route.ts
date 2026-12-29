import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'
import { deleteTenseCard, updateTenseCard } from '@/lib/server/trainers'

// ─── Карточка тренажёра времён (правка/удаление) ──────────────────────────────
// PATCH  /api/trainers/tenses/[id] — поправить перевод/предложение/время/тип.
// DELETE /api/trainers/tenses/[id] — убрать карточку из пула.
// Пул открыт всем: править и удалять можно СВОИ карточки (playerId = authorId)
// либо любые — в god-режиме (аккаунт Li).

async function canModify(req: NextRequest, body: Record<string, unknown>, id: string): Promise<{ ok: boolean; status?: number; error?: string }> {
  const godOk = await isAuthorizedGod(req, body.godUser, body.godPass)
  if (godOk) return { ok: true }
  const playerId = String(body.playerId ?? '').trim()
  if (!playerId) return { ok: false, status: 403, error: 'Править и удалять можно только свои карточки' }
  const card = await db.tenseCard.findUnique({ where: { id }, select: { authorId: true } })
  if (!card) return { ok: false, status: 404, error: 'Карточка не найдена' }
  if (card.authorId !== playerId) return { ok: false, status: 403, error: 'Это карточка другого игрока — править может только он (или god)' }
  return { ok: true }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const perm = await canModify(req, body, id)
    if (!perm.ok) return NextResponse.json({ error: perm.error }, { status: perm.status })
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
    const perm = await canModify(req, body, id)
    if (!perm.ok) return NextResponse.json({ error: perm.error }, { status: perm.status })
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
