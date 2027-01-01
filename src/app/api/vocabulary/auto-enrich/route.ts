import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { saveVocabularyMedia } from '@/lib/server/storage'
import { compressVocabularyImage } from '@/lib/server/image-compress'
import { normalizeLang } from '@/lib/langs'
import { fixSpanishRuTranscription, ipaToRuPractical, japaneseToRuPractical, kanaToRomaji, normalizeRuStress, normalizeTranscription, romajiToRuPractical, spanishToIpa, spanishToRuPractical } from '@/lib/transcribe'

export const runtime = 'nodejs'

// ─── «Умное добавление слова» (Smart Add) ──────────────────────────────────────
// POST /api/vocabulary/auto-enrich { word, lang, transcriptionLang? } — собирает
// карточку слова автоматически, без ручного поиска перевода, озвучки и картинки.
// transcriptionLang: 'ru' — практическая транскрипция учебников («ó-la»),
// 'en' — международная IPA ([ˈo.la]). По умолчанию 'ru'.
//
//   Шаг 1. Free Dictionary API (api.dictionaryapi.dev) — определение, фонетическая
//          транскрипция и готовое MP3. ВАЖНО: этот API поддерживает ТОЛЬКО
//          английский; для остальных языков роль словаря играет LLM (шаг 2).
//   Шаг 2. Перевод на русский + транскрипция через LLM (z-ai-web-dev-sdk,
//          бэкенд-only). LLM же проверяет, что слово вообще существует.
//          LLM есть не везде (на Render конфига нет) — дальше работают
//          веб-источники без ключей:
//   Шаг 2a. Перевод — цепочка надёжных источников, работающих с серверных IP:
//          en.Викисловарь (глосса → langlink en-Википедии: «sol» → «Солнце»)
//          → ru.Викисловарь (первое «Значение» секции языка: «sol» → «солнце»)
//          → en-Википедия (точное название → поиск → langlinks)
//          → MyMemory → Google gtx → англ. определение. Перевод обязан быть
//          РУССКИМ: источники без кириллицы в ответе (MyMemory любит отдать
//          английский для пар ja|ru) отбраковываются. Для японского глоссовая
//          цепочка пропускается (английские глоссы вежливых фраз не ищутся в
//          Википедии без мусора) — сразу переводчики. Запросы к Wikimedia идут
//          с ретраем при 429 и redirect=1 (おはよう → お早う), вики-текст статьи
//          качается ОДИН раз на слово (кэш между глоссой и IPA). Ввод с артиклем
//          («el sol») ищется по голому слову («sol»). Цепочка транскрипции ниже. Перед LLM — Free
//          Dictionary API только для en.
//   Шаг 2b. Транскрипция — в выбранном стиле (ru/IPA):
//          LLM → для испанского локальный конвертер (src/lib/transcribe.ts,
//          без сети: «sol» → «соль» / /ˈsol/) → для английского фонетика словаря
//          → для остальных IPA из Викисловаря (ru-режим: IPA → рус. практическая).
//   Шаг 3. Озвучка: MP3 из словаря → Edge TTS (2 попытки) → Google TTS
//          (translate_tts, без ключей) → TTS z-ai как последний резерв.
//   Шаг 4. Картинка: Pixabay API (ключ в PIXABAY_API_KEY, env-only) — первое
//          фото в максимальном разрешении, сжатие sharp в лёгкие WebP.
//   Шаг 5. Скачанные MP3 и картинки заливаются в Supabase Storage через
//          saveVocabularyMedia — детерминированные пути audio|images/vocabulary/*.
//
// В БД ничего не пишем: фронт показывает заполненную карточку на проверку
// и сохраняет её обычным POST /api/vocabulary (там дубликат-чек и папка игрока).
// Эндпоинт открыт ВСЕМ игрокам: медиа пишутся только для НОВЫХ слов (дубликат
// отсекается 409 ещё до скачивания), так что чужие файлы перезаписать нельзя.

const DICT_API = 'https://api.dictionaryapi.dev/api/v2/entries'
const PIXABAY_API = 'https://pixabay.com/api/'
const WIKTIONARY_API = 'https://en.wiktionary.org/w/api.php'
const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php'
const RU_WIKTIONARY_API = 'https://ru.wiktionary.org/w/api.php'
const GOOGLE_TTS_API = 'https://translate.google.com/translate_tts'

// Языки, которые понимает параметр lang у Pixabay (интерпретация поискового
// запроса). Слово приходит на языке курса, поэтому подставляем его же код;
// неизвестные коды отдаём как en (все поддерживаемые коды — в доках API).
const PIXABAY_LANGS = new Set([
  'cs', 'da', 'de', 'en', 'es', 'fr', 'id', 'it', 'hu', 'nl', 'no', 'pl',
  'pt', 'ro', 'ru', 'sk', 'fi', 'sv', 'tr', 'vi', 'th', 'bg', 'zh', 'ja', 'ko',
])

// Cloudflare перед dictionaryapi.dev требует браузерного UA — без него каждый
// запрос получает челлендж «Just a moment…» вместо JSON
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'

// Wikimedia просит честный UA с контактом (policy) — их инфраструктура лояльна
// к серверным IP, в отличие от Google/Lingva
const WIKI_UA = 'PobegSite/1.0 (https://buns-of-gallina.onrender.com; language-learning)'

// Общие артикли в начале слова/фразы: игроки вводят слова с артиклем
// («el sol», «a wood»), а Викисловарь/Википедия/Free Dictionary знают голое слово.
// Отрезаем для словарных поисков (переводчики-фолбэки получают фразу целиком —
// им артикль не мешает)
const LEADING_ARTICLES: Record<string, Set<string>> = {
  es: new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas']),
  en: new Set(['a', 'an', 'the']),
  fr: new Set(['le', 'la', 'les', 'un', 'une', 'des', 'l']),
  de: new Set(['der', 'die', 'das', 'ein', 'eine', 'einen']),
  it: new Set(['il', 'lo', 'la', 'gli', 'le', 'un', 'una']),
  pt: new Set(['o', 'a', 'os', 'as', 'um', 'uma']),
}

