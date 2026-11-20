import { db } from '@/lib/db'
import { dayKey, type BunDto } from './players'

// ─── Соперничество в дуэлях ────────────────────────────────────────────────────
// Каждая дуэль между двумя игроками увеличивает дневной счёт побед пары.
// Когда день закрылся (наступил следующий), лидер дня получает «желанную бипку».
// Цикл соперничества длится 7 дней с первой дуэли пары: у кого за цикл больше
// желанных бипок — тот получает вкусную булочку Галлины (можно обменять на желание).
// Границы дней — UTC (как в системе учебных бипок, players.ts).

export const RIVALRY_CYCLE_MS = 7 * 24 * 60 * 60 * 1000 // 7 дней
export const RIVALRY_BUN_INDEX_BASE = 1000 // булочки за соперничество хранятся с индексов 1000+

export type RivalWinnerSlot = 'p1' | 'p2' | 'tie'

function pairKeyOf(a: string, b: string): { key: string; aId: string; bId: string } {
  return a < b ? { key: `${a}|${b}`, aId: a, bId: b } : { key: `${b}|${a}`, aId: b, bId: a }
}

function bunToDto(b: {
  id: string
  index: number
  source: string
  giftText: string
  giftState: string
  giftUpdatedAt: Date | null
  createdAt: Date
}): BunDto {
  return {
    id: b.id,
    index: b.index,
    source: b.source === 'rivalry' ? 'rivalry' : 'streak',
    giftText: b.giftText,
    giftState: b.giftState === 'RECEIVED' ? 'RECEIVED' : 'WISH',
    unlocked: true, // булочки за соперничество выдаются уже выигранными
    giftUpdatedAt: b.giftUpdatedAt ? b.giftUpdatedAt.toISOString() : null,
    createdAt: b.createdAt.toISOString(),
  }
}

// Выдать булочку Галлины за победу в 7-дневном цикле соперничества
async function awardRivalryBun(playerId: string): Promise<void> {
  const existing = await db.galinasBun.count({ where: { playerId, source: 'rivalry' } })
  try {
    await db.galinasBun.create({
      data: {
        playerId,
        index: RIVALRY_BUN_INDEX_BASE + existing + 1, // @@unique([playerId, index]) — без конфликтов
        source: 'rivalry',
      },
    })
  } catch {
    // гонка параллельных заселений — булочка уже создана
  }
}

// Закрыть прошедшие дни: лидер дня получает желанную бипку (ничья — никто)
async function settleRivalDays(pairKey: string): Promise<void> {
  const today = dayKey()
  const pending = await db.duelRivalDay.findMany({
    where: { pairKey, beepGiven: '', day: { lt: today } },
  })
  for (const row of pending) {
    const beepGiven = row.aWins > row.bWins ? row.aId : row.bWins > row.aWins ? row.bId : 'tie'
    await db.duelRivalDay.update({
      where: { id: row.id },
      data: { beepGiven, beepAt: new Date(), settledAt: new Date() },
    })
  }
}

// Проверить 7-дневные циклы: завершившимся циклам выдать булочку лидеру и перезапустить отсчёт
async function settleRivalryCycles(pairKey: string, aId: string, bId: string): Promise<void> {
  const rivalry = await db.duelRivalry.findUnique({ where: { pairKey } })
  if (!rivalry) return
  const now = Date.now()
  let startedAt = rivalry.startedAt.getTime()
  let bunsA = rivalry.bunsA
  let bunsB = rivalry.bunsB
  let changed = false

  // Несколько циклов могло пройти за время неактивности — обрабатываем по очереди
  while (now >= startedAt + RIVALRY_CYCLE_MS) {
    const cycleEnd = startedAt + RIVALRY_CYCLE_MS
    const startDay = dayKey(new Date(startedAt))
    const endDay = dayKey(new Date(cycleEnd - 1)) // последний день цикла
    const rows = await db.duelRivalDay.findMany({
      where: { pairKey, day: { gte: startDay, lte: endDay }, beepGiven: { in: [aId, bId] } },
    })
    const aBeeps = rows.filter((r) => r.beepGiven === aId).length
    const bBeeps = rows.filter((r) => r.beepGiven === bId).length
    if (aBeeps > bBeeps) {
      await awardRivalryBun(aId)
      bunsA += 1
    } else if (bBeeps > aBeeps) {
      await awardRivalryBun(bId)
      bunsB += 1
    }
    startedAt = cycleEnd // новый цикл начинается сразу после завершившегося
    changed = true
  }

  if (changed) {
    await db.duelRivalry.update({
      where: { pairKey },
      data: { startedAt: new Date(startedAt), bunsA, bunsB },
    })
  }
}

// Заселение пары: закрыть дни, проверить циклы. Не бросает исключений — вызывается из отчёта дуэли.
async function settlePair(pairKey: string, aId: string, bId: string): Promise<void> {
  try {
    await settleRivalDays(pairKey)
    await settleRivalryCycles(pairKey, aId, bId)
  } catch (err) {
    console.error('[rivalry] settle failed:', err)
  }
}

