// ─── Алгоритм SRS «ГалИНКИ» ─────────────────────────────────────────────────────
// Интервальное повторение по ВРЕМЕНИ ОТВЕТА: ученик не оценивает себя сам,
// оценка ставится автоматически по задержке в миллисекундах:
//   Again (>10 сек или «Не знаю») / Hard (5–10 сек) / Good (2–5 сек) / Easy (<2 сек).
//
// Шаги обучения (защита от «ложного лёгкого» — слово не улетает на день вперёд,
// если его только что показали):
//   Шаг 1 — 30 секунд → Шаг 2 — 5 минут → Шаг 3 — 1 час → Review (1 день).
//   Again сбрасывает слово в Шаг 1 (из Review — через is_relearning);
//   Hard держит слово на текущем шаге;
//   Good ведёт на шаг вперёд (3 → Review);
//   Easy заблокирован до Шага 3: на первых шагах максимум — Good.
//
// Файл изоморфный: используется и на клиенте (тренажёр, оптимистичные
// обновления), и на сервере (/api/decks/[id]/answer — серверная правда).

/** Оценка ответа (по времени или кнопкой «Не знаю») */
export type SrsRating = 'again' | 'hard' | 'good' | 'easy'

/** Шаги обучения в секундах: Шаг 1 — 30 с, Шаг 2 — 5 мин, Шаг 3 — 1 час */
export const STEP_DELAYS_SEC: Record<number, number> = { 1: 30, 2: 300, 3: 3600 }

/** learning_step: 0 — новое слово, 1–3 — шаги обучения, 4 — долгосрочное повторение */
export const REVIEW_STEP = 4

/** Срок показа после выпуска в Review (дни) */
export const GRADUATE_INTERVAL_DAYS = 1
/** Срок после Easy на Шаге 3 (мгновенный выпуск «с лёгкостью») */
export const EASY_GRADUATE_INTERVAL_DAYS = 3
/** Провал из Review: интервал сжимается до 70% (минимум 1 день) */
const LAPSE_INTERVAL_FACTOR = 0.7
/** Потолок интервала, дни */
export const MAX_INTERVAL_DAYS = 365

const DAY_MS = 86_400_000

export interface SrsFields {
  /** 0 — новое, 1–3 — шаги обучения, 4 — Review */
  learningStep: number
  /** слово провалилось из Review и заново идёт по шагам */
  isRelearning: boolean
  /** текущий интервал долгосрочного повторения, дни */
  srsInterval: number
  /** время следующего показа (epoch ms) */
  srsDue: number
}

/** Оценка по времени ответа + флаг «Не знаю» (мгновенный Again) */
export function ratingFromLatency(elapsedMs: number, dontKnow: boolean): SrsRating {
  if (dontKnow) return 'again'
  if (elapsedMs > 10_000) return 'again' // опоздал
  if (elapsedMs > 5_000) return 'hard'
  if (elapsedMs > 2_000) return 'good'
  return 'easy'
}

function stepDue(step: number, nowMs: number): number {
  return nowMs + (STEP_DELAYS_SEC[step] ?? STEP_DELAYS_SEC[1]) * 1000
}

/**
 * Применяет оценку к карточке, возвращает новые SRS-поля.
 * Чистая функция — одинаковый результат на клиенте и сервере.
 */
export function applySrs(item: SrsFields, rating: SrsRating, nowMs: number): SrsFields {
  const inReview = item.learningStep >= REVIEW_STEP && !item.isRelearning

  // Again: сброс в Шаг 1 (30 секунд). Провал из Review — флаг relearning,
  // прежний интервал сжимается, чтобы после переучивания не вернуться на тот же срок
  if (rating === 'again') {
    return {
      learningStep: 1,
      isRelearning: inReview || item.isRelearning,
      srsInterval: inReview ? Math.max(1, Math.round((item.srsInterval || 1) * LAPSE_INTERVAL_FACTOR)) : item.srsInterval,
      srsDue: stepDue(1, nowMs),
    }
  }

  // Easy заблокирован до Шага 3: на Шагах 1–2 (и у новых слов) максимум — Good
  const eff: SrsRating = rating === 'easy' && item.learningStep < 3 ? 'good' : rating

  // Слово в цепочке обучения (новое / Шаги 1–3 / relearning)
  if (item.learningStep < REVIEW_STEP || item.isRelearning) {
    // Новое слово (0) после первого ответа входит в Шаг 1 (30 секунд):
    // даже «лёгкий» ответ не уводит его сразу в долгий срок
    const fresh = item.learningStep === 0
    const step = fresh ? 1 : item.learningStep

    // Hard: остаётся на текущем шаге с задержкой этого шага
    if (eff === 'hard') {
      return { learningStep: step, isRelearning: item.isRelearning, srsInterval: item.srsInterval, srsDue: stepDue(step, nowMs) }
    }

    // Good / Easy(на Шаге 3): шаг вперёд; с Шага 3 — выпуск в Review
    const graduate = eff === 'easy' && step === 3
    if (step === 3 || graduate) {
      const interval = item.isRelearning
        ? Math.max(1, item.srsInterval || 1) // после провала — уже сжатый интервал
        : graduate
          ? EASY_GRADUATE_INTERVAL_DAYS
          : Math.max(GRADUATE_INTERVAL_DAYS, item.srsInterval || GRADUATE_INTERVAL_DAYS)
      return { learningStep: REVIEW_STEP, isRelearning: false, srsInterval: interval, srsDue: nowMs + interval * DAY_MS }
    }

    const next = fresh ? 1 : step + 1
    return { learningStep: next, isRelearning: item.isRelearning, srsInterval: item.srsInterval, srsDue: stepDue(next, nowMs) }
  }

  // Review: интервал растёт по оценке (Hard чуть-чуть, Good вдвое, Easy в 2.5 раза)
  const iv = Math.max(1, item.srsInterval || 1)
  const nextIv =
    eff === 'easy'
      ? Math.min(MAX_INTERVAL_DAYS, Math.round(iv * 2.5))
      : eff === 'good'
        ? Math.min(MAX_INTERVAL_DAYS, Math.round(iv * 2))
        : Math.max(1, Math.round(iv * 1.2))
  return { learningStep: REVIEW_STEP, isRelearning: false, srsInterval: nextIv, srsDue: nowMs + nextIv * DAY_MS }
}

/** Подпись шага для интерфейса: «Новое», «Шаг 1/3», «Повторение», «Повторение · шаг 1/3» */
export function stepLabel(item: Pick<SrsFields, 'learningStep' | 'isRelearning'>): string {
  if (item.learningStep >= REVIEW_STEP && !item.isRelearning) return 'Повторение'
  if (item.learningStep >= 1) return item.isRelearning ? `Повторение · шаг ${item.learningStep}/3` : `Шаг ${item.learningStep}/3`
  return item.isRelearning ? 'Повторение' : 'Новое'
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
