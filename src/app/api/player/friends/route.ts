import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'

// /api/player/friends — друзья, заявки и управление связками.
//
// Дружба СИММЕТРИЧНА и появляется только после принятия заявки:
//   1. Игрок A шлёт заявку (action 'request') — строка FriendRequest A→B.
//   2. Игрок B принимает (action 'accept') — создаются ОБЕ ссылки FriendLink
//      (A→B и B→A), заявка удаляется. Отклонил (action 'decline') — заявка
//      просто удаляется, уведомлений о отказе нет.
//
// ЖОПА И ДРУЗЬЯ ОБЪЕДИНЕНЫ: попавший в список «Жопа» АВТОМАТИЧЕСКИ становится
// другом (инвариант «жопа = друг» добирает недостающие FriendLink при каждом
// чтении списка). В общем списке друзей такой человек помечен бейджем «жопа»
// У ОБОИХ: и владелец видит свою жертву, и жертва видит владельца. Удаление
// из друзей жопу не отпускает — при следующем чтении дружба восстанавливается;
// убрать из «Жопы» может только god (аккаунт Li).
//
// GET ?playerId=X → {
//   friends: [ { …, unread, jopa } ],     — друзья (jopa: 'mine'|'theirs'|null — бейдж «жопа»)
//   friendCount,
//   jopas: [ { …, unread } ],             — все жопы (в обе стороны) — для значка пилюли
//   jopaOnline,                           — сколько жоп сейчас онлайн
//   jopaIncoming: [ { id, from: {...} } ],— «Будешь моей жопой?» — заявки, где я жертва
//   jopaOutgoing: [ { id, to: {...} } ],  — мои исходящие jopa-заявки (жертва ещё не ответила)
//   others: [ { …, unread } ],            — НЕ-друзья с непрочитанными сообщениями
//   incoming: [ { id, from: {...} } ],    — заявки в друзья, которые Я должен рассмотреть
//   outgoing: [ { id, to: {...} } ],      — заявки в друзья, которые я отправил (ещё не решены)
// }
//
// POST { playerId, action, ... }:
//   request    { friendId? | username? } — отправить заявку в друзья (по id или по логину)
//   accept     { requestId }             — принять входящую заявку в друзья
//   decline    { requestId }             — отклонить входящую заявку в друзья
//   cancel     { requestId }             — отозвать СВОЮ исходящую заявку в друзья
//   remove     { friendId }              — удалить друга (обе ссылки)
//   jopaAdd    { friendId? | username? } — послать жертве заявку «Будешь моей жопой?»
//   jopaCancel { requestId }             — отозвать свою исходящую jopa-заявку
//   jopaAnswer { requestId }             — ответ жертвы (ЛЮБОЙ — ✓ или ✗): она всё равно
//                                          оказывается в списке зовущего, и получает
//                                          «Как будто у тебя был выбор...»
//   jopaRemove { friendId }              — убрать из списка «Жопа»: ТОЛЬКО god (аккаунт Li,
//                                          god-заголовки/учётка в теле) — сами жертвы выйти не могут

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

// Поля игрока, нужные карточке в списке друзей/заявок/игроков
const PLAYER_SELECT = {
  id: true,
  name: true,
  avatar: true,
  lastSeen: true,
  activityKey: true,
  activityLabel: true,
  activityAt: true,
  // username — для фолбэк-поиска «без учёта регистра» при отправке заявки по логину
  username: true,
} as const

type PlayerRow = {
  id: string
  name: string
  avatar: string
  lastSeen: Date
  activityKey: string
  activityLabel: string
  activityAt: Date | null
  username: string | null
}

