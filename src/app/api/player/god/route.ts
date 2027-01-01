import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { avatarGenFromReq, dayKey, effectiveBips, ensurePlayer, toPublicPlayerDto } from '@/lib/server/players'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── God-режим (инструмент тестирования) ─────────────────────────────────────
// ДОСТУП ТОЛЬКО У АККАУНТА Li: каждый запрос обязан нести учётные данные
// аккаунта Li (заголовки x-god-user / x-god-pass из тихого входа клиента);
// сервер сверяет пароль с хешем в БД. Остальным — 403.
// Позволяет:
// 1) прописать игроку любые XP / бипки — себе или другому профилю;
// 2) пометить профиль тестовым (isTest) — такие профили удобно чистить;
// 3) удалить тестовые профили (кнопка в настройках) или один конкретный профиль;
// 4) вернуть купленный предмет в магазин (removeItem) — из инвентаря он исчезает,
//    и его можно купить «по-честному» за накопленный XP;
// 5) сменить аватар любому профилю (avatar) — правка пишется на сервер с
//    инкрементом avatarGen, поэтому устройство этого игрока её не перетрёт.
// Проверка учётных данных — общий модуль src/lib/server/god.ts (там же гейтится
// правка контента курсов).

function godForbidden() {
  return NextResponse.json({ error: 'God-режим доступен только аккаунту Li' }, { status: 403 })
}

function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.floor(Number(v) || 0)
  return Math.max(min, Math.min(max, n))
}

// Удалить профиль и следы в дуэльных таблицах (счётчики пар не имеют FK — чистим вручную).
// Перед удалением пишем «надгробия» (DeletedAccount): серверное восстановление из
// бэкапов/зеркал (db-persistence.ts) сверяется с ними и не воскрешает удалённые аккаунты.
async function deletePlayersWithRivalry(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0
  await db.duelRivalDay.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } })
  await db.duelRivalry.deleteMany({ where: { OR: [{ aId: { in: ids } }, { bId: { in: ids } }] } })
  try {
    const doomed = await db.playerStats.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true, name: true },
    })
    for (const p of doomed) {
      await db.deletedAccount.upsert({
        where: { id: p.id },
        create: { id: p.id, username: p.username ?? '', name: p.name },
        update: { username: p.username ?? '', name: p.name, deletedAt: new Date() },
      })
    }
  } catch {
    // без надгробий восстановление могло бы воскресить удалённого — но удаление важнее
  }
  await db.friendLink.deleteMany({ where: { OR: [{ playerId: { in: ids } }, { friendId: { in: ids } }] } })
  const res = await db.playerStats.deleteMany({ where: { id: { in: ids } } })
  return res.count
}

