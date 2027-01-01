/* Прямой тест офлайн-валидатора v2 (Wikidata + блок «Перевод» Викисловаря) */
import { offlineValidatePair } from '../src/lib/server/frog'

interface Case {
  ru: string
  word: string
  lang: string
  expect: 'valid' | 'bad_pair' | 'not_word' | 'null'
  label: string
}

const cases: Case[] = [
  { ru: 'кошка', word: 'gato', lang: 'es', expect: 'valid', label: 'кошка-gato (es) верная пара' },
  { ru: 'небоскреб', word: 'perro', lang: 'es', expect: 'bad_pair', label: 'небоскреб-perro (es) НЕВЕРНЫЙ перевод' },
  { ru: 'ветер', word: 'sol', lang: 'es', expect: 'bad_pair', label: 'ветер-sol (es) НЕВЕРНЫЙ (ветер-wind)' },
  { ru: 'ветер', word: 'viento', lang: 'es', expect: 'valid', label: 'ветер-viento (es) верная' },
  { ru: 'хлеб', word: 'pan', lang: 'es', expect: 'valid', label: 'хлеб-pan (es) верная' },
  { ru: 'стол', word: 'silla', lang: 'es', expect: 'bad_pair', label: 'стол-silla (es) НЕВЕРНЫЙ (стол-chair)' },
  { ru: 'книга', word: 'book', lang: 'en', expect: 'valid', label: 'книга-book (en) верная' },
  { ru: 'бежать', word: 'run', lang: 'en', expect: 'valid', label: 'бежать-run (en) через блок Перевод' },
  { ru: 'ключ', word: 'key', lang: 'en', expect: 'valid', label: 'ключ-key (en) верная' },
  { ru: 'ключ', word: 'lock', lang: 'en', expect: 'bad_pair', label: 'ключ-lock (en) НЕВЕРНЫЙ' },
  { ru: 'кошка', word: 'ねこ', lang: 'ja', expect: 'valid', label: 'кошка-ねこ (ja) кана через Wikidata' },
  { ru: 'красивый', word: 'beautiful', lang: 'en', expect: 'valid', label: 'красивый-beautiful (en)' },
  { ru: 'идти пешком', word: 'walk', lang: 'en', expect: 'valid', label: 'идти пешком-walk (en) фраза, существование' },
  { ru: 'мышь', word: 'mouse', lang: 'en', expect: 'valid', label: 'мышь-mouse (en) верная' },
  { ru: 'дом', word: 'casa', lang: 'es', expect: 'valid', label: 'дом-casa (es) верная' },
  { ru: 'дом', word: 'perro', lang: 'es', expect: 'bad_pair', label: 'дом-perro (es) НЕВЕРНЫЙ' },
  { ru: 'ыыыы', word: 'qzjxv', lang: 'es', expect: 'not_word', label: 'ыыыы-qzjxv несуществующие' },
  { ru: 'собака', word: 'perro', lang: 'es', expect: 'valid', label: 'собака-perro (es) верная' },
]

async function main() {
  let ok = 0
  let fail = 0
  for (const c of cases) {
    let v: Awaited<ReturnType<typeof offlineValidatePair>>
    try {
      v = await offlineValidatePair(c.ru, c.word, c.lang)
    } catch (e) {
      console.log(`ERROR ${c.label}: ${String(e)}`)
      fail++
      continue
    }
    const got = v === null ? 'null' : v.verdict
    const pass = got === c.expect
    if (pass) ok++
    else fail++
    const msg = v && 'message' in v ? ` | "${v.message}"` : ''
    console.log(`${pass ? 'OK  ' : 'FAIL'} ${c.label}: got=${got}${msg}`)
  }
  console.log(`\nИТОГ: ${ok} ok, ${fail} fail`)
}

void main()
