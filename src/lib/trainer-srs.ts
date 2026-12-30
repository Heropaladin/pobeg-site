// ─── Интервальное повторение (SRS) для тренажёров ────────────────────────────
// Единый словарь прогресса в localStorage под ключом trainer_srs_progress:
//   { [id элемента]: { level, cooldown, isUnlocked } }
// level задаёт вес при взвешенном выборе и кулдаун после показа
// (SRS_LEVEL_TABLE). «Новичков» (isUnlocked && level === 0) в активном пуле
// не больше SRS_MAX_NEWBIES — новые элементы разблокируются порциями по мере
// запоминания, даже если выбраны все ряды/времена.
//
// Учёт раунда:
//   • верный ответ с первой попытки (без подсказки и красной подсветки) →
//     level + 1 (максимум 4), кулдаун по таблице нового уровня (±1 разброс);
//   • ошибка (красная подсветка) или подсказка (Пробел) → раунд ошибочный:
//     уровень 0–2 сбрасывается в 0, уровень 3–4 понижается до 1, кулдаун
//     по таблице нового уровня (элемент вернётся через 2–3 хода);
//   • пропуск «Другой символ» → уровень не меняется, кулдаун 2.
//
// Выбор следующего элемента (pickSrsItem): кандидаты — разблокированные
// с кулдауном 0 и не показанные только что; если таких нет — элемент
// с минимальным кулдауном; между кандидатами — взвешенный случайный выбор
// по уровню. Кулдауны всего пула уменьшаются на 1 каждый ход
// (tickSrsCooldowns — его вызывает компонент перед выбором).

export interface SrsEntry {
  /** Уровень: 0 — новый/сложный … 4 — выучен */
  level: number
  /** Сколько ходов ещё пропустить до следующего показа */
  cooldown: number
  /** Введён ли элемент в активный пул изучения */
  isUnlocked: boolean
}

export type SrsProgress = Record<string, SrsEntry>

/** Исход раунда: верный ответ с первой попытки / ошибка или подсказка / пропуск */
export type SrsOutcome = 'correct' | 'mistake' | 'skip'

/** Форма серверной статистики тренажёра (верные/неверные ответы) */
export interface TrainerStatLike {
  wrong: number
  correct: number
  lastWrongAt?: string | null
}

/** Ключ единого словаря прогресса в localStorage */
export const SRS_LS_KEY = 'trainer_srs_progress'

/** Максимум одновременных «новичков» (isUnlocked && level === 0) в выбранном пуле */
export const SRS_MAX_NEWBIES = 5

/** Таблица уровней: вес при выборе и кулдаун (в ходах) после показа */
export const SRS_LEVEL_TABLE: ReadonlyArray<{ weight: number; cooldown: number }> = [
  { weight: 50, cooldown: 2 }, // 0 — новый / забытый
  { weight: 25, cooldown: 6 }, // 1 — в процессе
  { weight: 10, cooldown: 15 }, // 2 — знакомый
  { weight: 3, cooldown: 35 }, // 3 — хорошо изучен
  { weight: 1, cooldown: 70 }, // 4 — выучен
]

export const SRS_LEVEL_LABELS = ['Новый', 'В процессе', 'Знакомый', 'Хорошо изучен', 'Выучен'] as const

const SRS_MAX_LEVEL = SRS_LEVEL_TABLE.length - 1

const DEFAULT_ENTRY: SrsEntry = { level: 0, cooldown: 0, isUnlocked: false }

function clampInt(raw: unknown, min: number, max: number): number {
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

/** Запись элемента (или дефолт: новый, без кулдауна, вне активного пула) */
export function srsEntryOf(progress: SrsProgress, id: string): SrsEntry {
  return progress[id] ?? DEFAULT_ENTRY
}

/** Прочитать словарь прогресса из localStorage (безопасно на сервере и при мусоре) */
export function loadSrsProgress(): SrsProgress {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SRS_LS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, Partial<SrsEntry>>
    const out: SrsProgress = {}
    for (const [id, e] of Object.entries(parsed)) {
      if (!e || typeof e !== 'object') continue
      out[id] = {
        level: clampInt(e.level, 0, SRS_MAX_LEVEL),
        cooldown: clampInt(e.cooldown, 0, 99_999),
        isUnlocked: e.isUnlocked === true,
      }
    }
    return out
  } catch {
    return {}
  }
}

/** Сохранить словарь прогресса в localStorage (ошибки квоты игнорируем) */
export function saveSrsProgress(progress: SrsProgress): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SRS_LS_KEY, JSON.stringify(progress))
  } catch {
    // ignore
  }
}

/**
 * Ход: у всех элементов пула кулдаун −1 (не ниже 0). Вызывается перед каждым
 * выбором следующего элемента — «кулдаун считается в ходах тренировки».
 */
