// ─── Общая механика вопросов по словам (тест слов урока + «работа над ошибками») ───
// Раньше эти хелперы жили внутри lesson-stepper.tsx; вынесены, чтобы тот же
// генератор вопросов работал и в тренировке «работы над ошибками».

export type VocabQKind = 'EN_RU_CHOICE' | 'RU_EN_INPUT' | 'EN_RU_INPUT'

export interface VocabQ {
  key: string
  term: string
  translations: string[]
  kind: VocabQKind
  prompt: string
  options: string[] | null
  answer: string
}

export interface VocabWordLike {
  term: string
  translations: string[]
}

export function shuffleArr<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Равнозначные переводы хранятся в одной строке через «|» («готовить|варить») —
// разворачиваем в список. Ничего не потеряли — вернём хотя бы пустую строку.
export function splitTranslations(translation: string): string[] {
  const list = String(translation ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
  return list.length > 0 ? list : ['']
}

function pickTranslation(translations: string[]): string {
  const list = translations.length > 0 ? translations : ['']
  return list[Math.floor(Math.random() * list.length)] ?? list[0]
}

// Вопрос по слову: случайный формат, отличный от прошлого (похожие, но другие вопросы)
export function makeVocabQuestion(
  word: VocabWordLike,
  prevKind: VocabQKind | undefined,
  translationsPool: string[],
): VocabQ {
  const kinds: VocabQKind[] = ['EN_RU_CHOICE', 'RU_EN_INPUT', 'EN_RU_INPUT']
  const candidates = kinds.filter((k) => k !== prevKind)
  const kind = candidates[Math.floor(Math.random() * candidates.length)]
  const salt = Math.random().toString(36).slice(2, 8)

  if (kind === 'EN_RU_CHOICE') {
    const correct = pickTranslation(word.translations)
    // Дистракторы не совпадают ни с одним переводом слова — иначе верный,
    // но другой перевод этого же слова выглядел бы как ошибка
    const used = new Set(word.translations.map((t) => t.toLowerCase()))
    const options: string[] = []
    for (const t of shuffleArr(translationsPool)) {
      if (options.length >= 3) break
      const key = t.toLowerCase()
      if (used.has(key)) continue
      used.add(key)
      options.push(t)
    }
    return {
      key: `${word.term}|choice|${salt}`,
      term: word.term,
      translations: word.translations,
      kind,
      prompt: `Как переводится «${word.term}»?`,
      options: shuffleArr([correct, ...options]),
      answer: correct,
    }
  }
  if (kind === 'RU_EN_INPUT') {
    // Глаголы даны в начальной форме с «to» (to cook). Ученик может ввести
    // и с частицей, и без неё — оба варианта засчитываются как верные.
    const bare = word.term.replace(/^to\s+/i, '').trim()
    const answer = bare && bare !== word.term ? `${word.term}|${bare}` : word.term
    return {
      key: `${word.term}|ru-en|${salt}`,
      term: word.term,
      translations: word.translations,
      kind,
      prompt: `Как сказать по-английски: ${word.translations.join(', ')}?`,
      options: null,
      answer,
    }
  }
  return {
    key: `${word.term}|en-ru|${salt}`,
    term: word.term,
    translations: word.translations,
    kind,
    prompt: `Переведите на русский: ${word.term}`,
    options: null,
    answer: word.translations.join('|'),
  }
}

// Русское склонение существительного после числа: 1 слово / 2 слова / 5 слов
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}
