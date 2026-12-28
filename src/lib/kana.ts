// ─── Таблица японской каны для тренажёра ─────────────────────────────────────
// «Ряды» (столбцы классической таблицы годзюон + дакутэн/хандакутэн) выбираются
// галочками, как на референсе: каждый ряд — согласная с пятью гласными
// (у ん — один символ). Хирагана и катакана параллельно.

export interface KanaChar {
  /** Символ хираганы (или пусто, если в катакане есть, а в хирагане ряд неполный) */
  h: string
  /** Символ катаканы */
  k: string
  /** Основной ромадзи-ответ */
  romaji: string
  /** Допустимые варианты ввода (си/ши, цу/ту, дзи/ди…) */
  alt?: string[]
}

export interface KanaRow {
  id: string
  /** Подпись ряда: «あ · a» */
  label: string
  /** Подпись по-русски: «ряд А», «ряд КА», «дакутэн ГА» */
  ru: string
  chars: KanaChar[]
  /** Дакутэн/хандакутэн — визуально отделяем в сетке настроек */
  dakuten?: boolean
}

export const KANA_ROWS: KanaRow[] = [
  {
    id: 'a', label: 'あ · a', ru: 'ряд А',
    chars: [
      { h: 'あ', k: 'ア', romaji: 'a' },
      { h: 'い', k: 'イ', romaji: 'i' },
      { h: 'う', k: 'ウ', romaji: 'u' },
      { h: 'え', k: 'エ', romaji: 'e' },
      { h: 'お', k: 'オ', romaji: 'o' },
    ],
  },
  {
    id: 'ka', label: 'か · ka', ru: 'ряд КА',
    chars: [
      { h: 'か', k: 'カ', romaji: 'ka' },
      { h: 'き', k: 'キ', romaji: 'ki' },
      { h: 'く', k: 'ク', romaji: 'ku' },
      { h: 'け', k: 'ケ', romaji: 'ke' },
      { h: 'こ', k: 'コ', romaji: 'ko' },
    ],
  },
  {
    id: 'sa', label: 'さ · sa', ru: 'ряд СА',
    chars: [
      { h: 'さ', k: 'サ', romaji: 'sa' },
      { h: 'し', k: 'シ', romaji: 'shi', alt: ['si'] },
      { h: 'す', k: 'ス', romaji: 'su' },
      { h: 'せ', k: 'セ', romaji: 'se' },
      { h: 'そ', k: 'ソ', romaji: 'so' },
    ],
  },
  {
    id: 'ta', label: 'た · ta', ru: 'ряд ТА',
    chars: [
      { h: 'た', k: 'タ', romaji: 'ta' },
      { h: 'ち', k: 'チ', romaji: 'chi', alt: ['ti'] },
      { h: 'つ', k: 'ツ', romaji: 'tsu', alt: ['tu'] },
      { h: 'て', k: 'テ', romaji: 'te' },
      { h: 'と', k: 'ト', romaji: 'to' },
    ],
  },
  {
    id: 'na', label: 'な · na', ru: 'ряд НА',
    chars: [
      { h: 'な', k: 'ナ', romaji: 'na' },
      { h: 'に', k: 'ニ', romaji: 'ni' },
      { h: 'ぬ', k: 'ヌ', romaji: 'nu' },
      { h: 'ね', k: 'ネ', romaji: 'ne' },
      { h: 'の', k: 'ノ', romaji: 'no' },
    ],
  },
  {
    id: 'ha', label: 'は · ha', ru: 'ряд ХА',
    chars: [
      { h: 'は', k: 'ハ', romaji: 'ha', alt: ['wa'] },
      { h: 'ひ', k: 'ヒ', romaji: 'hi' },
      { h: 'ふ', k: 'フ', romaji: 'fu', alt: ['hu'] },
      { h: 'へ', k: 'ヘ', romaji: 'he' },
      { h: 'ほ', k: 'ホ', romaji: 'ho' },
    ],
  },
  {
    id: 'ma', label: 'ま · ma', ru: 'ряд МА',
    chars: [
      { h: 'ま', k: 'マ', romaji: 'ma' },
      { h: 'み', k: 'ミ', romaji: 'mi' },
      { h: 'む', k: 'ム', romaji: 'mu' },
      { h: 'め', k: 'メ', romaji: 'me' },
      { h: 'も', k: 'モ', romaji: 'mo' },
    ],
  },
  {
    id: 'ya', label: 'や · ya', ru: 'ряд Я',
    chars: [
      { h: 'や', k: 'ヤ', romaji: 'ya' },
      { h: 'ゆ', k: 'ユ', romaji: 'yu' },
      { h: 'よ', k: 'ヨ', romaji: 'yo' },
    ],
  },
  {
    id: 'ra', label: 'ら · ra', ru: 'ряд РА',
    chars: [
      { h: 'ら', k: 'ラ', romaji: 'ra' },
      { h: 'り', k: 'リ', romaji: 'ri' },
      { h: 'る', k: 'ル', romaji: 'ru' },
      { h: 'れ', k: 'レ', romaji: 're' },
      { h: 'ろ', k: 'ロ', romaji: 'ro' },
    ],
  },
  {
    id: 'wa', label: 'わ · wa', ru: 'ряд ВА + ん',
    chars: [
      { h: 'わ', k: 'ワ', romaji: 'wa' },
      { h: 'を', k: 'ヲ', romaji: 'wo', alt: ['o'] },
      { h: 'ん', k: 'ン', romaji: 'nn', alt: ['n'] },
    ],
  },
  {
    id: 'ga', label: 'が · ga', ru: 'дакутэн ГА', dakuten: true,
    chars: [
      { h: 'が', k: 'ガ', romaji: 'ga' },
      { h: 'ぎ', k: 'ギ', romaji: 'gi' },
      { h: 'ぐ', k: 'グ', romaji: 'gu' },
      { h: 'げ', k: 'ゲ', romaji: 'ge' },
      { h: 'ご', k: 'ゴ', romaji: 'go' },
    ],
  },
  {
    id: 'za', label: 'ざ · za', ru: 'дакутэн ДЗА', dakuten: true,
    chars: [
      { h: 'ざ', k: 'ザ', romaji: 'za' },
      { h: 'じ', k: 'ジ', romaji: 'ji', alt: ['zi'] },
      { h: 'ず', k: 'ズ', romaji: 'zu' },
      { h: 'ぜ', k: 'ゼ', romaji: 'ze' },
      { h: 'ぞ', k: 'ゾ', romaji: 'zo' },
    ],
  },
  {
    id: 'da', label: 'だ · da', ru: 'дакутэн ДА', dakuten: true,
    chars: [
      { h: 'だ', k: 'ダ', romaji: 'da' },
      { h: 'ぢ', k: 'ヂ', romaji: 'ji', alt: ['di'] },
      { h: 'づ', k: 'ヅ', romaji: 'zu', alt: ['du'] },
      { h: 'で', k: 'デ', romaji: 'de' },
      { h: 'ど', k: 'ド', romaji: 'do' },
    ],
  },
  {
    id: 'ba', label: 'ば · ba', ru: 'дакутэн БА', dakuten: true,
    chars: [
      { h: 'ば', k: 'バ', romaji: 'ba' },
      { h: 'び', k: 'ビ', romaji: 'bi' },
      { h: 'ぶ', k: 'ブ', romaji: 'bu' },
      { h: 'べ', k: 'ベ', romaji: 'be' },
      { h: 'ぼ', k: 'ボ', romaji: 'bo' },
    ],
  },
  {
    id: 'pa', label: 'ぱ · pa', ru: 'хандакутэн ПА', dakuten: true,
    chars: [
      { h: 'ぱ', k: 'パ', romaji: 'pa' },
      { h: 'ぴ', k: 'ピ', romaji: 'pi' },
      { h: 'ぷ', k: 'プ', romaji: 'pu' },
      { h: 'ぺ', k: 'ペ', romaji: 'pe' },
      { h: 'ぽ', k: 'ポ', romaji: 'po' },
    ],
  },
]

