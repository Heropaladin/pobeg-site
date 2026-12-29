// ─── Детальный прогресс урока: сервер — источник правды, localStorage — фолбэк ─
// Раньше решённые задания шага жили только в памяти компонента: перезагрузка
// страницы («прошёл 3 из 4 вопросов, обновил — решай заново») и переход между
// устройствами сбрасывали прогресс. Теперь каждый шаг юнита хранит своё
// состояние в БД (LessonProgress) — сохраняем после КАЖДОГО события:
//   • задание решено верно / сброшено;
//   • ошибка → в очередь штрафных перепрохождений (с 30-секундным таймером);
//   • штрафной блок потреблён;
//   • перелистнута страница шага.
// localStorage остаётся офлайн-фолбэком: если сервер недоступен, прогресс
// не теряется и уйдёт на сервер при следующем удачном событии.

export interface PenaltyQueueItem {
  /**
   * penalty — страница штрафного задания; retry — возврат к обычному заданию;
   * revisit — мгновенный повтор УЖЕ ПРОЙДЕННОГО задания (решённость снята,
   * ученик проходит его заново), ставится в голову при ошибке, когда штрафных
   * в пуле не осталось
   */
  kind: 'penalty' | 'retry' | 'revisit'
  /** id блока: штрафного (kind=penalty) или обычного задания страницы (kind=retry/revisit) */
  blockId: string
  /** deadline перепрохождения (мс). null — можно показывать сразу
   *  (штрафная страница уже сыграла роль паузы) */
  dueAt: number | null
}

export interface StoredStepProgress {
  /** Шаг завершён (для legacy-шагов — единственный сигнал; для блочных — дублирует гейты) */
  completed?: boolean
  /** id решённых задач: вопросы тестов, сборки слова, вводы слова */
  solvedTasks?: string[]
  /** id потреблённых штрафных блоков (показаны и пройдены) */
  penaltyDone?: string[]
  /** Очередь штрафных страниц/перепрохождений (FIFO, «в порядке очереди») */
  queue?: PenaltyQueueItem[]
  /** Текущая страница пагинации шага */
  pageIndex?: number
  // ── Legacy-тесты (QUIZ / VOCAB_TEST / адаптивный): защита от сброса прогресса ──
  // Возврат к шагу («К следующему шагу» → «Назад») восстанавливает пройденное:
  // решённые вопросы не задаются заново, счётчики продолжаются с сохранённых.
  /** Сколько вопросов/слов уже отвечено (включая ошибочные) */
  quizAnswered?: number
  /** Сколько из них верно */
  quizCorrect?: number
}

const LS_PREFIX = 'idioma-lesson-progress'

function lsKey(playerId: string, unitId: string): string {
  return `${LS_PREFIX}:${playerId}:${unitId}`
}

/** Все шаги юнита из localStorage (офлайн-фолбэк) */
export function loadLocalLessonProgress(playerId: string, unitId: string): Record<string, StoredStepProgress> {
  try {
    const raw = localStorage.getItem(lsKey(playerId, unitId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, StoredStepProgress>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** Сохранить ВСЕ шаги юнита в localStorage (зеркало серверного состояния) */
export function saveLocalLessonProgress(playerId: string, unitId: string, steps: Record<string, StoredStepProgress>) {
  try {
    localStorage.setItem(lsKey(playerId, unitId), JSON.stringify(steps))
  } catch {
    // localStorage недоступен — прогресс живёт только на сервере/в памяти
  }
}

/**
 * Полная очистка ЛОКАЛЬНОГО прогресса юнита (кнопка «Начать заново»).
 * Серверный сброс (unit-progress/reset) удаляет UnitProgress/LessonProgress в БД,
 * но без этой чистки урок «воскресал» из localStorage: степпер открывался уже
 * пройденным, тесты считались решёнными, а сервер при «Завершить урок» отвечал
 * «не все задания пройдены» — юнит нельзя было завершить (жалоба игрока).
 */
export function clearLocalUnitProgress(playerId: string, unitId: string): void {
  try {
    localStorage.removeItem(`idioma-lesson-${unitId}`) // флаги пройденных шагов + позиция
    localStorage.removeItem(lsKey(playerId, unitId)) // детальный прогресс шагов (решённые задания, очереди)
    localStorage.removeItem(`idioma-unit-counted-${unitId}`) // флаг «задним числом засчитан»
  } catch {
    // localStorage недоступен — чистить нечего
  }
}

/** Мини-стор состояния шагов юнита (память): LessonStepper создаёт один на юнит */
export interface LessonProgressStore {
  getStep: (stepId: string) => StoredStepProgress
  setStep: (stepId: string, data: StoredStepProgress) => void
}

export function createLessonProgressStore(initial: Record<string, StoredStepProgress>): LessonProgressStore {
  let steps: Record<string, StoredStepProgress> = { ...initial }
  return {
    getStep: (stepId) => steps[stepId] ?? {},
    setStep: (stepId, data) => {
      steps = { ...steps, [stepId]: data }
    },
  }
}

/**
 * Сохранить состояние шага: зеркало в localStorage + на сервер.
 * Возвращает промис записи на сервер: вызывающий может ДОЖДАТЬСЯ её перед
 * «Завершить урок» (иначе completeLesson приходил раньше и не видел последний
 * шаг решённым — урок «не завершался», жалоба игрока). Сбой сервера не роняет
 * интерфейс — данные остаются в localStorage и уйдут при следующем событии.
 */
export function persistStepProgress(playerId: string, unitId: string, stepId: string, data: StoredStepProgress): Promise<void> {
  const local = loadLocalLessonProgress(playerId, unitId)
  local[stepId] = data
  saveLocalLessonProgress(playerId, unitId, local)
  return import('./api')
    .then(({ api }) => api.saveLessonProgress({ playerId, unitId, stepId, data }))
    .then(() => undefined) // Promise<void>: вызывающему важен только факт записи
    .catch(() => undefined)
}
