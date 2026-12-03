import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── /api/players — все игроки сервера для панели «знакомы?» ────────────────
//
// GET ?playerId=X → { players: PlayerListItem[] }
//   Кроме самого игрока. Каждая строка: аватар, имя, онлайн (lastSeen свежее
//   3 минут), «был(а) N назад» (клиент считает из ISO lastSeen), свежая
//   активность («играет в Побег», «учит юнит…»), флаг isFriend и флаг isJopa
//   (жопа в ЛЮБУЮ сторону: он в моём списке «Жопа» ИЛИ я в его — бейдж видят оба)
//   — панель делит список на секции сама. Клик по любой строке
//   открывает профиль со статистикой — тот же, что из таблицы лидеров.
//
// Присутствие обновляется «оптимально быстро»: статус онлайна считается на
// сервере из lastSeen, а lastSeen трогает каждый вход игрока (авто-синк при
// старте и по visibilitychange) и heartbeat активности. Панель перечитывает
// список каждые 10-15 секунд — «зашёл человек» и «загорелась лампочка»
// расходятся меньше чем на один полл.
//
// Отдаём последние 200 профилей по свежести визита: для компаний до пары сотен
// игроков этого достаточно, а тяжелые выборки и пагинация не нужны.

// Окна свежести — те же, что в /api/player/friends, чтобы оба списка не расходились
const ONLINE_MS = 3 * 60_000 // «онлайн» — был виден последние 3 минуты
const ACTIVITY_FRESH_MS = 15 * 60_000 // активность показываем, если подтверждена за 15 минут

const PLAYERS_SELECT = {
  id: true,
  name: true,
  avatar: true,
  lastSeen: true,
  activityKey: true,
  activityLabel: true,
  activityAt: true,
  isTest: true,
} as const

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  if (!playerId) {
    return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  }

  try {
    const [rows, links, jopasMine, jopasTheirs, sent, got] = await Promise.all([
      db.playerStats.findMany({
        where: { id: { not: playerId } },
        select: PLAYERS_SELECT,
        orderBy: { lastSeen: 'desc' },
        take: 200,
      }),
      db.friendLink.findMany({ where: { playerId }, select: { friendId: true } }),
      // Жопа в обе стороны: мои жертвы + владельцы, в чьих списках я жертва
      db.jopaLink.findMany({ where: { playerId }, select: { jopaId: true } }),
      db.jopaLink.findMany({ where: { jopaId: playerId }, select: { playerId: true } }),
      // Заявки, которые я отправил: у строк этих игроков показываем «заявка отправлена»
      db.friendRequest.findMany({ where: { fromId: playerId }, select: { toId: true } }),
      // Заявки, которые мне прислали: у строк этих игроков — кнопка «Принять»
      db.friendRequest.findMany({ where: { toId: playerId }, select: { fromId: true } }),
    ])

    const friendIds = new Set(links.map((l) => l.friendId))
    const jopaIds = new Set([...jopasMine.map((l) => l.jopaId), ...jopasTheirs.map((l) => l.playerId)])
    const sentIds = new Set(sent.map((r) => r.toId))
    const gotIds = new Set(got.map((r) => r.fromId))
    const nowMs = Date.now()

    const players = rows
      .map((r) => {
        const lastSeenMs = r.lastSeen.getTime()
        const activityMs = r.activityAt ? r.activityAt.getTime() : NaN
        const requestState = friendIds.has(r.id)
          ? ('none' as const)
          : gotIds.has(r.id)
            ? ('received' as const)
            : sentIds.has(r.id)
              ? ('sent' as const)
              : ('none' as const)
        return {
          id: r.id,
          name: r.name,
          avatar: r.avatar,
          online: nowMs - lastSeenMs < ONLINE_MS,
          lastSeen: r.lastSeen.toISOString(),
          activityKey: r.activityKey,
          activityLabel: r.activityLabel,
          activityFresh:
            Boolean(r.activityKey) && Number.isFinite(activityMs) && nowMs - activityMs < ACTIVITY_FRESH_MS,
          isFriend: friendIds.has(r.id),
          isJopa: jopaIds.has(r.id),
          isTest: r.isTest,
          requestState,
        }
      })
      // Сначала кто онлайн, затем по свежести визита; друзья и так видны сверху панели
      .sort(
        (a, b) => Number(b.online) - Number(a.online) || Date.parse(b.lastSeen) - Date.parse(a.lastSeen),
      )

    return NextResponse.json({ players })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить список игроков' },
      { status: 400 },
    )
  }
}
