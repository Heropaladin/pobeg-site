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
//  - синонимы-двойники равнозначны: someone = somebody, everyone = everybody,
//    anyone = anybody, no one = nobody
//  - невидимые символы (zero-width) и «омоглифы» (кириллические буквы, визуально
//    неотличимые от латинских — «livеs» с кириллической «е») нормализуются
// ВАЖНО: duel-сервис (mini-services/duel-service/answer-match.ts) и broccoli-сервис
// (mini-services/broccoli-service/answer-match.ts) держат свои копии
// этой логики — при изменении правил синхронизируйте все три файла.

// Апострофы, которые нужно унифицировать до клавиатурного '
const APOSTROPHES_RE = /[\u2018\u2019\u02BC\u00B4`\u2032]/g

// Пунктуация, которая не влияет на верность ответа (кроме апострофа и переноса строки)
const PUNCTUATION_RE = /[.,;:!?«»"()¡¿…—–-]/g

// Невидимые символы (zero-width) — от копипаста и некоторых клавиатур
const ZERO_WIDTH_RE = /[\u200b\u200c\u200d\ufeff\u00ad]/g

// Синонимы-двойники: у учителя в эталоне могло стоять любое из них — унифицируем
// симметрично для ответа и эталона (nobody → «no one» — счёт токенов меняется
// одинаково с обеих сторон, сравнение остаётся корректным)
const SYNONYM_RE: [RegExp, string][] = [
  [/\bsomebody\b/g, 'someone'],
  [/\beverybody\b/g, 'everyone'],
  [/\banybody\b/g, 'anyone'],
  [/\bnobody\b/g, 'no one'],
  [/\bnoone\b/g, 'no one'],
]

// Омоглиф-карта (кириллица → латиница) — резервная попытка сравнения
const HOMOGLYPH_MAP: Record<string, string> = {
  а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', к: 'k', м: 'm', о: 'o', р: 'p', т: 't', х: 'x', у: 'y',
}

function homoglyphize(s: string): string {
  return s.replace(/[авсенкмортху]/g, (ch) => HOMOGLYPH_MAP[ch] ?? ch)
}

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
  (p) => new RegExp(`(?<![\\p{L}\\p{N}])${p.split(/\s+/).join('\\s+')}(?![\\p{L}\\p{N}])`, 'gu'),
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
  s = s.replace(ZERO_WIDTH_RE, '')
  s = s.replace(/ё/g, 'е')
  for (const [re, to] of SYNONYM_RE) s = s.replace(re, to)
  s = s.replace(APOSTROPHES_RE, "'")
  if (expand) {
    for (const [re, to] of EXPANSIONS) s = s.replace(re, to)
  }
  s = s.replace(/'/g, '')
  s = s.replace(PUNCTUATION_RE, ' ')
  // Отдельное слово «или» — просто разделитель вариантов перевода
  // («носить (одежду) или надевать» = «носить (одежду), надевать»): убираем
  // его симметрично и у ответа ученика, и у эталона
  s = s.replace(/(^|\s)или(\s|$)/g, ' ')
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

// ─── Разбор эталона на равнозначные варианты ──────────────────────────────────
// Эталон может перечислять переводы не только через «|», но и словами:
// «носить (одежду) или надевать», «носить (одежду), надевать», «шить / шитьё».
// Разворачиваем эталон в плоский список равнозначных вариантов:
//   - «|» — явное перечисление вариантов;
//   - « или », запятая, «;», «/» — перечисление переводов внутри одного варианта;
//   - «(...)» — уточнение, которое можно опустить: «носить (одежду)» = «носить».
// Ученик, написавший «носить», больше не получает «неправильно» на правильный ответ.
export interface AnswerVariant {
  text: string // вариант для сравнения
  parent: string // исходный вариант эталона (для показа «правильный ответ»)
}

export function expandAnswerVariants(correctAnswer: string): AnswerVariant[] {
  const raw = String(correctAnswer ?? '')
  const out: AnswerVariant[] = []
  const seen = new Set<string>()
  const push = (text: string, parent: string): void => {
    const t = text.trim()
    if (!t) return
    const key = coreNormalize(t, true)
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push({ text: t, parent })
  }
  const SPLIT_RE = /,|;|\/|\s+или\s+/i
  for (const alt of raw.split('|')) {
    const a = alt.trim()
    if (!a) continue
    push(a, a)
    // Вариант без уточнений в скобках: «носить (одежду)» → «носить»
    const noParens = a.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
    if (noParens && noParens !== a) push(noParens, a)
    // Перечисления внутри варианта: запятые, слэш, точка с запятой, « или »
    for (const part of a.split(SPLIT_RE)) {
      const p = part.trim()
      if (!p || p === a) continue
      push(p, a)
      const pNoParens = p.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
      if (pNoParens && pNoParens !== p) push(pNoParens, a)
    }
    // Перечисления и в варианте без скобок («носить одежду или надевать»)
    if (noParens && noParens !== a) {
      for (const part of noParens.split(SPLIT_RE)) {
        const p = part.trim()
        if (p && p !== noParens) push(p, a)
      }
    }
  }
  return out
}

// Проверка текстового ответа: typed — что ввёл игрок, correctAnswer — эталон (варианты через «|»)
export function isTextAnswerCorrect(typed: string, correctAnswer: string): boolean {
  if (isTextAnswerCorrectOnce(typed, correctAnswer)) return true
  // Резервный проход через омоglyph-карту: «livеs» (кириллическая «е») = «lives»
  return isTextAnswerCorrectOnce(homoglyphize(typed), homoglyphize(correctAnswer))
}

function isTextAnswerCorrectOnce(typed: string, correctAnswer: string): boolean {
  const typedExp = coreNormalize(typed, true)
  const typedStr = coreNormalize(typed, false)
  if (!typedExp) return false

  // «Гибкий» вариант ответа: без слов-маячков (now, сейчас, at the moment…)
  const typedFlex = stripFillerWords(typedExp)

  for (const variant of expandAnswerVariants(correctAnswer)) {
    const alt = variant.text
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

// ─── Требования к ответу: минимум слов и обязательные слова (Task 2-a) ────────
// Синхронизированная копия новой логики из src/lib/answer-match.ts. Сервисы
// продолжают вызывать isTextAnswerCorrect — поведение дуэлей/брокколи НЕ меняется;
// функция оставлена здесь (самодостаточная копия) на случай будущих проверок
// требований к минимуму ответа.

export interface AnswerRequirements {
  /** Минимальное количество слов в ответе (0/undefined — не проверять) */
  minWords?: number
  /** Обязательные слова: достаточно одного из списка (каждое — целым словом) */
  requiredTokens?: string[]
}

export interface AnswerEvaluationWithRequirements {
  correct: boolean
  strict: boolean
  matched: string | null
  requirementsMet: boolean
  requirementHint?: string
}

// Русское склонение после числа: 1 слово / 2 слова / 5 слов
function wordsPluralRu(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'слово'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'слова'
  return 'слов'
}

// Слова обязательного токена присутствуют в ответе ЦЕЛЫМИ словами подряд
// (requiredNorm уже нормализован: «I'm» → «i am» — те же правила, что у ответа)
function requiredWordsPresent(answerTokens: string[], requiredNorm: string): boolean {
  const need = requiredNorm.split(/\s+/).filter(Boolean)
  if (need.length === 0) return true
  for (let i = 0; i + need.length <= answerTokens.length; i++) {
    let ok = true
    for (let j = 0; j < need.length; j++) {
      if (answerTokens[i + j] !== need[j]) {
        ok = false
        break
      }
    }
    if (ok) return true
  }
  return false
}

// Список через запятую с «или» перед последним элементом: „am“, „is“ или „are“
function joinOrList(items: string[]): string {
  if (items.length === 1) return items[0]
  return `${items.slice(0, -1).join(', ')} или ${items[items.length - 1]}`
}

// Сырой эталон, с которым совпал ответ (первый подходящий вариант)
function findMatchedAlt(typed: string, correctAnswer: string): string | null {
  for (const alt of String(correctAnswer ?? '').split('|')) {
    if (isTextAnswerCorrect(typed, alt)) return alt
  }
  return null
}

// Строгое совпадение без мягких допущений: нормализованные строки равны
function isStrictMatchLite(typed: string, correctAnswer: string): boolean {
  const typedNorm = normalizeAnswer(typed)
  if (!typedNorm) return false
  for (const variant of expandAnswerVariants(correctAnswer)) {
    if (typedNorm === normalizeAnswer(variant.text)) return true
  }
  return false
}

export function evaluateTextAnswerWithRequirements(
  typed: string,
  correctAnswer: string,
  req?: AnswerRequirements,
): AnswerEvaluationWithRequirements {
  const correct = isTextAnswerCorrect(typed, correctAnswer)
  if (!correct) return { correct: false, strict: false, matched: null, requirementsMet: false }

  const minWords = Math.max(0, Math.floor(Number(req?.minWords ?? 0)))
  const required = (req?.requiredTokens ?? []).map((t) => normalizeAnswer(t)).filter(Boolean)
  if (minWords === 0 && required.length === 0) {
    return {
      correct: true,
      strict: isStrictMatchLite(typed, correctAnswer),
      matched: findMatchedAlt(typed, correctAnswer),
      requirementsMet: true,
    }
  }

  // Требования проверяем по нормализованному ответу (краткие формы раскрыты:
  // «i'm» → «i am», регистр/пунктуация сняты)
  const tokens = normalizeAnswer(typed).split(/\s+/).filter(Boolean)

  if (minWords > 0 && tokens.length < minWords) {
    return {
      correct: false,
      strict: false,
      matched: null,
      requirementsMet: false,
      requirementHint: `В ответе должно быть минимум ${minWords} ${wordsPluralRu(minWords)} — сейчас ${tokens.length}`,
    }
  }

  const missing = required.filter((t) => !requiredWordsPresent(tokens, t))
  if (required.length > 0 && missing.length === required.length) {
    const list = missing.map((t) => `„${t}“`)
    return {
      correct: false,
      strict: false,
      matched: null,
      requirementsMet: false,
      requirementHint:
        required.length === 1
          ? `В ответе должно быть слово ${list[0]}`
          : `В ответе должно быть одно из слов: ${joinOrList(list)}`,
    }
  }

  return {
    correct: true,
    strict: isStrictMatchLite(typed, correctAnswer),
    matched: findMatchedAlt(typed, correctAnswer),
    requirementsMet: true,
  }
}
