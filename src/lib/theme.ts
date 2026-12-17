// ─── Тема приложения: светлая / тёмная / авто (ночь-день по часам игрока) ────
// Запрос: «добавь в настройки галочку на автоматическое переключение на ночную
// тему и дневную, либо человек сам выбирает тему». Авто привязано к ЛОКАЛЬНОМУ
// времени устройства (как и весь остальной дневной цикл игры): ночью — тёмная.
//
// Тема применяется классом `dark` на <html>: shadcn-компоненты (диалоги, селекты,
// тосты) темнеют автоматически через CSS-переменные .dark, а самодельные светлые
// карточки игры (bg-white / text-gray-900 / bg-orange-50 …) — через remap-блок
// в globals.css.

export type ThemeMode = 'auto' | 'light' | 'dark'
export type EffectiveTheme = 'light' | 'dark'

// Ночные часы авто-режима: с 21:00 до 08:00 по часам устройства игрока
export const NIGHT_START_HOUR = 21
export const NIGHT_END_HOUR = 8

// Какая тема активна при выбранном режиме в данный момент
export function effectiveThemeOf(mode: ThemeMode, now: Date = new Date()): EffectiveTheme {
  if (mode === 'dark') return 'dark'
  if (mode === 'light') return 'light'
  const h = now.getHours()
  // 21:00–23:59 и 00:00–07:59 — ночь
  return h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR ? 'dark' : 'light'
}

// Человекочитаемое расписание для подписи в настройках
export function nightHoursLabel(): string {
  return `${String(NIGHT_START_HOUR).padStart(2, '0')}:00–${String(NIGHT_END_HOUR).padStart(2, '0')}:00`
}

// Применить тему к документу: класс на <html> + цвет адресной строки телефона
export function applyTheme(theme: EffectiveTheme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
  // <meta name="theme-color"> — панель браузера на телефоне подстраивается
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = theme === 'dark' ? '#0b101b' : '#14b8a6'
}

// Раннее применение темы до гидрации: inline-скрипт в layout читает настройку
// из localStorage (тот же ключ, что у zustand-persist) и сразу вешает .dark —
// без «вспышки» светлой темы при тёмной настройке. Ошибки глушим: если
// localStorage недоступен — остаёмся в светлой теме.
export const THEME_BOOTSTRAP_SNIPPET = `(function(){try{var raw=localStorage.getItem('idioma-duels-player');if(!raw)return;var st=JSON.parse(raw);var mode=(st&&st.state&&st.state.settings&&st.state.settings.themeMode)||'light';var dark=mode==='dark'||(mode==='auto'&&(function(){var h=new Date().getHours();return h>=21||h<8})());if(dark){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';var m=document.querySelector('meta[name="theme-color"]');if(m)m.content='#0b101b';}}catch(e){}})();`
