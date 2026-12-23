// ─── Локальные конвертеры транскрипции (без сети и ключей) ──────────────────────
// Нужны «Умному добавлению» (/api/vocabulary/auto-enrich): на хостингах без
// доступа к ИИ-модели (Render) транскрипцию раньше взять было неоткуда —
// теперь она собирается детерминированно по правилам:
//
//   spanishToRuPractical — испанская орфография → русская практическая
//   транскрипция учебников («sol» → «соль», «hola» → «оля», «buenos días» →
//   «буэнос диас»), ударение отмечается акутом.
//   ВАЖНО ПРО ИСПАНСКИЕ B/V: буквы B и V произносятся ОДИНАКОВО — [б]
//   (в начале слова твёрдое «б», между гласными ослабленное). Звука [в] в
//   испанском НЕТ, поэтому в русской транскрипции испанских слов буква «в»
//   запрещена: la vaca → «ла бака», el vino → «эль бино», beber → «бебер».
//   spanishToIpa — испанская орфография → IPA (/ˈsol/, /ˈola/).
//   ipaToRuPractical — IPA из словарей (dictionaryapi.dev, Викисловарь) →
//   приближённая русская практическая транскрипция (/ˈkɒpi/ → «копи»).
//
// Правила основаны на школьной традиции практической транскрипции; это
// приближение — поле транскрипции в форме слова всегда можно поправить руками.

const ACUTE = '\u0301' // комбинируемое ударение: о → о́

// ─── Испанский ──────────────────────────────────────────────────────────────────

// Базовые гласные испанского → русские (ü — как u)
const ES_VOWEL_RU: Record<string, string> = {
  a: 'а', e: 'э', i: 'и', o: 'о', u: 'у',
  á: 'а', é: 'э', í: 'и', ó: 'о', ú: 'у',
  ü: 'у',
}

const ES_VOWEL_IPA: Record<string, string> = {
  a: 'a', e: 'e', i: 'i', o: 'o', u: 'u',
  á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u',
  ü: 'u',
}

// Дифтонги без ударения. Русская школьная традиция: ie → ье, ue → уэ, iu → ю…
const ES_DIPH_RU: Record<string, string> = {
  ai: 'ай', ay: 'ай', au: 'ау', ei: 'эй', ey: 'эй', eu: 'эу',
  oi: 'ой', oy: 'ой',
  ia: 'иа', ie: 'ье', io: 'ио',
  ua: 'уа', ue: 'уэ', ui: 'уи', uo: 'уо',
  iu: 'ю', // ciudad → сьюдад
}

const ES_DIPH_IPA: Record<string, string> = {
  ai: 'ai', ay: 'ai', au: 'au', ei: 'ei', ey: 'ei', eu: 'eu',
  oi: 'oi', oy: 'oi', ia: 'ja', ie: 'je', io: 'jo',
  ua: 'wa', ue: 'we', ui: 'wi', uo: 'wo', iu: 'ju',
}

const RU_VOWELS = 'аеиоуэюё'
const IPA_VOWELS = 'aeiou'

interface VowelEvent {
  cluster: number // индекс гласного кластера
  pos: number // позиция русской/IPA гласной в собираемой строке
}

interface WalkResult {
  text: string
  syllableStarts: number[] // начало слога (для ˈ в IPA): слог = согласные перед кластером
  events: VowelEvent[]
}