/** Голое слово без ведущего артикля («el sol» → «sol», «a wood» → «wood») */
function stripArticle(word: string, lang: string): string {
  const parts = word.trim().split(/\s+/)
  if (parts.length >= 2) {
    const first = parts[0].toLowerCase().replace(/[¿¡.,;:"'«»()]+/g, '')
    if (LEADING_ARTICLES[lang]?.has(first)) {
      const bare = parts.slice(1).join(' ').trim()
      if (bare) return bare
    }
  }
  return word
}

/** Wikimedia-запрос с честным UA и одной повторной попыткой при 429:
 *  у общих облачных IP квоты скромнее, 429 — обычное дело, ретрай спасает */
async function wikiFetch(url: string, timeoutMs = 10000): Promise<{ ok: boolean; status: number; json: () => Promise<unknown> } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': WIKI_UA, 'Api-User-Agent': WIKI_UA },
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      })
      if (res.status === 429) {
        const wait = Math.min(Math.max(Number(res.headers.get('retry-after')) * 1000 || 0, 800), 4000)
        await new Promise((r) => setTimeout(r, wait))
        continue
      }
      return { ok: res.ok, status: res.status, json: () => res.json() }
    } catch {
      return null
    }
  }
  return null
}

// Секции Викисловаря по коду языка курса
const WIKT_SECTIONS: Record<string, string> = {
  es: 'Spanish', en: 'English', ja: 'Japanese', de: 'German', fr: 'French', ru: 'Russian',
}

// Нативные голоса Edge TTS по коду языка курса (женские, базовые локали).
// Языков больше, чем основных курсов: игроки добавляют слова любых языков,
// и фолбэку ниже нельзя быть испанским — им читали английские слова.
const EDGE_VOICES: Record<string, string> = {
  es: 'es-ES-ElviraNeural',
  en: 'en-US-AriaNeural',
  ja: 'ja-JP-NanamiNeural',
  de: 'de-DE-KatjaNeural',
  fr: 'fr-FR-DeniseNeural',
  ru: 'ru-RU-SvetlanaNeural',
  it: 'it-IT-ElsaNeural',
  pt: 'pt-PT-FernandaNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  ko: 'ko-KR-SunHiNeural',
  tr: 'tr-TR-EmelNeural',
  pl: 'pl-PL-ZofiaNeural',
  uk: 'uk-UA-PolinaNeural',
}

const IMAGE_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
}

const WORD_NOT_FOUND = 'Слово не найдено в словаре, попробуйте ввести вручную'

// Минимальный разумный размер файла: меньше — мусор/заглушка, не берём
const MIN_AUDIO_BYTES = 1200
const MIN_IMAGE_BYTES = 1200

interface DictResult {
  status: 'ok' | 'not_found' | 'unreachable'
  phonetic: string
  audioUrl: string
  definition: string
}

/** Шаг 1: Free Dictionary API (только для en — остальные языки он не знает) */
async function fetchDictionary(word: string, lang: string): Promise<DictResult> {
  const empty: DictResult = { status: 'unreachable', phonetic: '', audioUrl: '', definition: '' }
  try {
    const res = await fetch(`${DICT_API}/${lang}/${encodeURIComponent(word)}`, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    })
    if (res.status === 404) return { ...empty, status: 'not_found' }
    if (!res.ok) return empty
    const data: unknown = await res.json()
    const entry = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined
    if (!entry) return { ...empty, status: 'not_found' }

    const phonetics = Array.isArray(entry.phonetics) ? (entry.phonetics as Record<string, unknown>[]) : []
    const phonetic = String(entry.phonetic ?? '').trim() || String(phonetics.find((p) => p.text)?.text ?? '').trim()
    const audioUrl = String(phonetics.find((p) => p.audio)?.audio ?? '').trim()
    const meanings = Array.isArray(entry.meanings) ? (entry.meanings as Record<string, unknown>[]) : []
    let definition = ''
    for (const m of meanings) {
      const defs = Array.isArray(m.definitions) ? (m.definitions as Record<string, unknown>[]) : []
      const d = String(defs[0]?.definition ?? '').trim()
      if (d) {
        definition = d
        break
      }
    }
    return { status: 'ok', phonetic, audioUrl, definition }
  } catch {
    // сеть, таймаут или HTML-челлендж Cloudflare (res.json() бросает) — считаем недоступным
    return empty
  }
}

// ─── Шаг 2: перевод + транскрипция ─────────────────────────────────────────────