// DTO друга/игрока — одна и та же форма для GET и для ответов на actions
function playerDto(r: PlayerRow, nowMs: number, unread = 0) {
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
    unread,
  }
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  if (!playerId) {
    return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  }

  try {
    // ── Раунд 1: ВСЕ независимые запросы ПАРАЛЛЕЛЬНО ──
    // База (Supabase) отвечает по 0.5-2с на запрос: последовательные раунды
    // складывались в ~5с на каждый полл панели. Всё, что не зависит друг от
    // друга, идёт одним Promise.all.
    const [jopaPairs, links, jopaLinks, ownerJopaRows, incoming, outgoing, jopaIn, jopaOut, unreadRows] =
      await Promise.all([
        // Жопы в ОБЕ стороны: мой список (я владелец) + списки, где я жертва
        db.jopaLink.findMany({
          where: { OR: [{ playerId }, { jopaId: playerId }] },
          select: { playerId: true, jopaId: true },
        }),
        db.friendLink.findMany({ where: { playerId }, orderBy: { createdAt: 'asc' } }),
        // Мой список «Жопа» — для бейджа «моя жопа»
        db.jopaLink.findMany({ where: { playerId }, orderBy: { createdAt: 'asc' } }),
        // Списки, где я ЖЕРТВА: их владельцы тоже помечаются «жопой» — бейдж видят ОБА
        db.jopaLink.findMany({ where: { jopaId: playerId }, select: { playerId: true, createdAt: true } }),
        db.friendRequest.findMany({
          where: { toId: playerId },
          orderBy: { createdAt: 'asc' },
          include: { from: { select: PLAYER_SELECT } },
        }),
        db.friendRequest.findMany({
          where: { fromId: playerId },
          orderBy: { createdAt: 'asc' },
          include: { to: { select: PLAYER_SELECT } },
        }),
        db.jopaRequest.findMany({
          where: { toId: playerId },
          orderBy: { createdAt: 'asc' },
          include: { from: { select: PLAYER_SELECT } },
        }),
        db.jopaRequest.findMany({
          where: { fromId: playerId },
          orderBy: { createdAt: 'asc' },
          include: { to: { select: PLAYER_SELECT } },
        }),
        db.friendMessage.groupBy({
          by: ['fromId'],
          where: { toId: playerId, readAt: null },
          _count: { _all: true },
        }),
      ])

    // ── ЖОПА = ДРУГ: инвариант чиним В ФОНЕ (не блокируя ответ) ──
    // Недостающие дружебные ссылки для жоп-пар добираем без await: полл панели
    // сработает через 6-10с и увидит уже восстановленную дружбу. Так чтение
    // списка не платит двумя лишними запросами за редкую починку.
    if (jopaPairs.length > 0) {
      void (async () => {
        try {
          const desired: { playerId: string; friendId: string }[] = []
          for (const l of jopaPairs) {
            desired.push({ playerId: l.playerId, friendId: l.jopaId })
            desired.push({ playerId: l.jopaId, friendId: l.playerId })
          }
          const unique = new Map(desired.map((d) => [`${d.playerId}|${d.friendId}`, d]))
          const pairIds = [...new Set(desired.flatMap((d) => [d.playerId, d.friendId]))]
          const existing = await db.friendLink.findMany({
            where: { OR: [{ playerId: { in: pairIds } }] },
            select: { playerId: true, friendId: true },
          })
          const existingKeys = new Set(existing.map((l) => `${l.playerId}|${l.friendId}`))
          const missing = [...unique.values()].filter((d) => !existingKeys.has(`${d.playerId}|${d.friendId}`))
          if (missing.length > 0) {
            await db.friendLink.createMany({ data: missing, skipDuplicates: true })
          }
        } catch {
          // починка не удалась — следующий полл повторит
        }
      })()
    }

    const friendIds = links.map((l) => l.friendId)
    const myJopaIds = new Set(jopaLinks.map((l) => l.jopaId))
    const ownerJopaIds = new Set(ownerJopaRows.map((l) => l.playerId))
    const unreadByAny = new Map(unreadRows.map((u) => [u.fromId, u._count._all]))

    // ── Раунд 2: игроки-друзья + свой список «Жопа» (нужны id из раунда 1) ──
    const [rows, jopaPlayerRows] = await Promise.all([
      friendIds.length
        ? db.playerStats.findMany({ where: { id: { in: friendIds } }, select: PLAYER_SELECT })
        : Promise.resolve([] as PlayerRow[]),
      jopaLinks.length || ownerJopaIds.size
        ? db.playerStats.findMany({
            where: { id: { in: [...new Set([...jopaLinks.map((l) => l.jopaId), ...ownerJopaIds])] } },
            select: PLAYER_SELECT,
          })
        : Promise.resolve([] as PlayerRow[]),
    ])

    const byId = new Map(rows.map((r) => [r.id, r]))
    const unreadByFriend = new Map(
      unreadRows.filter((u) => friendIds.includes(u.fromId)).map((u) => [u.fromId, u._count._all]),
    )
    const nowMs = Date.now()
    const byPresence = (a: { online: boolean; lastSeen: string }, b: { online: boolean; lastSeen: string }) =>
      Number(b.online) - Number(a.online) || Date.parse(b.lastSeen) - Date.parse(a.lastSeen)

    // Битые ссылки (профиль друга удалён god-режимом) молча пропускаем.
    // jopa: 'mine' — он в МОЁМ списке «Жопа»; 'theirs' — я в его (оба видят бейдж)
    const friends = links
      .map((l) => byId.get(l.friendId))
      .filter((r): r is PlayerRow => Boolean(r))
      .map((r) => ({
        ...playerDto(r, nowMs, unreadByFriend.get(r.id) ?? 0),
        jopa: (myJopaIds.has(r.id) ? 'mine' : ownerJopaIds.has(r.id) ? 'theirs' : null) as 'mine' | 'theirs' | null,
      }))
      // Сначала те, кто онлайн, затем по свежести последнего визита
      .sort(byPresence)

    // ── «Жопы» (объединённо): все жопы в обе стороны — для значка пилюли и бейджей ──
    // Живые игроки жоп-списков запрошены отдельным раундом: инвариант «жопа = друг»
    // чинится фоном, поэтому жопа может мгновенно не оказаться среди друзей.
    const jopaAllIds = [...new Set([...myJopaIds, ...ownerJopaIds])]
    const jopaPlayerById = new Map(jopaPlayerRows.map((r) => [r.id, r]))
    const jopas = jopaAllIds
      .map((id) => jopaPlayerById.get(id))
      .filter((r): r is PlayerRow => Boolean(r))
      .map((r) => playerDto(r, nowMs, unreadByAny.get(r.id) ?? 0))
      .sort(byPresence)

    // НЕ-друзья с непрочитанными сообщениями (в чате можно писать любому игроку):
    // чтобы «динь-дон» о новом сообщении работал и для не-друзей, отдаём их
    // отдельным списком (имя/аватар/онлайн + число непрочитанных)
    const friendIdSet = new Set(friendIds)
    const otherUnread = unreadRows.filter((u) => !friendIdSet.has(u.fromId))
    const otherRows =
      otherUnread.length > 0
        ? await db.playerStats.findMany({
            where: { id: { in: otherUnread.map((u) => u.fromId) } },
            select: PLAYER_SELECT,
          })
        : ([] as PlayerRow[])
    const unreadByOther = new Map(otherUnread.map((u) => [u.fromId, u._count._all]))
    const otherRowById = new Map(otherRows.map((r) => [r.id, r]))
    const others = otherUnread
      .map((u) => otherRowById.get(u.fromId))
      .filter((r): r is PlayerRow => Boolean(r))
      .map((r) => playerDto(r, nowMs, unreadByOther.get(r.id) ?? 0))
      .sort((a, b) => (b.unread || 0) - (a.unread || 0) || Date.parse(b.lastSeen) - Date.parse(a.lastSeen))

    return NextResponse.json({
      friends,
      friendCount: friends.length,
      jopas,
      jopaOnline: jopas.filter((j) => j.online).length,
      jopaIncoming: jopaIn.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), player: playerDto(r.from, nowMs) })),
      jopaOutgoing: jopaOut.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), player: playerDto(r.to, nowMs) })),
      others,
      incoming: incoming.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), player: playerDto(r.from, nowMs) })),
      outgoing: outgoing.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), player: playerDto(r.to, nowMs) })),
    })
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
    const nowMs = Date.now()

    // ── Отправить заявку в друзья ─────────────────────────────────────────────
    if (action === 'request') {
      // Цель: по id (клик «+» в списке игроков — надёжнее всего) или по логину (ручной ввод)
      let target: PlayerRow | null = null
      const friendId = String(body.friendId ?? '').trim()

      if (friendId) {
        target = await db.playerStats.findUnique({ where: { id: friendId }, select: PLAYER_SELECT })
        if (!target) return NextResponse.json({ error: 'Игрок не найден' }, { status: 404 })
      } else {
        const username = normalizeUsername(String(body.username ?? ''))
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
        target = await db.playerStats.findUnique({ where: { username }, select: PLAYER_SELECT })
        // 2) Фолбэк: ищем без учёта регистра (профилей в базе немного)
        if (!target) {
          const candidates = await db.playerStats.findMany({
            where: { username: { not: null } },
            select: PLAYER_SELECT,
            take: 1000,
          })
          target = candidates.find((c) => normalizeUsername(c.username ?? '') === username) ?? null
        }
        if (!target) {
          return NextResponse.json(
            { error: `Игрок с логином «${String(body.username ?? '').trim()}» не найден` },
            { status: 404 },
          )
        }
      }

      if (target.id === playerId) {
        return NextResponse.json({ error: 'Себя в друзья не добавить' }, { status: 400 })
      }

      // Уже друзья (в любую сторону)? Заявка не нужна
      const alreadyLinked = await db.friendLink.findFirst({
        where: { OR: [{ playerId, friendId: target.id }, { playerId: target.id, friendId: playerId }] },
        select: { id: true },
      })
      if (alreadyLinked) {
        return NextResponse.json({ error: `${target.name} уже у вас в друзьях` }, { status: 400 })
      }

      // Заявка уже есть в любую сторону?
      const pending = await db.friendRequest.findFirst({
        where: {
          OR: [
            { fromId: playerId, toId: target.id },
            { fromId: target.id, toId: playerId },
          ],
        },
        select: { id: true, fromId: true, toId: true },
      })
      if (pending) {
        if (pending.fromId === target.id) {
          // Встречная заявка уже висит — принимаем её сразу: оба хотели дружить
          return acceptRequest(playerId, pending.id, target, nowMs)
        }
        return NextResponse.json({ error: `Заявка для «${target.name}» уже отправлена` }, { status: 400 })
      }

      const created = await db.friendRequest.create({
        data: { fromId: playerId, toId: target.id, message: String(body.message ?? '').slice(0, 200) },
        include: { to: { select: PLAYER_SELECT } },
      })
      return NextResponse.json({
        ok: true,
        request: { id: created.id, createdAt: created.createdAt.toISOString(), player: playerDto(created.to, nowMs) },
        message: `Заявка отправлена: «${target.name}» должен её принять`,
      })
    }

    // ── Список «Жопа»: заявка «Будешь моей жопой?» и управление списком ─────
    if (action === 'jopaAdd') {
      const target = await resolveTarget(body, playerId)
      if ('error' in target) return target.error
      const t = target.player
      if (t.id === playerId) {
        return NextResponse.json({ error: 'Себя в список «Жопа» не добавить' }, { status: 400 })
      }
      // Уже в списке зовущего — заявка не нужна, судьба решена
      const alreadyIn = await db.jopaLink.findFirst({
        where: { playerId, jopaId: t.id },
        select: { id: true },
      })
      if (alreadyIn) {
        return NextResponse.json({ error: `«${t.name}» уже в списке «Жопа» — судьба решена` }, { status: 400 })
      }
      // Заявка уже висит?
      const pending = await db.jopaRequest.findUnique({
        where: { fromId_toId: { fromId: playerId, toId: t.id } },
        select: { id: true },
      })
      if (pending) {
        return NextResponse.json({ error: `«${t.name}» уже получил вопрос «Будешь моей жопой?» — ждём ответа` }, { status: 400 })
      }
      await db.jopaRequest.create({ data: { fromId: playerId, toId: t.id } })
      return NextResponse.json({
        ok: true,
        message: `«${t.name}» получил вопрос «Будешь моей жопой?» — какой бы ответ ни был, он в списке`,
      })
    }

    if (action === 'jopaCancel') {
      const requestId = String(body.requestId ?? '').trim()
      if (!requestId) return NextResponse.json({ error: 'requestId обязателен' }, { status: 400 })
      const request = await db.jopaRequest.findUnique({ where: { id: requestId }, select: { id: true, fromId: true } })
      if (!request || request.fromId !== playerId) {
        return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })
      }
      await db.jopaRequest.delete({ where: { id: requestId } })
      return NextResponse.json({ ok: true })
    }

    if (action === 'jopaAnswer') {
      const requestId = String(body.requestId ?? '').trim()
      if (!requestId) return NextResponse.json({ error: 'requestId обязателен' }, { status: 400 })
      const request = await db.jopaRequest.findUnique({ where: { id: requestId }, select: { id: true, fromId: true, toId: true } })
      if (!request || request.toId !== playerId) {
        return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })
      }
      // ВЫБОРА НЕТ: и галочка, и крестик ведут к одному результату — жертва
      // оказывается в списке зовущего. Убирается оттуда только god-режимом.
      await db.jopaLink
        .create({ data: { playerId: request.fromId, jopaId: request.toId } })
        .catch(() => undefined) // P2002 — уже в списке (дубль не страшен)
      // ЖОПА = ДРУГ: попав в список «Жопа», жертва автоматически становится
      // другом — дружбу добавляем в ОБЕ стороны сразу.
      await db.friendLink
        .createMany({
          data: [
            { playerId: request.fromId, friendId: request.toId },
            { playerId: request.toId, friendId: request.fromId },
          ],
          skipDuplicates: true,
        })
        .catch(() => undefined)
      await db.jopaRequest.deleteMany({ where: { id: requestId } })
      return NextResponse.json({ ok: true, message: 'Как будто у тебя был выбор...' })
    }

    if (action === 'jopaRemove') {
      const jopaId = String(body.friendId ?? '').trim()
      if (!jopaId) return NextResponse.json({ error: 'friendId обязателен' }, { status: 400 })
      // Выйти из «Жопы» нельзя ни жертве, ни владельцу списка: удалить может
      // ТОЛЬКО аккаунт Li через god-режим (god-заголовки или учётка в теле).
      const god = await isAuthorizedGod(req, body.bodyUsername, body.bodyPassword)
      if (!god) {
        return NextResponse.json(
          { error: 'Убрать из списка «Жопа» может только Li в god-режиме — список пожизненный' },
          { status: 403 },
        )
      }
      await db.jopaLink.deleteMany({ where: { playerId, jopaId } })
      return NextResponse.json({ ok: true })
    }

    // ── Принять входящую заявку ───────────────────────────────────────────────
    if (action === 'accept') {
      const requestId = String(body.requestId ?? '').trim()
      if (!requestId) return NextResponse.json({ error: 'requestId обязателен' }, { status: 400 })
      const request = await db.friendRequest.findUnique({
        where: { id: requestId },
        include: { from: { select: PLAYER_SELECT } },
      })
      if (!request || request.toId !== playerId) {
        return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })
      }
      return acceptRequest(playerId, requestId, request.from, nowMs)
    }

    // ── Отклонить входящую заявку ─────────────────────────────────────────────
    if (action === 'decline') {
      const requestId = String(body.requestId ?? '').trim()
      if (!requestId) return NextResponse.json({ error: 'requestId обязателен' }, { status: 400 })
      const request = await db.friendRequest.findUnique({ where: { id: requestId }, select: { id: true, toId: true } })
      if (!request || request.toId !== playerId) {
        return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })
      }
      await db.friendRequest.delete({ where: { id: requestId } })
      return NextResponse.json({ ok: true })
    }

    // ── Отозвать свою исходящую заявку ────────────────────────────────────────
    if (action === 'cancel') {
      const requestId = String(body.requestId ?? '').trim()
      if (!requestId) return NextResponse.json({ error: 'requestId обязателен' }, { status: 400 })
      const request = await db.friendRequest.findUnique({ where: { id: requestId }, select: { id: true, fromId: true } })
      if (!request || request.fromId !== playerId) {
        return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 })
      }
      await db.friendRequest.delete({ where: { id: requestId } })
      return NextResponse.json({ ok: true })
    }

    // ── Удаление друга (обе ссылки) ─────────────────────────────────────────
    if (action === 'remove') {
      const friendId = String(body.friendId ?? '').trim()
      if (!friendId) {
        return NextResponse.json({ error: 'friendId обязателен' }, { status: 400 })
      }
      // deleteMany (а не delete): несуществующая связка не должна ронять запрос —
      // итог одинаков, друга в списке нет.
      // ВАЖНО: если это была жопа — из списка «Жопа» выйти нельзя, и при
      // следующем чтении списка инвариант «жопа = друг» восстановит дружбу.
      await db.friendLink.deleteMany({ where: { OR: [{ playerId, friendId }, { playerId: friendId, friendId: playerId }] } })
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json(
      { error: 'Неизвестное действие (action: request | accept | decline | cancel | remove | jopaAdd | jopaCancel | jopaAnswer | jopaRemove)' },
      { status: 400 },
    )
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось обновить список друзей' },
      { status: 400 },
    )
  }
}