export type KanaAlphabet = 'hiragana' | 'katakana' | 'both'

export interface KanaItem {
  /** Ключ статистики: «h:え» / «k:エ» */
  key: string
  char: string
  romaji: string
  alt: string[]
  alphabet: 'hiragana' | 'katakana'
}

// Разворачиваем выбранные ряды в плоский список символов (алфавит по выбору)
export function kanaItemsOf(rows: KanaRow[], alphabet: KanaAlphabet): KanaItem[] {
  const out: KanaItem[] = []
  for (const row of rows) {
    for (const c of row.chars) {
      if (alphabet === 'hiragana' || alphabet === 'both') {
        out.push({ key: `h:${c.h}`, char: c.h, romaji: c.romaji, alt: c.alt ?? [], alphabet: 'hiragana' })
      }
      if (alphabet === 'katakana' || alphabet === 'both') {
        out.push({ key: `k:${c.k}`, char: c.k, romaji: c.romaji, alt: c.alt ?? [], alphabet: 'katakana' })
      }
    }
  }
  return out
}

// Нормализация ответа ученика: нижний регистр, убираем пробелы/дефисы,
// «nn» → «n» (иначе ん не ответить одним «n» — принимает оба варианта)
export function normalizeRomaji(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .trim()
    .replace(/[\s\-'"]/g, '')
    .replace(/nn/g, 'n')
}

// Проверка ответа: основной ромадзи или альтернативы (си/ши, цу/ту, дзи/ди)
export function isKanaCorrect(typed: string, item: KanaItem): boolean {
  const t = normalizeRomaji(typed)
  if (!t) return false
  if (t === normalizeRomaji(item.romaji)) return true
  for (const a of item.alt) {
    if (t === normalizeRomaji(a)) return true
  }
  return false
}