// Убирает пунктуацию по краям слова
function cleanWord(word: string): string {
  return word.replace(/^[¿¡"'«(\s-]+/, '').replace(/[.,!?;:"»')\s-]+$/, '')
}

// Общий проход по испанскому слову: собирает текст + карту гласных событий
function walkSpanish(w: string, toRu: boolean): WalkResult {
  let out = ''
  const syllableStarts: number[] = []
  const events: VowelEvent[] = []
  let cluster = -1
  let lastVowelEnd = 0 // позиция сразу после последней гласной — начала следующего слога

  const closeCluster = () => { cluster = -1 }

  const openCluster = () => {
    cluster = syllableStarts.length
    syllableStarts.push(lastVowelEnd)
  }

  let i = 0
  const n = w.length
  while (i < n) {
    const c = w[i]
    const c2 = w.slice(i, i + 2)
    const next = w[i + 1] ?? ''
    const next2 = w.slice(i + 1, i + 3)

    // ── гласные (включая ударные á é í ó ú и ü) ──
    if (c in ES_VOWEL_RU) {
      const pair = next in ES_VOWEL_RU ? c2 : ''
      const pairBase = pair.replace(/[áéíóú]/g, (m) => ({ á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' })[m] ?? m)
      if (pair) {
        if (/[áéíóú]/.test(pair)) {
          // ударная гласная в паре → hiatus: гласные по отдельности
          if (cluster < 0) openCluster()
          events.push({ cluster, pos: out.length })
          out += toRu ? ES_VOWEL_RU[c] : ES_VOWEL_IPA[c]
          lastVowelEnd = out.length
          i += 1
          continue
        }
        // безударный дифтонг одной связкой
        if (cluster < 0) openCluster()
        const chunk = toRu ? (ES_DIPH_RU[pairBase] ?? '') : (ES_DIPH_IPA[pairBase] ?? pairBase)
        for (const ch of chunk) {
          const isVowel = toRu ? RU_VOWELS.includes(ch) : IPA_VOWELS.includes(ch)
          if (isVowel) events.push({ cluster, pos: out.length })
          out += ch
        }
        lastVowelEnd = out.length
        i += 2
        continue
      }
      // одиночная гласная
      if (cluster < 0) openCluster()
      events.push({ cluster, pos: out.length })
      out += toRu ? ES_VOWEL_RU[c] : ES_VOWEL_IPA[c]
      lastVowelEnd = out.length
      i += 1
      continue
    }

    // ── согласные ──
    closeCluster()
    let chunk = ''
    let step = 1
    if (c2 === 'ch') { chunk = toRu ? 'ч' : 'tʃ'; step = 2 }
    else if (c2 === 'll') { chunk = toRu ? 'ль' : 'ʝ'; step = 2 }
    else if (c2 === 'rr') { chunk = toRu ? 'рр' : 'r'; step = 2 }
    else if (c === 'c') {
      if (next === 'e' || next === 'i') chunk = toRu ? 'с' : 's'
      else if (next === 'i' && 'aeo'.includes(next2[0] ?? '')) chunk = toRu ? 'сь' : 'sj' // cielo → сьело
      else chunk = toRu ? 'к' : 'k'
    }
    else if (c === 'g') {
      if (next === 'e' || next === 'i') chunk = toRu ? 'х' : 'x'
      else if (c2 === 'gu' && (w[i + 2] === 'e' || w[i + 2] === 'i')) { chunk = toRu ? 'г' : 'ɡ'; step = 2 }
      else if (c2 === 'gü' && (w[i + 2] === 'e' || w[i + 2] === 'i')) { chunk = toRu ? 'гу' : 'ɡw'; step = 2 }
      else chunk = toRu ? 'г' : 'ɡ'
    }
    else if (c === 'q' && next === 'u') { chunk = toRu ? 'к' : 'k'; step = 2 }
    else if (c === 'q') { chunk = toRu ? 'к' : 'k' }
    else if (c === 'j') chunk = toRu ? 'х' : 'x'
    else if (c === 'h') chunk = '' // немая
    else if (c === 'ñ') chunk = toRu ? 'нь' : 'ɲ'
    // Испанские B и V — один звук [б] (звука [в] в испанском нет):
    // «la vaca» → «ла бака», «el vino» → «эль бино»
    else if (c === 'v') chunk = toRu ? 'б' : 'b'
    else if (c === 'z') chunk = toRu ? 'с' : 's'
    else if (c === 'x') chunk = toRu ? 'кс' : 'ks'
    else if (c === 'y') chunk = next in ES_VOWEL_RU ? (toRu ? 'й' : 'ʝ') : (toRu ? 'й' : 'j')
    else if (c === 'l') {
      // l перед согласной и на конце → ль («sol» → «соль», «alto» → «альто»);
      // перед r и l — без смягчения («claro» → «кларо»)
      const beforeConsonant = (next !== '' && !(next in ES_VOWEL_RU) && next !== 'r') || next === ''
      chunk = toRu ? (beforeConsonant ? 'ль' : 'л') : 'l'
    }
    else if (c === 'r') chunk = toRu ? 'р' : 'ɾ'
    else if (c === 'b') chunk = toRu ? 'б' : 'b'
    else if (c === 'd') chunk = toRu ? 'д' : 'd'
    else if (c === 'f') chunk = toRu ? 'ф' : 'f'
    else if (c === 'm') chunk = toRu ? 'м' : 'm'
    else if (c === 'n') chunk = toRu ? 'н' : 'n'
    else if (c === 'p') chunk = toRu ? 'п' : 'p'
    else if (c === 't') chunk = toRu ? 'т' : 't'
    else if (c === 'k') chunk = toRu ? 'к' : 'k'
    else if (c === 's') chunk = toRu ? 'с' : 's'
    else if (c === 'w') chunk = toRu ? 'у' : 'w'
    else chunk = ''
    out += chunk
    i += step
  }

  return { text: out, syllableStarts, events }
}

// Индекс кластера под ударением по учебному правилу (без акута в слове):
// слово кончается на гласную/n/s → предпоследний слог, иначе последний
function defaultStressCluster(clean: string, clusterCount: number): number {
  if (clusterCount < 2) return -1
  const last = clean[clean.length - 1] ?? ''
  const endsOpen = 'aeiou'.includes(last) || last === 'n' || last === 's'
  return endsOpen ? clusterCount - 2 : clusterCount - 1
}

function renderSpanishWord(word: string, toRu: boolean): string {
  const w = cleanWord(word.toLowerCase())
  if (!w) return ''
  const res = walkSpanish(w, toRu)
  let text = res.text
  if (!res.events.length) return text

  if (toRu) {
    // Русская практическая: акут на гласной под ударением
    let targetPos = -1
    const accentIdx = w.search(/[áéíóú]/)
    if (accentIdx >= 0) {
      const vowelsBefore = [...w.slice(0, accentIdx)].filter((ch) => ch in ES_VOWEL_RU).length
      targetPos = res.events[Math.min(vowelsBefore, res.events.length - 1)].pos
    } else {
      const sc = defaultStressCluster(w, res.syllableStarts.length)
      if (sc >= 0) {
        const evs = res.events.filter((ev) => ev.cluster === sc)
        // сильная гласная (а/э/о) ближе к концу; иначе последняя
        const strong = [...evs].reverse().find((ev) => 'аео'.includes(text[ev.pos] ?? ''))
        targetPos = (strong ?? evs[evs.length - 1])?.pos ?? -1
      }
    }
    if (targetPos >= 0) text = text.slice(0, targetPos + 1) + ACUTE + text.slice(targetPos + 1)
  } else {
    // IPA: ˈ перед началом ударного кластера
    let insertAt = -1
    const accentIdx = w.search(/[áéíóú]/)
    if (accentIdx >= 0) {
      // кластер, в котором сидит ударная гласная
      const vowelsBefore = [...w.slice(0, accentIdx)].filter((ch) => ch in ES_VOWEL_RU).length
      const ev = res.events[Math.min(vowelsBefore, res.events.length - 1)]
      insertAt = res.syllableStarts[ev.cluster]
    } else {
      const sc = defaultStressCluster(w, res.syllableStarts.length)
      if (sc >= 0) insertAt = res.syllableStarts[sc]
    }
    if (insertAt !== null && insertAt >= 0) text = text.slice(0, insertAt) + 'ˈ' + text.slice(insertAt)
  }
  return text
}

/** Испанское слово/фраза → русская практическая транскрипция («буэнос диас») */
export function spanishToRuPractical(phrase: string): string {
  const parts = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  return parts.map((p) => renderSpanishWord(p, true)).join(' ')
}

/** Испанское слово/фраза → IPA в косых чертах (/ˈbwenos ˈdias/) */
export function spanishToIpa(phrase: string): string {
  const parts = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  return '/' + parts.map((p) => renderSpanishWord(p, false)).join(' ') + '/'
}

// ─── IPA → русская практическая транскрипция ────────────────────────────────────

// Таблица: длинные совпадения первыми
const IPA_RU: [string, string][] = [
  ['aɪ', 'ай'], ['eɪ', 'эй'], ['ɔɪ', 'ой'], ['aʊ', 'ау'], ['əʊ', 'оу'], ['oʊ', 'о'],
  ['ɪə', 'иэ'], ['ɛə', 'эа'], ['ʊə', 'уэ'],
  ['tʃ', 'ч'], ['dʒ', 'дж'],
  ['iː', 'и'], ['uː', 'у'], ['ɑː', 'а'], ['ɔː', 'о'], ['ɜː', 'ё'], ['eː', 'э'],
  ['æ', 'э'], ['ʌ', 'а'], ['ɑ', 'а'], ['ə', 'э'], ['ɒ', 'о'], ['ɔ', 'о'], ['ɛ', 'э'], ['ɜ', 'ё'],
  ['ɪ', 'и'], ['i', 'и'], ['u', 'у'], ['ʊ', 'у'], ['a', 'а'], ['o', 'о'], ['e', 'э'], ['y', 'и'],
  ['tʃ', 'ч'], ['ts', 'ц'], ['dz', 'дз'],
  ['ʃ', 'ш'], ['ʒ', 'ж'], ['θ', 'т'], ['ð', 'д'], ['ŋ', 'нг'],
  // β — испанский ослабленный b/v между гласными — по школьной традиции «б»:
  // /ˈla βaka/ → «ла бака» (звука [в] в испанском нет)
  ['ɲ', 'нь'], ['ʎ', 'ль'], ['ʝ', 'й'], ['β', 'б'], ['ɣ', 'г'], ['ç', 'х'],
  ['ɡ', 'г'], ['g', 'г'], ['j', 'й'], ['w', 'в'], ['x', 'х'],
  ['b', 'б'], ['c', 'к'], ['d', 'д'], ['f', 'ф'], ['h', 'х'], ['k', 'к'], ['l', 'л'],
  ['m', 'м'], ['n', 'н'], ['p', 'п'], ['r', 'р'], ['s', 'с'], ['t', 'т'], ['v', 'в'], ['z', 'з'],
]

const IPA_RU_VOWELS = 'аеиоуэюё'

/** IPA (/ˈkɒpi/) → «копи» с ударением акутом. Неизвестные символы пропускаются */
export function ipaToRuPractical(ipa: string): string {
  const src = String(ipa ?? '').replace(/[[\]/]+/g, ' ').trim()
  if (!src) return ''
  let out = ''
  let stressNext = false
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (ch === 'ˈ' || ch === 'ˌ') { stressNext = true; i += 1; continue }
    if (ch === ' ') { out += ' '; i += 1; continue }
    if ('.ːˑ˥˦˧˨˩ʰ'.includes(ch)) { i += 1; continue }
    let matched = false
    for (const [sym, ru] of IPA_RU) {
      if (src.startsWith(sym, i)) {
        for (const c of ru) {
          if (IPA_RU_VOWELS.includes(c)) {
            out += c + (stressNext ? ACUTE : '')
            stressNext = false
          } else out += c
        }
        i += sym.length
        matched = true
        break
      }
    }
    if (!matched) i += 1
  }
  return out.replace(/\s+/g, ' ').trim()
}

/**
 * Испанская практическая транскрипция: русская «в» → «б».
 * Страховка поверх конвертера и LLM: нейросеть любит писать «ла вака» для
 * «la vaca», хотя звука [в] в испанском нет — буквы B и V всегда звучат как [б].
 * Применяется только к полю транскрипции (не к переводу: «vino» = «вино» —
 * в русском переводе «в» законна).
 */
export function fixSpanishRuTranscription(text: string): string {
  return String(text ?? '').replace(/[вВ]/g, (ch) => (ch === 'В' ? 'Б' : 'б'))
}

/** Приводит транскрипцию из любых источников к аккуратному виду: без /../, [..] */
export function normalizeTranscription(raw: string): string {
  let t = String(raw ?? '').trim()
  t = t.replace(/^[[(/]+/, '').replace(/[\])/$]+$/, '')
  return t.replace(/\s+/g, ' ').trim().slice(0, 60)
}

/** Ударение в русской практической транскрипции — всегда акут: «библиоте'ка»,
 *  «библиоте́ка» (апостроф/гравис от LLM и словарей) → «библиоте́ка» */
export function normalizeRuStress(text: string): string {
  return String(text ?? '').replace(/([аеиоуэюё])['′ʼ`]/gi, `$1${ACUTE}`)
}

// ─── Японский: кана → ромадзи (Хёпберн) → русская практическая (Поливанов) ──────
// «Умному добавлению» (/api/vocabulary/auto-enrich) нужна детерминированная
// транскрипция японских слов, работающая БЕЗ сети и LLM (на Render конфига нет,
// а Викисловарь знает японские слова только в кане с redirect'ами). Правила:
//   kanaToRomaji          — кана (хирагана + катакана) → ромадзи по Хёпберну,
//                           «вапуро»-стиль: おにいさん → oniisan, コーヒー → koohii.
//                           Кандзи конвертер НЕ читает (чтений много) — вернёт ''.
//   romajiToRuPractical   — ромадзи → русская практическая по Поливанову:
//                           oniisan → «онисан», ohayou → «охаё», konbanwa → «комбанва».
//                           Долгие гласные схлопываются («ии»→«и», «оу»→«о»),
//                           ei → «эй» (せんせい → сэнсэй), ん перед б/п/м → «м».
//   japaneseToRuPractical — кана → Поливанов сразу (композиция двух выше).
// Это приближение: поле транскрипции в форме слова всегда можно поправить руками.

// Морa: кана → ромадзи (Хёпберн, «вапуро»-стиль без макронов)
const KANA_ROMAJI: Record<string, string> = {
  // хирагана
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o',
  ん: 'n',
  // катакана
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o',
  カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go',
  サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
  ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no',
  ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
  パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo',
  ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
  ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro',
  ワ: 'wa', ヰ: 'wi', ヱ: 'we', ヲ: 'o',
  ン: 'n',
  ヴ: 'vu',
  // маленькие гласные (ァィゥェォ ぁぃぅぇぉ) — как обычные
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o',
}

// Йотированные (きゃ/しゃ/ちゃ…): база → согласная для связки + малая ゃ/ゅ/ょ
const KANA_YOON_BASE: Record<string, string> = {
  き: 'ky', ぎ: 'gy', し: 'sh', じ: 'j', ち: 'ch', ぢ: 'j',
  に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry',
  キ: 'ky', ギ: 'gy', シ: 'sh', ジ: 'j', チ: 'ch', ヂ: 'j',
  ニ: 'ny', ヒ: 'hy', ビ: 'by', ピ: 'py', ミ: 'my', リ: 'ry',
}
const KANA_SMALL_Y: Record<string, string> = { ゃ: 'a', ゅ: 'u', ょ: 'o', ャ: 'a', ュ: 'u', ョ: 'o' }

const KANA_ROMAJI_VOWELS = 'aiueo'

/** Кандзи/повторитель 々 — конвертер чтений не поддерживает */
function hasKanji(text: string): boolean {
  return /[\u4E00-\u9FFF\u3400-\u4DBF\u3005\u3006]/.test(text)
}

/** Кана → ромадзи (Хёпберн, «вапуро»): おにいさん → oniisan, コーヒー → koohii.
 *  '' — в строке есть кандзи (чтение по кане построить нельзя) или нет каны вовсе */
export function kanaToRomaji(text: string): string {
  const src = String(text ?? '').trim()
  if (!src || hasKanji(src)) return ''
  let out = ''
  let lastVowel = ''
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const c2 = src.slice(i, i + 2)
    // йотированные связки きゃ/シャ/チュ…
    const yoonSmall = KANA_SMALL_Y[c2[1] ?? '']
    if (c in KANA_YOON_BASE && yoonSmall) {
      const rom = KANA_YOON_BASE[c] + yoonSmall
      out += rom
      lastVowel = rom[rom.length - 1]
      i += 1
      continue
    }
    if (c === 'っ' || c === 'ッ') {
      // удвоение согласного: にっぽん → nippon; っち → tchi (Хёпберн)
      const nextRom = KANA_ROMAJI[src[i + 1] ?? ''] ?? KANA_YOON_BASE[src[i + 1] ?? ''] ?? ''
      if (nextRom) {
        const first = nextRom[0] === 'c' ? 't' : nextRom[0]
        out += first
        continue
      }
      continue // っ в конце слова не звучит
    }
    if (c === 'ー' || c === 'ｰ' || c === '−') {
      // долгота: コーヒー → koohii — повторяем предыдущую гласную
      if (lastVowel) out += lastVowel
      continue
    }
    const rom = KANA_ROMAJI[c]
    if (rom) {
      // Частицы на конце токена читаются иначе: こんにちは (wa), へ (e) —
      // словарное ромадзи: konnichiwa, а не konnichiha
      const atTokenEnd = i + 1 >= src.length || src[i + 1] === ' '
      let emitted = rom
      if (atTokenEnd && (c === 'は' || c === 'ハ')) emitted = 'wa'
      else if (atTokenEnd && (c === 'へ' || c === 'ヘ')) emitted = 'e'
      out += emitted
      lastVowel = KANA_ROMAJI_VOWELS.includes(emitted[emitted.length - 1]) ? emitted[emitted.length - 1] : ''
      continue
    }
    if (/[a-z0-9\s-]/i.test(c)) {
      out += c
      lastVowel = ''
      continue
    }
    // незнакомый символ (знаки препинания, иное) — пропускаем
  }
  return out.trim()
}

// Морa: ромадзи → русская практическая (Поливанов). Длинные совпадения первыми:
// порядок в массиве ВАЖЕН (shi проверяется раньше s+i, tsu раньше t+u)
const ROMAJI_MORA_RU: [string, string][] = [
  // 3-символьные связки
  ['kya', 'кя'], ['kyu', 'кю'], ['kyo', 'кё'],
  ['gya', 'гя'], ['gyu', 'гю'], ['gyo', 'гё'],
  ['sha', 'ся'], ['shu', 'сю'], ['sho', 'сё'], ['she', 'се'], ['shi', 'си'],
  ['cha', 'тя'], ['chu', 'тю'], ['cho', 'тё'], ['che', 'тэ'], ['chi', 'ти'],
  ['ja', 'дзя'], ['ju', 'дзю'], ['jo', 'дзё'], ['je', 'дзэ'], ['ji', 'дзи'],
  ['tsa', 'ца'], ['tsu', 'цу'], ['tso', 'цо'], ['tse', 'цэ'],
  ['nya', 'ня'], ['nyu', 'ню'], ['nyo', 'нё'],
  ['hya', 'хя'], ['hyu', 'хю'], ['hyo', 'хё'],
  ['bya', 'бя'], ['byu', 'бю'], ['byo', 'бё'],
  ['pya', 'пя'], ['pyu', 'пю'], ['pyo', 'пё'],
  ['mya', 'мя'], ['myu', 'мю'], ['myo', 'мё'],
  ['rya', 'ря'], ['ryu', 'рю'], ['ryo', 'рё'],
  ['dya', 'дя'], ['dyu', 'дю'], ['dyo', 'дё'],
  // 2-символьные слоги
  ['ka', 'ка'], ['ki', 'ки'], ['ku', 'ку'], ['ke', 'кэ'], ['ko', 'ко'],
  ['ga', 'га'], ['gi', 'ги'], ['gu', 'гу'], ['ge', 'гэ'], ['go', 'го'],
  ['sa', 'са'], ['su', 'су'], ['se', 'сэ'], ['so', 'со'], ['si', 'си'],
  ['za', 'дза'], ['zu', 'дзу'], ['ze', 'дзэ'], ['zo', 'дзо'],
  ['ta', 'та'], ['te', 'тэ'], ['to', 'то'], ['ti', 'ти'], ['tu', 'цу'],
  ['da', 'да'], ['de', 'дэ'], ['do', 'до'], ['di', 'дзи'], ['du', 'дзу'],
  ['na', 'на'], ['ni', 'ни'], ['nu', 'ну'], ['ne', 'нэ'], ['no', 'но'],
  ['ha', 'ха'], ['hi', 'хи'], ['fu', 'фу'], ['he', 'хэ'], ['ho', 'хо'],
  ['ba', 'ба'], ['bi', 'би'], ['bu', 'бу'], ['be', 'бэ'], ['bo', 'бо'],
  ['pa', 'па'], ['pi', 'пи'], ['pu', 'пу'], ['pe', 'пэ'], ['po', 'по'],
  ['ma', 'ма'], ['mi', 'ми'], ['mu', 'му'], ['me', 'мэ'], ['mo', 'мо'],
  ['ya', 'я'], ['yu', 'ю'], ['yo', 'ё'],
  ['ra', 'ра'], ['ri', 'ри'], ['ru', 'ру'], ['re', 'рэ'], ['ro', 'ро'],
  ['wa', 'ва'], ['wi', 'ви'], ['we', 'вэ'], ['wo', 'во'],
  ['va', 'ва'], ['vi', 'ви'], ['ve', 'вэ'], ['vo', 'во'], ['vu', 'вю'],
  // 1-символьные (гласные и ん)
  ['a', 'а'], ['i', 'и'], ['u', 'у'], ['e', 'э'], ['o', 'о'],
  ['n', 'н'], ['m', 'м'],
]

// Одиночный согласный вне слога (удвоение: kka, tta) или мусор
const ROMAJI_SINGLE_RU: Record<string, string> = {
  k: 'к', g: 'г', s: 'с', z: 'дз', t: 'т', d: 'д', n: 'н', h: 'х',
  f: 'ф', b: 'б', p: 'п', m: 'м', r: 'р', w: 'в', y: 'й', v: 'в',
  c: 'т', j: 'дз', l: 'л', q: 'к', x: 'кс',
}

const RU_ALL_VOWELS = 'аеиоуэюё'

/** Ромадзи (Хёпберн) → русская практическая по Поливанову:
 *  oniisan → «онисан», ohayou → «охаё», konbanwa → «комбанва», matcha → «маття» */
export function romajiToRuPractical(romaji: string): string {
  const src = String(romaji ?? '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .replace(/[-\s]+/g, ' ')
    .trim()
  if (!src) return ''
  let out = ''
  let i = 0
  const lastRu = () => out[out.length - 1] ?? ''
  while (i < src.length) {
    if (src[i] === ' ') {
      out += ' '
      i += 1
      continue
    }
    let matched: [string, string] | null = null
    for (const pair of ROMAJI_MORA_RU) {
      if (src.startsWith(pair[0], i)) {
        matched = pair
        break
      }
    }
    if (matched) {
      const [rom, ru] = matched
      // Долгие гласные и зияния по Поливанову: гласная + «у» — всегда долгота
      // (ou/you/au → о/ё/а: «аригато», «охаё», «токё»), «ii/aa/ee» схлопываются
      // («онисан»), разные гласные перед «и» дают «й»: ai→ай, ui→уй, ei→эй,
      // oi→ой (сэнсэй, гакусэй)
      if (rom.length === 1 && RU_ALL_VOWELS.includes(lastRu())) {
        const prev = lastRu()
        if (ru === 'и' && (prev === 'а' || prev === 'у' || prev === 'э' || prev === 'о')) {
          out += 'й'
          i += 1
          continue
        }
        if (ru === 'у' || prev === ru) {
          i += 1
          continue
        }
      }
      out += ru
      i += rom.length
      continue
    }
    const c = src[i]
    if (ROMAJI_SINGLE_RU[c]) out += ROMAJI_SINGLE_RU[c]
    i += 1
  }
  // ん перед б/п/м произносится как «м»: konbanwa → «комбанва»
  out = out.replace(/н(?=[бпм])/g, 'м')
  return out.replace(/\s+/g, ' ').trim()
}

/** Японское слово/фраза каной → русская практическая (Поливанов):
 *  おにいさん → «онисан», ねこ → «нэко». '' — есть кандзи или каны */
export function japaneseToRuPractical(text: string): string {
  const romaji = kanaToRomaji(text)
  return romaji ? romajiToRuPractical(romaji) : ''
}