export function tickSrsCooldowns(progress: SrsProgress, poolIds: readonly string[]): SrsProgress {
  let out: SrsProgress | null = null
  for (const id of poolIds) {
    const e = progress[id]
    if (e && e.cooldown > 0) {
      if (!out) out = { ...progress }
      out[id] = { ...e, cooldown: e.cooldown - 1 }
    }
  }
  return out ?? progress
}

/**
 * Лимит «новичков»: элементов с isUnlocked && level === 0 в пуле — не больше
 * SRS_MAX_NEWBIES. Если их меньше, а в пуле есть заблокированные элементы —
 * разблокируем следующие по порядку пула, пока лимит не заполнится.
 */
export function syncSrsUnlocks(progress: SrsProgress, poolIds: readonly string[]): SrsProgress {
  let newbies = 0
  for (const id of poolIds) {
    const e = progress[id]
    if (e && e.isUnlocked && e.level === 0) newbies++
  }
  if (newbies >= SRS_MAX_NEWBIES) return progress
  const out: SrsProgress = { ...progress }
  for (const id of poolIds) {
    if (newbies >= SRS_MAX_NEWBIES) break
    const e = out[id]
    if (e && e.isUnlocked) continue
    out[id] = { ...(e ?? DEFAULT_ENTRY), isUnlocked: true }
    newbies++
  }
  return out
}

/** Взвешенный случайный выбор (веса — по уровню из SRS_LEVEL_TABLE) */
function weightedPick<T>(candidates: T[], weights: number[], rnd: () => number): T {
  const total = weights.reduce((a, b) => a + b, 0)
  let roll = rnd() * total
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i]
    if (roll <= 0) return candidates[i]
  }
  return candidates[candidates.length - 1]
}

/**
 * Следующий элемент тренажёра:
 *   1) пул уже отфильтрован по настройкам (ряды/времена) — приходит аргументом;
 *   2) кулдауны пула уже уменьшены на ход (tickSrsCooldowns у вызывающего);
 *   3) кандидаты — isUnlocked и cooldown === 0, без только что показанного;
 *   4) защита от пустого списка: если кандидатов нет, берём элемент
 *      с наименьшим кулдауном (по-прежнему без последнего показанного,
 *      чтобы один и тот же элемент не выпадал два раза подряд);
 *   5) взвешенный случайный выбор по уровню.
 */
export function pickSrsItem<T extends { key: string }>(
  pool: readonly T[],
  progress: SrsProgress,
  lastKey: string | null = null,
  rnd: () => number = Math.random,
): T | null {
  if (pool.length === 0) return null
  let base = pool.filter((x) => srsEntryOf(progress, x.key).isUnlocked)
  if (base.length === 0) base = [...pool] // защита: разблокировка — обязанность вызывающего
  let candidates = base.filter((x) => x.key !== lastKey && srsEntryOf(progress, x.key).cooldown === 0)
  if (candidates.length === 0) {
    let rest = base.filter((x) => x.key !== lastKey)
    if (rest.length === 0) rest = base // пул из одного элемента — показываем его
    let minCd = Number.POSITIVE_INFINITY
    for (const x of rest) minCd = Math.min(minCd, srsEntryOf(progress, x.key).cooldown)
    candidates = rest.filter((x) => srsEntryOf(progress, x.key).cooldown === minCd)
  }
  const weights = candidates.map((x) => SRS_LEVEL_TABLE[srsEntryOf(progress, x.key).level]?.weight ?? 1)
  return weightedPick(candidates, weights, rnd)
}

/** Случайный разброс кулдауна ±1, чтобы элементы не синхронизировались */
function cooldownSpread(rnd: () => number): number {
  const roll = rnd()
  if (roll < 1 / 3) return -1
  if (roll > 2 / 3) return 1
  return 0
}

/** Верный ответ с первой попытки: level+1 (максимум 4), кулдаун по таблице ±1 */
export function applySrsSuccess(progress: SrsProgress, id: string, rnd: () => number = Math.random): SrsProgress {
  const e = srsEntryOf(progress, id)
  const level = Math.min(SRS_MAX_LEVEL, e.level + 1)
  const cooldown = Math.max(1, SRS_LEVEL_TABLE[level].cooldown + cooldownSpread(rnd))
  return { ...progress, [id]: { ...e, level, cooldown } }
}

/** Ошибка или подсказка: уровень 0–2 → 0, уровень 3–4 → 1; кулдаун по таблице ±1 */
export function applySrsMistake(progress: SrsProgress, id: string, rnd: () => number = Math.random): SrsProgress {
  const e = srsEntryOf(progress, id)
  const level = e.level >= 3 ? 1 : 0
  const cooldown = Math.max(1, SRS_LEVEL_TABLE[level].cooldown + cooldownSpread(rnd))
  return { ...progress, [id]: { ...e, level, cooldown } }
}

/** Пропуск («Другой символ»): уровень не меняется, небольшой кулдаун 2 */
export function applySrsSkip(progress: SrsProgress, id: string): SrsProgress {
  const e = srsEntryOf(progress, id)
  return { ...progress, [id]: { ...e, cooldown: 2 } }
}