// GET /api/player/god — список тестовых профилей (для кнопки уборки в настройках)
export async function GET(req: NextRequest) {
  if (!(await isAuthorizedGod(req))) return godForbidden()
  try {
    const testPlayers = await db.playerStats.findMany({
      where: { isTest: true },
      orderBy: { lastSeen: 'desc' },
      select: { id: true, name: true, username: true, avatar: true, xp: true, bips: true, studyStreak: true, lastSeen: true },
    })
    return NextResponse.json({
      testCount: testPlayers.length,
      testPlayers: testPlayers.map((t) => ({
        id: t.id,
        name: t.name,
        username: t.username,
        avatar: t.avatar,
        xp: t.xp,
        bips: t.bips,
        studyStreak: t.studyStreak,
        lastSeen: t.lastSeen.toISOString(),
      })),
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить список тестовых профилей' },
      { status: 400 },
    )
  }
}

// POST /api/player/god — правка профиля: XP-кошелёк, весь XP, бипки, стрик, метка «тестовый»,
// плюс одноразовое системное сообщение игроку (sysMessage — текст для следующего входа)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    if (!(await isAuthorizedGod(req, body.godUser, body.godPass))) return godForbidden()
    const playerId = String(body.playerId ?? '')
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })

    const { stats: row } = await ensurePlayer({ id: playerId, avatarGen: avatarGenFromReq(req) })

    const data: {
      xp?: number
      totalXp?: number
      bips?: number
      lastBips?: number
      studyStreak?: number
      bestStudyStreak?: number
      lastStudyDay?: string
      isTest?: boolean
      owned?: string[]
      avatar?: string
      avatarGen?: number
    } = {}

    // Одноразовое системное сообщение игроку (если передано — пишется в DbMeta
    // после обновления профиля; само по себе тоже достаточная операция)
    const sysMessageText = typeof body.sysMessage === 'string' && body.sysMessage.trim()
      ? body.sysMessage.trim().slice(0, 500)
      : null

    if (body.xp !== undefined) data.xp = clampInt(body.xp, 0, 10_000_000)
    if (body.totalXp !== undefined) data.totalXp = clampInt(body.totalXp, 0, 10_000_000)
    if (body.bestStudyStreak !== undefined) data.bestStudyStreak = clampInt(body.bestStudyStreak, 0, 100_000)
    // Бипки — единый счётчик серии учёбы: стрик всегда равен бипкам, поэтому
    // два числа больше не могут разъехаться (раньше «бипки 0, а булочка 4/30»).
    // Значение > 0 считается живой серией: lastStudyDay ставим на «сегодня»
    // ученика, иначе эффективный расчёт показал бы ноль. Ноль — серия сброшена.
    // Сброс бипок ВНИЗ — это «потеря»: прежнее значение сохраняем в lastBips,
    // чтобы графа «last» показывала, сколько было до потери (можно и руками). 
    if (body.bips !== undefined || body.studyStreak !== undefined) {
      const value = body.bips !== undefined ? clampInt(body.bips, 0, 100_000) : clampInt(body.studyStreak, 0, 100_000)
      const hadNow = effectiveBips(row)
      data.bips = value
      data.studyStreak = value
      // Рекорд бипок не может быть меньше текущего количества бипок — подтягиваем
      data.bestStudyStreak = Math.max(data.bestStudyStreak ?? row.bestStudyStreak, value)
      const tz = Number.isFinite(Number(row.tzOffsetMinutes))
        ? Math.max(-840, Math.min(840, Math.floor(Number(row.tzOffsetMinutes) || 0)))
        : 0
      data.lastStudyDay = value > 0 ? dayKey(new Date(Date.now() - tz * 60_000)) : ''
      if (value < hadNow) data.lastBips = hadNow
    }
    // «Бипки до последней потери»: правится напрямую, если пришло отдельным полем
    if (body.lastBips !== undefined) data.lastBips = clampInt(body.lastBips, 0, 100_000)
    if (typeof body.isTest === 'boolean') data.isTest = body.isTest

    // God смена аватара: пишем прямо в строку игрока и инкрементируем ген — тогда
    // устройство этого игрока не перетрёт правку своим сохранённым аватаром при
    // следующем синке (пуш с устаревшим геном сервер отвергнет, и клиент примет
    // серверное значение через applyServerStats).
    if (typeof body.avatar === 'string' && body.avatar.trim()) {
      const rowGen = Number(row.avatarGen) || 0
      data.avatar = body.avatar.trim().slice(0, 64)
      data.avatarGen = rowGen + 1
    }

    // Возврат предмета в магазин: убираем id из инвентаря. XP при этом НЕ возвращаются —
    // предмет снова можно купить «по-честному» за накопленный кошелёк.
    if (typeof body.removeItem === 'string' && body.removeItem) {
      const owned = Array.isArray(row.owned) ? (row.owned as string[]) : []
      data.owned = owned.filter((x) => x !== body.removeItem)
    }

    if (Object.keys(data).length === 0 && !sysMessageText) {
      return NextResponse.json({ error: 'Нет полей для правки' }, { status: 400 })
    }

    const updated = await db.playerStats.update({ where: { id: row.id }, data })

    // Сообщение кладём в DbMeta «sysmsg:<playerId>»: клиент при следующем запуске
    // покажет его диалогом и подтверждением снимет (ключ удаляется — не повторится)
    if (sysMessageText) {
      await db.dbMeta.upsert({
        where: { id: `sysmsg:${row.id}` },
        create: { id: `sysmsg:${row.id}`, value: sysMessageText },
        update: { value: sysMessageText },
      })
    }

    return NextResponse.json({
      stats: { ...toPublicPlayerDto(updated), serverNowMs: Date.now() },
      sysMessageQueued: Boolean(sysMessageText),
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось применить god-правку' },
      { status: 400 },
    )
  }
}

// DELETE /api/player/god — уборка: ?allTests=1 (все тестовые) или ?playerId=... (один профиль)
export async function DELETE(req: NextRequest) {
  if (!(await isAuthorizedGod(req))) return godForbidden()
  try {
    const allTests = req.nextUrl.searchParams.get('allTests') === '1'
    const playerId = req.nextUrl.searchParams.get('playerId') ?? ''

    if (allTests) {
      const tests = await db.playerStats.findMany({ where: { isTest: true }, select: { id: true } })
      const deleted = await deletePlayersWithRivalry(tests.map((t) => t.id))
      return NextResponse.json({ ok: true, deleted })
    }

    if (playerId) {
      // настоящий профиль удаляем только по явному id (в god-панели чужого профиля)
      const deleted = await deletePlayersWithRivalry([playerId])
      return NextResponse.json({ ok: true, deleted })
    }

    return NextResponse.json({ error: 'Укажите playerId или allTests=1' }, { status: 400 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось удалить профиль' },
      { status: 400 },
    )
  }
}
