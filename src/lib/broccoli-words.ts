// Варианты перевода для слов «БРОкколи диеты».
// Игрок может указать несколько верных переводов одного слова:
//   «больной, болен» — любой вариант засчитывается как правильный ответ.
// Хранение: основной перевод в BroccoliWord.translation,
// остальные — в BroccoliWord.altTranslations, склеенные через «|».
// Проверка ответа (isTextAnswerCorrect) умеет принимать эталон с «|».

// Разделители вариантов в поле ввода: запятая, точка с запятой, «|»,
// а также « / » (слэш с пробелами — частая запись вариантов, «и/или» не трогаем).
const TRANSLATION_SPLIT_RE = /[,;|]|\s\/\s/g

// Разбирает строку перевода на отдельные варианты (без пустых и дублей)
export function splitTranslationVariants(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of String(raw ?? '').split(TRANSLATION_SPLIT_RE)) {
    const v = part.trim().replace(/\s+/g, ' ')
    const key = v.toLowerCase()
    if (!v || seen.has(key)) continue
    seen.add(key)
    out.push(v)
  }
  return out
}

export interface NormBroccoliWord {
  term: string
  translation: string
  altTranslations: string
}

// Нормализация строки редактора «слово — перевод (варианты через запятую)».
// Возвращает null, если слово или хотя бы один перевод пусты.
export function normBroccoliWord(raw: unknown): NormBroccoliWord | null {
  if (!raw || typeof raw !== 'object') return null
  const src = raw as { term?: unknown; translation?: unknown }
  const term = String(src.term ?? '').trim().slice(0, 120)
  const variants = splitTranslationVariants(String(src.translation ?? ''))
  if (!term || variants.length === 0) return null

  const clamp = (v: string) => v.slice(0, 160)
  const translation = clamp(variants[0])
  const altTranslations = variants.slice(1).map(clamp).join('|')
  return { term, translation, altTranslations }
}