/** LLM (z-ai, работает там, где есть конфиг). null — SDK недоступен */
async function llmTranslate(
  word: string,
  lang: string,
  langName: string,
  definition: string,
  transcriptionLang: 'ru' | 'en',
): Promise<{ found: boolean; translation: string; transcription: string } | null> {
  try {
    const { default: ZAI } = await import('z-ai-web-dev-sdk')
    const zai = await ZAI.create()
    const context = definition ? `\nОпределение из англоязычного словаря (контекст): "${definition}"` : ''
    // Для русского слова «перевод на русский» — это короткий синоним/толкование:
    // тренировать «солнце → солнце» бессмысленно, а синоним годится в тест.
    const translationRule =
      lang === 'ru'
        ? '- translation: короткий синоним или толкование на русском (1-3 слова), как словарная статья; НЕ повторяй само слово;'
        : '- translation: самый употребимый перевод на русский, как словарная статья (1-3 слова);'
    // Стиль транскрипции выбирает игрок в форме слова
    const transcriptionRule =
      transcriptionLang === 'en'
        ? '- transcription: международная фонетическая транскрипция IPA (например [ˈo.la]), как в словарях; ударение — ˈ перед слогом;'
        : '- transcription: упрощённая практическая транскрипция русскими буквами, как в учебниках (например «о́-ла» для испанского hola), ударение отмечай акутом. Пустая строка, если слово читается как пишется;'
    // ЖЁСТКОЕ ПРАВИЛО испанской фонетики: B и V звучат одинаково как [б].
    // Звука [в] в испанском нет, и LLM-модели регулярно пишут «ла вака» для
    // «la vaca» — грубая ошибка, ломающая произношение учеников.
    const spanishBvRule =
      lang === 'es' && transcriptionLang === 'ru'
        ? '\n- КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО использовать букву «в» в транскрипции для передачи испанских букв B и V. Всегда используй букву «б»: la vaca → «ла бака», el vino → «эль бино», beber → «бебер», valer → «балер». Звук [в] в испанском языке отсутствует: в начале слова B/V — твёрдое [б], между гласными — ослабленное [б];'
        : ''
    // ЯПОНСКИЙ: слово может быть каной или кандзи — перевод всё равно РУССКИЙ
    // (модели часто сбивались на английский), а транскрипция — по Поливанову
    // (ру-стиль) или ромадзи по Хёпберну (IPA-стиль)
    const japaneseRule =
      lang === 'ja'
        ? '\n- ПЕРЕВОД ТОЛЬКО НА РУССКИЙ (кириллицей), НИКОГДА на английский: おはよう → «доброе утро», ねこ → «кошка», 先生 → «учитель»;' +
          (transcriptionLang === 'en'
            ? '\n- transcription: ромадзи по системе Хёпберна латиницей (おはよう → ohayou, おにいさん → oniisan, コーヒー → koohii);'
            : '\n- transcription: практическая транскрипция РУССКИМИ буквами по системе Поливанова (おはよう → «охаё», おにいさん → «онисан», ねこ → «нэко», 先生 → «сэнсэй»);')
        : ''
    const completion = await zai.chat.completions.create({
      messages: [
        {
          role: 'assistant',
          content:
            'Ты — лексикограф приложения для изучения языков. Отвечай ТОЛЬКО валидным JSON без markdown-обёртки и пояснений.',
        },
        {
          role: 'user',
          content:
            `Слово: «${word}»\nЯзык: ${langName} (${lang})${context}\n\n` +
            'Верни JSON строго вида:\n' +
            '{"found": boolean, "translation": "строка", "transcription": "строка"}\n' +
            '- found: true, только если это реально существующее слово языка ' + langName + ';\n' +
            translationRule + '\n' +
            transcriptionRule +
            japaneseRule +
            spanishBvRule,
        },
      ],
      thinking: { type: 'disabled' },
    })
    const raw = String(completion.choices[0]?.message?.content ?? '')
    const match = raw.match(/\{[\s\S]*\}/)
    if (!match) return null
    const parsed = JSON.parse(match[0]) as Record<string, unknown>
    if (typeof parsed.found !== 'boolean') return null
    return {
      found: parsed.found,
      translation: String(parsed.translation ?? '').trim().slice(0, 300),
      transcription: String(parsed.transcription ?? '').trim().slice(0, 60),
    }
  } catch {
    return null
  }
}

/** Шаг 2a-i: русское название статьи Wikipedia через межъязыковые ссылки.
 *  en-хаб стабилен с серверных IP: «sol» → «Солнце», «copy» → «Копия» */
async function wikiLanglinks(word: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      action: 'query',
      titles: word.slice(0, 80),
      prop: 'langlinks',
      lllang: 'ru',
      redirects: '1',
      format: 'json',
      formatversion: '2',
    })
    const res = await wikiFetch(`${WIKIPEDIA_API}?${params}`)
    if (!res?.ok) return null
    const data = (await res.json()) as { query?: { pages?: { langlinks?: { lang: string; title: string }[] }[] } }
    const page = data.query?.pages?.[0]
    const ru = page?.langlinks?.find((l) => l.lang === 'ru')?.title?.trim()
    if (!ru) return null
    // словарный стиль: перевод карточки — со строчной («Солнце» → «солнце»)
    return ru.charAt(0).toLowerCase() + ru.slice(1)
  } catch {
    return null
  }
}

/** Поиск статьи по строке (когда точного названия нет): «el sol» → статья «Sol» */
async function wikiSearchTitle(word: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: word.slice(0, 80),
      srlimit: '1',
      format: 'json',
      formatversion: '2',
    })
    const res = await wikiFetch(`${WIKIPEDIA_API}?${params}`)
    if (!res?.ok) return null
    const data = (await res.json()) as { query?: { search?: { title?: string }[] } }
    return data.query?.search?.[0]?.title?.trim() || null
  } catch {
    return null
  }
}

/** Русский перевод через Википедию: точное название → поиск → langlinks */
async function wikiRuTitle(word: string): Promise<string | null> {
  const ru = await wikiLanglinks(word)
  if (ru) return ru
  const found = await wikiSearchTitle(word)
  if (found && found.toLowerCase() !== word.trim().toLowerCase()) return wikiLanglinks(found)
  return null
}

/** Шаг 2a-ii: русский перевод из ru.Викисловаря — секция языка курса, первое
 *  «Значение» («sol» → «солнце»). Точнее Википедии (без «не той» статьи) и не
 *  требует цепочки gloss → langlinks */
