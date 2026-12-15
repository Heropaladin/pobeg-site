// Мягкое сравнение ответов (используется соло-практикой и спринтом).
// Правила верности ответа:
//  - регистр не важен (i'm = I'm = I AM)
//  - знаки препинания не важны (запятые, точки, «», кавычки, скобки)
//  - апострофы любые (клавиатурный ' и типографский ’ равнозначны)
//  - полная и краткая форма равнозначны: i am = i'm, is not = isn't, they are = they're…
//  - порядок строк не важен (можно вводить строки эталона в любом порядке)
//  - эталон может содержать варианты через «|» — засчитывается любой; внутри
//    варианта перечисления « или », запятая, «;», «/» тоже равнозначны, а
//    уточнения в скобках можно опускать: «носить (одежду)» = «носить»
//  - лишние слова-«маячки» времени не считаются ошибкой, если костяк предложения
//    верный: «я сейчас работаю» можно перевести и как i'm working, и как
//    i'm working now — русское «сейчас» провоцирует лишнее now, и это не ошибка
//  - междометия/обращения в начале (look, listen, wow, смотри, слушай…) можно
//    добавлять/опускать: «Look! Somebody is swimming» = «Somebody is swimming»
//  - синонимы-двойники равнозначны: someone = somebody, everyone = everybody,
//    anyone = anybody, no one = nobody — ученик не «угадывает», какое из двух
//    верных слов записал учитель в эталон
//  - невидимые символы (zero-width из копипаста) и «омоглифы» — русские буквы,
//    визуально неотличимые от латинских (livеs с кириллической «е», набранное
//    автозаменой/не той раскладкой) — нормализуются: внешне идентичный ответ
//    больше не падает с «Правильный ответ: lives»
//  - АРТИКЛИ (a / an / the) в начале изучения языка не проверяются: если костяк
//    предложения (present continuous и остальные слова) верный, ответ засчитывается,
//    а места расхождений с эталоном подсвечиваются (см. evaluateTextAnswer)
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

// Составляем регулярки один раз; \s+ между словами — на случай лишних пробелов.
// Границы слов НЕ \b (в JS он не работает с кириллицей), а lookaround:
// слева — начало строки или не-буква, справа — конец или не-буква.
const FILLER_RE: RegExp[] = FILLER_PATTERNS.map(
  (p) => new RegExp(`(?<![\\p{L}\\p{N}])${p.split(/\s+/).join('\\s+')}(?![\\p{L}\\p{N}])`, 'gu'),
)

// Убрать слова-маячки и схлопнуть пробелы
function stripFillerWords(s: string): string {
  let out = s
  for (const re of FILLER_RE) out = out.replace(re, ' ')
  return out.replace(/\s+/g, ' ').trim()
}

// Артикли: на элементарном уровне их пока не проверяем. Расхождения
// подсвечиваем (см. evaluateTextAnswer), но ошибкой не считаем.
const ARTICLE_WORDS = new Set(['a', 'an', 'the'])

// Невидимые символы (zero-width) — от копипаста и некоторых клавиатур:
// строка выглядит точь-в-точь как эталон, но посимвольно не равна
const ZERO_WIDTH_RE = /[\u200b\u200c\u200d\ufeff\u00ad]/g

// Синонимы-двойники: одно и то же слово, у учителя в эталоне могло стоять любое из
// них. Унифицируем к первому варианту (симметрично для ответа и эталона).
// «nobody» → «no one» из двух слов: токен-счёт меняется ОДИНАКОВО с обеих сторон,
// поэтому сравнение остаётся корректным.
const SYNONYM_RE: [RegExp, string][] = [
  [/\bsomebody\b/g, 'someone'],
  [/\beverybody\b/g, 'everyone'],
  [/\banybody\b/g, 'anyone'],
  [/\bnobody\b/g, 'no one'],
  // частая опечатка слитного «no one»
  [/\bnoone\b/g, 'no one'],
]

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

