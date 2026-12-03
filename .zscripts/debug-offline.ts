/* Дебаг: какой шаг офлайн-валидатора принимает ветер-sol */
import { offlineValidatePair } from '../src/lib/server/frog'

const UA = 'PobegFrogGame/1.0 (https://github.com/Heropaladin/pobeg-site; frog-word-validator)'

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) return null
  return (await res.json()) as unknown
}

async function wd(term: string, lang: string): Promise<string[]> {
  const url =
    'https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json' +
    `&language=${lang}&uselang=${lang}&limit=20&search=${encodeURIComponent(term)}`
  const d = (await fetchJson(url)) as { search?: { id: string; label?: string }[] } | null
  return (d?.search ?? []).map((s) => `${s.id}(${s.label ?? ''})`)
}

async function wtSection(ru: string, lang: string): Promise<string[]> {
  const url =
    'https://ru.wiktionary.org/w/api.php?action=parse&format=json&prop=wikitext&redirects=1&page=' +
    encodeURIComponent(ru)
  const d = (await fetchJson(url)) as { parse?: { wikitext?: { '*': string } } } | null
  const wt = d?.parse?.wikitext?.['*'] ?? ''
  const chunks = wt.split(/=\s*Перевод\s*=/).slice(1)
  const out: string[] = []
  const re = new RegExp(`^\\|\\s*${lang}\\s*=(.*)$`)
  for (const chunk of chunks) {
    const end = chunk.search(/\n=[^=\n]+=+/)
    const block = end >= 0 ? chunk.slice(0, end) : chunk
    for (const line of block.split('\n')) {
      const m = line.match(re)
      if (m?.[1]) out.push(m[1].trim())
    }
  }
  return out
}

async function main() {
  const pairs = [
    ['ветер', 'sol', 'es'],
    ['вода', 'agua', 'es'],
    ['город', 'ciudad', 'es'],
  ]
  for (const [ru, word, lang] of pairs) {
    const [ruIds, wordIds, sections, verdict] = await Promise.all([
      wd(ru, 'ru'),
      wd(word, lang),
      wtSection(ru, lang),
      offlineValidatePair(ru, word, lang),
    ])
    const inter = ruIds.filter((x) => wordIds.includes(x))
    console.log(`=== ${ru}-${word} (${lang})`)
    console.log('  wikidata ru:', ruIds.slice(0, 6).join(', '))
    console.log('  wikidata', lang, ':', wordIds.slice(0, 6).join(', '))
    console.log('  intersection:', inter.length ? inter.join(', ') : 'НЕТ')
    console.log('  wt es-section:', sections.length ? sections.join(' // ') : 'НЕТ СЕКЦИИ')
    console.log('  verdict:', verdict === null ? 'null' : verdict.verdict)
  }
}

void main()