async function ruWiktionaryRu(word: string, lang: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      titles: word.slice(0, 80),
      rvslots: 'main',
      rvprop: 'content',
      redirects: '1', // おはよう → お早う: без redirect половина японских статей «не найдена»
      format: 'json',
      formatversion: '2',
    })
    const res = await wikiFetch(`${RU_WIKTIONARY_API}?${params}`)
    if (!res?.ok) return null
    const data = (await res.json()) as {
      query?: { pages?: { missing?: boolean; revisions?: { slots?: { main?: { content?: string } } }[] }[] }
    }
    const page = data.query?.pages?.[0]
    const content = page?.revisions?.[0]?.slots?.main?.content
    if (!content) return null
    // секция языка: «= {{-es-}} =» (es/en/ja/de/fr/ru — коды совпадают)
    const secMatch = content.match(new RegExp(`=\\s*\\{\\{-${lang}-\\}\\}\\s*=`, 'i'))
    if (!secMatch?.index) return null
    const rest = content.slice(secMatch.index)
    const nextLang = rest.slice(1).search(/\n=\s*\{\{-/)
    const section = nextLang >= 0 ? rest.slice(0, nextLang + 1) : rest
    // первый пункт блока «Значение» («# [[солнце]] {{пример|…}}» → «солнце»)
    const zv = section.match(/=+\s*Значение\s*=+([\s\S]*?)(?=\n=+[^=]|\Z)/)
    if (!zv) return null
    const line = zv[1].split('\n').find((l) => l.trim().startsWith('#'))
    if (!line) return null
    // чистим вики-разметку: обрезаем по первому шаблону, снимаем [[ссылки]]
    let t = line.split('{{')[0]
    t = t.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
    t = t.replace(/^#\s*/, '').replace(/'''?/g, '').replace(/\s+/g, ' ').trim()
    if (!t || t.length > 120) return null
    return t
  } catch {
    return null
  }
}

/** Вики-текст статьи Викисловаря (null — статьи нет/недоступна) */
async function fetchWikitext(word: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      titles: word.slice(0, 80),
      rvslots: 'main',
      rvprop: 'content',
      redirects: '1', // кана → канжи-титул: без redirect половина статей «не найдена»
      format: 'json',
      formatversion: '2',
    })
    const res = await wikiFetch(`${WIKTIONARY_API}?${params}`)
    if (!res?.ok) return null
    const data = (await res.json()) as { query?: { pages?: { revisions?: { slots?: { main?: { content?: string } } }[]; missing?: boolean }[] } }
    const page = data.query?.pages?.[0]
    const content = page?.revisions?.[0]?.slots?.main?.content
    return content || null
  } catch {
    return null
  }
}

/** Вырезает секцию языка из вики-текста (==Spanish== … до следующей ==Lang==) */
function extractLangSection(wikitext: string, section: string): string {
  const re = new RegExp(`==\\s*${section}\\s*==(.*?)(?=\\n==[^=]|$)`, 's')
  return wikitext.match(re)?.[1] ?? ''
}

/** Шаг 2a-ii: английская глосса слова из Викисловаря («sol» → «sun»).
 *  Дальше глосса переводится через Wikipedia langlinks. null — не нашли.
 *  wikitext передаётся снаружи (кэш на запрос): один поход в Викисловарь
 *  обслуживает и глоссу, и IPA — меньше запросов, меньше шансов поймать 429 */
function wiktionaryGloss(wikitext: string | null, lang: string): string | null {
  const section = WIKT_SECTIONS[lang]
  if (!section || lang === 'en') return null // для en глосса — это определение, не перевод
  if (!wikitext) return null
  const sec = extractLangSection(wikitext, section)
  // Первая строка-определение вида «# [[gloss]]» (без #: примеров и шаблонов)
  const m = sec.match(/^\s*#\s*\[\[([^\]|#]+)/m)
  const gloss = m?.[1]?.trim()
  return gloss || null
}

/** Шаг 2b: IPA из Викисловаря ({{IPA|lang|...}} в секции языка). null — нет.
 *  wikitext передаётся снаружи (кэш на запрос, см. wiktionaryGloss) */
function wiktionaryIpaFromWikitext(wikitext: string | null, lang: string): string | null {
  const section = WIKT_SECTIONS[lang]
  if (!section || !wikitext) return null
  const sec = extractLangSection(wikitext, section)
  const matches = [...sec.matchAll(new RegExp(`\\{\\{IPA\\s*\\|\\s*${lang}\\s*\\|([^}]+)\\}\\}`, 'g'))]
  for (const m of matches) {
    const raw = m[1].trim()
    const inner = raw.match(/[[/]([^\]/]+)[\]/]/)?.[1] ?? raw
    const cleaned = inner.replace(/[^\p{L}\p{N}ˈˌː.ʔ]/gu, '')
    if (cleaned) return cleaned
  }
  return null
}

/** Шаг 2a-iii: MyMemory + Google gtx — переводчики без ключей (дневная квота на IP).
 *  Квота часто исчерпана на серверных IP — поэтому стоит ПОСЛЕ Wikimedia-источников.
 *  ЦЕЗАТУРА ПЕРЕВОДА: карточка должна быть на русском. MyMemory без пары ja|ru
 *  (и иногда de|ru) честно отдаёт АНГЛИЙСКИЙ перевод — раньше он молча попадал в
 *  словарь («с японского переводит на английский»). Теперь перевод без кириллицы
 *  отбраковывается — источник считается несостоявшимся */
