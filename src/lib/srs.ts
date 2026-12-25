// ─── Алгоритм SRS «ГалИНКИ»: уровни мастерства ─────────────────────────────────
// Интервальное повторение по ВРЕМЕНИ ОТВЕТА: ученик не оценивает себя сам,
// оценка ставится автоматически по задержке в миллисекундах:
//   Легко (<2 сек) · Нормально (2–5 сек) · Трудно (5–30 сек) · Опоздал (>30 сек).
//
// Вместо жёстких шагов — система УРОВНЕЙ МАСТЕРСТВА с накоплением очков:
//   Уровень 1 (30 сек) → 2 (5 мин) → 3 (30 мин) → 4 (2 часа) → 5 (12 часов)
//   → долгосрочное повторение (1 день → 3 → 7 → 16 дней…).
//   Легко: +3 очка, множитель интервала 1.5 · Нормально: +2, ×1.0 ·
//   Трудно: +1, ×0.8 · Опоздал/«Не знаю»: ошибка без жребия и случайностей:
//   — на каждом уровне нужно набрать ровно 10 очков (LEVEL_POINTS);
//   — первая ошибка СБРАСЫВАЕТ набранные очки слова в 0, уровень сохраняется;
//   — ошибка ПРИ НУЛЕ очков роняет уровень на 1 (не ниже 1), и на упавшем
//     уровне сразу даётся 6 очков: был «Уровень 3 · 0 очков» → стал
//     «Уровень 2 · 6 очков»;
//   — быстрая перепроверка через 30 секунд.
//   Набрал 10 очков → уровень +1, прогресс в 0. «Легко» не перескакивает
//   уровни — только копит очки и удлиняет интервал.
//
// Файл изоморфный: используется и на клиенте (тренажёр, оптимистичные
// обновления), и на сервере (/api/decks/[id]/answer — серверная правда).

/** Оценка ответа (по времени или кнопкой «Не знаю») */
export type SrsRating = 'again' | 'hard' | 'good' | 'easy'

/** Очки к уровню за скорость ответа */
export const RATING_POINTS: Record<Exclude<SrsRating, 'again'>, number> = { easy: 3, good: 2, hard: 1 }

/** Множитель интервала за скорость ответа (Новый интервал = Базовый × множитель) */
export const RATING_INTERVAL_FACTOR: Record<Exclude<SrsRating, 'again'>, number> = { easy: 1.5, good: 1.0, hard: 0.8 }

export const MAX_LEVEL = 5

/** Очки, нужные для перехода с уровня N — на КАЖДОМ уровне ровно 10 (у 5-го — для выпуска в долгосрочное повторение) */
export const LEVEL_POINTS: Record<number, number> = { 1: 10, 2: 10, 3: 10, 4: 10, 5: 10 }

/** Очки, с которых игрок продолжает упавший уровень: ошибка при нуле очков
 *  роняет уровень на 1, и на новом уровне сразу даётся 6 очков
 *  (был «Уровень 3 · 0 очков» → стал «Уровень 2 · 6 очков»). */
export const LAPSE_DROP_POINTS = 6

/** Базовые интервалы уровней, секунды: 30 с / 5 мин / 30 мин / 2 ч / 12 ч */
export const LEVEL_INTERVALS_SEC: Record<number, number> = { 1: 30, 2: 300, 3: 1800, 4: 7200, 5: 43200 }

/** Классическая схема после выпуска: 1 день → 3 → 7 → 16 → 35 → 70 → 140 (потолок 365) */
const REVIEW_SEQ_DAYS = [1, 3, 7, 16, 35, 70, 140]
export const MAX_INTERVAL_DAYS = 365

/** Интервал от суток и больше — слово в режиме «Повторение» */
export const REVIEW_INTERVAL_SEC = 86_400

/** Провал («Не знаю»/опоздание): быстрая перепроверка через 30 секунд */
export const RELEARN_DELAY_SEC = 30

const SEC_MS = 1000
const DAY_SEC = 86_400