// Отчёт о завершившейся дуэли: дневной счёт пары + заселение бипок и циклов.
// Вызывается из reportDuel (players.ts) — ошибки не должны ломать начисление статистики.
export async function reportRivalryDuel(params: {
  p1Id: string
  p2Id: string
  winnerSlot: RivalWinnerSlot
}): Promise<void> {
  const p1Id = String(params.p1Id ?? '').trim()
  const p2Id = String(params.p2Id ?? '').trim()
  if (!p1Id || !p2Id || p1Id === p2Id) return
  try {
    const { key, aId, bId } = pairKeyOf(p1Id, p2Id)
    const now = new Date()
    await db.duelRivalry.upsert({
      where: { pairKey: key },
      create: { pairKey: key, aId, bId, startedAt: now, lastDuelAt: now },
      update: { lastDuelAt: now },
    })

    if (params.winnerSlot === 'p1' || params.winnerSlot === 'p2') {
      const winnerId = params.winnerSlot === 'p1' ? p1Id : p2Id
      const day = dayKey(now)
      await db.duelRivalDay.upsert({
        where: { pairKey_day: { pairKey: key, day } },
        create: { pairKey: key, day, aId, bId, aWins: winnerId === aId ? 1 : 0, bWins: winnerId === bId ? 1 : 0 },
        update: winnerId === aId ? { aWins: { increment: 1 } } : { bWins: { increment: 1 } },
      })
    }

    await settlePair(key, aId, bId)
  } catch (err) {
    console.error('[rivalry] report failed:', err)
  }
}

// ─── Сводка соперничества для UI ───────────────────────────────────────────────

export interface RivalryRivalDto {
  playerId: string
  name: string
  avatar: string
  todayWins: number // моих побед против соперника сегодня
  todayLosses: number // поражений сегодня
  myCycleBeeps: number // желанных бипок в текущем 7-дневном цикле
  rivalCycleBeeps: number
  cycleEndsAt: string // ISO конца текущего цикла
  cycleDaysLeft: number // дней до раздачи булочки (округление вверх)
  myBuns: number // всего булочек выиграно у этого соперника
  rivalBuns: number
  myTotalBeeps: number // желанных бипок против соперника за всё время
  rivalTotalBeeps: number
}

export interface RivalrySummary {
  rivals: RivalryRivalDto[]
  rivalryBuns: BunDto[] // выигранные булочки Галлины (соперничество) — клик открывает желание
}

export async function getRivalrySummary(playerId: string): Promise<RivalrySummary> {
  const id = String(playerId ?? '').trim()
  if (!id) return { rivals: [], rivalryBuns: [] }

  const rivalries = await db.duelRivalry.findMany({
    where: { OR: [{ aId: id }, { bId: id }] },
    orderBy: { lastDuelAt: 'desc' },
  })

  const today = dayKey()
  const rivalSummaries: RivalryRivalDto[] = []

  for (const rivalry of rivalries) {
    const { key, aId, bId } = { key: rivalry.pairKey, aId: rivalry.aId, bId: rivalry.bId }
    await settlePair(key, aId, bId) // закрываем прошедшие дни и циклы перед показом

    const fresh = (await db.duelRivalry.findUnique({ where: { pairKey: key } })) ?? rivalry
    const rivalId = fresh.aId === id ? fresh.bId : fresh.aId
    const iAmA = fresh.aId === id

    const days = await db.duelRivalDay.findMany({ where: { pairKey: key } })
    const todayRow = days.find((d) => d.day === today)
    const myTodayWins = todayRow ? (iAmA ? todayRow.aWins : todayRow.bWins) : 0
    const myTodayLosses = todayRow ? (iAmA ? todayRow.bWins : todayRow.aWins) : 0

    const cycleStartDay = dayKey(fresh.startedAt)
    const myCycleBeeps = days.filter(
      (d) => d.day >= cycleStartDay && d.beepGiven === id,
    ).length
    const rivalCycleBeeps = days.filter(
      (d) => d.day >= cycleStartDay && d.beepGiven === rivalId,
    ).length
    const myTotalBeeps = days.filter((d) => d.beepGiven === id).length
    const rivalTotalBeeps = days.filter((d) => d.beepGiven === rivalId).length

    const endsAt = fresh.startedAt.getTime() + RIVALRY_CYCLE_MS
    const cycleDaysLeft = Math.max(1, Math.ceil((endsAt - Date.now()) / (24 * 60 * 60 * 1000)))

    rivalSummaries.push({
      playerId: rivalId,
      name: 'Игрок',
      avatar: '🦙',
      todayWins: myTodayWins,
      todayLosses: myTodayLosses,
      myCycleBeeps,
      rivalCycleBeeps,
      cycleEndsAt: new Date(endsAt).toISOString(),
      cycleDaysLeft,
      myBuns: iAmA ? fresh.bunsA : fresh.bunsB,
      rivalBuns: iAmA ? fresh.bunsB : fresh.bunsA,
      myTotalBeeps,
      rivalTotalBeeps,
    })
  }

  // Имена и аватары соперников (могут отсутствовать, если профиль ещё не создан)
  const rivalIds = [...new Set(rivalSummaries.map((r) => r.playerId))]
  const profiles = rivalIds.length > 0
    ? await db.playerStats.findMany({ where: { id: { in: rivalIds } } })
    : []
  const profileMap = new Map(profiles.map((p) => [p.id, p]))
  for (const r of rivalSummaries) {
    const p = profileMap.get(r.playerId)
    if (p) {
      r.name = p.name
      r.avatar = p.avatar
    }
  }

  const rivalryBuns = (await db.galinasBun.findMany({
    where: { playerId: id, source: 'rivalry' },
    orderBy: { index: 'asc' },
  })).map(bunToDto)

  return { rivals: rivalSummaries, rivalryBuns }
}
