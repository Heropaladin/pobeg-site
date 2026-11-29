import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureDbEpoch } from '@/lib/server/db-epoch'
import { ensurePlayer } from '@/lib/server/players'

// POST /api/player/social/restore — восстановление друзей и переписки после сброса
// серверной базы (деплой с перезаливкой БД). Клиент хранит в localStorage снапшот
// списка друзей и последних сообщений каждой переписки; при смене «эпохи» базы
// присылает его сюда. Правило вставки — «только недостающее»: живые строки
// не трогаем, поэтому повторные вызовы безопасны (идемпотентно).
//
// Тело: {
//   playerId: string,
//   friends?:  { friendId: string, createdAt?: string }[],
//   messages?: { id?: string, fromId: string, toId: string, text: string,
//                createdAt?: string, editedAt?: string|null, readAt?: string|null }[],
// }
//
// Ограничения (защита от мусора/подделки):
// - дружба симметрична: создаём ОБЕ ссылки, но только если оба профиля существуют
//   (удалённых god-режимом не воскрешаем);
// - сообщения вставляем только для переписок, где одна из сторон — сам playerId,
//   и оба профиля существуют; текст обрезается до 1000 символов, как в чате;
// - максимум 200 друзей и 500 сообщений за раз — огромный payload не объедим.

const MAX_LEN = 1000
const MAX_FRIENDS = 200
const MAX_MESSAGES = 500

function parseIso(v: unknown): Date | null {
  const s = String(v ?? '').trim()
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

function cleanId(v: unknown): string {
  return String(v ?? '').trim().slice(0, 64)
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const playerId = cleanId(body.playerId)
    if (!playerId) {
      return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    }

    // ensurePlayer: после сброса базы строки может не быть — создаём
    // (имя/аватар клиент и так пушит при первом синке)
    await ensurePlayer({ id: playerId }).catch(() => undefined)

    let friendsRestored = 0
    let messagesRestored = 0

    // ── Друзья: обе ссылки, только недостающие, оба профиля живы ──
    const rawFriends = Array.isArray(body.friends) ? (body.friends as Record<string, unknown>[]).slice(0, MAX_FRIENDS) : []
    for (const f of rawFriends) {
      const friendId = cleanId(f?.friendId)
      if (!friendId || friendId === playerId) continue
      const friendExists = await db.playerStats.findUnique({ where: { id: friendId }, select: { id: true } })
      if (!friendExists) continue // удалён/ещё не восстановлен — его устройство вернёт его само
      const createdAt = parseIso(f?.createdAt) ?? new Date()
      const mine = await db.friendLink.findUnique({
        where: { playerId_friendId: { playerId, friendId } },
        select: { id: true },
      })
      if (!mine) {
        await db.friendLink.create({ data: { playerId, friendId, createdAt } }).catch(() => undefined)
        friendsRestored++
      }
      const theirs = await db.friendLink.findUnique({
        where: { playerId_friendId: { playerId: friendId, friendId: playerId } },
        select: { id: true },
      })
      if (!theirs) {
        await db.friendLink.create({ data: { playerId: friendId, friendId: playerId, createdAt } }).catch(() => undefined)
      }
    }

    // ── Переписка: вставляем недостающие сообщения (старые вперёд, чтобы цитаты
    //    чаще находили свою цель) ──
    const rawMessages = Array.isArray(body.messages) ? (body.messages as Record<string, unknown>[]).slice(0, MAX_MESSAGES) : []
    const pendingReplies: { id: string; replyToId: string }[] = []

    const sorted = [...rawMessages].sort((a, b) => {
      const ta = parseIso(a?.createdAt)?.getTime() ?? 0
      const tb = parseIso(b?.createdAt)?.getTime() ?? 0
      return ta - tb
    })

    for (const m of sorted) {
      const fromId = cleanId(m?.fromId)
      const toId = cleanId(m?.toId)
      const text = String(m?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN)
      if (!fromId || !toId || !text || fromId === toId) continue
      // Переписка должна касаться самого игрока (восстанавливаем только СВОИ чаты)
      if (fromId !== playerId && toId !== playerId) continue
      // Оба профиля должны существовать (FK на PlayerStats)
      const both = await db.playerStats.findMany({
        where: { id: { in: [fromId, toId] } },
        select: { id: true },
      })
      if (both.length < 2) continue

      const createdAt = parseIso(m?.createdAt) ?? new Date()
      // Свои непрочитанные сохраняем как есть; чужие считаем прочитанными —
      // иначе после восстановления вылезут ложные бейджи непрочитанного
      const readAt = parseIso(m?.readAt) ?? (toId === playerId ? createdAt : null)
      const editedAt = parseIso(m?.editedAt)
      const replyToId = cleanId(m?.replyToId)

      const id = cleanId(m?.id)
      let inserted = false
      if (id) {
        try {
          await db.friendMessage.create({
            data: { id, fromId, toId, text, createdAt, readAt, editedAt },
          })
          inserted = true
        } catch {
          // id занят (сообщение уже живо) — пропускаем
          inserted = false
        }
      } else {
        const dupe = await db.friendMessage.findFirst({
          where: { fromId, toId, createdAt },
          select: { id: true },
        })
        if (!dupe) {
          const created = await db.friendMessage
            .create({ data: { fromId, toId, text, createdAt, readAt, editedAt } })
            .catch(() => null)
          if (created) inserted = true
        }
      }
      if (!inserted) continue
      messagesRestored++
      if (id && replyToId) pendingReplies.push({ id, replyToId })
    }

    // Цитаты (reply): присоединяем только если цель реально жива в базе
    for (const r of pendingReplies) {
      const target = await db.friendMessage.findUnique({ where: { id: r.replyToId }, select: { id: true } })
      if (!target) continue
      await db.friendMessage.update({ where: { id: r.id }, data: { replyToId: r.replyToId } }).catch(() => undefined)
    }

    // Возвращаем актуальную эпоху: клиент запомнит её в бэкапе —
    // следующий запуск с той же эпохой восстановление не повторит
    const epoch = await ensureDbEpoch()

    return NextResponse.json({
      ok: true,
      friends: friendsRestored,
      messages: messagesRestored,
      dbEpoch: epoch,
    })
  } catch (e) {
    console.error('[social/restore] failed:', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось восстановить друзей и переписку' },
      { status: 400 },
    )
  }
}
