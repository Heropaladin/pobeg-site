import { db } from '@/lib/db'

// Серверная работа с профилями игроков: XP-кошелёк, рейтинги, лиги, недели.

export const WEEKLY_PROMOTE_AT = 150 // очков за неделю для перехода в следующую лигу
export const DUEL_XP = { win: 100, loss: 30, tie: 60 }
export const RATING = { win: 20, loss: 10, tie: 5 }
export const MAX_WAGER = 200

export interface PlayerStatsDto {
  id: string
  name: string
  avatar: string
  xp: number
  totalXp: number
  rating: number
  wins: number
  losses: number
  ties: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  weeklyPoints: number
  league: number
  owned: string[]
  studyStreak: number // бипки подряд (дни учёбы без пропусков)
  bestStudyStreak: number
  bips: number // всего бипок
  promoted?: boolean
}

// Булочка Галлины (DTO)
export interface BunDto {
  id: string
  index: number
  giftText: string
  giftState: 'WISH' | 'RECEIVED'
  giftUpdatedAt: string | null
  createdAt: string
}

export const BUN_STREAK_AT = 30 // каждые 30 бипок подряд — булочка Галлины

function weekStartOf(d = new Date()): Date {
  // Понедельник 00:00 UTC как граница недели
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const day = date.getUTCDay() // 0=вс ... 6=сб
  const diff = (day + 6) % 7
  date.setUTCDate(date.getUTCDate() - diff)
  return date
}

function toDto(p: {
  id: string
  name: string
  avatar: string
  xp: number
  totalXp: number
  rating: number
  wins: number
  losses: number
  ties: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  weeklyPoints: number
  league: number
  owned: unknown
  studyStreak?: number
  bestStudyStreak?: number
  bips?: number
}): PlayerStatsDto {
  return {
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    xp: p.xp,
    totalXp: p.totalXp,
    rating: p.rating,
    wins: p.wins,
    losses: p.losses,
    ties: p.ties,
    streak: p.streak,
    bestStreak: p.bestStreak,
    bestSpeedrun: p.bestSpeedrun,
    weeklyPoints: p.weeklyPoints,
    league: p.league,
    owned: Array.isArray(p.owned) ? (p.owned as string[]) : [],
    studyStreak: p.studyStreak ?? 0,
    bestStudyStreak: p.bestStudyStreak ?? 0,
    bips: p.bips ?? 0,
  }
}

function bunToDto(b: {
  id: string
  index: number
  giftText: string
  giftState: string
  giftUpdatedAt: Date | null
  createdAt: Date
}): BunDto {
  return {
    id: b.id,
    index: b.index,
    giftText: b.giftText,
    giftState: b.giftState === 'RECEIVED' ? 'RECEIVED' : 'WISH',
    giftUpdatedAt: b.giftUpdatedAt ? b.giftUpdatedAt.toISOString() : null,
    createdAt: b.createdAt.toISOString(),
  }
}

// Ключ календарного дня (UTC, YYYY-MM-DD) — границы дня считаются одинаково на сервере
export function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10)
}

function dayKeyOffset(offsetDays: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return dayKey(d)
}

// Недельный ролловер: по итогам недели игрок с нужным числом очков переходит в следующую лигу
function applyWeeklyRollover(player: { weeklyPoints: number; league: number; weekStart: Date }) {
  const current = weekStartOf()
  const stored = new Date(player.weekStart)
  if (stored.getTime() >= current.getTime()) return false
  const promoted = player.weeklyPoints >= WEEKLY_PROMOTE_AT && player.league < 3
  if (promoted) player.league += 1
  player.weeklyPoints = 0
  player.weekStart = new Date()
  return promoted
}

type EnsureInput = { id: string; name?: string; avatar?: string }

export async function ensurePlayer(input: EnsureInput) {
  const id = String(input.id || '').trim()
  if (!id) throw new Error('playerId обязателен')
  const existing = await db.playerStats.findUnique({ where: { id } })
  if (existing) {
    const patch: Record<string, unknown> = { lastSeen: new Date() }
    if (input.name && input.name !== existing.name) patch.name = input.name.slice(0, 24)
    if (input.avatar && input.avatar !== existing.avatar) patch.avatar = input.avatar.slice(0, 64)
    const mutable = {
      weeklyPoints: existing.weeklyPoints,
      league: existing.league,
      weekStart: existing.weekStart,
    }
    const promoted = applyWeeklyRollover(mutable)
    if (promoted) {
      patch.weeklyPoints = 0
      patch.league = mutable.league
      patch.weekStart = mutable.weekStart
    }
    const updated = await db.playerStats.update({ where: { id }, data: patch })
    return { stats: updated, promoted }
  }
  const created = await db.playerStats.create({
    data: {
      id,
      name: (input.name || 'Игрок').slice(0, 24),
      avatar: (input.avatar || '🦙').slice(0, 64),
      weekStart: new Date(),
    },
  })
  return { stats: created, promoted: false }
}

