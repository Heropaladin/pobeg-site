'use client'

// ─── Приветствие при первом заходе за день ───────────────────────────────────
// В первое за календарный день открытие игры (по устройству) звучат два
// аудиофайла подряд: сначала intro-dro.m4a («Др!»), затем intro-greeting.m4a.
// Отметка «уже звучало сегодня» хранится в localStorage — повторы страницы в
// тот же день приветствие не запускают, на следующий день звучит снова.
//
// Браузеры запрещают автоплей без жеста пользователя: сначала пробуем включить
// звук сразу; если автоплей заблокирован — проигрываем приветствие на первом
// касании/клике/клавише. Отметку «прозвучало» ставим только когда звук реально
// пошёл: если игрок ушёл, не нажав ни разу, приветствие попробует сыграть при
// следующем открытии.

const FLAG_KEY = 'galina:intro-sound-day'

// Порядок важен: сначала «Др!», затем второй звук.
const INTRO_SOUNDS = ['/sounds/intro-dro.m4a', '/sounds/intro-greeting.m4a']

function localDayKey(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function alreadyPlayedToday(): boolean {
  try {
    return window.localStorage.getItem(FLAG_KEY) === localDayKey()
  } catch {
    return false
  }
}

function markPlayedToday(): void {
  try {
    window.localStorage.setItem(FLAG_KEY, localDayKey())
  } catch {
    // приватный режим без localStorage — приветствие будет звучать при каждом открытии
  }
}

// Проигрывает файлы по очереди: каждый следующий стартует после «ended»
// предыдущего. Ошибка/блокировка одного файла не ломает цепочку.
async function playSequence(sources: string[]): Promise<void> {
  for (const src of sources) {
    await new Promise<void>((resolve) => {
      const audio = new Audio(src)
      audio.preload = 'auto'
      audio.addEventListener('ended', () => resolve(), { once: true })
      audio.addEventListener('error', () => resolve(), { once: true })
      void audio.play().catch(() => resolve())
    })
  }
}

// Защита от двойного запуска (StrictMode монтирует эффекты дважды в dev).
let armed = false

export function maybePlayDailyIntro(): void {
  if (typeof window === 'undefined' || armed) return
  if (alreadyPlayedToday()) return
  armed = true // один выстрел на загрузку страницы

  // Игрок уже дал жест (клик/касание) или браузер разрешает автоплей — звучит сразу.
  const probe = new Audio(INTRO_SOUNDS[0])
  probe.preload = 'auto'
  probe
    .play()
    .then(() => {
      markPlayedToday()
      // Первый файл уже играет этим элементом — дождёмся конца и докатим остальные.
      void (async () => {
        await new Promise<void>((resolve) => {
          probe.addEventListener('ended', () => resolve(), { once: true })
          probe.addEventListener('error', () => resolve(), { once: true })
        })
        await playSequence(INTRO_SOUNDS.slice(1))
      })()
    })
    .catch(() => {
      // Автоплей заблокирован: ждём первый жест пользователя и играем тогда.
      const events = ['pointerdown', 'touchstart', 'keydown'] as const
      const onGesture = () => {
        events.forEach((e) => window.removeEventListener(e, onGesture))
        if (alreadyPlayedToday()) return
        markPlayedToday()
        void playSequence(INTRO_SOUNDS)
      }
      events.forEach((e) => window.addEventListener(e, onGesture, { passive: true }))
    })
}
