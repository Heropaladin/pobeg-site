// ─── Языки изучения лягушки «Побега» (клиент + сервер) ───────────────────────
// У игрока несколько лягушек — по одной на язык. Язык определяет валидатор пар
// (LLM-промпт, офлайн-Викисловарь), флаг на иконке и подписи в интерфейсе.

export interface FrogLang {
  code: string // код языка (хранится в FrogEscape.lang)
  name: string // название по-русски: «Испанский»
  nameIn: string // «на испанском» — для подписей «Переведи на …»
  flag: string // флаг-эмодзи для быстрого различения лягушек
  speechLang: string // BCP-47 (на будущее: озвучка слов)
  // пример пары для плейсхолдеров полей ввода
  exampleRu: string
  exampleWord: string
}

export const FROG_LANGS: FrogLang[] = [
  { code: 'en', name: 'Английский', nameIn: 'на английский', flag: '🇬🇧', speechLang: 'en-US', exampleRu: 'книга', exampleWord: 'book' },
  { code: 'es', name: 'Испанский', nameIn: 'на испанский', flag: '🇪🇸', speechLang: 'es-ES', exampleRu: 'книга', exampleWord: 'libro' },
  { code: 'ja', name: 'Японский', nameIn: 'на японский', flag: '🇯🇵', speechLang: 'ja-JP', exampleRu: 'книга', exampleWord: '本' },
  { code: 'de', name: 'Немецкий', nameIn: 'на немецкий', flag: '🇩🇪', speechLang: 'de-DE', exampleRu: 'книга', exampleWord: 'Buch' },
  { code: 'fr', name: 'Французский', nameIn: 'на французский', flag: '🇫🇷', speechLang: 'fr-FR', exampleRu: 'книга', exampleWord: 'livre' },
]

export const DEFAULT_FROG_LANG = 'en'

export function frogLangByCode(code: string | null | undefined): FrogLang {
  return FROG_LANGS.find((l) => l.code === code) ?? FROG_LANGS[0]
}

// ─── Кастомизация иконки лягушки ─────────────────────────────────────────────
// Быстрый выбор лягушек показывает: цветной кружок (color) с эмодзи (emoji) и
// флаг языка — так лягушки разных языков различаются с одного взгляда.

export const FROG_EMOJIS: string[] = ['🐸', '🍃', '🌈', '🔥', '⭐', '🌙', '❄️', '🌸', '🍀', '💎', '🎩', '👻']

export const FROG_COLORS: { value: string; label: string }[] = [
  { value: '', label: 'Фирменный зелёный' },
  { value: '#14b8a6', label: 'Бирюзовый' },
  { value: '#84cc16', label: 'Лаймовый' },
  { value: '#eab308', label: 'Жёлтый' },
  { value: '#f97316', label: 'Оранжевый' },
  { value: '#ef4444', label: 'Красный' },
  { value: '#ec4899', label: 'Розовый' },
  { value: '#a855f7', label: 'Фиолетовый' },
  { value: '#3b82f6', label: 'Синий' },
  { value: '#64748b', label: 'Серый' },
]

// Цвет кружка иконки лягушки: пустая строка = фирменный зелёный
export function frogIconColor(color: string): string {
  return color || '#22c55e'
}
