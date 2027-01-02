import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { applyDuelResult, defaultRankedState, type PromoState, type RankedState, type DuelOutcome } from '@/lib/ranked'
import { reportRivalryDuel } from './rivalry'
import { getFrogSummaries } from './frog-summary'
import type { FrogSummary } from '@/lib/frog'
import type { NextRequest } from 'next/server'

// Серверная работа с профилями игроков: XP-кошелёк, рейтинговая система лиг и дивизионов.

export const DUEL_XP = { win: 100, loss: 30, tie: 60 }
export const RATING = { win: 20, loss: 10, tie: 5 } // старые очки рейтинга (вкладка «Рейтинг» ладдера)
export const MAX_WAGER = 200

export interface PlayerStatsDto {
  id: string
  name: string
  avatar: string
  avatarGen: number // счётчик смен аватара (см. ensurePlayer): клиент не перетирает чужие god-правки аватара
  xp: number
  totalXp: number
  rating: number
  wins: number
  losses: number
  ties: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  owned: string[]
  studyStreak: number // бипки подряд (дни учёбы без пропусков; сбрасывается при пропуске дня)
  bestStudyStreak: number
  bips: number // бипки текущей серии (сбрасываются при пропуске дня учёбы)
  lastBips: number // бипки ДО последней потери серии («last» в god-панели)
  bunsEarned: number // сколько булочек Галлины заработано (не сбрасывается)
  unitsCompleted: number // сколько уникальных юнитов пройдено полностью
  wordsLearned: number // сколько слов выучено (сумма слов пройденных юнитов)
  unitsDone: string[] // id пройденных юнитов — нужен клиенту для бэкапа/восстановления прогресса
  studyStreakRaw: number // «сырой» стрик из БД, без обнуления за пропуск дня (god-панель, бэкап)
  // ── Рейтинговая система: лиги и дивизионы ──
  rankLeague: number // 0=Бронза 1=Серебро 2=Золото 3=Магическая
  rankDiv: number // 0=IV 1=III 2=II 3=I
  lp: number // очки лиги 0..100
  mmr: number // скрытый Эло-рейтинг
  demotionShield: number // сколько поражений на 0 LP простит щит
  promo: PromoState | null // активная промо-серия
  promoted?: boolean
  // ── Для клиентского бэкапа/восстановления профиля ──
  lastStudyDay?: string // последний учебный день (UTC YYYY-MM-DD)
  createdAt?: string // когда создана строка на сервере (детект сброса базы)
}

// Булочка Галлины (DTO)
export interface BunDto {
  id: string
  index: number // слот склада: 1..4 (за бипки); 1000+ — булочки за соперничество в дуэлях
  source: 'streak' | 'rivalry' // streak — за учебные бипки; rivalry — за победу в 7-дневном цикле дуэлей
  giftText: string
  giftState: 'WISH' | 'RECEIVED'
  unlocked: boolean // получена (стрик дошёл до порога слота; rivalry — всегда true)
  giftUpdatedAt: string | null
  createdAt: string
}

export const BUN_STREAK_AT = 30 // каждые 30 бипок подряд — булочка Галлины
export const BUN_SLOTS = 4 // сколько булочек на складе (Пышка-упружка, Сердечная, Плюшка, Персик)

// Сколько булочек реально заработано: поле bunsEarned + legacy (стрики, набранные до введения поля)
export function effectiveBunsEarned(p: { bunsEarned?: number | null; studyStreak?: number | null }): number {
  return Math.max(Number(p.bunsEarned) || 0, Math.floor((Number(p.studyStreak) || 0) / BUN_STREAK_AT))
}

// ─── Жива ли серия учёбы ─────────────────────────────────────────────────────
// Серия жива, пока последний учебный день — сегодня или вчера ПО КАЛЕНДАРЮ УЧЕНИКА
// (tzOffsetMinutes присылает клиент: new Date().getTimezoneOffset(), UTC+7 = -420).
// Смещение в минутах может меняться (перелёт, летнее/зимнее время) — храним последнее.
function studySeriesAlive(p: {
  lastStudyDay?: string | null
  tzOffsetMinutes?: number | null
}): boolean {
  const last = String(p.lastStudyDay ?? '')
  if (!last) return false
  const tz = Number.isFinite(Number(p.tzOffsetMinutes))
    ? Math.max(-840, Math.min(840, Math.floor(Number(p.tzOffsetMinutes) || 0)))
    : 0
  const playerNow = new Date(Date.now() - tz * 60_000) // локальная дата ученика
  return last === dayKey(playerNow) || last === shiftDayKey(dayKey(playerNow), -1)
}