export interface SrsFields {
  /** уровень мастерства 1–5 */
  masteryLevel: number
  /** очки, набранные к следующему уровню */
  levelProgress: number
  /** текущий интервал, СЕКУНДЫ (0 — новое; ≥ 86 400 — «Повторение») */
  srsInterval: number
  /** время следующего показа (epoch ms) */
  srsDue: number
}

/** Оценка по времени ответа + флаг «Не знаю» (мгновенный Again).
 *  Последняя графа «трудно» продлена до 30 секунд: медленный, но уверенный ответ
 *  (человек вспоминал, читал варианты) всё ещё приносит +1 очко — «Опоздал» только
 *  если ответа не было дольше 30 секунд. Порог «Опоздал» держится синхронным с
 *  TIMEOUT_MS тренажёра (см. src/components/duel/galinki-trainer.tsx). */
export function ratingFromLatency(elapsedMs: number, dontKnow: boolean): SrsRating {
  if (dontKnow) return 'again'
  if (elapsedMs > 30_000) return 'again' // опоздал
  if (elapsedMs > 5_000) return 'hard'
  if (elapsedMs > 2_000) return 'good'
  return 'easy'
}

/** Слово в режиме долгосрочного повторения? */
export function isReview(item: Pick<SrsFields, 'srsInterval'>): boolean {
  return item.srsInterval >= REVIEW_INTERVAL_SEC
}

/** Следующий интервал классической схемы: ближайший из 1/3/7/16/35/70/140 дней, дальше — удвоение до 365 */
function nextReviewIntervalSec(currentSec: number): number {
  const days = currentSec / DAY_SEC
  const next = REVIEW_SEQ_DAYS.find((d) => d > days + 0.001)
  const nextDays = next ?? Math.min(MAX_INTERVAL_DAYS, Math.round(days * 2))
  return nextDays * DAY_SEC
}

/**
 * Применяет оценку к карточке, возвращает новые SRS-поля.
 * Чистая функция — одинаковый результат на клиенте и сервере.
 * Ошибка («Не знаю»/опоздание) детерминирована, без жребия:
 * — если на слове были очки — они сбрасываются в 0, уровень сохраняется;
 * — если очков уже не было — уровень падает на 1 (не ниже 1), и на упавшем
 *   уровне сразу даётся LAPSE_DROP_POINTS очков.
 */
