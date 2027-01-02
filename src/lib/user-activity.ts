'use client'

// ─── Глобальный трекер активности пользователя (для честного времени занятий) ──
// Запрос учителя: «я занимаюсь 4 с половиной часа и всё по нулям, потому что
// я не занимался, а просто сидел в приложении… время должно считаться только
// когда человек занимается учебой; после минуты без активности таймер
// перестает мотать».
//
// Как работает: слушаем настоящие признаки живого человека — клики, движение
// мыши, клавиатуру, колесо, тач, скролл. Сердцебиение времени (в App) пишет
// минуты на сервер ТОЛЬКО если за последний интервал была активность: открыл
// юнит и сидит АФК — время не идёт.

let lastActivityAt = 0
let listening = false

// События-признаки «человек за компьютером/телефоном». mousemove без переноса
// не слушаем отдельно: pointermove с троттлингом — дешевле.
const EVENT_NAMES: (keyof WindowEventMap)[] = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'touchstart',
  'scroll',
]

let throttleAt = 0

function markActivity(): void {
  // pointermove/scroll летят десятки раз в секунду — пишем не чаще 1 раза в 5с:
  // для порога «минута без активности» точности в 5 секунд достаточно
  const now = Date.now()
  if (now - throttleAt < 5000) return
  throttleAt = now
  lastActivityAt = now
}

/** Сколько секунд назад была последняя активность (или Infinity, если ещё не было) */
export function secondsSinceActivity(): number {
  if (lastActivityAt === 0) return Number.POSITIVE_INFINITY
  return (Date.now() - lastActivityAt) / 1000
}

/** Человек активен? Активность была в пределах `withinSeconds` (по умолчанию 60с —
 *  «после минуты без активности таймер перестает мотать») */
export function isUserActive(withinSeconds = 60): boolean {
  return secondsSinceActivity() <= withinSeconds
}

/** Повесить глобальные слушатели (один раз на приложение). Идемпотентно. */
export function initUserActivityTracking(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  for (const name of EVENT_NAMES) {
    window.addEventListener(name, markActivity, { passive: true, capture: true })
  }
  // Возврат на вкладку — тоже активность (пришел и начал что-то делать)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      throttleAt = 0
      markActivity()
    }
  })
}
