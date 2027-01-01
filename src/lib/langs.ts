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

/**
 * Нормализация языка из запроса/формы: 2-3 латинских буквы, иначе ''.
 * ПОНИМАЕТ BCP-47 («en-US», «es-MX») → код курса («en», «es»): components
 * передают course.speechLang («en-US») прямо в speechLangFor/pool-запросы —
 * раньше normalizeLang не узнавал BCP-47, и английский курс озвучивался
 * испанским голосом (фолбэк es-ES).
 */
export function normalizeLang(raw: unknown): string {
  const base = String(raw ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 10)
    .split(/[-_]/)[0]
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
    it: 'it-IT',
    pt: 'pt-PT',
    zh: 'zh-CN',
    ko: 'ko-KR',
  }
  // Неизвестный язык → английский, а НЕ испанский: «молчаливый» испанский
  // фолбэк читал английские/японские слова испанским голосом (быстро,
  // с испанским акцентом — жалобу см. в репорте про тренажёр «ГалИНКИ»)
  return map[code] ?? 'en-US'
}

// ── Серые подсказки редактора на ИЗУЧАЕМОМ языке ────────────────────────────────
// Плейсхолдеры полей («Например: …») привязаны к языку курса: в английском
// юните учитель видит «hello», а не испанское «gracias». Всё остальное
// (пояснения, «Например:» и т.п.) остаётся на русском — языке учителя.

export interface LangSamples {
  /** Слово-пример для полей «слово/фраза» («hola», «hello») */
  word: string
  /** Фраза-пример для поля «правильный ответ» ввода текста */
  phrase: string
  /** Пара форм для подсказки бейджа правила («am / is», «soy / eres») */
  badgePair: string
  /** Предложение с пропуском для тренажёра («I ___ happy») */
  gapSentence: string
  /** Ответ на пропуск («am», «soy») */
  gapAnswer: string
  /** Варианты через запятую («am, is, are») */
  gapVariants: string
}

const LANG_SAMPLES: Record<string, LangSamples> = {
  es: {
    word: 'hola',
    phrase: 'Estoy en casa',
    badgePair: 'soy / eres',
    gapSentence: 'Yo ___ feliz',
    gapAnswer: 'soy',
    gapVariants: 'soy, eres, es',
  },
  en: {
    word: 'hello',
    phrase: "I am at home, I'm at home",
    badgePair: 'am / is',
    gapSentence: 'I ___ happy',
    gapAnswer: 'am',
    gapVariants: 'am, is, are',
  },
  fr: {
    word: 'bonjour',
    phrase: 'Je suis à la maison',
    badgePair: 'suis / es',
    gapSentence: 'Je ___ heureux',
    gapAnswer: 'suis',
    gapVariants: 'suis, es, est',
  },
  de: {
    word: 'hallo',
    phrase: 'Ich bin zu Hause',
    badgePair: 'bin / bist',
    gapSentence: 'Ich ___ glücklich',
    gapAnswer: 'bin',
    gapVariants: 'bin, bist, ist',
  },
  ja: {
    word: 'こんにちは',
    phrase: '家にいます',
    badgePair: 'です',
    gapSentence: '私は___',
    gapAnswer: 'です',
    gapVariants: 'です, ます',
  },
  ru: {
    word: 'привет',
    phrase: 'Я дома',
    badgePair: 'я / ты',
    gapSentence: 'Я ___ дома',
    gapAnswer: 'есть',
    gapVariants: 'есть, был, буду',
  },
}

/** Примеры-подсказки на языке курса (неизвестный язык → английские примеры) */
export function langSamples(lang: string): LangSamples {
  return LANG_SAMPLES[normalizeLang(lang)] ?? LANG_SAMPLES.en
}