export function applySrs(item: SrsFields, rating: SrsRating, nowMs: number): SrsFields {
  // ── Провал: сброс очков (первая ошибка) или падение уровня (ошибка при нуле) ──
  if (rating === 'again') {
    const atZero = item.levelProgress <= 0
    const dropped = atZero && item.masteryLevel > 1
    const level = dropped ? item.masteryLevel - 1 : item.masteryLevel
    return {
      masteryLevel: level,
      levelProgress: dropped ? LAPSE_DROP_POINTS : 0,
      srsInterval: LEVEL_INTERVALS_SEC[level] ?? LEVEL_INTERVALS_SEC[1],
      srsDue: nowMs + RELEARN_DELAY_SEC * SEC_MS,
    }
  }

  // ── Долгосрочное повторение: классическая схема интервалов ──
  if (isReview(item)) {
    const intervalSec = nextReviewIntervalSec(item.srsInterval)
    return { masteryLevel: item.masteryLevel, levelProgress: item.levelProgress, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
  }

  // ── Обучение: очки к уровню + интервал = базовый уровня × множитель скорости ──
  const points = RATING_POINTS[rating]
  const factor = RATING_INTERVAL_FACTOR[rating]
  const progress = item.levelProgress + points
  const threshold = LEVEL_POINTS[item.masteryLevel] ?? 25

  if (progress >= threshold) {
    // Порог набран: 1–4 уровни — переход вверх (прогресс в 0)…
    if (item.masteryLevel < MAX_LEVEL) {
      const level = item.masteryLevel + 1
      const intervalSec = Math.round((LEVEL_INTERVALS_SEC[level] ?? LEVEL_INTERVALS_SEC[1]) * factor)
      return { masteryLevel: level, levelProgress: 0, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
    }
    // …а 5-й уровень — выпуск в долгосрочное повторение (1 день)
    const intervalSec = REVIEW_SEQ_DAYS[0] * DAY_SEC
    return { masteryLevel: item.masteryLevel, levelProgress: 0, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
  }

  const intervalSec = Math.round((LEVEL_INTERVALS_SEC[item.masteryLevel] ?? LEVEL_INTERVALS_SEC[1]) * factor)
  return { masteryLevel: item.masteryLevel, levelProgress: progress, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
}

/** Подпись уровня для интерфейса: «Уровень 1», «Повторение» */
export function levelLabel(item: Pick<SrsFields, 'masteryLevel' | 'srsInterval'>): string {
  if (isReview(item)) return 'Повторение'
  return `Уровень ${item.masteryLevel}`
}

/**
 * Начисление готовых очков БЕЗ оценки скорости — для систем вне тренажёра:
 * верный повтор в «Побеге» даёт +1 балл, система с большей наградой передаёт
 * больше (тренажёр «ГалИНКИ» пишет в прогресс сам, через applySrs).
 * Логика порогов как в applySrs, но интервал растёт по базовому уровню ×1.
 */
export function applyPoints(item: SrsFields, points: number, nowMs: number): SrsFields {
  if (isReview(item)) {
    const intervalSec = nextReviewIntervalSec(item.srsInterval)
    return { masteryLevel: item.masteryLevel, levelProgress: item.levelProgress, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
  }
  const progress = item.levelProgress + Math.max(0, points)
  const threshold = LEVEL_POINTS[item.masteryLevel] ?? 25
  if (progress >= threshold) {
    if (item.masteryLevel < MAX_LEVEL) {
      const level = item.masteryLevel + 1
      const intervalSec = LEVEL_INTERVALS_SEC[level] ?? LEVEL_INTERVALS_SEC[1]
      return { masteryLevel: level, levelProgress: 0, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
    }
    const intervalSec = REVIEW_SEQ_DAYS[0] * DAY_SEC // выпуск в долгосрочное повторение
    return { masteryLevel: item.masteryLevel, levelProgress: 0, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
  }
  const intervalSec = LEVEL_INTERVALS_SEC[item.masteryLevel] ?? LEVEL_INTERVALS_SEC[1]
  return { masteryLevel: item.masteryLevel, levelProgress: progress, srsInterval: intervalSec, srsDue: nowMs + intervalSec * SEC_MS }
}

/**
 * Провал вне тренажёра (ошибка повтора в «Побеге»): как applySrs('again') —
 * очки в ноль (или уровень −1 и 6 очков при нуле), перепроверка через 30 секунд.
 */
export function punishLapse(item: SrsFields): SrsFields {
  return applySrs(item, 'again', Date.now())
}

/** Прогресс уровня для полоски: { набрано, нужно } (null — режим «Повторение», полоска не нужна) */
export function masteryProgress(item: Pick<SrsFields, 'masteryLevel' | 'levelProgress' | 'srsInterval'>): { done: number; need: number } | null {
  if (isReview(item)) return null
  return { done: Math.min(item.levelProgress, LEVEL_POINTS[item.masteryLevel] ?? 25), need: LEVEL_POINTS[item.masteryLevel] ?? 25 }
}

/** Человеческий срок до показа: «через 30 сек», «через 5 мин», «через 1 ч», «через 2 дня» */
export function dueLabel(dueMs: number, nowMs: number): string {
  const diff = dueMs - nowMs
  if (diff <= 0) return 'пора повторить'
  const sec = Math.round(diff / 1000)
  if (sec < 60) return `через ${sec} сек`
  const min = Math.round(sec / 60)
  if (min < 60) return `через ${min} мин`
  const hours = Math.round(min / 60)
  if (hours < 24) return `через ${hours} ч`
  const days = Math.round(hours / 24)
  return `через ${days} дн`
}