function tokensOf(s: string): string[] {
  return s.split(/\s+/).filter(Boolean)
}

// ─── Омоglyph-нормализация (резервная попытка сравнения) ─────────────────────
// Автозамена/не та раскладка вставляют РУССКИЕ буквы, визуально неотличимые от
// латинских: «livеs» с кириллической «е» выглядит как «lives», но строка другая.
// Маппим кириллические двойники в латиницу и пробуем ещё раз — только как
// FALLBACK (основной проход не трогаем, чтобы не ломать русские маячки-«сейчас»).
const HOMOGLYPH_MAP: Record<string, string> = {
  а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', к: 'k', м: 'm', о: 'o', р: 'p', т: 't', х: 'x', у: 'y',
}

function homoglyphize(s: string): string {
  return s.replace(/[авсенкмортху]/g, (ch) => HOMOGLYPH_MAP[ch] ?? ch)
}

function equalTokenLists(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((t, i) => t === b[i])
}

// Нормализация для отображения/сравнения вариантов ответа без переносов
export function normalizeAnswer(v: string): string {
  return withoutLines(coreNormalize(v, true))
}

// ─── Строгое сравнение (как раньше) ───────────────────────────────────────────

function strictMatch(
  typedExp: string,
  typedStr: string,
  typedFlex: string,
  altExp: string,
  altStr: string,
  altFlex: string,
): boolean {
  // точное совпадение (в том числе построчное, если игрок переносил строки)
  if (typedExp === altExp) return true
  // перенос строк vs пробел: «в две строки» и «в одну строку» равнозначны
  if (withoutLines(typedExp) === withoutLines(altExp)) return true
  // вариант без раскрытия кратких форм (притяжательные: Galina's bakery = galinas bakery)
  if (typedStr && typedStr === altStr) return true
  // порядок строк не важен
  if (typedExp.includes('\n')) {
    const a = typedExp.split('\n').filter(Boolean).sort().join('\n')
    const b = altExp.split('\n').filter(Boolean).sort().join('\n')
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
  return false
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

export function isTextAnswerCorrect(typed: string, correctAnswer: string): boolean {
  return evaluateTextAnswer(typed, correctAnswer).correct
}

// ─── Гибкая оценка с подсветкой мелких расхождений ────────────────────────────
// Задача: на элементарном уровне ученик не знает артикли и добавляет слова-маячки
// («сейчас» → now). Если ПРЕДМЕТ УРОКА (например present continuous) построен
// верно, ответ засчитывается, а места расхождений с эталоном возвращаются
// в issues — интерфейс подсвечивает их и мягко объясняет.

export interface AnswerIssue {
  /** article — артикль отличается/лишний/пропущен; filler — лишний слово-маячок */
  kind: 'article' | 'filler'
  /** что ввёл ученик (может быть '' — артикль пропущен) */
  typed: string
  /** как в эталоне (может быть '' — артикль лишний) */
  canonical: string
  /** готовое человеческое объяснение по-русски */
  message: string
}

export interface AnswerEvaluation {
  /** true — ответ засчитывается (строгое или мягкое совпадение) */
  correct: boolean
  /** true — совпало полностью, подсвечивать нечего */
  strict: boolean
  /** эталонный вариант, с которым совпали (raw, без нормализации) */
  matched: string | null
  /** мелкие расхождения для подсветки (пусто при strict) */
  issues: AnswerIssue[]
  /** индексы слов исходного ответа ученика, которые «мягкие» (артикли/маячки) */
  softWordIndexes: number[]
}

// Междометия и обращения: не несут грамматики урока, их можно добавлять/опускать
// («Look! Somebody is swimming» = «Somebody is swimming»). Сравнение симметричное.
const INTERJECTION_WORDS = new Set([
  // английские
  'look', 'listen', 'wow', 'hey', 'oh', 'ooh', 'ah', 'aha', 'hmm', 'hmmm', 'uh', 'um',
  // русские (на случай обратных переводов)
  'смотри', 'посмотри', 'слушай', 'послушай', 'ой', 'ай', 'ах', 'ох', 'эх', 'ну',
])

const EMPTY_EVAL: AnswerEvaluation = {
  correct: false,
  strict: false,
  matched: null,
  issues: [],
  softWordIndexes: [],
}

// Токены-«маячки», найденные в развёрнутой строке (включая составные «right now»)
function findFillerTokens(expanded: string): string[] {
  const found: string[] = []
  for (const re of FILLER_RE) {
    const r = new RegExp(re.source, 'g')
    let m: RegExpExecArray | null
    while ((m = r.exec(expanded)) !== null) {
      found.push(...m[0].split(/\s+/).filter(Boolean))
    }
  }
  return found
}

function articleMessage(typed: string, canonical: string): string {
  if (!typed && canonical) return `В эталоне стоит «${canonical}» — артикли в этом юните не проверяются, но обратите внимание.`
  if (typed && !canonical) return `«${typed}» — лишний артикль. В этом юните артикли не проверяются, здесь он не нужен.`
  return `Артикль: у вас «${typed}», в эталоне «${canonical}». Артикли в этом юните не проверяются — засчитано.`
}

// Разворачивает одно слово исходного ответа в нормализованные токены
function expandWordToTokens(word: string): string[] {
  const expanded = coreNormalize(word, true)
  return tokensOf(expanded)
}

export function evaluateTextAnswer(typed: string, correctAnswer: string): AnswerEvaluation {
  // Основной проход: эталон и ответ как есть (русские маячки/артикли работают)
  const main = evaluateTextAnswerOnce(typed, correctAnswer)
  if (main.correct) return main
  // Резервный проход: обе строки через омоglyph-карту — кириллический «livеs»
  // сравнивается с латинским «lives» и наоборот (учительская опечатка тоже ловится)
  const alt = evaluateTextAnswerOnce(homoglyphize(typed), homoglyphize(correctAnswer))
  if (alt.correct) return alt
  return main
}

function evaluateTextAnswerOnce(typed: string, correctAnswer: string): AnswerEvaluation {
  const typedExp = coreNormalize(typed, true)
  const typedStr = coreNormalize(typed, false)
  if (!typedExp) return EMPTY_EVAL

  const typedFlex = stripFillerWords(typedExp)
  const alts = String(correctAnswer ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
  if (alts.length === 0) return EMPTY_EVAL

  // 1) Строгое сравнение по всем вариантам эталона (включая разбор
  //    «или»/запятых/слэшей и опускаемых уточнений в скобках)
  for (const variant of expandAnswerVariants(correctAnswer)) {
    const altExp = coreNormalize(variant.text, true)
    const altStr = coreNormalize(variant.text, false)
    const altFlex = stripFillerWords(altExp)
    if (strictMatch(typedExp, typedStr, typedFlex, altExp, altStr, altFlex)) {
      return { correct: true, strict: true, matched: variant.parent, issues: [], softWordIndexes: [] }
    }
  }

  // 2) Мягкое сравнение: разница ТОЛЬКО в артиклях и/или словах-маячках.
  //    Костяк предложения (в том числе формы present continuous) должен совпасть.
  const best: { issues: AnswerIssue[]; softTokens: Set<string>; matched: string } | null =
    evaluateSoft(typedExp, typedFlex)

  if (!best) return EMPTY_EVAL
  const raw = String(typed ?? '')
  const words = raw.split(/\s+/).filter(Boolean)
  const softWordIndexes: number[] = []
  words.forEach((w, i) => {
    const toks = expandWordToTokens(w)
    if (toks.some((t) => best.softTokens.has(t))) softWordIndexes.push(i)
  })
  return { correct: true, strict: false, matched: best.matched, issues: best.issues, softWordIndexes }

  // ── внутренняя функция: ищет вариант эталона, совпадающий по «костяку» ──────
  function evaluateSoft(
    tExp: string,
    tFlex: string,
  ): { issues: AnswerIssue[]; softTokens: Set<string>; matched: string } | null {
    let result: { issues: AnswerIssue[]; softTokens: Set<string>; matched: string } | null = null
    for (const alt of alts) {
      const aExp = coreNormalize(alt, true)
      const aFlex = stripFillerWords(aExp)

      const tFillers = findFillerTokens(tExp)
      const aFillers = findFillerTokens(aExp)
      const tFillerSet = new Set(tFillers)
      const aFillerSet = new Set(aFillers)

      // Междометия по сторонам: убираем из костяка симметрично, лишние у ученика —
      // подсвечиваем как мягкие («Look! …» = «…»)
      const tInters = tokensOf(tFlex).filter((t) => INTERJECTION_WORDS.has(t))
      const aInters = tokensOf(aFlex).filter((t) => INTERJECTION_WORDS.has(t))
      const tInterSet = new Set(tInters)
      const aInterSet = new Set(aInters)

      // Костяк: убираем маячки, артикли и междометия, сравниваем токены по порядку
      const tCore = tokensOf(tFlex).filter((t) => !ARTICLE_WORDS.has(t) && !tInterSet.has(t))
      const aCore = tokensOf(aFlex).filter((t) => !ARTICLE_WORDS.has(t) && !aInterSet.has(t))
      if (!equalTokenLists(tCore, aCore)) continue

      // Совпало по костяку — собираем расхождения
      const issues: AnswerIssue[] = []
      const softTokens = new Set<string>()

      // Лишние междометия у ученика (в эталоне их нет)
      for (const it of tInters) {
        if (!aInterSet.has(it)) {
          issues.push({
            kind: 'filler',
            typed: it,
            canonical: '',
            message: `«${it}» — междометие/обращение, его можно опустить. Засчитано.`,
          })
          softTokens.add(it)
        }
      }

      // Артикли в порядке появления: у ученика vs в эталоне
      const tArticles = tokensOf(tFlex).filter((t) => ARTICLE_WORDS.has(t))
      const aArticles = tokensOf(aFlex).filter((t) => ARTICLE_WORDS.has(t))
      const maxLen = Math.max(tArticles.length, aArticles.length)
      for (let i = 0; i < maxLen; i++) {
        const t = tArticles[i] ?? ''
        const a = aArticles[i] ?? ''
        if (t !== a) {
          issues.push({ kind: 'article', typed: t, canonical: a, message: articleMessage(t, a) })
          if (t) softTokens.add(t)
          if (a) softTokens.add(a)
        }
      }

      // Лишние маячки у ученика (в эталоне их нет)
      const aFlexTokens = new Set(tokensOf(aFlex))
      for (const f of tFillerSet) {
        if (!aFillerSet.has(f) && !aFlexTokens.has(f)) {
          issues.push({
            kind: 'filler',
            typed: f,
            canonical: '',
            message: `«${f}» — лишнее слово-маячок (перевод русского «сейчас» и подобных). Это не ошибка, в английском часто обходятся без него.`,
          })
          softTokens.add(f)
        }
      }

      if (!result || issues.length < result.issues.length) {
        result = { issues, softTokens, matched: alt }
      }
    }
    return result
  }
}

// ─── Требования к ответу: минимум слов и обязательные слова (Task 2-a) ────────
// Учитель выставляет на текстовый вопрос дополнительные требования, чтобы ответ
// засчитывался только при их выполнении:
//  - minWords — минимум слов в ответе (0 — не проверять);
//  - requiredTokens — обязательные слова через «|» (напр. «am|is|are» для
//    present continuous): достаточно ОДНОГО из перечисленных слов целым словом.
//    Формат «|» — как в эталоне: перечень равнозначных вариантов (вспомогательный
//    глагол зависит от подлежащего: I→am, he→is, they→are).
// Проверка идёт ПОСЛЕ мягкого сравнения: если костяк ответа не совпал с эталоном,
// требования даже не рассматриваются (показывается обычная ошибка).

export interface AnswerRequirements {
  /** Минимальное количество слов в ответе (0/undefined — не проверять) */
  minWords?: number
  /** Обязательные слова: достаточно одного из списка (каждое — целым словом) */
  requiredTokens?: string[]
}

// Результат оценки с учётом требований: requirementsMet — выполнены ли требования
// (true и когда требований нет), requirementHint — человеческое объяснение по-русски,
// если требования не выполнены (показывается ученику вместо/вместе с explanation)
export type AnswerEvaluationWithRequirements = AnswerEvaluation & {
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

// Присутствуют ли слова обязательного токена в ответе ЦЕЛЫМИ словами подряд.
// requiredNorm уже нормализован (normalizeAnswer раскрывает краткие формы:
// «I'm» → «i am» — сравниваем по этим же правилам, что и ответ ученика)
function requiredWordsPresent(answerTokens: string[], requiredNorm: string): boolean {
  const need = tokensOf(requiredNorm)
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

export function evaluateTextAnswerWithRequirements(
  typed: string,
  correctAnswer: string,
  req?: AnswerRequirements,
): AnswerEvaluationWithRequirements {
  const ev = evaluateTextAnswer(typed, correctAnswer)
  // Ответ не совпал с эталоном даже мягко — требования не проверяем
  if (!ev.correct) return { ...ev, requirementsMet: false }

  const minWords = Math.max(0, Math.floor(Number(req?.minWords ?? 0)))
  const required = (req?.requiredTokens ?? [])
    .map((t) => normalizeAnswer(t))
    .filter(Boolean)
  if (minWords === 0 && required.length === 0) return { ...ev, requirementsMet: true }

  // Требования проверяем по нормализованному ответу (краткие формы раскрыты:
  // «i'm» → «i am», регистр/пунктуация сняты; омоglyph-двойники тоже засчитываем)
  const tokens = tokensOf(normalizeAnswer(typed))
  const tokensH = tokensOf(normalizeAnswer(homoglyphize(typed)))
  const requiredPresent = (t: string): boolean => requiredWordsPresent(tokens, t) || requiredWordsPresent(tokensH, t)
  const minWordsCount = Math.max(tokens.length, tokensH.length)

  if (minWords > 0 && minWordsCount < minWords) {
    return {
      ...ev,
      correct: false,
      requirementsMet: false,
      requirementHint: `В ответе должно быть минимум ${minWords} ${wordsPluralRu(minWords)} — сейчас ${minWordsCount}`,
    }
  }

  const missing = required.filter((t) => !requiredPresent(t))
  if (required.length > 0 && missing.length === required.length) {
    // Ни одно из обязательных слов не найдено
    const list = missing.map((t) => `„${t}“`)
    return {
      ...ev,
      correct: false,
      requirementsMet: false,
      requirementHint:
        required.length === 1
          ? `В ответе должно быть слово ${list[0]}`
          : `В ответе должно быть одно из слов: ${joinOrList(list)}`,
    }
  }

  return { ...ev, requirementsMet: true }
}

// Достаёт требования из полей вопроса БД (minWords: число, requiredTokens: строка
// «a|b|c»). Если требований нет — возвращает undefined (проверка не нужна),
// чтобы вызывающий код мог просто вызвать старую функцию сравнения.
export function textRequirementsOf(
  q: { minWords?: number; requiredTokens?: string } | null | undefined,
): AnswerRequirements | undefined {
  if (!q) return undefined
  const minWords = Math.max(0, Math.floor(Number(q.minWords ?? 0)))
  const tokens = String(q.requiredTokens ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
  if (minWords <= 0 && tokens.length === 0) return undefined
  return {
    minWords: minWords > 0 ? minWords : undefined,
    requiredTokens: tokens.length > 0 ? tokens : undefined,
  }
}
