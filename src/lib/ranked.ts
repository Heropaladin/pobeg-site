// ─────────────────────────────────────────────────────────────────────────────
// Рейтинговая система «лиги и дивизионы» в стиле League of Legends,
// адаптированная под короткие дуэли (~2–3 минуты вместо ~30 минут матча).
//
// Чистая модульная логика: без React, без БД, без side effects.
// Одинаково используется на сервере (начисление в src/lib/server/players.ts)
// и на клиенте (бейджи рангов, ладдер, экран результатов дуэли).
//
// Принципы баланса:
//  • дуэль короче матча LoL примерно в 10 раз → шаг LP малый и плавный;
//  • скрытый mmr обновляется по Эло с мягким K=10;
//  • награда зависит от силы соперника (expected) и зазора mmr ↔ targetMmr ранга;
//  • повторные встречи с одним соперником НЕ штрафуются — формула всегда одна.
// ─────────────────────────────────────────────────────────────────────────────

// ── Константы баланса (все «ручки» в одном месте) ────────────────────────────

/** Коэффициент Эло (мягкий): K = 10 */
export const ELO_K = 10
/** Стартовый скрытый рейтинг нового игрока */
export const MMR_START = 0
/** Шаг опорного targetMmr между соседними рангами (дивизионами и лигами) */
export const MMR_STEP = 100
/** Ёмкость ранга в очках лиги */
export const LP_MAX = 100
/** Победа: базовый шаг 3 LP, жёсткие рамки за одну дуэль [0..5] */
export const WIN_LP = { base: 3, min: 0, max: 5 } as const
/** Поражение: базовый штраф 2 LP, жёсткие рамки за одну дуэль [1..4] */
export const LOSS_LP = { base: 2, min: 1, max: 4 } as const
/**
 * Согласование mmr с рангом: если mmr выше targetMmr текущего ранга на
 * fast и больше — рост LP быстрее (+1); если ниже slow и больше — медленнее (−1).
 */
export const RANK_ALIGN = { fast: 50, slow: -50 } as const
/** Пороги ожидаемой вероятности победы (expected) для таблиц LP */
export const EXP = { crush: 0.95, stomp: 0.85, favorite: 0.65, underdog: 0.35, upset: 0.15 } as const
/** Промо-серия внутри лиги (дивизион → дивизион): Best of 3 — нужно 2 победы */
export const PROMO_DIV_BO = 3
/** Промо-серия между лигами (дивизион I → следующая лига IV): Best of 5 — нужно 3 победы */
export const PROMO_LEAGUE_BO = 5
/** LP после провала промо-серии (не откатываем далеко при малом шаге LP) */
export const PROMO_FAIL_LP = 80
/** LP после понижения */
export const DEMOTION_LP = 85
/** Щит от понижения: сколько поражений на 0 LP прощается после повышения */
export const DEMOTION_SHIELD_GAMES = 3

// ── Лестница рангов ──────────────────────────────────────────────────────────

export interface RankedLeagueInfo {
  id: number
  name: string // «Бронзовая лига»
  short: string // «Бронза»
  icon: string
  badge: string // css-классы бейджа
}

export const RANKED_LEAGUES: RankedLeagueInfo[] = [
  { id: 0, name: 'Бронзовая лига', short: 'Бронза', icon: '🥉', badge: 'bg-amber-100 text-amber-700' },
  { id: 1, name: 'Серебряная лига', short: 'Серебро', icon: '🥈', badge: 'bg-gray-200 text-gray-600' },
  { id: 2, name: 'Золотая лига', short: 'Золото', icon: '🥇', badge: 'bg-yellow-100 text-yellow-700' },
  { id: 3, name: 'Магическая лига', short: 'Магическая', icon: '🔮', badge: 'bg-purple-100 text-purple-700' },
]

/** Дивизионы внутри лиги: индекс 0 = IV (низший) … 3 = I (высший) */
export const DIVISION_LABELS = ['IV', 'III', 'II', 'I'] as const
export const DIVISIONS_PER_LEAGUE = 4

export function rankedLeagueInfo(league: number): RankedLeagueInfo {
  return RANKED_LEAGUES[Math.max(0, Math.min(RANKED_LEAGUES.length - 1, Math.floor(league || 0)))]
}

export function divisionLabel(division: number): string {
  return DIVISION_LABELS[Math.max(0, Math.min(DIVISION_LABELS.length - 1, Math.floor(division || 0)))]
}

/** Короткое имя ранга: «Бронза II» */
export function rankShortName(league: number, division: number): string {
  return `${rankedLeagueInfo(league).short} ${divisionLabel(division)}`
}