// ─── Эффективные бипки ────────────────────────────────────────────────────────
// Бипки живут только пока серия учёбы не сорвана: пропустил день — на показе 0
// (как и эффективный стрик). Считаем их ИЗ СТРИКА, а не из поля bips: это
// самолечит старые расхождения в БД (когда бипки и стрик почему-то разъехались —
// например, «бипок 0, а булочка 4/30»). Поле bips остаётся для совместимости и
// синхронизируется со стриком при каждой отметке учебного дня.
export function effectiveBips(p: {
  bips?: number | null
  studyStreak?: number | null
  lastStudyDay?: string | null
  tzOffsetMinutes?: number | null
}): number {
  return studySeriesAlive(p) ? Number(p.studyStreak) || 0 : 0
}

// ─── Эффективный стрик учёбы ─────────────────────────────────────────────────
// Стрик жив, пока последний учебный день — сегодня или вчера (studySeriesAlive).
// Пропустил день (последняя отметка старше вчерашней) — серия слетела: на показе и
// в ладдере возвращаем 0, не дожидаясь следующей отметки (которая может не случиться
// никогда) — «человек не заходит, но серия уже сброшена». Булочки и рекорд
// (bestStudyStreak) это не касается — они не сбрасываются.
export function effectiveStudyStreak(p: {
  studyStreak?: number | null
  lastStudyDay?: string | null
  tzOffsetMinutes?: number | null
}): number {
  return studySeriesAlive(p) ? Number(p.studyStreak) || 0 : 0
}

// ─── Пересчёт учебного прогресса из списка пройденных юнитов ─────────────────
// Единственный источник правды — unitsDone (id уникальных пройденных юнитов).
// Счётчики (unitsCompleted, wordsLearned) всегда выводим из него: так они не
// разъезжаются после деплоев/восстановлений, а удалённые юниты выпадают из зачёта.
export async function recountUnitsProgress(unitsDone: unknown): Promise<{
  unitsDone: string[]
  unitsCompleted: number
  wordsLearned: number
}> {
  const raw = Array.isArray(unitsDone) ? unitsDone : []
  const ids = [...new Set(raw.map((x) => String(x ?? '').trim()).filter(Boolean))].slice(-500)
  if (ids.length === 0) return { unitsDone: [], unitsCompleted: 0, wordsLearned: 0 }
  // Оставляем только существующие юниты (удалённые не считаем)
  const units = await db.unit.findMany({ where: { id: { in: ids } }, select: { id: true } })
  const existing = units.map((u) => u.id)
  if (existing.length === 0) return { unitsDone: [], unitsCompleted: 0, wordsLearned: 0 }
  const wordCounts = await db.word.groupBy({ by: ['unitId'], _count: true, where: { unitId: { in: existing } } })
  const wordsLearned = wordCounts.reduce((sum, g) => sum + g._count, 0)
  return { unitsDone: existing, unitsCompleted: existing.length, wordsLearned }
}

// Старая недельная система лиг заменена рейтинговой (лиги и дивизионы).
// Колонки league/weeklyPoints/weekStart остаются в БД для совместимости, но не используются.

function toDto(p: {
  id: string
  name: string
  avatar: string
  avatarGen?: number
  xp: number
  totalXp: number
  rating: number
  wins: number
  losses: number
  ties: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  owned: unknown
  studyStreak?: number
  bestStudyStreak?: number
  bips?: number
  lastBips?: number // сохранённое значение «бипки до потери»
  bunsEarned?: number
  unitsCompleted?: number
  wordsLearned?: number
  unitsDone?: unknown
  rankLeague?: number
  rankDiv?: number
  lp?: number
  mmr?: number
  demotionShield?: number
  promoBestOf?: number
  promoWins?: number
  promoLosses?: number
  lastStudyDay?: string
  tzOffsetMinutes?: number
  createdAt?: Date
}): PlayerStatsDto {
  const promoBestOf = Number(p.promoBestOf) || 0
  return {
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    avatarGen: Number(p.avatarGen) || 0,
    xp: p.xp,
    totalXp: p.totalXp,
    rating: p.rating,
    wins: p.wins,
    losses: p.losses,
    ties: p.ties,
    streak: p.streak,
    bestStreak: p.bestStreak,
    bestSpeedrun: p.bestSpeedrun,
    owned: Array.isArray(p.owned) ? (p.owned as string[]) : [],
    // Стрик и бипки показываем «эффективные»: пропущенный день обнуляет серию,
    // даже если в БД значения ещё хранятся
    studyStreak: effectiveStudyStreak(p),
    studyStreakRaw: p.studyStreak ?? 0,
    bestStudyStreak: p.bestStudyStreak ?? 0,
    bips: effectiveBips(p),
    // «Бипки до последней потери»: живая серия → значение предыдущей потерянной;
    // серия уже слетела → само значение слетевшей серии (max из сохранённого и
    // слетевшего стрика — само-лечение старых строк без поля)
    lastBips: Math.max(
      Number(p.lastBips) || 0,
      studySeriesAlive(p) ? 0 : Number(p.studyStreak) || 0,
    ),
    bunsEarned: p.bunsEarned ?? 0,
    unitsCompleted: p.unitsCompleted ?? 0,
    wordsLearned: p.wordsLearned ?? 0,
    unitsDone: Array.isArray(p.unitsDone) ? (p.unitsDone as string[]) : [],
    rankLeague: p.rankLeague ?? 0,
    rankDiv: p.rankDiv ?? 0,
    lp: p.lp ?? 0,
    mmr: p.mmr ?? 0,
    demotionShield: p.demotionShield ?? 0,
    promo: promoBestOf === 3 || promoBestOf === 5 ? { bestOf: promoBestOf, wins: p.promoWins ?? 0, losses: p.promoLosses ?? 0 } : null,
    lastStudyDay: p.lastStudyDay ?? '',
    createdAt: p.createdAt ? p.createdAt.toISOString() : undefined,
  }
}