export async function earnXp(params: {
  playerId: string
  name?: string
  avatar?: string
  xp: number
  speedrunScore?: number
}): Promise<{ stats: PlayerStatsDto; promoted: boolean }> {
  const amount = Math.max(0, Math.min(2000, Math.floor(Number(params.xp) || 0)))
  const { stats, promoted } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
  })
  const speedrun = Math.max(0, Math.floor(Number(params.speedrunScore) || 0))
  const updated = await db.playerStats.update({
    where: { id: stats.id },
    data: {
      xp: stats.xp + amount,
      totalXp: stats.totalXp + amount,
      bestSpeedrun: speedrun > stats.bestSpeedrun ? speedrun : stats.bestSpeedrun,
      lastSeen: new Date(),
    },
  })
  return { stats: toDto(updated), promoted }
}

export async function spendXp(params: {
  playerId: string
  name?: string
  avatar?: string
  itemId: string
  cost: number
}): Promise<{ stats: PlayerStatsDto; promoted: boolean }> {
  const cost = Math.max(0, Math.floor(Number(params.cost) || 0))
  const itemId = String(params.itemId || '').slice(0, 64)
  const { stats, promoted } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
  })
  const owned = Array.isArray(stats.owned) ? (stats.owned as string[]) : []
  if (owned.includes(itemId)) {
    return { stats: toDto(stats), promoted }
  }
  if (stats.xp < cost) throw new Error('Недостаточно XP для покупки')
  const updated = await db.playerStats.update({
    where: { id: stats.id },
    data: {
      xp: stats.xp - cost,
      owned: [...owned, itemId],
      lastSeen: new Date(),
    },
  })
  return { stats: toDto(updated), promoted }
}

export async function canWager(params: { playerId: string; amount: number }) {
  const amount = Math.max(0, Math.floor(Number(params.amount) || 0))
  if (amount === 0) return { ok: true, xp: undefined as number | undefined }
  const player = await db.playerStats.findUnique({ where: { id: params.playerId } })
  if (!player) return { ok: false, xp: 0 } // нового игрока без баланса к ставке не пускаем
  return { ok: player.xp >= amount, xp: player.xp }
}

// Итог дуэли: статистика, рейтинг, серии, недельные очки, расчёт ставки (победитель забирает всё)
export async function reportDuel(params: {
  p1: { id: string; name: string; avatar: string }
  p2: { id: string; name: string; avatar: string }
  winnerSlot: 'p1' | 'p2' | 'tie'
  forfeit?: boolean
  wager: number
}): Promise<{ p1: PlayerStatsDto; p2: PlayerStatsDto }> {
  const wager = Math.max(0, Math.min(MAX_WAGER, Math.floor(Number(params.wager) || 0)))
  const a = await ensurePlayer({ id: params.p1.id, name: params.p1.name, avatar: params.p1.avatar })
  const b = await ensurePlayer({ id: params.p2.id, name: params.p2.name, avatar: params.p2.avatar })

  const s1 = a.stats
  const s2 = b.stats
  const winnerSlot = params.winnerSlot

  const outcomeFor = (slot: 1 | 2): 'win' | 'loss' | 'tie' => {
    if (winnerSlot === 'tie') return 'tie'
    const won = (winnerSlot === 'p1' && slot === 1) || (winnerSlot === 'p2' && slot === 2)
    return won ? 'win' : 'loss'
  }

  const applySide = (
    s: typeof s1,
    outcome: 'win' | 'loss' | 'tie',
    isWinner: boolean,
  ): { data: Record<string, unknown> } => {
    const xpDelta =
      outcome === 'win' ? DUEL_XP.win : outcome === 'tie' ? DUEL_XP.tie : DUEL_XP.loss
    // Ставка: победитель забирает банк (свою ставку возвращается как часть банка)
    let wagerDelta = 0
    if (wager > 0 && outcome !== 'tie') wagerDelta = isWinner ? wager : -wager
    const streak = outcome === 'win' ? s.streak + 1 : 0
    return {
      data: {
        // Кошелёк: награда за дуэль + расчёт ставки. totalXp — общий прогресс уровня.
        xp: Math.max(0, s.xp + xpDelta + wagerDelta),
        totalXp: s.totalXp + xpDelta,
        rating: Math.max(
          0,
          s.rating + (outcome === 'win' ? RATING.win : outcome === 'tie' ? RATING.tie : -RATING.loss),
        ),
        weeklyPoints:
          s.weeklyPoints + (outcome === 'win' ? RATING.win : outcome === 'tie' ? RATING.tie : RATING.loss),
        wins: s.wins + (outcome === 'win' ? 1 : 0),
        losses: s.losses + (outcome === 'loss' ? 1 : 0),
        ties: s.ties + (outcome === 'tie' ? 1 : 0),
        streak,
        bestStreak: Math.max(s.bestStreak, streak),
        lastSeen: new Date(),
      },
    }
  }

  const o1 = outcomeFor(1)
  const o2 = outcomeFor(2)
  const d1 = applySide(s1, o1, o1 === 'win')
  const d2 = applySide(s2, o2, o2 === 'win')

  const [u1, u2] = await Promise.all([
    db.playerStats.update({ where: { id: s1.id }, data: d1.data }),
    db.playerStats.update({ where: { id: s2.id }, data: d2.data }),
  ])
  return { p1: toDto(u1), p2: toDto(u2) }
}

