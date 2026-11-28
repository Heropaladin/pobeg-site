import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureDbEpoch } from '@/lib/server/db-epoch'

// /api/player/chat — личные сообщения между ДРУЗЬЯМИ.
//
// GET  ?playerId=Я&peerId=Друг&markRead=1
//   → { messages: [ { id, fromId, text, createdAt, mine, read, editedAt, replyTo } ], peer: {...} }
//   Возвращает последние 100 сообщений переписки (старые — сверху, как в мессенджере).
//   markRead=1 — открыть чат: все сообщения peer→Я помечаются прочитанными
//   (бейдж «непрочитанное» гаснет у получателя и в общем счётчике).
//
// POST { playerId, peerId, text, replyToId? }
//   → { message } — новое сообщение (replyToId — ответ на конкретное сообщение).
//   Пишут ТОЛЬКО взаимные друзья (обе FriendLink-ссылки): чужой человек чат
//   не получит даже подделкой playerId — сервер проверяет обе стороны связки.
//
// PATCH { playerId, messageId, text }
//   → { message } — правка СВОЕГО сообщения (штамп editedAt). Автор проверяется
//   по fromId: чужие сообщения отредактировать нельзя.

const ONLINE_MS = 3 * 60_000
const MAX_LEN = 1000
const TAKE = 100

// Публичные данные собеседника (мини-шапка чата)
const PEER_SELECT = { id: true, name: true, avatar: true, lastSeen: true, activityKey: true, activityLabel: true, activityAt: true } as const

