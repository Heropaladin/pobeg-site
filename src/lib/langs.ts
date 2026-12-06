// ─── Языки курсов для Глобального словаря ──────────────────────────────────────
// У слова словаря поле language (код языка курса). Пикер «Выбрать из словаря»
// в редакторе юнита показывает только слова языка ТЕКУЩЕГО курса (плюс слова
// без языка — '' — они считаются «видно везде»). Один источник кодов и меток
// для API-роутов, формы слова и админской страницы словаря.

export interface CourseLang {
  code: string
  label: string
}

export const COURSE_LANGS: CourseLang[] = [
  { code: 'es', label: 'Испанский' },
  { code: 'en', label: 'Английский' },
  { code: 'ja', label: 'Японский' },
  { code: 'de', label: 'Немецкий' },
  { code: 'fr', label: 'Французский' },
  // Русский: слова вводят сами игроки (кириллица в поле «Слово»), например
  // для колод «русский → перевод» и толковых карточек-синонимов
  { code: 'ru', label: 'Русский' },
]

/** Метка языка по коду (неизвестный код показываем как есть) */
export function langLabel(code: string): string {
  return COURSE_LANGS.find((l) => l.code === code)?.label ?? code
}

/** speechLang курса («es-ES») → код языка слов («es»); '' если не распознан */
export function langFromSpeechLang(speechLang: string): string {
  const base = String(speechLang ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0]
  return /^[a-z]{2,3}$/.test(base) ? base : ''
}

/** Нормализация языка из запроса/формы: только 2-3 латинских буквы, иначе '' */
export function normalizeLang(raw: unknown): string {
  const base = String(raw ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 10)
  return /^[a-z]{2,3}$/.test(base) ? base : ''
}

/** Код языка слова → BCP-47 для синтеза речи (TTS): es → es-ES и т.п. */
export function speechLangFor(lang: string): string {
  const code = normalizeLang(lang)
  const map: Record<string, string> = {
    es: 'es-ES',
    en: 'en-US',
    ja: 'ja-JP',
    de: 'de-DE',
    fr: 'fr-FR',
    ru: 'ru-RU',
  }
  return map[code] ?? 'es-ES'
}
