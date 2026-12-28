import { NextRequest, NextResponse } from 'next/server'
import { isAuthorizedGod } from '@/lib/server/god'
import { godFrogAction, godFrogState } from '@/lib/server/frog'

// ─── God-операции «Побега от Оли» над чужой лягушкой ─────────────────────────
// Доступ только у аккаунта Li (isAuthorizedGod: логин/пароль в заголовках
// x-god-user/x-god-pass или теле запроса — см. src/lib/server/god.ts).
//
// GET ?playerId=…          — состояние лягушки чужого профиля для god-панели.
//                            Читается строка напрямую: день НЕ закрывается,
//                            часовой пояс игрока НЕ трогается.
// POST { targetPlayerId, action, frogName? }:
//   • rename        — сменить имя лягушки игроку;
//   • unlock        — снять дневной лимит: выполненные дни засчитываются сразу,
//     игрок вводит первые 10 слов, потом 11, 12 и т.д. без ожидания полуночи;
//   • lock          — вернуть обычный дневной лимит;
//   • extend        — одноразовая отсрочка +1 час: судный день наступает не в
//     00:00, а в 01:00 (компенсация сбоя сервера). Завтра уже НЕ действует;
//   • cancel_extend — отменить отсрочку до её срабатывания;
//   • resurrect     — мгновенное воскрешение погибшей лягушки (без обряда);
//   • delete        — удалить лягушку целиком (забег, слова, очередь проверок).

function godForbidden() {
  return NextResponse.json({ error: 'God-режим доступен только аккаунту Li' }, { status: 403 })
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorizedGod(req))) return godForbidden()
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  try {
    const state = await godFrogState(playerId, req.nextUrl.searchParams.get('frogId')?.trim() ?? undefined)
    return NextResponse.json({ state })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить лягушку игрока' },
      { status: 400 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    if (!(await isAuthorizedGod(req, body.godUser, body.godPass))) return godForbidden()
    const targetPlayerId = String(body.targetPlayerId ?? '').trim()
    const allowed = ['rename', 'unlock', 'lock', 'extend', 'cancel_extend', 'resurrect', 'delete'] as const
    type GodFrogActionName = (typeof allowed)[number]
    const action = String(body.action ?? '') as GodFrogActionName
    if (!targetPlayerId) return NextResponse.json({ error: 'targetPlayerId обязателен' }, { status: 400 })
    if (!allowed.includes(action)) {
      return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 })
    }
    const result = await godFrogAction({
      targetPlayerId,
      action,
      frogName: typeof body.frogName === 'string' ? body.frogName : undefined,
      frogId: typeof body.frogId === 'string' ? body.frogId : undefined,
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json({ ok: true, state: result.state })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось применить god-действие' },
      { status: 400 },
    )
  }
}