/** Полное имя ранга: «Бронзовая лига, дивизион II» */
export function rankFullName(league: number, division: number): string {
  return `${rankedLeagueInfo(league).name}, дивизион ${divisionLabel(division)}`
}

/** Глобальный индекс ранга 0..15: 0 = Бронза IV (дно), 15 = Магическая I (вершина) */
export function rankIndexOf(league: number, division: number): number {
  const l = Math.max(0, Math.min(RANKED_LEAGUES.length - 1, Math.floor(league || 0)))
  const d = Math.max(0, Math.min(DIVISIONS_PER_LEAGUE - 1, Math.floor(division || 0)))
  return l * DIVISIONS_PER_LEAGUE + d
}

/** Последний (высший) глобальный индекс ранга */
export const MAX_RANK_INDEX = RANKED_LEAGUES.length * DIVISIONS_PER_LEAGUE - 1

/** Разбор глобального индекса ранга обратно в [лигу, дивизион] */
export function rankFromIndex(index: number): { league: number; division: number } {
  const i = Math.max(0, Math.min(MAX_RANK_INDEX, Math.floor(index)))
  return { league: Math.floor(i / DIVISIONS_PER_LEAGUE), division: i % DIVISIONS_PER_LEAGUE }
}

/** Опорный (целевой) скрытый рейтинг ранга */
export function targetMmr(league: number, division: number): number {
  return rankIndexOf(league, division) * MMR_STEP
}

// ── Состояние игрока ─────────────────────────────────────────────────────────

export type DuelOutcome = 'win' | 'loss' | 'tie'

/** Открытая промо-серия */
export interface PromoState {
  bestOf: 3 | 5
  wins: number
  losses: number
}

export interface RankedState {
  mmr: number // скрытый Эло-рейтинг
  league: number // 0..3
  division: number // 0=IV … 3=I
  lp: number // 0..100
  winStreak: number // серия побед в дуэлях
  demotionShieldGames: number // сколько поражений на 0 LP ещё простит щит
  promo: PromoState | null // активная промо-серия
}

/** Стартовое состояние нового игрока: Бронза IV, 0 LP */
export function defaultRankedState(): RankedState {
  return { mmr: MMR_START, league: 0, division: 0, lp: 0, winStreak: 0, demotionShieldGames: 0, promo: null }
}

/** Сколько побед нужно для прохождения серии */
export function promoWinsNeeded(bestOf: 3 | 5): number {
  return bestOf === PROMO_LEAGUE_BO ? 3 : 2
}

/** Сколько поражений закрывают серию */
export function promoLossesAllowed(bestOf: 3 | 5): number {
  return bestOf === PROMO_LEAGUE_BO ? 3 : 2
}

// ── Эло ──────────────────────────────────────────────────────────────────────

/** Ожидаемая вероятность победы (Эло): expected = 1 / (1 + 10^((opp − me) / 400)) */
export function expectedScore(playerMmr: number, opponentMmr: number): number {
  return 1 / (1 + Math.pow(10, (opponentMmr - playerMmr) / 400))
}

/** Дельта скрытого рейтинга по Эло; score: 1 — победа, 0.5 — ничья, 0 — поражение */
export function mmrDeltaFor(playerMmr: number, opponentMmr: number, score: 0 | 0.5 | 1): number {
  return Math.round(ELO_K * (score - expectedScore(playerMmr, opponentMmr)))
}

// ── Таблицы LP ───────────────────────────────────────────────────────────────

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

/**
 * LP за победу: база 3, жёсткие рамки [0..5].
 *  • expected ≥ crush (соперник много слабее) → 0 LP, ≥ stomp → 1 LP;
 *  • равный бой → 3 LP;
 *  • победа над сильным → 4–5 LP (бонус выше базового);
 *  • mmr заметно выше targetMmr ранга → +1 (рост чуть быстрее), заметно ниже → −1 (медленнее).
 */
export function lpForWin(expected: number, mmrOffset: number): number {
  let lp: number
  if (expected >= EXP.crush) lp = 0
  else if (expected >= EXP.stomp) lp = 1
  else if (expected >= EXP.favorite) lp = 2
  else if (expected >= EXP.underdog) lp = WIN_LP.base
  else if (expected >= EXP.upset) lp = 4
  else lp = 5
  if (mmrOffset >= RANK_ALIGN.fast) lp += 1
  else if (mmrOffset <= RANK_ALIGN.slow) lp -= 1
  return clamp(lp, WIN_LP.min, WIN_LP.max)
}

/**
 * LP за поражение — величина штрафа: база 2, жёсткие рамки [1..4].
 * Проигрыш заметно более слабому — до 4 LP (выше базового),
 * проигрыш заметно более сильному — щадящий 1 LP.
 */
