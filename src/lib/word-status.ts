// ─── Статусы слова в едином словаре игрока (цветовые подсветки) ─────────────────
// Единый прогресс слова (WordProgress, src/lib/server/word-progress.ts) красит
// слова в словаре курса:
//   gray    — слово ещё вообще не изучалось (прогресса нет)
//   green   — оттренировано, время повтора ещё НЕ пришло («выучено, отдыхает»):
//             слово, которое надо повторить через 24 часа, светится зелёным,
//             пока эти 24 часа не пройдут
//   yellow  — время повтора пришло (srsDue <= сейчас) — «пора повторить»
//   red     — проблемное: ошибок много, они не «отработаны» верными ответами
//
// Приоритет: red > yellow > green > gray. Красный сам «лечится», когда игрок
// отвечает верно (corrects догоняют mistakes) — слово не остаётся красным навсегда.
//
// Файл изоморфный: используется в словаре курса (words-deck-dialog) и доступен
// серверу для возможных серверных группировок.

export type WordStatus = 'new' | 'due' | 'ok' | 'problem'

export const WORD_STATUS_LABEL: Record<WordStatus, string> = {
  new: 'Новое',
  due: 'Пора повторить',
  ok: 'Изучено',
  problem: 'Много ошибок',
}

// Столько ошибок достаточно, чтобы слово считалось проблемным…
export const PROBLEM_MISTAKES = 3
// …и верных ответов должно быть вдвое меньше ошибок, чтобы «лечиться»:
// 3 ошибки прощаются после 6 верных.
export function isProblemWord(mistakes: number, corrects: number): boolean {
  return mistakes >= PROBLEM_MISTAKES && mistakes >= Math.floor(corrects / 2)
}

export interface WordProgressFields {
  /** прогресса нет вообще (серый) */
  hasProgress: boolean
  /** epoch ms следующего повтора (null — не изучалось) */
  srsDue: number | null
  mistakes: number
  corrects: number
}

export function wordStatusOf(p: WordProgressFields, nowMs: number): WordStatus {
  if (!p.hasProgress) return 'new'
  if (isProblemWord(p.mistakes, p.corrects)) return 'problem'
  if (p.srsDue !== null && p.srsDue <= nowMs) return 'due'
  return 'ok'
}

/** Tailwind-класс цветного маркера статуса (точка слева от слова) */
export const WORD_STATUS_DOT: Record<WordStatus, string> = {
  new: 'bg-gray-300',
  ok: 'bg-emerald-500',
  due: 'bg-amber-400',
  problem: 'bg-red-500',
}

/** Tailwind-класс лёгкой подложки строки по статусу */
export const WORD_STATUS_ROW: Record<WordStatus, string> = {
  new: '',
  ok: 'bg-emerald-50/50',
  due: 'bg-amber-50/60',
  problem: 'bg-red-50/50',
}

/** Tailwind-класс левого бордера строки по статусу (пустой для «новых») */
export const WORD_STATUS_BORDER: Record<WordStatus, string> = {
  new: 'border-transparent',
  ok: 'border-emerald-300',
  due: 'border-amber-400',
  problem: 'border-red-400',
}

/** Ключ статуса для быстрых фильтров-чипов словаря */
export const ALL_WORD_STATUSES: WordStatus[] = ['due', 'problem', 'new', 'ok']
