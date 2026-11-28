import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// /api/player/friends — список друзей и управление связками (Task 2-b).
//
// GET ?playerId=X → { friends, friendCount }
//   Каждый друг: { id, name, avatar, online, lastSeen(ISO), activityKey, activityLabel, activityFresh }
//   online        — lastSeen свежее 3 минут (считает сервер)
//   lastSeen      — ISO-штамп: «был(а) N назад» клиент считает сам, чтобы не гонять текст
//   activityFresh — активность подтверждалась менее 15 минут назад (иначе устарела)
//   Сортировка: сначала кто онлайн, затем по свежести визита.
//
// POST { playerId, action: 'add'|'remove', username?|friendId? }
//   add    — добавить друга ПО ЛОГИНУ (username). Нормализация та же, что в
//            normalizeUsernameClient на клиенте: trim, схлопнуть пробелы, lowercase.
//            Себя добавить нельзя, дубликаты запрещены (unique playerId+friendId).
//   remove — удалить друга по friendId (только СВОИ ссылки).
//   ВАЖНО (выбран один способ удаления): DELETE-вариант не реализован — удаление
//   выполняется ТОЛЬКО через POST action:'remove', чтобы вся логика связок жила
//   в одном обработчике.

// Нормализация логина — как normalizeUsernameClient на клиенте. Дублируем локально:
// god-mode.ts — клиентский zustand-модуль, тянуть его в серверный роут нельзя.
function normalizeUsername(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

// Окна свежести (мс)
const ONLINE_MS = 3 * 60_000 // «онлайн» — был виден последние 3 минуты
const ACTIVITY_FRESH_MS = 15 * 60_000 // активность показываем, если подтверждена за 15 минут

// Поля друга, нужные карточке в списке друзей
const FRIEND_SELECT = {
  id: true,
  name: true,
  avatar: true,
  lastSeen: true,
  activityKey: true,
  activityLabel: true,
  activityAt: true,
  // username — для фолбэк-поиска «без учёта регистра» при добавлении по логину
  username: true,
} as const

type FriendRow = {
  id: string
  name: string
  avatar: string
  lastSeen: Date
  activityKey: string
  activityLabel: string
  activityAt: Date | null
  username: string | null // нужен только для фолбэк-поиска без учёта регистра
}

// DTO друга для клиента — одна и та же форма для GET и для ответа на add
function friendDto(r: FriendRow, nowMs: number) {
  const lastSeenMs = r.lastSeen.getTime()
  const activityMs = r.activityAt ? r.activityAt.getTime() : NaN
  return {
    id: r.id,
    name: r.name,
    avatar: r.avatar,
    online: nowMs - lastSeenMs < ONLINE_MS,
    lastSeen: r.lastSeen.toISOString(),
    activityKey: r.activityKey,
    activityLabel: r.activityLabel,
    // Свежесть активности требует и штамп, и непустой ключ — иначе показывали бы
    // «пустую» активность, записанную сервером при сбросе (key='')
    activityFresh:
      Boolean(r.activityKey) && Number.isFinite(activityMs) && nowMs - activityMs < ACTIVITY_FRESH_MS,
  }
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  if (!playerId) {
    return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  }

  try {
    const links = await db.friendLink.findMany({
      where: { playerId },
      orderBy: { createdAt: 'asc' },
    })

    const rows = links.length
      ? await db.playerStats.findMany({
          where: { id: { in: links.map((l) => l.friendId) } },
          select: FRIEND_SELECT,
        })
      : []

    const byId = new Map(rows.map((r) => [r.id, r]))
    const nowMs = Date.now()

    // Битые ссылки (профиль друга удалён god-режимом) молча пропускаем
    const friends = links
      .map((l) => byId.get(l.friendId))
      .filter((r): r is FriendRow => Boolean(r))
      .map((r) => friendDto(r, nowMs))
      // Сначала те, кто онлайн, затем по свежести последнего визита
      .sort(
        (a, b) =>
          Number(b.online) - Number(a.online) ||
          Date.parse(b.lastSeen) - Date.parse(a.lastSeen),
      )

    return NextResponse.json({ friends, friendCount: friends.length })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить друзей' },
      { status: 400 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) {
      return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    }

    const action = String(body.action ?? '')

    // ── Удаление друга ────────────────────────────────────────────────────────
    if (action === 'remove') {
      const friendId = String(body.friendId ?? '').trim()
      if (!friendId) {
        return NextResponse.json({ error: 'friendId обязателен' }, { status: 400 })
      }
      // deleteMany (а не delete): несуществующая связка не должна ронять запрос —
      // итог одинаков, друга в списке нет
      await db.friendLink.deleteMany({ where: { playerId, friendId } })
      return NextResponse.json({ ok: true })
    }

    // ── Добавление друга по логину ────────────────────────────────────────────
    if (action === 'add') {
      const rawUsername = String(body.username ?? '')
      const username = normalizeUsername(rawUsername)
      if (!username) {
        return NextResponse.json({ error: 'Укажите логин друга' }, { status: 400 })
      }

      const me = await db.playerStats.findUnique({
        where: { id: playerId },
        select: { id: true, username: true },
      })
      if (!me) {
        return NextResponse.json({ error: 'Профиль не найден' }, { status: 404 })
      }
      if (me.username && normalizeUsername(me.username) === username) {
        return NextResponse.json({ error: 'Это ваш собственный логин' }, { status: 400 })
      }

      // 1) Точное совпадение после нормализации (логины в БД хранятся нормализованными)
      let friend: FriendRow | null = await db.playerStats.findUnique({
        where: { username },
        select: FRIEND_SELECT,
      })

      // 2) Фолбэк: ищем без учёта регистра. Prisma+SQLite не умеет mode:'insensitive',
      //    поэтому сравниваем нормализованные логины в памяти (профилей в базе немного)
      if (!friend) {
        const candidates = await db.playerStats.findMany({
          where: { username: { not: null } },
          select: FRIEND_SELECT,
          take: 1000,
        })
        friend = candidates.find((c) => normalizeUsername(c.username ?? '') === username) ?? null
      }

      if (!friend) {
        return NextResponse.json(
          { error: `Игрок с логином «${rawUsername.trim()}» не найден` },
          { status: 404 },
        )
      }
      if (friend.id === playerId) {
        return NextResponse.json({ error: 'Себя в друзья не добавить' }, { status: 400 })
      }

      // Дубликат связки: unique(playerId, friendId) — проверяем заранее, чтобы
      // вернуть понятный текст ошибки вместо сырого P2002
      const dup = await db.friendLink.findUnique({
        where: { playerId_friendId: { playerId, friendId: friend.id } },
        select: { id: true },
      })
      if (dup) {
        return NextResponse.json({ error: `${friend.name} уже есть в друзьях` }, { status: 400 })
      }

      await db.friendLink.create({ data: { playerId, friendId: friend.id } })

      // Возвращаем друга в той же форме, что и GET — карточка появится мгновенно
      return NextResponse.json({ ok: true, friend: friendDto(friend, Date.now()) })
    }

    return NextResponse.json({ error: 'Неизвестное действие (action: add | remove)' }, { status: 400 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось обновить список друзей' },
      { status: 400 },
    )
  }
}
