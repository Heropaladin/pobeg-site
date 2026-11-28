import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// /api/player/chat — личные сообщения между ДРУЗЬЯМИ.
//
// GET  ?playerId=Я&peerId=Друг&markRead=1
//   → { messages: [ { id, fromId, text, createdAt, mine, read } ], peer: {...} }
//   Возвращает последние 100 сообщений переписки (старые — сверху, как в мессенджере).
//   markRead=1 — открыть чат: все сообщения peer→Я помечаются прочитанными
//   (бейдж «непрочитанное» гаснет у получателя и в общем счётчике).
//
// POST { playerId, peerId, text }
//   → { message } — новое сообщение. Пишут ТОЛЬКО взаимные друзья (обе
//   FriendLink-ссылки): чужой человек чат не получит даже подделкой playerId —
//   сервер проверяет обе стороны связки.

const ONLINE_MS = 3 * 60_000
const MAX_LEN = 1000
const TAKE = 100

// Публичные данные собеседника (мини-шапка чата)
const PEER_SELECT = { id: true, name: true, avatar: true, lastSeen: true, activityKey: true, activityLabel: true, activityAt: true } as const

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

    const created = await db.friendMessage.create({
      data: { fromId: playerId, toId: peerId, text },
    })
    return NextResponse.json({
      message: { id: created.id, fromId: playerId, mine: true, text: created.text, createdAt: created.createdAt.toISOString(), read: false },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось отправить сообщение' },
      { status: 400 },
    )
  }
}
