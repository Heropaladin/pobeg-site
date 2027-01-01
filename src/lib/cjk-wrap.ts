// ─── Кана + чтение не разрываются по строкам ───────────────────────────────────
// Проблема: в текстах уроков (особенно японских) японская буква и её романдзи
// стояли рядом («あ (a)», «う — u»), но браузер мог перенести строку МЕЖДУ
// буквой и чтением — на телефоне выглядело так, будто «у» и её романдзи —
// разные куски текста.
//
// Решение: при рендере находим пары «кана/кандзи + короткое чтение» и
// оборачиваем их в неразрывный span (white-space: nowrap). Перенос строк
// остаётся возможным ВНУТРИ длинных предложений — склеиваются только
// буква со своим чтением.
//
// Два режима:
//  • splitCjkGroups(text) — для простого текста: возвращает куски с флагом
//    nowrap (RichSpan и другие React-рендеры);
//  • cjkNoWrapHtml(html) — для rich-html (dangerouslySetInnerHTML): те же
//    правила поверх готового HTML. Паттерны не совпадают, если внутри пары
//    стоит тег (< >) — разметка не портится.

// Кана: хирагана + катакана + длительность ー + 中点・; кандзи: CJK-иероглифы
// (унифицированные + расширение A) — «漢字 (かんじ)» тоже склеится.
const KANA_RUN = '[\\u3040-\\u30FF\\u31F0-\\u31FF\\u3400-\\u4DBF\\u4E00-\\u9FFF]+'
// Чтение: короткий латинский романдзи (а–я тоже допускаем — практическая
// транскрипция), в скобках или после тире. Ограничение длины не даёт склеить
// длинные куски предложения в один неразрывный столб.
const READING = '[A-Za-zА-Яа-яЁё]{1,12}'
const READING_IN_PARENS = '[A-Za-zА-Яа-яЁё\\u3040-\\u30FF\\u4E00-\\u9FFF]{1,16}'

const GAP = '[ \\t]*(?:[—–-][ \\t]*)?' // пробелы и/или одно тире между буквой и чтением

// Пара целиком: あ (a) · あ — a · おばさん (obasan) · 漢字 (かんじ)
const PAIR_RE = new RegExp(
  `(${KANA_RUN})${GAP}(?:[(（]\\s*(${READING_IN_PARENS})\\s*[)）]|(${READING}))`,
  'g',
)

export interface CjkSegment {
  text: string
  nowrap: boolean
}

/** Разбить текст на куски: пары «кана + чтение» помечены nowrap. */
export function splitCjkGroups(text: string): CjkSegment[] {
  const segments: CjkSegment[] = []
  let last = 0
  for (const m of text.matchAll(PAIR_RE)) {
    const start = m.index ?? 0
    if (start > last) segments.push({ text: text.slice(last, start), nowrap: false })
    segments.push({ text: m[0], nowrap: true })
    last = start + m[0].length
  }
  if (last < text.length) segments.push({ text: text.slice(last), nowrap: false })
  return segments
}

/**
 * Обернуть пары «кана + чтение» в неразрывный span внутри готового HTML.
 * Регулярка не содержит < и > в читаемой части — теги не ломаются;
 * pair, разорванный разметкой (<b>внутри</b>), просто остаётся как был.
 */
export function cjkNoWrapHtml(html: string): string {
  return html.replace(
    PAIR_RE,
    (match) => `<span style="white-space:nowrap">${match}</span>`,
  )
}