// Принять заявку: обе ссылки + удалить заявку + вернуть друга в DTO
async function acceptRequest(playerId: string, requestId: string, friend: PlayerRow, nowMs: number) {
  // createMany без skipDuplicates недоступен на SQLite, поэтому по одной ссылке с
  // игнорированием дублей: между проверкой и записью заявка могла принять себя
  // параллельно на другом устройстве — дубликат просто не создастся
  await db.friendLink
    .create({ data: { playerId, friendId: friend.id } })
    .catch(() => undefined) // P2002 — уже друзья
  await db.friendLink
    .create({ data: { playerId: friend.id, friendId: playerId } })
    .catch(() => undefined)
  await db.friendRequest.deleteMany({ where: { id: requestId } })
  return NextResponse.json({ ok: true, friend: playerDto(friend, nowMs), message: `${friend.name} теперь в друзьях` })
}

// Найти цель по id (клик в списке — надёжнее) или по логину (ручной ввод).
// Общая для «заявка в друзья» и «добавить в Жопу». Возвращает либо игрока,
// либо готовый NextResponse с ошибкой.
async function resolveTarget(
  body: Record<string, unknown>,
  playerId: string,
): Promise<{ player: PlayerRow } | { error: NextResponse }> {
  const friendId = String(body.friendId ?? '').trim()
  if (friendId) {
    const target = await db.playerStats.findUnique({ where: { id: friendId }, select: PLAYER_SELECT })
    if (!target) {
      return { error: NextResponse.json({ error: 'Игрок не найден' }, { status: 404 }) }
    }
    return { player: target }
  }

  const username = normalizeUsername(String(body.username ?? ''))
  if (!username) {
    return { error: NextResponse.json({ error: 'Укажите логин друга' }, { status: 400 }) }
  }
  const me = await db.playerStats.findUnique({
    where: { id: playerId },
    select: { id: true, username: true },
  })
  if (!me) {
    return { error: NextResponse.json({ error: 'Профиль не найден' }, { status: 404 }) }
  }
  if (me.username && normalizeUsername(me.username) === username) {
    return { error: NextResponse.json({ error: 'Это ваш собственный логин' }, { status: 400 }) }
  }
  // 1) Точное совпадение после нормализации (логины в БД хранятся нормализованными)
  const exact = await db.playerStats.findUnique({ where: { username }, select: PLAYER_SELECT })
  if (exact) return { player: exact }
  // 2) Фолбэк: ищем без учёта регистра (профилей в базе немного)
  const candidates = await db.playerStats.findMany({
    where: { username: { not: null } },
    select: PLAYER_SELECT,
    take: 1000,
  })
  const fallback = candidates.find((c) => normalizeUsername(c.username ?? '') === username) ?? null
  if (!fallback) {
    return {
      error: NextResponse.json(
        { error: `Игрок с логином «${String(body.username ?? '').trim()}» не найден` },
        { status: 404 },
      ),
    }
  }
  return { player: fallback }
}