async function webTranslate(word: string, lang: string): Promise<{ source: string; text: string } | null> {
  // «ru→ru» вернуло бы то же слово — переводом это не считается
  if (lang === 'ru') return null
  const clean = word.slice(0, 500)
  const lowerWord = word.trim().toLowerCase()
  // русский перевод обязателен: без кириллицы ответ мусор (английский/ромадзи)
  const isRussian = (t: string) => /[а-яё]/i.test(t)

  // MyMemory: простой GET, ответ JSON { responseData: { translatedText }, responseStatus }.
  // de=<email> поднимает дневной лимит (env MYMEMORY_EMAIL, опционально)
  try {
    const params = new URLSearchParams({ q: clean, langpair: `${lang}|ru` })
    const email = (process.env.MYMEMORY_EMAIL || '').trim()
    if (email) params.set('de', email)
    const res = await fetch(`https://api.mymemory.translated.net/get?${params}`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    })
    if (res.ok) {
      const data = (await res.json()) as { responseData?: { translatedText?: string }; responseStatus?: number }
      const text = String(data.responseData?.translatedText ?? '').trim()
      if (data.responseStatus === 200 && text && !/MYMEMORY WARNING/i.test(text) && text.toLowerCase() !== lowerWord && isRussian(text)) {
        return { source: 'mymemory', text: text.slice(0, 300) }
      }
    }
  } catch {
    // сеть/таймаут — пробуем следующий источник
  }

  // Google Translate (публичный gtx-эндпоинт, без ключей): часто блокирует
  // датацентровые IP («Sorry…») — оставлен как последний шанс
  try {
    const params = new URLSearchParams({ client: 'gtx', sl: lang, tl: 'ru', dt: 't', q: clean })
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params}`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    })
    if (res.ok) {
      const data: unknown = await res.json()
      const chunks = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : []
      const text = chunks.map((c) => (Array.isArray(c) ? String(c[0] ?? '') : '')).join('').trim()
      if (text && text.toLowerCase() !== lowerWord && isRussian(text)) return { source: 'google', text: text.slice(0, 300) }
    }
  } catch {
    // тоже не получилось — перевода не будет
  }
  return null
}

/** Скачивает бинарный файл (MP3 словаря / фото Pixabay) с браузерным UA */
async function downloadBinary(
  url: string,
  minBytes: number,
  timeoutMs = 15000,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    })
    if (!res.ok) return null
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length < minBytes) return null
    return { buffer, contentType: (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() }
  } catch {
    return null
  }
}

/** Шаг 3a: Edge TTS — бесплатный синтез MP3, без ключей (WebSocket к Bing).
 *  Соединение иногда падает с первого раза (облачные IP) — две попытки */
async function edgeTts(text: string, lang: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts')
      // НЕИЗВЕСТНЫЙ язык → английский голос, а НЕ испанский: испанский фолбэк
      // озвучивал английские фразы с испанским акцентом (репорт ученика)
      const voice = EDGE_VOICES[lang] ?? 'en-US-AriaNeural'
      const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 25000 })
      try {
        await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
        const { audioStream } = tts.toStream(text.slice(0, 280))
        const chunks: Buffer[] = []
        for await (const chunk of audioStream) chunks.push(Buffer.from(chunk as Buffer))
        const buffer = Buffer.concat(chunks)
        if (buffer.length >= MIN_AUDIO_BYTES) return buffer
      } finally {
        tts.close()
      }
    } catch {
      // сеть/таймаут — вторая попытка, потом фолбэки
    }
  }
  return null
}

/** Шаг 3b: Google Translate TTS (translate_tts, client=tw-ob) — без ключей,
 *  лоялен к серверным IP (проверено с облачного адреса). Языки курса + en */
async function googleTts(text: string, lang: string): Promise<Buffer | null> {
  const TTS_LANGS: Record<string, string> = { es: 'es', en: 'en', ja: 'ja', de: 'de', fr: 'fr', ru: 'ru', it: 'it', pt: 'pt' }
  try {
    const clean = text.slice(0, 180)
    const params = new URLSearchParams({
      ie: 'UTF-8',
      q: clean,
      tl: TTS_LANGS[lang] ?? 'en',
      client: 'tw-ob',
      total: '1',
      idx: '0',
      textlen: String(clean.length),
    })
    const res = await fetch(`${GOOGLE_TTS_API}?${params}`, {
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://translate.google.com/' },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    })
    if (!res.ok) return null
    const buffer = Buffer.from(await res.arrayBuffer())
    return buffer.length >= MIN_AUDIO_BYTES ? buffer : null
  } catch {
    return null
  }
}

/** Шаг 3c: резервный TTS через z-ai SDK (если Edge и Google недоступны) */
async function aiTts(text: string): Promise<Buffer | null> {
  try {
    const { default: ZAI } = await import('z-ai-web-dev-sdk')
    const zai = await ZAI.create()
    const res = await zai.audio.tts.create({
      input: text.slice(0, 200),
      voice: 'tongtong',
      speed: 1.0,
      response_format: 'mp3',
      stream: false,
    })
    const buffer = Buffer.from(new Uint8Array(await res.arrayBuffer()))
    return buffer.length >= MIN_AUDIO_BYTES ? buffer : null
  } catch {
    return null
  }
}

/** Шаг 4: первое фото из Pixabay в максимальном разрешении. null — ключа нет / ничего не нашлось / ошибка */
async function pixabayPhoto(word: string, lang: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const key = process.env.PIXABAY_API_KEY || ''
  if (!key) return null
  try {
    const query = word
      .replace(/[¿?¡!.,;:"'«»(){}[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
    if (!query) return null
    // По правилам Pixabay слова в запросе разделяются «+», а не пробелом
    const params = new URLSearchParams({
      key,
      q: query.replace(/ /g, '+'),
      image_type: 'photo',
      per_page: '3',
      safesearch: 'true',
      lang: PIXABAY_LANGS.has(lang) ? lang : 'en',
    })
    const res = await fetch(`${PIXABAY_API}?${params}`, {
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    })
    if (!res.ok) return null
    const data = (await res.json()) as { hits?: { largeImageURL?: string; webformatURL?: string }[] }
    // Первое фото в максимальном доступном разрешении: 1280px (large) → 640px (webformat)
    const hit = data.hits?.[0]
    const photoUrl = hit?.largeImageURL || hit?.webformatURL
    if (!photoUrl) return null
    return downloadBinary(photoUrl, MIN_IMAGE_BYTES)
  } catch {
    return null
  }
}

function normalizeWord(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

export async function POST(req: NextRequest) {
  // Эндпоинт открыт всем игрокам: в БД он ничего не пишет, а медиа сохраняются
  // по пути из слова (upsert) — перезаписать чужие файлы через этот роут нельзя.
  //
  // ДОЗАПОЛНЕНИЕ СУЩЕСТВУЮЩЕГО СЛОВА (правка карточки): с existingId роут
  // разрешает работу с уже лежащим в словаре словом и собирает ТОЛЬКО пустые
  // поля (перевод, транскрипция, MP3, картинка) — заполненное не трогаем,
  // чтобы автосборка не затёрла ручную озвучку или правку учителя.
  try {
    const body = (await req.json()) as Record<string, unknown>
    let word = normalizeWord(body.word)
    // «おにいさん — oniisan» / «hola — привет»: учитель вписывает слово вместе с
    // ромадзи или готовым переводом через длинное тире. Разрезаем: слева — слово,
    // справа — подсказка (кириллица → перевод; латиница у каны → ромадзи). Целиком
    // такая строка раньше уходила в словарь как «слово», и ни один источник
    // не находил ни перевода, ни транскрипции (см. скрин «おにいさん — oniisan»)
    let translationHint = ''
    let romajiHint = ''
    const dash = word.match(/^(.{1,80}?)\s+[—–-]\s+(.{1,120})$/)
    if (dash) {
      const head = dash[1].trim()
      const tail = dash[2].trim()
      if (head && tail) {
        word = head
        if (/[а-яё]/i.test(tail)) translationHint = tail
        else if (/[a-z]/i.test(tail) && /[ぁ-んァ-ヴー]/.test(head)) romajiHint = tail.toLowerCase()
      }
    }
    // Кириллица в поле слова → это русское слово: обогащаем как русское,
    // даже если модалка курса фиксировала другой язык (es/en/…)
    // (тест — по голове после разрезания: «hola — привет» — испанское слово)
    const lang = /[а-яё]/i.test(word) ? 'ru' : normalizeLang(body.lang)
    // Язык транскрипции: 'ru' — русская практическая («ó-ла»), 'en' — IPA
    const transcriptionLang = body.transcriptionLang === 'en' ? 'en' : 'ru'
    // Для японского русский хвост («おはよう - охаё») — это транскрипция,
    // а не перевод: перевод у иероглифов/каны свой
    let transcriptionHint = ''
    if (translationHint && lang === 'ja') {
      transcriptionHint = translationHint
      translationHint = ''
    }
    // id существующей записи: правка карточки — собираем только недостающее
    const existingId = String(body.existingId ?? '').trim()
    if (!word) {
      return NextResponse.json({ error: 'Введите слово' }, { status: 400 })
    }
    if (!lang) {
      return NextResponse.json({ error: 'Укажите язык слова (например en или es)' }, { status: 400 })
    }

    // Существующее слово: для правки по id — берём его поля как основу;
    // без id (новое слово) — просто проверяем дубликат по термину
    const existing = existingId
      ? await db.vocabulary.findUnique({ where: { id: existingId } })
      : await db.vocabulary.findFirst({
          where: { word: { equals: word, mode: 'insensitive' } },
        })
    if (existingId && !existing) {
      return NextResponse.json({ error: 'Слово не найдено — обновите список' }, { status: 404 })
    }
    if (existing && !existingId) {
      return NextResponse.json(
        { error: `Слово «${existing.word}» уже есть в словаре`, word: existing },
        { status: 409 },
      )
    }
    // Что уже заполнено у существующей записи — эти поля НЕ пересобираем
    const hasTranslation = Boolean(existing?.translation?.trim())
    const hasTranscription = Boolean(existing?.transcription?.trim())
    const hasAudio = Boolean(existing?.audioUrl?.trim())
    const hasImage = Boolean(existing?.imageUrl?.trim())

    const warnings: string[] = []
    const langName =
      ({ es: 'испанский', en: 'английский', ja: 'японский', de: 'немецкий', fr: 'французский', ru: 'русский' } as Record<string, string>)[lang] ?? lang

    // Голое слово без артикля («el sol» → «sol», «a wood» → «wood»): Викисловарь,
    // Википедия и Free Dictionary знают только голые слова. Артикль в транскрипции
    // и переводе-фолбэке не помешает, а в словарных поисках убивает всё
    const bare = stripArticle(word, lang)

    // ── Шаг 1: Free Dictionary API (только en — другие языки он не знает) ──
    // Для правки существующего слова словарь нужен, только если не хватает
    // транскрипции, озвучки или перевода-фолбэка (en) — иначе не тратим сеть
    const needDict =
      !existing ||
      !hasTranscription ||
      (lang === 'en' && (!hasAudio || !hasTranslation))
    const dict = needDict && lang === 'en'
      ? await fetchDictionary(bare, lang)
      : { status: 'unreachable' as const, phonetic: '', audioUrl: '', definition: '' }
    if (dict.status === 'not_found' && bare === word && !existing) {
      // 404 на точном вводе (без отрезания артикля) — слова точно нет в словаре;
      // если артикль был отрезан, не отвергаем — пусть дальше работают wiki-источники.
      // Существующему слову словарный 404 не приговор: дозаполняем вики-источниками
      return NextResponse.json({ error: WORD_NOT_FOUND }, { status: 422 })
    }

    // ── Шаг 2: перевод + транскрипция (LLM → Wikimedia → переводчики) ──
    // У существующего слова пропускаем сбор уже заполненных полей (быстрее и
    // безопаснее: ничего из рук учителя автосборка не подменяет)
    let translation = ''
    let translationSource = ''
    let transcription = ''
    if (existing && hasTranslation && hasTranscription) {
      // Оба поля на месте — шаг 2 целиком не нужен
    } else {
      const llm = await llmTranslate(word, lang, langName, dict.definition, transcriptionLang)
      if (llm && !llm.found) {
        // LLM не признал слово реальным — для en сюда попадаем редко (404 ловится выше)
        return NextResponse.json({ error: WORD_NOT_FOUND }, { status: 422 })
      }
      if (llm?.translation) {
        translation = llm.translation
        translationSource = 'llm'
      }
      // Подсказка учителя сильнее всего: «hola — привет» → перевод «привет»,
      // никаких внешних источников поверх явного текста не нужно
      if (!translation && translationHint) {
        translation = translationHint
        translationSource = 'hint'
      }

      // Вики-текст статьи en.Викисловаря — ОДИН запрос на слово, дальше из него
      // достаются и глосса, и IPA (кэш на запрос: меньше вызовов — меньше 429)
      const wikitext = await fetchWikitext(bare)

      // Шаг 2a: веб-источники перевода. LLM недоступен (Render) или вернул пусто.
      // 1) ru.Викисловарь — первое «Значение» секции языка («sol» → «солнце»,
      //    «jirafa» → «жираф» — словарная точность, без «не той» статьи Википедии);
      // 2) для японского — переводчики без ключей сразу (MyMemory → Google gtx,
      //    кириллический ответ обязателен): глоссовая цепочка для вежливых фраз
      //    («good morning») выдавала статьи фильмов или английский мусор;
      // 3) глосса en.Викисловаря → langlink en-Википедии («sol» → «sun» → «Солнце»);
      // 4) en-Википедия: точное название → поиск → langlinks («el sol» → «Sol»);
      // 5) переводчики без ключей (MyMemory → Google gtx) — по фразе целиком
      // ГЕЙТ КИРИЛЛИЦЫ у Вики-источников: langlinks аниме/тайтлов отдаёт латиницу
      // («がっこう» → «School-Live!», «おにいさん» → «Saint Onii-san») — такой
      // «перевод» портит карточку и варианты теста. Без кириллицы источник считается
      // несостоявшимся — пробуется следующий (у переводчиков свой isRussian-гейт)
      const hasCyr = (t: string) => /[а-яё]/i.test(t)
      if (!translation) {
        const ru = await ruWiktionaryRu(bare, lang)
        if (ru && hasCyr(ru) && ru.toLowerCase() !== word.toLowerCase()) {
          translation = ru
          translationSource = 'ru-wiktionary'
        }
      }
      if (!translation && lang === 'ja') {
        const web = await webTranslate(word, lang)
        if (web) {
          translation = web.text
          translationSource = web.source
        }
      }
      if (!translation && lang !== 'en' && lang !== 'ja') {
        const gloss = wiktionaryGloss(wikitext, lang)
        if (gloss) {
          const ru = await wikiRuTitle(gloss)
          if (ru && hasCyr(ru) && ru.toLowerCase() !== word.toLowerCase()) {
            // не принимаем «перевод», совпавший с самим словом («солнце» → «Солнце»)
            translation = ru
            translationSource = 'wiktionary'
          }
        }
      }
      if (!translation) {
        const ru = await wikiRuTitle(bare)
        if (ru && hasCyr(ru) && ru.toLowerCase() !== word.toLowerCase()) {
          translation = ru
          translationSource = 'wikipedia'
        }
      }
      if (!translation) {
        const web = await webTranslate(word, lang)
        if (web) {
          translation = web.text
          translationSource = web.source
        }
      }
      if (!translation && dict.definition) {
        translation = dict.definition.slice(0, 300)
        translationSource = 'dictionary'
        warnings.push('Переводчики недоступны — подставлено английское определение, поправьте вручную')
      }
      if (!translation && !hasTranslation) {
        warnings.push('Перевод получить не удалось — заполните поле вручную')
      }
      // ФИНАЛЬНЫЙ ГЕЙТ: перевод курса обязан быть русским (кроме явной подсказки
      // учителя и «английского определения» — о них уже предупреждено). LLM и слои
      // выше умеют вернуть латиницу/иероглифы — не тащим это в словарь
      if (translation && lang !== 'ru' && translationSource !== 'hint' && translationSource !== 'dictionary' && !hasCyr(translation)) {
        translation = ''
        translationSource = ''
        warnings.push('Источник вернул перевод не на русском — отбракован, заполните поле вручную')
      }

      // ── Шаг 2b: транскрипция в выбранном игроком стиле ──
      // Явная подсказка учителя («おはよう - охаё») — сильнее LLM; дальше —
      // детерминированные источники
      transcription = normalizeTranscription(transcriptionHint || llm?.transcription || '')
      if (transcriptionLang === 'en') {
        // Международная IPA: словарь (en) → локальный конвертер (es) → Викисловарь
        if (!transcription && dict.phonetic) transcription = normalizeTranscription(dict.phonetic)
        if (!transcription && lang === 'es') transcription = normalizeTranscription(spanishToIpa(bare))
        if (!transcription && lang !== 'en' && lang !== 'es') {
          transcription = normalizeTranscription(wiktionaryIpaFromWikitext(wikitext, lang) ?? '')
        }
      } else {
        // Русская практическая: LLM → локальный конвертер (es) → IPA → рус.
        if (!transcription && lang === 'es') transcription = spanishToRuPractical(word)
        if (!transcription && lang !== 'es' && lang !== 'ru' && lang !== 'ja') {
          let ipa = dict.phonetic // фонетика английского словаря
          if (!ipa) ipa = wiktionaryIpaFromWikitext(wikitext, lang) ?? ''
          if (ipa) transcription = ipaToRuPractical(ipa)
        }
      }
      // ЯПОНСКИЙ: детерминированная кана → ромадзи/Поливанов БЕЗ сети и LLM
      // (на Render LLM нет, а Викисловарь отдаёт IPA редко). おにいさん → «онисан»
      // / oniisan. Кандзи конвертер не читает (чтений много) — там останется
      // LLM/Викисловарь, иначе честное предупреждение «заполните вручную»
      if (!transcription && lang === 'ja') {
        if (transcriptionLang === 'en') {
          transcription = kanaToRomaji(word) || romajiHint
        } else {
          transcription = japaneseToRuPractical(word) || (romajiHint ? romajiToRuPractical(romajiHint) : '')
        }
      }
      transcription = normalizeTranscription(transcription)
      // ИСПАНСКИЙ (русская транскрипция): страховка поверх LLM и конвертера —
      // буквы B/V всегда «б», русской «в» в транскрипции быть не должно
      // («ла вака» → «ла бака»). Перевод не трогаем: «vino» = «вино» — законно.
      if (lang === 'es' && transcriptionLang === 'ru') {
        transcription = fixSpanishRuTranscription(transcription)
      }
      // LLM иногда игнорирует «русскими буквами» и возвращает IPA («wʊd» вместо
      // «вуд») — конвертируем на месте, если в ответе нет кириллицы. Для японского
      // в ответе может быть ромадзи («oniisan») — он конвертируется по Поливанову
      // («онисан»), а не по IPA-таблице. Заодно ударение к акуту («библиоте'ка» →
      // «библиоте́ка»)
      if (transcriptionLang === 'ru' && transcription) {
        if (!/[а-яё]/i.test(transcription)) {
          const converted = lang === 'ja' ? romajiToRuPractical(transcription) : ipaToRuPractical(transcription)
          if (/[а-яё]/i.test(converted)) transcription = normalizeTranscription(converted)
        }
        if (/[а-яё]/i.test(transcription)) transcription = normalizeRuStress(transcription)
      }
      transcription = normalizeTranscription(transcription)
      if (!transcription && !hasTranscription && lang !== 'ru') {
        warnings.push('Транскрипцию получить не удалось — заполните поле вручную')
      }
    }

    // ── Шаги 3 и 4 — ПАРАЛЛЕЛЬНО (аудио и картинка независимы): суммарное
    // время сборки падает с «аудио + картинка» до max(аудио, картинка).
    // ── Шаг 3: озвучка — словарь → Edge TTS (2 попытки) → Google TTS → z-ai ──
    // У существующего слова с MP3 синтез не запускаем: сохранённая озвучка
    // (в т.ч. загруженная вручную) ценнее автосинтеза
    const audioJob = (async (): Promise<{ audioUrl: string; audioSource: string }> => {
      if (existing && hasAudio) return { audioUrl: existing.audioUrl, audioSource: '' }
      let audioBuffer: { buffer: Buffer; contentType: string } | null = null
      let audioSource = ''
      if (dict.audioUrl) audioBuffer = await downloadBinary(dict.audioUrl, MIN_AUDIO_BYTES)
      audioSource = audioBuffer ? 'dictionary' : ''
      if (!audioBuffer) {
        const synth = await edgeTts(word, lang)
        if (synth) {
          audioBuffer = { buffer: synth, contentType: 'audio/mpeg' }
          audioSource = 'edge-tts'
        }
      }
      if (!audioBuffer) {
        const synth = await googleTts(word, lang)
        if (synth) {
          audioBuffer = { buffer: synth, contentType: 'audio/mpeg' }
          audioSource = 'google-tts'
        }
      }
      if (!audioBuffer) {
        const synth = await aiTts(word)
        if (synth) {
          audioBuffer = { buffer: synth, contentType: 'audio/mpeg' }
          audioSource = 'ai-tts'
        }
      }
      if (audioBuffer) {
        const saved = await saveVocabularyMedia({
          buffer: audioBuffer.buffer,
          word,
          kind: 'audio',
          ext: '.mp3',
          contentType: audioBuffer.contentType || 'audio/mpeg',
        })
        return { audioUrl: saved.url, audioSource }
      }
      warnings.push('Озвучка не удалась — MP3 можно загрузить вручную; в уроке сработает синтез речи')
      return { audioUrl: '', audioSource: '' }
    })()

    // ── Шаг 4: картинка из Pixabay → сжатие в display (≤15 КБ) + thumb (≤6 КБ) ──
    // У существующего слова с картинкой Pixabay не трогаем — как и озвучку.
    // Запускается ПАРАЛЛЕЛЬНО с озвучкой (см. Promise.all ниже)
    const imageJob = (async (): Promise<{ imageUrl: string; imageThumbUrl: string }> => {
      if (existing && hasImage) return { imageUrl: existing.imageUrl, imageThumbUrl: existing.imageThumbUrl }
      if (!process.env.PIXABAY_API_KEY) {
        warnings.push('Картинка пропущена: не задан PIXABAY_API_KEY — добавьте ключ в Environment (Render) или .env')
        return { imageUrl: '', imageThumbUrl: '' }
      }
      const photo = await pixabayPhoto(bare, lang)
      if (!photo) {
        warnings.push('Картинка не найдена — поле оставлено пустым')
        return { imageUrl: '', imageThumbUrl: '' }
      }
      // Скачанное фото (1280px, 100–300 КБ) сжимаем: крупный показ в тренажёре
      // должен грузиться мгновенно, миниатюры списков — тем более
      const compressed = await compressVocabularyImage(photo.buffer)
      if (compressed.display.length > 0) {
        const savedDisplay = await saveVocabularyMedia({
          buffer: compressed.display,
          word,
          kind: 'image',
          ext: '.webp',
          contentType: 'image/webp',
        })
        let thumbUrl = ''
        if (compressed.thumb.length > 0) {
          const savedThumb = await saveVocabularyMedia({
            buffer: compressed.thumb,
            word,
            kind: 'image',
            ext: '.thumb.webp',
            contentType: 'image/webp',
          })
          thumbUrl = savedThumb.url
        }
        return { imageUrl: savedDisplay.url, imageThumbUrl: thumbUrl }
      }
      // sharp не справился с кадром — сохраняем как есть, чтобы картинка всё же была
      const ext = IMAGE_EXT[photo.contentType] ?? '.jpg'
      const saved = await saveVocabularyMedia({
        buffer: photo.buffer,
        word,
        kind: 'image',
        ext,
        contentType: photo.contentType || 'image/jpeg',
      })
      return { imageUrl: saved.url, imageThumbUrl: '' }
    })()

    // Обе ветки летят одновременно: ждем обе, собираем результат
    const [{ audioUrl, audioSource }, { imageUrl, imageThumbUrl }] = await Promise.all([audioJob, imageJob])

    // Ответ — уже СЛИТЫЕ поля: существующие значения сохранены, новые добавлены
    return NextResponse.json({
      word: {
        word: existing?.word ?? word,
        translation: existing && hasTranslation ? existing.translation : translation,
        transcription: existing && hasTranscription ? existing.transcription : transcription,
        audioUrl,
        imageUrl,
        imageThumbUrl,
        language: existing?.language || lang,
      },
      warnings,
      meta: {
        audioSource,
        dictionary: dict.status,
        translationSource,
        transcriptionLang,
      },
    })
  } catch {
    return NextResponse.json({ error: 'Не удалось собрать слово — попробуйте ещё раз' }, { status: 500 })
  }
}