// Публичный конвертер строки БД в DTO (используется во всех player-эндпоинтах)
export const toPublicPlayerDto = toDto

// Сборка RankedState из строки БД (для расчёта applyDuelResult)
function rankedStateOf(p: {
  mmr?: number
  rankLeague?: number
  rankDiv?: number
  lp?: number
  streak?: number
  demotionShield?: number
  promoBestOf?: number
  promoWins?: number
  promoLosses?: number
}): RankedState {
  const base = defaultRankedState()
  const promoBestOf = Number(p.promoBestOf) || 0
  return {
    mmr: Number(p.mmr) || 0,
    league: p.rankLeague ?? base.league,
    division: p.rankDiv ?? base.division,
    lp: p.lp ?? 0,
    winStreak: p.streak ?? 0,
    demotionShieldGames: p.demotionShield ?? 0,
    promo: promoBestOf === 3 || promoBestOf === 5 ? { bestOf: promoBestOf, wins: p.promoWins ?? 0, losses: p.promoLosses ?? 0 } : null,
  }
}

// Патч БД из результата applyDuelResult
function rankedPatchOf(r: RankedState): Record<string, number> {
  return {
    mmr: r.mmr,
    rankLeague: r.league,
    rankDiv: r.division,
    lp: r.lp,
    demotionShield: r.demotionShieldGames,
    promoBestOf: r.promo?.bestOf ?? 0,
    promoWins: r.promo?.wins ?? 0,
    promoLosses: r.promo?.losses ?? 0,
  }
}

function bunToDto(
  b: {
    id: string
    index: number
    source?: string
    giftText: string
    giftState: string
    giftUpdatedAt: Date | null
    createdAt: Date
  },
  bunsEarned: number,
): BunDto {
  const source: 'streak' | 'rivalry' = b.source === 'rivalry' ? 'rivalry' : 'streak'
  return {
    id: b.id,
    index: b.index,
    source,
    giftText: b.giftText,
    giftState: b.giftState === 'RECEIVED' ? 'RECEIVED' : 'WISH',
    unlocked: source === 'rivalry' ? true : b.index <= bunsEarned,
    giftUpdatedAt: b.giftUpdatedAt ? b.giftUpdatedAt.toISOString() : null,
    createdAt: b.createdAt.toISOString(),
  }
}

// Склад булочек: гарантируем наличие всех 4 слотов (желание можно выбрать сразу, до разблокировки)
export async function ensureBuns(playerId: string) {
  const existing = await db.galinasBun.findMany({ where: { playerId }, orderBy: { index: 'asc' } })
  const have = new Set(existing.map((b) => b.index))
  const missing: { playerId: string; index: number }[] = []
  for (let i = 1; i <= BUN_SLOTS; i++) {
    if (!have.has(i)) missing.push({ playerId, index: i })
  }
  if (missing.length > 0) {
    // skipDuplicates (INSERT … ON CONFLICT DO NOTHING): на PostgreSQL поддерживается,
    // параллельный запрос уже создал слоты — просто тихо пропускаем, без 23505/P2002
    await db.galinasBun.createMany({ data: missing, skipDuplicates: true })
    return db.galinasBun.findMany({ where: { playerId }, orderBy: { index: 'asc' } })
  }
  return existing
}

// Ключ календарного дня по дате (YYYY-MM-DD). По умолчанию — UTC сервера.
export function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10)
}

function dayKeyOffset(offsetDays: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return dayKey(d)
}