export function lpForLoss(expected: number): number {
  let lp: number
  if (expected <= EXP.underdog) lp = 1
  else if (expected <= EXP.favorite) lp = LOSS_LP.base
  else if (expected <= EXP.stomp) lp = 3
  else lp = 4
  return clamp(lp, LOSS_LP.min, LOSS_LP.max)
}

// ── Применение результата дуэли ──────────────────────────────────────────────

export interface RankedDelta {
  outcome: DuelOutcome
  expected: number // ожидаемая вероятность победы до дуэли (0..1)
  mmrDelta: number
  lpDelta: number // фактическое изменение LP (после рамок 0..100)
  lpBefore: number
  lpAfter: number
  rankIndexBefore: number
  rankIndexAfter: number
  promoted: boolean // серия пройдена, ранг повышен
  demoted: boolean // понижение на 0 LP без щита
  promoStarted: PromoState | null // достигнут 100 LP → серия началась
  promoFinished: 'won' | 'lost' | null // итог открытой серии
  shieldUsed: boolean // щит спас от понижения
  shieldGamesLeft: number
}

export interface RankedResult {
  next: RankedState
  delta: RankedDelta
}

/**
 * Применить результат одной дуэли к состоянию игрока.
 * opponentMmr — скрытый рейтинг соперника ДО дуэли.
 *
 * Правила:
 *  • mmr обновляется по Эло всегда (в том числе внутри промо-серии);
 *  • ничья: score 0.5 в Эло, LP не меняются, серия побед сбрасывается;
 *  • в промо-серии каждая дуэль — матч серии; ничья считается поражением;
 *  • 100 LP → промо-серия: Bo3 при повышении дивизиона, Bo5 при переходе в новую лигу;
 *  • поражение на 0 LP: щит тратит 1 игру и держит 0 LP, иначе понижение (lp = 85);
 *  • награда не зависит от истории встреч с соперником — только от его силы.
 */
export function applyDuelResult(state: RankedState, outcome: DuelOutcome, opponentMmr: number): RankedResult {
  const before: RankedState = { ...state, promo: state.promo ? { ...state.promo } : null }
  const rankIndexBefore = rankIndexOf(before.league, before.division)
  const expected = expectedScore(before.mmr, opponentMmr)
  const score: 0 | 0.5 | 1 = outcome === 'win' ? 1 : outcome === 'loss' ? 0 : 0.5
  const mmrDelta = Math.round(ELO_K * (score - expected))

  const next: RankedState = { ...before, mmr: Math.max(0, before.mmr + mmrDelta) }
  let lpDelta = 0
  let promoted = false
  let demoted = false
  let promoStarted: PromoState | null = null
  let promoFinished: 'won' | 'lost' | null = null
  let shieldUsed = false

  if (before.promo) {
    // ── Промо-серия: LP заморожены на 100, дуэли двигают счёт серии ──
    next.lp = LP_MAX
    const promo: PromoState = { ...before.promo }
    if (outcome === 'win') promo.wins += 1
    else promo.losses += 1 // поражение и ничья считаются поражением серии
    if (promo.wins >= promoWinsNeeded(promo.bestOf)) {
      // Серия пройдена: повышение, LP с нуля, щит от понижения
      const up = rankFromIndex(rankIndexBefore + 1)
      next.league = up.league
      next.division = up.division
      next.lp = 0
      next.demotionShieldGames = DEMOTION_SHIELD_GAMES
      next.promo = null
      promoted = true
      promoFinished = 'won'
    } else if (promo.losses >= promoLossesAllowed(promo.bestOf)) {
      // Серия провалена: остаёмся в ранге с «утешительными» LP
      next.lp = PROMO_FAIL_LP
      next.promo = null
      promoFinished = 'lost'
    } else {
      next.promo = promo
    }
  } else {
    // ── Обычный ранг: копим LP ──
    if (outcome === 'win') {
      lpDelta = lpForWin(expected, before.mmr - targetMmr(before.league, before.division))
    } else if (outcome === 'loss') {
      lpDelta = -lpForLoss(expected)
    } // ничья: 0 LP
    next.lp = clamp(before.lp + lpDelta, 0, LP_MAX)
    lpDelta = next.lp - before.lp // фактический шаг после жёстких рамок

    if (next.lp >= LP_MAX) {
      if (rankIndexBefore >= MAX_RANK_INDEX) {
        // Вершина лестницы: выше ранга нет — LP удерживается на 100
        next.lp = LP_MAX
      } else {
        // Достигнут 100 LP → промо-серия (Bo3 внутри лиги, Bo5 между лигами)
        const bestOf: 3 | 5 = before.division === DIVISIONS_PER_LEAGUE - 1 ? PROMO_LEAGUE_BO : PROMO_DIV_BO
        next.promo = { bestOf, wins: 0, losses: 0 }
        promoStarted = { ...next.promo }
      }
    } else if (next.lp <= 0 && outcome === 'loss' && before.lp === 0) {
      // Поражение на 0 LP вне промо
      if (before.demotionShieldGames > 0) {
        // Щит: тратится 1 игра, LP остаётся 0
        next.demotionShieldGames = before.demotionShieldGames - 1
        next.lp = 0
        shieldUsed = true
      } else if (rankIndexBefore > 0) {
        // Понижение дивизиона/лиги
        const down = rankFromIndex(rankIndexBefore - 1)
        next.league = down.league
        next.division = down.division
        next.lp = DEMOTION_LP
        demoted = true
      } else {
        // Дно лестницы (Бронза IV): ниже не понижаем
        next.lp = 0
      }
    }
  }

  next.winStreak = outcome === 'win' ? before.winStreak + 1 : 0

  return {
    next,
    delta: {
      outcome,
      expected: Math.round(expected * 1000) / 1000,
      mmrDelta,
      lpDelta,
      lpBefore: before.lp,
      lpAfter: next.lp,
      rankIndexBefore,
      rankIndexAfter: rankIndexOf(next.league, next.division),
      promoted,
      demoted,
      promoStarted,
      promoFinished,
      shieldUsed,
      shieldGamesLeft: next.demotionShieldGames,
    },
  }
}

