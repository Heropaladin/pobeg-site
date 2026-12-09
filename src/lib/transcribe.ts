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