// Сдвинуть календарный ключ дня на N дней (без часовых поясов: YYYY-MM-DD + арифметика дат в UTC)
function shiftDayKey(key: string, offsetDays: number): string {
  const d = new Date(`${key}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return key
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return dayKey(d)
}

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

// Локальный календарный день ученика от клиента (YYYY-MM-DD) с защитой от мусора:
// принимаем только корректную дату в пределах ±1 дня от UTC сервера.
function clientDayKey(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!DAY_KEY_RE.test(s)) return null
  const utcToday = dayKeyOffset(0)
  if (s === utcToday || s === dayKeyOffset(-1) || s === dayKeyOffset(1)) return s
  return null
}

// ─── Смена аватара: ген-механика ────────────────────────────────────────────
// Клиент пушит свой аватар при каждом синке (state/earn/spend/duel…). Если бы
// сервер принимал пуш безусловно, аватар, выставленный god-режимом другому
// игроку, перетёрся бы при первом же синке этого игрока. Поэтому каждая строка
// хранит avatarGen (инкремент при каждой принятой смене аватара, включая
// god-правку), а клиент пушит аватар вместе со своим последним известным геном.
// Пуш принимается, только если ген клиента совпадает с серверным (или сервер
// ещё ни разу не менял аватар: avatarGen = 0 — обратная совместимость со старыми
// клиентами без заголовка). Не совпал — значит аватар сменили удалённо: сервер
// оставляет свой, а клиент принимает его из ответа (applyServerStats).
export function avatarGenFromReq(req: NextRequest): number | undefined {
  const raw = req.headers.get('x-avatar-gen')
  if (raw === null || raw.trim() === '') return undefined // старый клиент: пуш без гена
  const n = Math.floor(Number(raw))
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

// Часовой пояс ученика с каждого запроса (клиент шлёт его в заголовке
// x-tz-offset на ВСЕ обращения к API). Нужен, чтобы «эффективный» стрик бипок
// считал «сегодня/вчера» по актуальному календарю ученика: раньше пояс
// обновлялся только при отметке учебного дня, и утренний заход (до 07:00 при
// UTC+7) видел вчерашний UTC-день — серия не сбрасывалась после пропуска.
export function tzFromReq(req: NextRequest): number | undefined {
  const raw = req.headers.get('x-tz-offset')
  if (raw === null || raw.trim() === '') return undefined
  const n = Math.floor(Number(raw))
  return Number.isFinite(n) ? Math.max(-840, Math.min(840, n)) : undefined
}

function clampTzOffset(v: number): number {
  return Math.max(-840, Math.min(840, Math.floor(v)))
}

type EnsureInput = { id: string; name?: string; avatar?: string; avatarGen?: number; tzOffset?: number }

export async function ensurePlayer(input: EnsureInput) {
  const id = String(input.id || '').trim()
  if (!id) throw new Error('playerId обязателен')
  const existing = await db.playerStats.findUnique({ where: { id } })
  if (existing) {
    const patch: Record<string, unknown> = { lastSeen: new Date() }
    if (input.name && input.name !== existing.name) patch.name = input.name.slice(0, 24)
    const rowGen = Number(existing.avatarGen) || 0
    // Пуш аватара принимаем только со свежим геном: 0 — строка ещё «чистая»
    // (старые клиенты и профили, которые ещё не синхронизировались), иначе ген
    // клиента обязан совпасть с серверным.
    const pushAccepted = input.avatar !== undefined && input.avatar !== existing.avatar && (rowGen === 0 || input.avatarGen === rowGen)
    if (pushAccepted && input.avatar) {
      patch.avatar = input.avatar.slice(0, 64)
      patch.avatarGen = rowGen + 1 // каждая принятая смена аватара — новый ген
    }
    // Актуализируем пояс ученика при каждом синке: эффективный стрик и будущие
    // бипки считаются по нему (см. tzFromReq).
    if (input.tzOffset !== undefined && Number.isFinite(input.tzOffset)) {
      const tz = clampTzOffset(input.tzOffset)
      if ((Number(existing.tzOffsetMinutes) || 0) !== tz) patch.tzOffsetMinutes = tz
    }
    // ВНИМАНИЕ: просроченную серию (studyStreak/lastStudyDay) в БД НЕ трогаем.
    // На показе стрик и так обнуляется эффективным расчётом (effectiveStudyStreak:
    // последний учебный день — сегодня или вчера по календарю ученика). Раньше мы
    // затирали поля в БД — и догруженная «задним числом» бипка (очередь недоставленных
    // отметок) не могла продолжить серию: continued сравнивал lastStudyDay с вчерашним
    // днём, а поле уже было пустым → стрик падал в 1, хотя серия не сорвана.
    const updated = await db.playerStats.update({ where: { id }, data: patch })
    return { stats: updated, promoted: false }
  }
  // ── Создание профиля: ТОЛЬКО нативный upsert, никаких create ──
  // История: раньше здесь был findUnique→create с ловлей P2002. Под гонкой двух
  // параллельных первых запросов одного профиля (две вкладки, телефон+ПК,
  // ретраи xp-sync) оба проходили findUnique «строки нет» и оба делали INSERT
  // с одним и тем же id (uuid из localStorage клиента). Второй INSERT падал с
  // 23505 duplicate key на PlayerStats_pkey: Prisma ошибку ловил и перечитывал
  // строку, но PostgreSQL всё равно писал каждую неудачную вставку в лог
  // Supabase как ошибку базы (потому в логах и появлялись 23505 при живом
  // приложении). upsert на PostgreSQL компилируется в INSERT … ON CONFLICT
  // (id) DO UPDATE — дублирующий INSERT не выполняется В ПРИНЦИПЕ, ни 23505,
  // ни P2002 не возникает ни при какой конкуренции.
  const created = await db.playerStats.upsert({
    where: { id },
    create: {
      id,
      name: (input.name || 'Игрок').slice(0, 24),
      avatar: (input.avatar || '🦙').slice(0, 64),
      // Аватар задан при создании — считаем это первой сменой: другое устройство
      // этого аккаунта не перетрёт его своим дефолтом (пуш с геном 0 отвергается)
      avatarGen: input.avatar ? 1 : 0,
    },
    // Проигравший гонку (строку уже создал параллельный запрос того же клиента
    // с теми же name/avatar) — только подтверждает lastSeen, чужие поля не трогает.
    update: { lastSeen: new Date() },
  })
  return { stats: created, promoted: false }
}

export async function earnXp(params: {
  playerId: string
  name?: string
  avatar?: string
  avatarGen?: number
  tzOffset?: number
  xp: number
  speedrunScore?: number
  eventId?: string
  source?: string
}): Promise<{ stats: PlayerStatsDto; promoted: boolean }> {
  const amount = Math.max(0, Math.min(2000, Math.floor(Number(params.xp) || 0)))
  const { stats, promoted } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    avatarGen: params.avatarGen,
    tzOffset: params.tzOffset,
  })
  const speedrun = Math.max(0, Math.floor(Number(params.speedrunScore) || 0))
  // ── Идемпотентность ретраев ──
  // Клиент доставляет XP с постоянным eventId (очередь xp-sync повторяет запрос,
  // пока сервер не подтвердит). Если событие уже в журнале — начисление уже было:
  // возвращаем актуальный профиль, XP второй раз НЕ начисляем.
  const eventId = String(params.eventId || '').trim().slice(0, 64)
  if (eventId) {
    const seen = await db.xpEvent.findUnique({ where: { id: eventId } })
    if (seen) return { stats: toDto(await db.playerStats.findUniqueOrThrow({ where: { id: stats.id } })), promoted }
  }
  try {
    const updated = await db.$transaction(async (tx) => {
      if (eventId) {
        // ── Идемпотентность ретраев БЕЗ конфликтов ──
        // Раньше здесь был tx.xpEvent.create с ловлей P2002: гонка двух ретраев
        // одного события дважды выполняла INSERT с одним id, второй падал с
        // 23505 duplicate key (XpEvent_pkey) и попадал в лог Supabase. Теперь
        // createMany + skipDuplicates компилируется в INSERT … ON CONFLICT DO
        // NOTHING: дублирующая вставка не порождает ни 23505, ни P2002, а
        // count честно сообщает, было ли событие новым.
        const inserted = await tx.xpEvent.createMany({
          data: {
            id: eventId,
            playerId: stats.id,
            xp: amount,
            source: String(params.source || '').slice(0, 32),
          },
          skipDuplicates: true,
        })
        // count === 0 → событие уже в журнале: параллельный/прошлый ретрай
        // начислил XP — второй раз НЕ начисляем (вернём актуальный профиль).
        if (inserted.count === 0) return null
      }
      return tx.playerStats.update({
        where: { id: stats.id },
        data: {
          // increment — атомарно: параллельные начисления не затирают друг друга
          xp: { increment: amount },
          totalXp: { increment: amount },
          bestSpeedrun: speedrun > stats.bestSpeedrun ? speedrun : stats.bestSpeedrun,
          lastSeen: new Date(),
        },
      })
    })
    if (!updated) {
      // Дубликат события (гонка двух ретраев): XP уже начислен — не задваиваем
      const fresh = await db.playerStats.findUniqueOrThrow({ where: { id: stats.id } })
      return { stats: toDto(fresh), promoted }
    }
    return { stats: toDto(updated), promoted }
  } catch (e) {
    if (eventId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      // Страховка на случай экзотической гонки (практически недостижимо после
      // перехода на skipDuplicates): XP уже начислен — возвращаем актуальный профиль
      const fresh = await db.playerStats.findUniqueOrThrow({ where: { id: stats.id } })
      return { stats: toDto(fresh), promoted }
    }
    throw e
  }
}

export async function spendXp(params: {
  playerId: string
  name?: string
  avatar?: string
  avatarGen?: number
  tzOffset?: number
  itemId: string
  cost: number
}): Promise<{ stats: PlayerStatsDto; promoted: boolean }> {
  const cost = Math.max(0, Math.floor(Number(params.cost) || 0))
  const itemId = String(params.itemId || '').slice(0, 64)
  const { stats, promoted } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    avatarGen: params.avatarGen,
    tzOffset: params.tzOffset,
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

// Итог дуэли: статистика, рейтинговые лиги/дивизионы/LP/промо/Эло, расчёт ставки (победитель забирает всё)
export async function reportDuel(params: {
  p1: { id: string; name: string; avatar: string; avatarGen?: number }
  p2: { id: string; name: string; avatar: string; avatarGen?: number }
  tzOffset?: number
  winnerSlot: 'p1' | 'p2' | 'tie'
  forfeit?: boolean
  wager: number
}): Promise<{ p1: PlayerStatsDto; p2: PlayerStatsDto }> {
  const wager = Math.max(0, Math.min(MAX_WAGER, Math.floor(Number(params.wager) || 0)))
  const a = await ensurePlayer({ id: params.p1.id, name: params.p1.name, avatar: params.p1.avatar, avatarGen: params.p1.avatarGen, tzOffset: params.tzOffset })
  const b = await ensurePlayer({ id: params.p2.id, name: params.p2.name, avatar: params.p2.avatar, avatarGen: params.p2.avatarGen, tzOffset: params.tzOffset })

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
    ranked: ReturnType<typeof applyDuelResult>,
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
        wins: s.wins + (outcome === 'win' ? 1 : 0),
        losses: s.losses + (outcome === 'loss' ? 1 : 0),
        ties: s.ties + (outcome === 'tie' ? 1 : 0),
        streak,
        bestStreak: Math.max(s.bestStreak, streak),
        // ── Рейтинговая система: лиги, дивизионы, LP, промо, mmr ──
        ...rankedPatchOf(ranked.next),
        lastSeen: new Date(),
      },
    }
  }

  const o1 = outcomeFor(1)
  const o2 = outcomeFor(2)
  // Скрытые рейтинги соперников читаются ДО дуэли; повторные встречи не штрафуются —
  // формула зависит только от силы соперника, а не от истории встреч.
  const r1 = applyDuelResult(rankedStateOf(s1), o1 as DuelOutcome, rankedStateOf(s2).mmr)
  const r2 = applyDuelResult(rankedStateOf(s2), o2 as DuelOutcome, rankedStateOf(s1).mmr)
  const d1 = applySide(s1, o1, o1 === 'win', r1)
  const d2 = applySide(s2, o2, o2 === 'win', r2)

  const [u1, u2] = await Promise.all([
    db.playerStats.update({ where: { id: s1.id }, data: d1.data }),
    db.playerStats.update({ where: { id: s2.id }, data: d2.data }),
  ])

  // Соперничество: дневной счёт побед пары, желанная бипка лидеру дня,
  // 7-дневные циклы с булочкой Галлины. Ошибки не ломают начисление статистики.
  await reportRivalryDuel({ p1Id: s1.id, p2Id: s2.id, winnerSlot }).catch(() => undefined)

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
 * Стрик растёт, если вчера (по календарю ученика) тоже был учебный день; пропуск сбрасывает.
 * Каждые 30 бипок подряд выдаёт булочку Галлины.
 *
 * localDay — локальная календарная дата устройства ученика (YYYY-MM-DD), tzOffset —
 * new Date().getTimezoneOffset(). Дни считаются по календарю ученика, а не по UTC:
 * иначе занятие утром до 07:00 (UTC+7) «перепрыгивает» UTC-день и ломает серию.
 * Старые клиенты без localDay работают по UTC как раньше.
 *
 * bip: false — засчитать только юнит, БЕЗ бипки (дозасчитывание юнитов,
 * пройденных до появления счётчика или на другом устройстве).
 *
 * Отдельно учитывается учебный прогресс для лидерборда: уникальный юнит
 * засчитывается один раз (даже если бипка за день уже выдана). Счётчики всегда
 * пересчитываются из unitsDone — так они не разъезжаются при деплоях/восстановлениях.
 */
export async function recordStudyDay(params: {
  playerId: string
  name?: string
  avatar?: string
  avatarGen?: number
  unitId?: string
  bip?: boolean
  localDay?: string
  tzOffset?: number
}): Promise<StudyDayResult> {
  const { stats: ensured, promoted } = await ensurePlayer({
    id: params.playerId,
    name: params.name,
    avatar: params.avatar,
    avatarGen: params.avatarGen,
    tzOffset: params.tzOffset,
  })
  const tzRaw = Math.floor(Number(params.tzOffset))
  const tzOffset = Number.isFinite(tzRaw) ? Math.max(-840, Math.min(840, tzRaw)) : Number(ensured.tzOffsetMinutes) || 0
  const today = clientDayKey(params.localDay) ?? dayKey() // календарный день ученика (или UTC-фолбэк)
  const yesterday = shiftDayKey(today, -1)
  const countedToday = ensured.lastStudyDay === today
  const countBip = params.bip !== false // по умолчанию бипка выдаётся

  // ── Бипка за день ──
  // Бипки сбрасываются при пропуске учёбы: серия оборвалась (последняя отметка
  // не вчера) — счётчик стартует заново с 1, продолжается — растёт дальше.
  let streak = Number(ensured.studyStreak) || 0
  const data: Record<string, unknown> = { lastSeen: new Date(), tzOffsetMinutes: tzOffset }
  if (!countedToday && countBip) {
    const continued = ensured.lastStudyDay === yesterday
    streak = continued ? streak + 1 : 1
    data.studyStreak = streak
    data.bestStudyStreak = Math.max(Number(ensured.bestStudyStreak) || 0, streak)
    // Бипки ≡ стрик (один счётчик серии): пишем одинаково, чтобы значения
    // в БД не разъезжались даже после старых сбоев/god-правок
    data.bips = streak
    data.lastStudyDay = today
    // Серия оборвалась (пропуск дня) — запоминаем, сколько бипок было ДО потери:
    // графа «last» в god-панели показывает это число игроку
    if (!continued && streak === 1 && (Number(ensured.studyStreak) || 0) > 1) {
      data.lastBips = Number(ensured.studyStreak) || 0
    }
  }

  // ── Пройденные юниты и выученные слова: пересчитываем из unitsDone ──
  const unitId = params.unitId ? String(params.unitId) : ''
  if (unitId) {
    const unitsDone: string[] = Array.isArray(ensured.unitsDone) ? (ensured.unitsDone as string[]) : []
    const next = unitsDone.includes(unitId) ? unitsDone : [...unitsDone, unitId]
    const progress = await recountUnitsProgress(next)
    data.unitsDone = progress.unitsDone
    data.unitsCompleted = progress.unitsCompleted
    data.wordsLearned = progress.wordsLearned
  }

  const updated = await db.playerStats.update({ where: { id: ensured.id }, data })

  // Каждые 30 бипок подряд — очередная булочка Галлины (слот склада, не сбрасывается при обрыве стрика)
  let bun: BunDto | null = null
  const bunsEarned = Number(ensured.bunsEarned) || 0
  if (!countedToday && countBip && streak > 0 && streak % BUN_STREAK_AT === 0) {
    const newBunsEarned = bunsEarned + 1
    await db.playerStats.update({ where: { id: ensured.id }, data: { bunsEarned: newBunsEarned } })
    updated.bunsEarned = newBunsEarned // отражаем начисление в ответе клиенту
    const rows = await ensureBuns(ensured.id)
    const row = rows.find((r) => r.index === newBunsEarned)
    if (row) bun = bunToDto(row, newBunsEarned)
  }
  void promoted
  return { stats: toDto(updated), countedToday: !countedToday && countBip, streak, bun }
}

// ─── Профиль игрока (для просмотра чужих профилей) и булочки ───────────────

export interface PublicProfile {
  id: string
  name: string
  avatar: string
  totalXp: number
  xp: number
  rating: number
  wins: number
  losses: number
  ties: number
  duels: number
  streak: number // серия побед в дуэлях
  bestStreak: number
  bestSpeedrun: number
  studyStreak: number
  bestStudyStreak: number
  bips: number
  lastBips: number // бипки до последней потери («last» в god-панели)
  bunsEarned: number
  unitsCompleted: number
  wordsLearned: number
  bunsCount: number
  // ── Рейтинговая система ──
  rankLeague: number
  rankDiv: number
  lp: number
  mmr: number
  demotionShield: number
  isTest: boolean // тестовый профиль (god-режим)
  studyStreakRaw: number // «сырой» стрик без учёта пропуска дня (для god-панели)
  // Последний учебный день (YYYY-MM-DD по календарю игрока): чужой профиль
  // показывает чип «⚡1/0» — получена ли бипка за сегодня (запрос учителя)
  lastStudyDay: string
  promo: PromoState | null
  frogs: FrogSummary[] // все лягушки игрока (по одной на язык — для карточек профиля)
  lastSeen: string
  createdAt: string
}

export async function getPublicProfile(playerId: string): Promise<{ profile: PublicProfile; buns: BunDto[] } | null> {
  const p = await db.playerStats.findUnique({ where: { id: playerId } })
  if (!p) return null
  const buns = await ensureBuns(playerId)
  const bunsEarned = effectiveBunsEarned(p)
  // Прогресс по лягушкам: имя, язык и сколько слов скормлено (карточки профиля)
  const frogs = await getFrogSummaries(playerId)
  return {
    profile: {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      totalXp: p.totalXp,
      xp: p.xp,
      rating: p.rating,
      wins: p.wins,
      losses: p.losses,
      ties: p.ties,
      duels: p.wins + p.losses + p.ties,
      streak: p.streak,
      bestStreak: p.bestStreak,
      bestSpeedrun: p.bestSpeedrun,
      // эффективные стрик и бипки: пропуск дня обнуляет серию на показе
      studyStreak: effectiveStudyStreak(p),
      bestStudyStreak: p.bestStudyStreak,
      bips: effectiveBips(p),
      lastBips: toDto(p).lastBips,
      bunsEarned,
      unitsCompleted: p.unitsCompleted,
      wordsLearned: p.wordsLearned,
      bunsCount: bunsEarned,
      rankLeague: p.rankLeague,
      rankDiv: p.rankDiv,
      lp: p.lp,
      mmr: p.mmr,
      demotionShield: p.demotionShield,
      isTest: p.isTest,
      studyStreakRaw: p.studyStreak,
      lastStudyDay: p.lastStudyDay ?? '',
      promo: toDto(p).promo,
      frogs,
      lastSeen: p.lastSeen.toISOString(),
      createdAt: p.createdAt.toISOString(),
    },
    buns: buns.map((b) => bunToDto(b, bunsEarned)),
  }
}

export async function listBuns(playerId: string): Promise<BunDto[]> {
  // Склад бипок: только булочки за стрик (булочки за соперничество отдаются rivalry-эндпоинтом)
  const player = await db.playerStats.findUnique({ where: { id: playerId } })
  const bunsEarned = player ? effectiveBunsEarned(player) : 0
  const rows = await db.galinasBun.findMany({
    where: { playerId, source: 'streak' },
    orderBy: { index: 'asc' },
  })
  const have = new Set(rows.map((b) => b.index))
  const missing: { playerId: string; index: number }[] = []
  for (let i = 1; i <= BUN_SLOTS; i++) {
    if (!have.has(i)) missing.push({ playerId, index: i })
  }
  if (missing.length > 0) {
    // skipDuplicates: параллельный запрос уже создал слоты — ON CONFLICT DO
    // NOTHING тихо пропустит дубли, затем перечитываем ниже без ошибок
    await db.galinasBun
      .createMany({ data: missing.map((m) => ({ ...m, source: 'streak' })), skipDuplicates: true })
      .catch(() => {})
    const filled = await db.galinasBun.findMany({
      where: { playerId, source: 'streak' },
      orderBy: { index: 'asc' },
    })
    return filled.map((b) => bunToDto(b, bunsEarned))
  }
  return rows.map((b) => bunToDto(b, bunsEarned))
}

// Обмен булочки на подарок: вписать/изменить желание или отметить «уже получил».
// Работает и для ещё серых (не разблокированных) булочек — награду можно выбрать сразу.
export async function updateBunGift(params: {
  playerId: string
  bunId: string
  giftText?: string
  giftState?: 'WISH' | 'RECEIVED'
}): Promise<BunDto> {
  const player = await db.playerStats.findUnique({ where: { id: params.playerId } })
  const bun = await db.galinasBun.findUnique({ where: { id: params.bunId } })
  if (!bun || bun.playerId !== params.playerId) throw new Error('Булочка не найдена')
  const patch: Record<string, unknown> = { giftUpdatedAt: new Date() }
  if (params.giftText !== undefined) patch.giftText = params.giftText.slice(0, 300)
  if (params.giftState) patch.giftState = params.giftState === 'RECEIVED' ? 'RECEIVED' : 'WISH'
  const updated = await db.galinasBun.update({ where: { id: params.bunId }, data: patch })
  return bunToDto(updated, player ? effectiveBunsEarned(player) : 0)
}