// ── Уведомления о смене рангового положения ──────────────────────────────────

export interface RankChange {
  kind: 'promo-start' | 'promoted' | 'promo-failed' | 'demoted' | 'shield-saved'
  title: string
  description: string
}

/**
 * Сравнивает состояние до и после дуэли и возвращает текст уведомления
 * (для тостов), либо null, если значимых изменений нет.
 */
export function rankChangeMessage(prev: RankedState, next: RankedState): RankChange | null {
  const rankBefore = rankIndexOf(prev.league, prev.division)
  const rankAfter = rankIndexOf(next.league, next.division)

  if (!prev.promo && next.promo) {
    const target = rankFromIndex(rankBefore + 1)
    const needed = promoWinsNeeded(next.promo.bestOf)
    return {
      kind: 'promo-start',
      title: `🎖 Промо-серия Bo${next.promo.bestOf}!`,
      description: `До ранга ${rankShortName(target.league, target.division)}: нужно ${needed} победы при ${promoLossesAllowed(next.promo.bestOf)} поражениях`,
    }
  }
  if (prev.promo && !next.promo) {
    if (rankAfter > rankBefore) {
      return {
        kind: 'promoted',
        title: `🏆 Новый ранг: ${rankShortName(next.league, next.division)}!`,
        description: `Промо-серия пройдена. Щит от понижения на ${next.demotionShieldGames} дуэли`,
      }
    }
    return {
      kind: 'promo-failed',
      title: 'Промо-серия не пройдена',
      description: `Остаёмся в ранге ${rankShortName(next.league, next.division)}: ещё ${LP_MAX - next.lp} LP до новой попытки`,
    }
  }
  if (rankAfter > rankBefore) {
    return {
      kind: 'promoted',
      title: `🏆 Новый ранг: ${rankShortName(next.league, next.division)}!`,
      description: 'Поздравляем с повышением!',
    }
  }
  if (rankAfter < rankBefore) {
    return {
      kind: 'demoted',
      title: `📉 Понижение: ${rankShortName(next.league, next.division)}`,
      description: `Восстановите ${DEMOTION_LP} LP и верните утраченные позиции`,
    }
  }
  if (next.demotionShieldGames < prev.demotionShieldGames) {
    return {
      kind: 'shield-saved',
      title: '🛡 Щит спас от понижения',
      description: `Прощённых поражений на 0 LP осталось: ${next.demotionShieldGames}`,
    }
  }
  return null
}

// ── Вспомогательное для UI ───────────────────────────────────────────────────

/** Короткая строка статуса ранга: «45 LP · до промо 55», «Промо Bo3: 1-0» … */
export function rankStatusLine(state: RankedState): string {
  if (state.promo) {
    const needed = promoWinsNeeded(state.promo.bestOf)
    const allowed = promoLossesAllowed(state.promo.bestOf)
    return `Промо Bo${state.promo.bestOf}: ${state.promo.wins}-${state.promo.losses} · нужно ${needed} победы, лимит поражений ${allowed}`
  }
  if (rankIndexOf(state.league, state.division) >= MAX_RANK_INDEX && state.lp >= LP_MAX) {
    return `${state.lp} LP · вершина лестницы`
  }
  return `${state.lp} LP · до промо-серии ${LP_MAX - state.lp}`
}
