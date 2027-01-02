// ─── «Побег от Оли»: общие константы и формулы (клиент + сервер) ─────────────
// Лягушка ест слова (пару «русское — английское» игрок вспоминает сам), чтобы
// набрать сил и сбежать от Оли до её прихода. Приход Оли — локальная полночь
// игрока: один таймер на весь день, на каждое слово таймера нет.

// ── Рацион дня (игрок настраивает сам, по умолчанию 10 повторных + 3 новых) ──
// Повторы: лягушка предлагает слова ИЗ СПИСКА ИГРОКА (рандомно), игрок вводит
// перевод; верный ответ — повтор засчитан, ошибка — слово не считается,
// лягушка даёт ДРУГОЕ слово (ошибочное вернётся раньше — и на следующий день
// в первую очередь). Новые: игрок сам вводит новые пары (как раньше).
export const FROG_DEFAULT_REPEAT_GOAL = 10
export const FROG_DEFAULT_NEW_WORDS_GOAL = 3

// Стартовый день НОВОГО забега (bootstrap): первые 10 слов — только НОВЫЕ, без
// повторений (нечего повторять — повторная часть рациона закрыта сама). Когда
// стартовый день выполнен и закрыт, цели переключаются на FROG_DEFAULT_*.
export const FROG_BOOTSTRAP_REPEAT_GOAL = 0
export const FROG_BOOTSTRAP_NEW_WORDS_GOAL = 10

// XP: за новое скормленное слово и за верный повтор (меньше — чтобы гринд
// повторов одного слова не обогащал быстрее кормления)
export const FROG_XP_PER_WORD = 2
export const FROG_XP_PER_REPEAT = 1

// Норма дня по целям игрока: повторные + новые
export function frogDailyNormOf(repeatGoal: number, newWordsGoal: number): number {
  return Math.max(0, Math.floor(repeatGoal)) + Math.max(0, Math.floor(newWordsGoal))
}

