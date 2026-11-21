// Мягкое сравнение ответов (используется соло-практикой и спринтом).
// Правила верности ответа:
//  - регистр не важен (i'm = I'm = I AM)
//  - знаки препинания не важны (запятые, точки, «», кавычки, скобки)
//  - апострофы любые (клавиатурный ' и типографский ’ равнозначны)
//  - полная и краткая форма равнозначны: i am = i'm, is not = isn't, they are = they're…
//  - порядок строк не важен (можно вводить строки эталона в любом порядке)
//  - эталон может содержать варианты через «|» — засчитывается любой
//  - лишние слова-«маячки» времени не считаются ошибкой, если костяк предложения
//    верный: «я сейчас работаю» можно перевести и как i'm working, и как
//    i'm working now — русское «сейчас» провоцирует лишнее now, и это не ошибка
// ВАЖНО: duel-сервис (mini-services/duel-service/answer-match.ts) и broccoli-сервис
// (mini-services/broccoli-service/answer-match.ts) держат свои копии
// этой логики — при изменении правил синхронизируйте все три файла.

// Апострофы, которые нужно унифицировать до клавиатурного '
const APOSTROPHES_RE = /[\u2018\u2019\u02BC\u00B4`\u2032]/g

// Пунктуация, которая не влияет на верность ответа (кроме апострофа и переноса строки)
const PUNCTUATION_RE = /[.,;:!?«»"()¡¿…—–-]/g

// Краткие формы → полные. Порядок важен: сначала составные (won't), затем n't-семейство,
// затем общие 'm/'re/'ve/'ll/'d/'s.
const EXPANSIONS: [RegExp, string][] = [
  [/won't\b/g, 'will not'],
  [/can't\b/g, 'cannot'],
  [/shan't\b/g, 'shall not'],
  [/isn't\b/g, 'is not'],
  [/aren't\b/g, 'are not'],
  [/wasn't\b/g, 'was not'],
  [/weren't\b/g, 'were not'],
  [/don't\b/g, 'do not'],
  [/doesn't\b/g, 'does not'],
  [/didn't\b/g, 'did not'],
  [/haven't\b/g, 'have not'],
  [/hasn't\b/g, 'has not'],
  [/hadn't\b/g, 'had not'],
  [/wouldn't\b/g, 'would not'],
  [/couldn't\b/g, 'could not'],
  [/shouldn't\b/g, 'should not'],
  [/mustn't\b/g, 'must not'],
  [/needn't\b/g, 'need not'],
  [/let's\b/g, 'let us'],
  [/i'm\b/g, 'i am'],
  [/'m\b/g, ' am'],
  [/'re\b/g, ' are'],
  [/'ve\b/g, ' have'],
  [/'ll\b/g, ' will'],
  [/'d\b/g, ' would'],
  [/'s\b/g, ' is'],
]

// Слова-«маячки» времени и обстоятельства, которые можно добавлять/опускать
// без потери смысла ответа. Порядок важен: составные раньше простых
// («right now» до «now», «прямо сейчас» до «сейчас»).
const FILLER_PATTERNS: string[] = [
  // английские
  'right now',
  'just now',
  'at the very moment',
  'at the moment',
  'at the present moment',
  'at present',
  'these days',
  'this week',
  'this month',
  'this year',
  'nowadays',
  'currently',
  'now',
  'today',
  'tonight',
  'still',
  'already',
  // русские (на случай обратных переводов)
  'прямо сейчас',
  'в данный момент',
  'в настоящий момент',
  'в этот момент',
  'сейчас же',
  'сейчас',
  'сегодня',
  'теперь',
]

// Составляем регулярки один раз; \\s+ между словами — на случай лишних пробелов
const FILLER_RE: RegExp[] = FILLER_PATTERNS.map(
  (p) => new RegExp(`\\b${p.split(/\s+/).join('\\s+')}\\b`, 'g'),
)

// Убрать слова-маячки и схлопнуть пробелы
function stripFillerWords(s: string): string {
  let out = s
  for (const re of FILLER_RE) out = out.replace(re, ' ')
  return out.replace(/\s+/g, ' ').trim()
}

// Нормализация одного прохода: expand=true раскрывает краткие формы (i'm → i am),
// expand=false просто убирает апострофы (i'm → im) — для possessive-форм (Galina's).
// Переносы строк сохраняются, пробелы внутри строк схлопываются.
function coreNormalize(value: string, expand: boolean): string {
  let s = String(value ?? '').toLowerCase()
  s = s.replace(/ё/g, 'е')
  s = s.replace(APOSTROPHES_RE, "'")
  if (expand) {
    for (const [re, to] of EXPANSIONS) s = s.replace(re, to)
  }
  s = s.replace(/'/g, '')
  s = s.replace(PUNCTUATION_RE, ' ')
  s = s
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
  return s
}

function withoutLines(s: string): string {
  return s.replace(/\n+/g, ' ').trim()
}

function sortedLines(s: string): string[] {
  return s
    .split('\n')
    .filter(Boolean)
    .sort()
}

// Нормализация для отображения/сравнения вариантов ответа без переносов
export function normalizeAnswer(v: string): string {
  return withoutLines(coreNormalize(v, true))
}

// Проверка текстового ответа: typed — что ввёл игрок, correctAnswer — эталон (варианты через «|»)
export function isTextAnswerCorrect(typed: string, correctAnswer: string): boolean {
  const typedExp = coreNormalize(typed, true)
  const typedStr = coreNormalize(typed, false)
  if (!typedExp) return false

  // «Гибкий» вариант ответа: без слов-маячков (now, сейчас, at the moment…)
  const typedFlex = stripFillerWords(typedExp)

  for (const alt of String(correctAnswer ?? '').split('|')) {
    const altExp = coreNormalize(alt, true)
    const altStr = coreNormalize(alt, false)
    const altFlex = stripFillerWords(altExp)

    // точное совпадение (в том числе построчное, если игрок переносил строки)
    if (typedExp === altExp) return true
    // перенос строк vs пробел: «в две строки» и «в одну строку» равнозначны
    if (withoutLines(typedExp) === withoutLines(altExp)) return true
    // вариант без раскрытия кратких форм (притяжательные: Galina's bakery = galinas bakery)
    if (typedStr && typedStr === altStr) return true
    // порядок строк не важен
    if (typedExp.includes('\n')) {
      const a = sortedLines(typedExp).join('\n')
      const b = sortedLines(altExp).join('\n')
      if (a === b) return true
    }

    // Костяк предложения верный + лишние/недостающие слова-маячки — не ошибка:
    // i'm working now = i'm working; right now she is eating = she's eating.
    if (typedFlex && typedFlex !== typedExp) {
      if (typedFlex === altExp) return true
      if (withoutLines(typedFlex) === withoutLines(altExp)) return true
      if (altFlex && typedFlex === altFlex) return true
    }
    if (altFlex && altFlex !== altExp) {
      if (typedExp === altFlex) return true
      if (withoutLines(typedExp) === withoutLines(altFlex)) return true
    }
  }
  return false
}