// ─── Бипки: за прохождение юнита каждый день без пропусков ──────────────────

export interface StudyDayResult {
  stats: PlayerStatsDto
  countedToday: boolean // true — бипка за сегодня начислена, false — уже была
  streak: number
  bun: BunDto | null // выданная булочка (при стрике 30/60/90…)
}

/**
 * Отметить учебный день (юнит пройден). Один день = одна бипка.
 * Стрик растёт, если вчера тоже был учебный день; пропуск сбрасывает.
 * Каждые 30 бипок подряд выдаёт булочку Галлины.
 */
export async function recordStudyDay(params: {
  playerId: string
  name?: string
  avatar?: string
  unitId?: string
}): Promise<StudyDayResult> {
  const { stats: ensured, promoted } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
  })
  const today = dayKey()
  if (ensured.lastStudyDay === today) {
    // Сегодняшняя бипка уже начислена — повторное прохождение юнита не даёт вторую
    return { stats: toDto(ensured), countedToday: false, streak: ensured.studyStreak, bun: null }
  }
  const continued = ensured.lastStudyDay === dayKeyOffset(-1)
  const prevStreak = Number(ensured.studyStreak) || 0
  const streak = continued ? prevStreak + 1 : 1
  const bips = (Number(ensured.bips) || 0) + 1
  const bestStudyStreak = Math.max(Number(ensured.bestStudyStreak) || 0, streak)

  const updated = await db.playerStats.update({
    where: { id: ensured.id },
    data: { studyStreak: streak, bestStudyStreak, bips, lastStudyDay: today, lastSeen: new Date() },
  })

  let bun: BunDto | null = null
  if (streak > 0 && streak % BUN_STREAK_AT === 0) {
    const count = await db.galinasBun.count({ where: { playerId: ensured.id } })
    const created = await db.galinasBun.create({
      data: { playerId: ensured.id, index: count + 1 },
    })
    bun = bunToDto(created)
  }
  void promoted
  return { stats: toDto(updated), countedToday: true, streak, bun }
}

// ─── Профиль игрока (для просмотра чужих профилей) и булочки ───────────────

export interface PublicProfile {
  id: string
  name: string
  avatar: string
  totalXp: number
  xp: number
  rating: number
  league: number
  wins: number
  losses: number
  ties: number
  duels: number
  streak: number // серия побед в дуэлях
  bestStreak: number
  bestSpeedrun: number
  weeklyPoints: number
  studyStreak: number
  bestStudyStreak: number
  bips: number
  bunsCount: number
  lastSeen: string
  createdAt: string
}

export async function getPublicProfile(playerId: string): Promise<{ profile: PublicProfile; buns: BunDto[] } | null> {
  const p = await db.playerStats.findUnique({
    where: { id: playerId },
    include: { buns: { orderBy: { index: 'asc' } } },
  })
  if (!p) return null
  return {
    profile: {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      totalXp: p.totalXp,
      xp: p.xp,
      rating: p.rating,
      league: p.league,
      wins: p.wins,
      losses: p.losses,
      ties: p.ties,
      duels: p.wins + p.losses + p.ties,
      streak: p.streak,
      bestStreak: p.bestStreak,
      bestSpeedrun: p.bestSpeedrun,
      weeklyPoints: p.weeklyPoints,
      studyStreak: p.studyStreak,
      bestStudyStreak: p.bestStudyStreak,
      bips: p.bips,
      bunsCount: p.buns.length,
      lastSeen: p.lastSeen.toISOString(),
      createdAt: p.createdAt.toISOString(),
    },
    buns: p.buns.map(bunToDto),
  }
}

export async function listBuns(playerId: string): Promise<BunDto[]> {
  const buns = await db.galinasBun.findMany({ where: { playerId }, orderBy: { index: 'asc' } })
  return buns.map(bunToDto)
}

// Обмен булочки на подарок: вписать/изменить желание или отметить «уже получил»
export async function updateBunGift(params: {
  playerId: string
  bunId: string
  giftText?: string
  giftState?: 'WISH' | 'RECEIVED'
}): Promise<BunDto> {
  const bun = await db.galinasBun.findUnique({ where: { id: params.bunId } })
  if (!bun || bun.playerId !== params.playerId) throw new Error('Булочка не найдена')
  const patch: Record<string, unknown> = { giftUpdatedAt: new Date() }
  if (params.giftText !== undefined) patch.giftText = params.giftText.slice(0, 300)
  if (params.giftState) patch.giftState = params.giftState === 'RECEIVED' ? 'RECEIVED' : 'WISH'
  const updated = await db.galinasBun.update({ where: { id: params.bunId }, data: patch })
  return bunToDto(updated)
}
