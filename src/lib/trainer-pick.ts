// ─── Адаптивный выбор задания для тренажёров ──────────────────────────────────
// «Ошибаются чаще — попадается чаще»: вес задания растёт с числом ошибок и
// всплеском после свежей ошибки; только что показанные не повторяются подряд.

export interface TrainerStatLike {
  wrong: number
  correct: number
  lastWrongAt?: string | null
}

// Вес: 1 за само задание + до +3 за накопленные ошибки + до +2 за свежую ошибку
export function trainerWeight(stat: TrainerStatLike | undefined, nowMs: number): number {
  if (!stat) return 1
  const wrong = Math.min(5, Math.max(0, Math.floor(stat.wrong)))
  let w = 1 + wrong * 0.6
  if (stat.lastWrongAt) {
    const age = nowMs - Date.parse(stat.lastWrongAt)
    if (Number.isFinite(age)) {
      const hours = age / 3_600_000
      if (hours < 1) w += 2
      else if (hours < 24) w += 1
    }
  }
  return w
}

/**
 * Выбрать следующий элемент: с шансом ~60% — только среди «слабых» (с ошибками),
 * иначе среди всех; вес — trainerWeight. Свежепоказанные (recentKeys) исключаются,
 * если есть из чего выбрать.
 */
export function pickTrainerItem<T extends { key: string }>(
  items: T[],
  stats: Map<string, TrainerStatLike>,
  recentKeys: string[],
  rnd: () => number = Math.random,
): T | null {
  if (items.length === 0) return null
  const nowMs = Date.now()
  const recent = new Set(recentKeys.slice(-Math.min(3, items.length - 1)))
  const pool = items.filter((x) => !recent.has(x.key))
  const candidates = pool.length > 0 ? pool : items

  const weak = candidates.filter((x) => (stats.get(x.key)?.wrong ?? 0) > 0)
  const useWeak = weak.length > 0 && rnd() < 0.6
  const finalPool = useWeak ? weak : candidates

  const weights = finalPool.map((x) => trainerWeight(stats.get(x.key), nowMs))
  const total = weights.reduce((a, b) => a + b, 0)
  let roll = rnd() * total
  for (let i = 0; i < finalPool.length; i++) {
    roll -= weights[i]
    if (roll <= 0) return finalPool[i]
  }
  return finalPool[finalPool.length - 1]
}