// Интервал повторения (в днях) по длине серии верных ответов — система ГалИНКИ:
// отвечаешь верно — слово показывают РЕЖЕ (1 → 2 → 4 → 8 → 16 дней), ошибаешься —
// серия обнуляется и слово возвращается уже завтра.
export function frogRepeatIntervalDays(streak: number): number {
  const s = Math.max(0, Math.floor(streak))
  return Math.min(16, Math.max(1, 2 ** (s - 1)))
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

// Съеденное слово в списке «Словарный запас».
// ВНИМАНИЕ: поле `en` исторически означает «слово на ИЗУЧАЕМОМ языке» (для лягушки
// с японским тут будет японское слово) — ключ сохранён ради совместимости старых
// записей JSON; в интерфейсе подпись берётся из языка лягушки.
export interface FrogFedWord {
  ru: string
  en: string
  day: number // день забега, когда скормлено
  // Статистика повторов (система ГалИНКИ, поля опциональные для старых записей):
  // c — верных повторов; w — ошибок; streak — текущая серия верных;
  // due — номер дня забега, с которого слово снова стоит показать;
  // last — номер дня забега, когда слово последний раз показывалось в повторении
  // (для честной ротации: давно не показанные слова поднимаются в приоритете).
  c?: number
  w?: number
  streak?: number
  due?: number
  last?: number
}

// Слово, предъявленное в ежедневном повторении (сервер → клиент)
export type FrogRepeatDir = 'RU2EN' | 'EN2RU'

export interface FrogRepeatWord {
  ru: string
  en: string // слово на изучаемом языке (см. FrogFedWord.en)
  dir: FrogRepeatDir // RU2EN — показано русское, вводим перевод; EN2RU — наоборот
}

// ─── Обряд воскрешения: игрок вспоминает слова погибшего забега ──────────────
// По одному слову вразнобой: dir RU2EN — показано русское, вводим английский;
// dir EN2RU — показано английское, вводим русский перевод. Верный ответ — слово
// спасено, ошибка — слово сгорает навсегда (его можно заново скормить позже).
export type FrogRitualDir = 'RU2EN' | 'EN2RU'

export interface FrogRitualWord {
  ru: string
  en: string // слово на изучаемом языке (см. FrogFedWord.en)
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

// DTO состояния лягушки (сервер → клиент). У игрока НЕСКОЛЬКО лягушек —
// каждая ведёт свой забег; lang/emoji/color — язык и кастомизация иконки.
export interface FrogStateDto {
  exists: boolean
  frogId: string
  frogName: string
  lang: string // код языка изучения (en | es | ja | …)
  emoji: string // кастом-эмодзи иконки
  color: string // кастом-цвет кружка иконки (hex или '')
  alive: boolean
  dayNumber: number
  dailyNorm: number // repeatGoal + newWordsGoal — для совместимости/отображения
  repeatGoal: number // сколько верных повторов в день нужно (настройка игрока)
  newWordsGoal: number // сколько новых слов в день (настройка игрока)
  fedToday: number // скормлено НОВЫХ слов сегодня
  repeatedToday: number // верных повторов сегодня
  repeatNow: FrogRepeatWord | null // слово, предъявленное для повторения
  repeatsDone: boolean // повторы на сегодня выполнены (или список пуст)
  rationDone: boolean // весь рацион дня закрыт (повторы + новые)
  godUnlocked: boolean // god-кнопка «разблокировать»: дневной лимит снят
  totalWords: number
  escapes: number
  deaths: number
  bestTotalWords: number
  fedWords: FrogFedWord[]
  lastDayKey: string
  ritual: FrogRitualDto | null // активный обряд воскрешения (null — не идёт)
  extendMinutes: number // разовая отсрочка полуночи (компенсация сбоев сервера)
  serverNowMs: number
}

// Краткая сводка по лягушке для профиля/переключателя (сервер → клиент)
export interface FrogSummary {
  frogId: string
  frogName: string
  lang: string
  emoji: string
  color: string
  alive: boolean
  dayNumber: number
  fedToday: number
  repeatedToday: number
  repeatGoal: number
  newWordsGoal: number
  dailyNorm: number
  totalWords: number // сколько слов скормлено в текущем забеге
  bestTotalWords: number // рекорд забега (не сбрасывается)
  escapes: number
  deaths: number
  /** God-режим: дневной лимит снят (кнопка «снять лимит» уже нажата) */
  godUnlocked?: boolean
}

// Строка очереди проверки слов (сервер → клиент, полл статусов)
export type FrogCheckStatus =
  | 'PENDING' // в очереди — ждёт своей проверки
  | 'CHECKING' // проверяется прямо сейчас
  | 'VALID' // пара принята — слово докормлено лягушке (+2 XP)
  | 'DUPLICATE' // это слово уже ели
  | 'INVALID' // слова не существует / имя собственное / не начальная форма
  | 'BAD_PAIR' // перевод не подходит
  | 'JUNK' // ввод не похож на слово
  | 'DOWN' // проверка недоступна — можно повторить

export interface FrogCheckDto {
  id: string
  ru: string
  word: string
  status: FrogCheckStatus
  note: string
  createdAt: string
}

// Результат сдачи пары в очередь (мгновенный ответ без ожидания проверки)
export interface FrogQueueSubmitResult {
  ok: boolean
  queued: FrogCheckDto[] // пары, вставшие в очередь
  rejected: { a: string; b: string; status: FrogCheckStatus; message: string }[] // сразу отклонённые (повтор/мусор/рацион…)
  message: string
  state: FrogStateDto | null
  stats: import('./player').ServerStats | null
}

// Результат кормления (старый синхронный поток удалён — кормление теперь идёт
// через очередь FrogWordCheck: см. FrogCheckDto / FrogQueueSubmitResult выше).

// ─── Ежедневное повторение слов (повторная часть рациона) ─────────────────
// Лягушка сама предлагает слово из списка игрока (проблемные — чаще), игрок
// вводит перевод (в любую сторону). Верный ответ — +1 к повторам дня, XP и
// слово показывается реже (система ГалИНКИ). Ошибка — повтор НЕ засчитывается,
// лягушка даёт ДРУГОЕ слово (ошибочное вернётся раньше — и завтра в первую
// очередь). Пропуск — без штрафа, слово вернётся позже в этом же дне.
export type FrogRepeatStatus =
  | 'STARTED' // слово предъявлено (или предъявлено следующее)
  | 'CORRECT' // верный ответ — повтор засчитан
  | 'WRONG' // ошибка — дано другое слово, верный ответ показан
  | 'SKIPPED' // пропущено — дано другое слово, без штрафа
  | 'DONE' // повторы на сегодня выполнены
  | 'EMPTY' // в словаре нет ни одного слова — повторять нечего
  | 'RATION_DONE' // весь рацион дня закрыт — ждём Олю
  | 'DEAD' // лягушка погибла — повторения нет

export interface FrogRepeatResult {
  status: FrogRepeatStatus
  message: string
  wasCorrect: boolean | null // для CORRECT/WRONG — верность введённого ответа
  expected: string | null // верный ответ (показывается при ошибке)
  word: FrogRepeatWord | null // слово, предъявленное СЕЙЧАС (после действия)
  state: FrogStateDto | null
  stats: import('./player').ServerStats | null
}