// Цитируемое сообщение (для reply): id, автор и короткий текст
function replyToDto(m: { id: string; fromId: string; text: string } | null) {
  if (!m) return null
  return { id: m.id, fromId: m.fromId, text: m.text.length > 140 ? `${m.text.slice(0, 140)}…` : m.text }
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  const peerId = req.nextUrl.searchParams.get('peerId')?.trim() ?? ''
  const markRead = req.nextUrl.searchParams.get('markRead') === '1'
  if (!playerId || !peerId || playerId === peerId) {
    return NextResponse.json({ error: 'playerId и peerId обязательны' }, { status: 400 })
  }

  try {
    const peer = await db.playerStats.findUnique({ where: { id: peerId }, select: PEER_SELECT })
    if (!peer) return NextResponse.json({ error: 'Собеседник не найден' }, { status: 404 })

    const rows = await db.friendMessage.findMany({
      where: {
        OR: [
          { fromId: playerId, toId: peerId },
          { fromId: peerId, toId: playerId },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: TAKE,
      include: { replyTo: { select: { id: true, fromId: true, text: true } } },
    })

    // Открыли чат → входящие от собеседника прочитаны (штамп ставим только тем,
    // у кого readAt пуст — повторные открытия не двигают время чтения)
    if (markRead) {
      await db.friendMessage.updateMany({
        where: { fromId: peerId, toId: playerId, readAt: null },
        data: { readAt: new Date() },
      })
    }

    const nowMs = Date.now()
    const activityMs = peer.activityAt ? peer.activityAt.getTime() : NaN
    const messages = rows
      .slice()
      .reverse() // старые сверху, новые снизу — как в мессенджере
      .map((m) => ({
        id: m.id,
        fromId: m.fromId,
        mine: m.fromId === playerId,
        text: m.text,
        createdAt: m.createdAt.toISOString(),
        read: m.fromId === playerId ? Boolean(m.readAt) : true,
        editedAt: m.editedAt ? m.editedAt.toISOString() : null,
        replyTo: replyToDto(m.replyTo),
      }))

    return NextResponse.json({
      messages,
      peer: {
        id: peer.id,
        name: peer.name,
        avatar: peer.avatar,
        online: nowMs - peer.lastSeen.getTime() < ONLINE_MS,
        lastSeen: peer.lastSeen.toISOString(),
        activityKey: peer.activityKey,
        activityLabel: peer.activityLabel,
        activityFresh: Boolean(peer.activityKey) && Number.isFinite(activityMs) && nowMs - activityMs < 15 * 60_000,
      },
      // Эпоха базы для соц-бэкапа (см. /api/player/friends GET)
      dbEpoch: await ensureDbEpoch().catch(() => ''),
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить чат' },
      { status: 400 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '').trim()
    const peerId = String(body.peerId ?? '').trim()
    const text = String(body.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN)
    const replyToId = String(body.replyToId ?? '').trim()
    if (!playerId || !peerId || playerId === peerId) {
      return NextResponse.json({ error: 'playerId и peerId обязательны' }, { status: 400 })
    }
    if (!text) {
      return NextResponse.json({ error: 'Сообщение пустое' }, { status: 400 })
    }

    // Чат только между взаимными друзьями: обе ссылки обязаны существовать
    const [mine, theirs] = await Promise.all([
      db.friendLink.findUnique({ where: { playerId_friendId: { playerId, friendId: peerId } }, select: { id: true } }),
      db.friendLink.findUnique({ where: { playerId_friendId: { playerId: peerId, friendId: playerId } }, select: { id: true } }),
    ])
    if (!mine || !theirs) {
      return NextResponse.json({ error: 'Чат доступен только друзьям' }, { status: 403 })
    }

    // Ответ на сообщение: цитируемое должно принадлежать ЭТОЙ переписке
    if (replyToId) {
      const target = await db.friendMessage.findUnique({ where: { id: replyToId }, select: { fromId: true, toId: true } })
      const inThread =
        target &&
        ((target.fromId === playerId && target.toId === peerId) || (target.fromId === peerId && target.toId === playerId))
      if (!inThread) return NextResponse.json({ error: 'Сообщение для ответа не найдено' }, { status: 400 })
    }

    const created = await db.friendMessage.create({
      data: { fromId: playerId, toId: peerId, text, replyToId: replyToId || null },
      include: { replyTo: { select: { id: true, fromId: true, text: true } } },
    })
    return NextResponse.json({
      message: {
        id: created.id,
        fromId: playerId,
        mine: true,
        text: created.text,
        createdAt: created.createdAt.toISOString(),
        read: false,
        editedAt: null,
        replyTo: replyToDto(created.replyTo),
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось отправить сообщение' },
      { status: 400 },
    )
  }
}

// PATCH — правка СВОЕГО сообщения. Чат только между друзьями, автор проверяется
// по fromId (чужое сообщение не отредактировать даже подделкой playerId).
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '').trim()
    const messageId = String(body.messageId ?? '').trim()
    const text = String(body.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN)
    if (!playerId || !messageId) {
      return NextResponse.json({ error: 'playerId и messageId обязательны' }, { status: 400 })
    }
    if (!text) {
      return NextResponse.json({ error: 'Сообщение не может быть пустым' }, { status: 400 })
    }

    const row = await db.friendMessage.findUnique({ where: { id: messageId }, select: { fromId: true, toId: true } })
    if (!row) return NextResponse.json({ error: 'Сообщение не найдено' }, { status: 404 })
    if (row.fromId !== playerId) {
      return NextResponse.json({ error: 'Можно редактировать только свои сообщения' }, { status: 403 })
    }

    // Дружба могла закончиться — проверяем, что связка жива
    const link = await db.friendLink.findUnique({
      where: { playerId_friendId: { playerId, friendId: row.toId } },
      select: { id: true },
    })
    if (!link) return NextResponse.json({ error: 'Чат доступен только друзьям' }, { status: 403 })

    const updated = await db.friendMessage.update({
      where: { id: messageId },
      data: { text, editedAt: new Date() },
      include: { replyTo: { select: { id: true, fromId: true, text: true } } },
    })
    return NextResponse.json({
      message: {
        id: updated.id,
        fromId: updated.fromId,
        mine: true,
        text: updated.text,
        createdAt: updated.createdAt.toISOString(),
        read: Boolean(updated.readAt),
        editedAt: updated.editedAt ? updated.editedAt.toISOString() : null,
        replyTo: replyToDto(updated.replyTo),
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось изменить сообщение' },
      { status: 400 },
    )
  }
}
