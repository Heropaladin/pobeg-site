// ─── «Побег от Оли»: общие константы и формулы (клиент + сервер) ─────────────
// Лягушка ест слова (пару «русское — английское» игрок вспоминает сам), чтобы
// набрать сил и сбежать от Оли до её прихода. Приход Оли — локальная полночь
// игрока: один таймер на весь день, на каждое слово таймера нет.

// Норма слов 1-го дня забега (каждый следующий день +1 слово)
export const FROG_DAILY_BASE = 10

// XP за одно скормленное слово
export const FROG_XP_PER_WORD = 2

// Норма дня по номеру дня забега: день 1 → 10, день 2 → 11, день N → 9 + N
export function frogNormForDay(dayNumber: number): number {
  return FROG_DAILY_BASE + Math.max(1, Math.floor(dayNumber)) - 1
}

// Брейкпоинты эволюции: суммарное количество съеденных слов за забег,
// при котором лягушка переходит на следующую стадию
export const FROG_EVOLUTION_STEPS = [10, 50, 150, 400, 750, 1000]

// Стадии эволюции: титул и подпись. Сцена рисуется SVG-артом (frog-scene.tsx),
// стадия персонажа определяется индексом.
export interface FrogStage {
  min: number // сколько слов нужно съесть, чтобы попасть на стадию
  title: string // титул стадии
  desc: string // подпись эволюции
}

export const FROG_STAGES: FrogStage[] = [
  { min: 0, title: 'Головастик', desc: 'Малыш только начал путь' },
  { min: 10, title: 'Лягушонок', desc: 'Первые прыжки к свободе' },
  { min: 50, title: 'Прыгун', desc: 'Сильные лапки, дерзкий взгляд' },
  { min: 150, title: 'Болотный беглец', desc: 'В шляпе не-от-сыщешь' },
  { min: 400, title: 'Жаба-спринтер', desc: 'Мышцы, скорость, выносливость' },
  { min: 750, title: 'Великий квакун', desc: 'Болота трепещут' },
  { min: 1000, title: 'Легенда болот', desc: 'Корона — заслуженно' },
]

// Текущая стадия по количеству съеденных слов за забег
export function frogStageOf(totalWords: number): { index: number; stage: FrogStage } {
  let idx = 0
  for (let i = 0; i < FROG_STAGES.length; i++) {
    if (totalWords >= FROG_STAGES[i].min) idx = i
  }
  return { index: idx, stage: FROG_STAGES[idx] }
}

// Прогресс к следующему брейкпоинту эволюции (0..1); 1 — максимальная стадия
export function frogEvolutionProgress(totalWords: number): {
  from: number
  to: number
  progress: number
  nextAt: number | null
} {
  const idx = frogStageOf(totalWords).index
  if (idx >= FROG_STAGES.length - 1) {
    return { from: FROG_STAGES[idx].min, to: FROG_STAGES[idx].min, progress: 1, nextAt: null }
  }
  const from = FROG_STAGES[idx].min
  const to = FROG_EVOLUTION_STEPS[idx] // следующий брейкпоинт
  return { from, to, progress: Math.max(0, Math.min(1, (totalWords - from) / (to - from))), nextAt: to }
}

// ─── Локальные дни игрока (совпадает с логикой бипок) ────────────────────────
// Календарный день устройства игрока YYYY-MM-DD по смещению часового пояса.
// tzOffset = new Date().getTimezoneOffset() (UTC+7 = -420).
export function frogLocalDayKey(now: number, tzOffsetMinutes: number): string {
  const local = new Date(now - tzOffsetMinutes * 60_000)
  const y = local.getUTCFullYear()
  const m = String(local.getUTCMonth() + 1).padStart(2, '0')
  const d = String(local.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// Съеденное слово в списке «Словарный запас»
export interface FrogFedWord {
  ru: string
  en: string
  day: number // день забега, когда скормлено
}

// ─── Обряд воскрешения: игрок вспоминает слова погибшего забега ──────────────
// По одному слову вразнобой: dir RU2EN — показано русское, вводим английский;
// dir EN2RU — показано английское, вводим русский перевод. Верный ответ — слово
// спасено, ошибка — слово сгорает навсегда (его можно заново скормить позже).
export type FrogRitualDir = 'RU2EN' | 'EN2RU'

export interface FrogRitualWord {
  ru: string
  en: string
  dir: FrogRitualDir
}

// DTO обряда (сервер → клиент)
export interface FrogRitualDto {
  active: boolean // обряд идёт (total > 0)
  total: number // слов в обряде при старте
  asked: number // сколько слов уже предложено
  kept: number // сколько спасено (верные ответы)
  burned: number // сколько сгорело (ошибки)
  current: FrogRitualWord | null // слово, которое предлагается сейчас (null — очередь пуста)
}

export type FrogRitualStatus =
  | 'STARTED' // обряд начат (или продолжается)
  | 'SAVED' // верный ответ — слово спасено
  | 'BURNED' // ошибка — слово сгорело
  | 'VALIDATION_DOWN' // проверка недоступна — слово НЕ горит, ответ можно повторить
  | 'CANCELED' // обряд прерван игроком (спасённое/сгоревшее уже учтены)
  | 'RESURRECTED' // обряд завершён — лягушка воскрешена

export interface FrogRitualResult {
  status: FrogRitualStatus
  message: string
  state: FrogStateDto | null
  stats: import('./player').ServerStats | null
}

// DTO состояния лягушки (сервер → клиент)
export interface FrogStateDto {
  exists: boolean
  frogName: string
  alive: boolean
  dayNumber: number
  dailyNorm: number
  fedToday: number
  rationDone: boolean
  godUnlocked: boolean // god-кнопка «разблокировать»: дневной лимит снят
  totalWords: number
  escapes: number
  deaths: number
  bestTotalWords: number
  fedWords: FrogFedWord[]
  lastDayKey: string
  ritual: FrogRitualDto | null // активный обряд воскрешения (null — не идёт)
  serverNowMs: number
}

// Краткая сводка по лягушке для профиля игрока (сервер → клиент)
export interface FrogSummary {
  frogName: string
  alive: boolean
  dayNumber: number
  totalWords: number // сколько слов скормлено в текущем забеге
  bestTotalWords: number // рекорд забега (не сбрасывается)
  escapes: number
  deaths: number
}

// Результат кормления (сервер → клиент)
export type FrogFeedStatus =
  | 'FED' // слово скормлено
  | 'REPEAT' // это слово уже ели
  | 'INVALID_WORD' // слова не существует
  | 'BAD_PAIR' // перевод не подходит
  | 'JUNK' // ввод не похож на слово
  | 'VALIDATION_DOWN' // проверка недоступна, можно повторить
  | 'RATION_DONE' // дневная норма выполнена — больше не кормим
  | 'DEAD' // лягушка погибла — кормить нельзя
  | 'NOT_FOUND' // у игрока ещё нет лягушки

export interface FrogFeedResult {
  status: FrogFeedStatus
  message: string // готовый текст для реплики лягушки
  state: FrogStateDto | null
  stats: import('./player').ServerStats | null // обновлённый профиль (XP +2) при FED
}
