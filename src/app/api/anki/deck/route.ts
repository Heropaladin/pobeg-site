import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { tmpdir } from 'os'
import { mkdtempSync, rmSync, readFileSync } from 'fs'
import path from 'path'
import { zipSync, strToU8 } from 'fflate'
import { db } from '@/lib/db'

// ─── Экспорт колоды для Anki (.apkg) ─────────────────────────────────────────
// POST /api/anki/deck { courseName, wordIds: string[] } → файл .apkg.
//
// Формат .apkg — zip-архив с тремя сущностями:
//   • collection.anki2 — SQLite-база Anki (schema 11): таблицы col/notes/cards;
//   • media — JSON-карта «порядковый номер в архиве → имя файла»;
//   • сами медиафайлы под именами «0», «1», «2»…
// Колода создаётся с подколодой на каждый выбранный юнит (юнит = «топик» в Anki),
// карточка — базовый шаблон «Слово → Перевод (+пример)». Если у слова есть свой
// аудиофайл (audioUrl), файл кладётся в колоду и карточка получает [sound:…]:
// при показе ответа Anki сам проигрывает озвучку.
//
// SQLite открывается в том рантайме, где живёт сервер: в проде это Bun
// (bun:sqlite), в дев-сервере — Node 24 (node:sqlite). Оба дают одинаковый файл.

interface SqliteHandle {
  exec(sql: string): unknown
  run(sql: string, params?: unknown[]): unknown
  serialize(): Uint8Array
  close(): void
}

type BunDatabaseCtor = new (file: string) => {
  exec(sql: string): unknown
  run(sql: string, ...params: unknown[]): unknown
  serialize(): Uint8Array
  close(): void
}

// bun:sqlite импортируется динамически с webpackIgnore/turbopackIgnore: бандлер
// не должен пытаться разрешить его на этапе сборки (в Node-дев-сервере его нет).
async function openSqlite(file: string): Promise<SqliteHandle> {
  try {
    const mod = 'bun:sqlite'
    const imported = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ mod)) as {
      Database: BunDatabaseCtor
    }
    return new imported.Database(file)
  } catch {
    // Не Bun-рантайм — Node 24+ с модулем node:sqlite
    const { DatabaseSync } = (await import('node:sqlite')) as unknown as {
      DatabaseSync: new (file: string) => {
        exec(sql: string): unknown
        prepare(sql: string): { run(...params: unknown[]): unknown }
        serialize(): Uint8Array
        close(): void
      }
    }
    const nodeDb = new DatabaseSync(file)
    return {
      exec: (sql) => nodeDb.exec(sql),
      run: (sql, params) => nodeDb.prepare(sql).run(...(params ?? [])),
      serialize: () => nodeDb.serialize(),
      close: () => nodeDb.close(),
    }
  }
}

function sha1Hex(value: string): string {
  return createHash('sha1').update(value, 'utf8').digest('hex')
}

// ── Медиа: аудиофайлы слов → в архив колоды ────────────────────────────
const AUDIO_EXT_SET = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.webm', '.flac'])

interface MediaEntry {
  fileName: string // имя внутри Anki (напр. «01-look-theres-chris-a1b2c3d4.mp3»)
  bytes: Uint8Array
}

/** Прочитать аудиофайл слова из public/ (audioUrl — публичный путь «/audio/…»). */
function readWordAudio(audioUrl: string): MediaEntry | null {
  try {
    if (!audioUrl || !audioUrl.startsWith('/')) return null
    const clean = decodeURIComponent(audioUrl.split('?')[0])
    if (clean.includes('..')) return null // обход каталогов — не пропускаем
    const ext = path.extname(clean).toLowerCase()
    if (!AUDIO_EXT_SET.has(ext)) return null
    const publicDir = path.resolve(process.cwd(), 'public')
    const full = path.resolve(publicDir, '.' + clean)
    if (!full.startsWith(publicDir + path.sep)) return null
    const bytes = readFileSync(full)
    if (bytes.length === 0) return null
    // Имя: базовое + короткий хеш содержимого (одинаковые файлы дедуплицируются)
    const base = path.basename(clean, ext).replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) || 'audio'
    const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8)
    return { fileName: `${base}-${hash}${ext}`, bytes: new Uint8Array(bytes) }
  } catch {
    return null // файла нет (например, пропал при перезаливке) — карточка без звука
  }
}

// Имя подколоды не должно содержать «::» — это разделитель уровней в Anki
function sanitizeDeckName(name: string): string {
  return String(name ?? '')
    .replace(/::+/g, '·')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120)
}

const MODEL_CSS = `.card {
 font-family: arial;
 font-size: 22px;
 text-align: center;
 color: black;
 background-color: white;
}
.term { font-size: 30px; font-weight: bold; }
.extra { color: #666; font-size: 14px; margin-top: 12px; }
`

const LATEX_PRE =
  '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const courseName = sanitizeDeckName(String(body.courseName ?? '')) || 'Колода'
    const wordIds: string[] = Array.isArray(body.wordIds)
      ? body.wordIds.filter((x: unknown) => typeof x === 'string' && x).slice(0, 2000)
      : []

    // Произвольный список слов (мини-колода «Работа над ошибками»): клиент сам
    // присылает строки { term, translation, transcription?, example?, audioUrl? }.
    interface CustomWordRow {
      term: string
      translation: string
      transcription: string
      example: string
      audioUrl: string
      unit: { title: string; subtitle: string }
    }
    let words: CustomWordRow[] = []
    if (Array.isArray(body.words)) {
      words = (body.words as Record<string, unknown>[])
        .map((w) => ({
          term: String(w?.term ?? '').trim(),
          translation: String(w?.translation ?? '').trim(),
          transcription: String(w?.transcription ?? '').trim(),
          example: String(w?.example ?? '').trim(),
          audioUrl: String(w?.audioUrl ?? '').trim(),
          unit: { title: String(w?.unitTitle ?? 'Ошибки').trim() || 'Ошибки', subtitle: '' },
        }))
        .filter((w) => w.term && w.translation)
        .slice(0, 2000)
    } else if (wordIds.length > 0) {
      // Слова выбранных id, сгруппированные по юнитам (юнит → подколода).
      // PHRASE-карточки (фразы вокабуляра) тоже идут в колоду: у юнита 1 английского
      // это все слова и именно на них висят аудиофайлы — колода без них теряла бы звук.
      words = await db.word.findMany({
        where: { id: { in: wordIds } },
        orderBy: [{ unit: { order: 'asc' } }, { order: 'asc' }],
        select: {
          term: true,
          translation: true,
          transcription: true,
          example: true,
          audioUrl: true,
          unit: { select: { title: true, subtitle: true } },
        },
      })
    }
    if (words.length === 0) {
      return NextResponse.json({ error: 'Не выбрано ни одного слова' }, { status: 400 })
    }

    // Группировка по юнитам в порядке обхода
    const byUnit = new Map<string, { title: string; subtitle: string; words: typeof words }>()
    for (const w of words) {
      const title = w.unit?.title || 'Без юнита'
      let group = byUnit.get(title)
      if (!group) {
        group = { title, subtitle: w.unit?.subtitle || '', words: [] }
        byUnit.set(title, group)
      }
      group.words.push(w)
    }

    // ── Модель заметки (note type) ──
    const nowSec = Math.floor(Date.now() / 1000)
    const nowMs = Date.now()
    const modelId = 1750000000000 + (Math.abs(parseInt(sha1Hex(courseName).slice(0, 8), 16)) % 1_000_000)
    const model = {
      id: modelId,
      name: 'Idioma — слово → перевод',
      type: 0,
      mod: nowSec,
      usn: 0,
      sortf: 0,
      did: 0, // проставим ниже (первая подколода)
      tmpls: [
        {
          name: 'Карточка 1',
          ord: 0,
          qfmt: '<div class="term">{{Front}}</div>',
          afmt: '{{FrontSide}}\n\n<hr id=answer>\n\n<div class="term">{{Back}}</div>\n\n<div class="extra">{{Extra}}</div>',
          bqfmt: '',
          bafmt: '',
          did: null,
        },
      ],
      flds: [
        { name: 'Front', ord: 0, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] },
        { name: 'Back', ord: 1, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] },
        { name: 'Extra', ord: 2, sticky: false, rtl: false, font: 'Arial', size: 14, media: [] },
      ],
      css: MODEL_CSS,
      latexPre: LATEX_PRE,
      latexPost: '\\end{document}',
      req: [[0, 'all', [0]]],
      tags: [],
      vers: [],
    }

    // ── Колоды: «Курс::Юнит» ──
    const decks: Record<string, unknown> = {}
    const deckIds: number[] = []
    const deckIdByUnit = new Map<string, number>()
    let deckCounter = 0
    const deckBase = 1750000000000 + (Math.abs(parseInt(sha1Hex(courseName + '::deck').slice(0, 8), 16)) % 1_000_000)
    for (const [title, group] of byUnit) {
      const did = deckBase + deckCounter
      deckCounter += 1
      deckIdByUnit.set(title, did)
      deckIds.push(did)
      const name = byUnit.size === 1 ? courseName : `${courseName}::${sanitizeDeckName(title)}`
      decks[String(did)] = {
        id: did,
        name,
        mod: nowSec,
        usn: 0,
        lrnToday: [0, 0],
        revToday: [0, 0],
        newToday: [0, 0],
        timeToday: [0, 0],
        collapsed: false,
        browserCollapsed: false,
        desc: group.subtitle || '',
        dyn: 0,
        conf: 1,
        extendNew: 10,
        extendRev: 50,
      }
    }
    model.did = deckIds[0]

    const conf = {
      activeDecks: deckIds,
      curDeck: deckIds[0],
      newSpread: 0,
      collapseTime: 1200,
      timeLim: 0,
      estTimes: true,
      rollover: 4,
      curModel: String(modelId),
      nextModels: 2,
      sortType: 'noteFld',
      sortBackwards: false,
      nextPos: 1,
      dayLearnFirst: false,
    }

    const dconf = {
      1: {
        id: 1,
        name: 'Default',
        replayq: true,
        timer: 0,
        autoplay: true,
        usn: 0,
        new: { bury: true, dayLearnFirst: false, delays: [1, 10], ints: [1, 4, 7], perDay: 20, separate: true },
        rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
        lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
        mod: 0,
        other: {},
      },
    }

    // ── Сборка SQLite-базы collection.anki2 ──
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'anki-'))
    const dbFile = path.join(tmpDir, 'collection.anki2')
    const sqlite = await openSqlite(dbFile)

    sqlite.exec(`
      CREATE TABLE col (
        id integer primary key,
        crt integer not null,
        mod integer not null,
        scm integer not null,
        ver integer not null,
        dty integer not null,
        usn integer not null,
        ls integer not null,
        conf text not null,
        models text not null,
        decks text not null,
        dconf text not null,
        tags text not null
      );
      CREATE TABLE notes (
        id integer primary key,
        guid text not null,
        mid integer not null,
        mod integer not null,
        usn integer not null,
        tags text not null,
        flds text not null,
        sfld integer not null,
        csum integer not null,
        flags integer not null,
        data text not null
      );
      CREATE TABLE cards (
        id integer primary key,
        nid integer not null,
        did integer not null,
        ord integer not null,
        type integer not null,
        queue integer not null,
        due integer not null,
        ivl integer not null,
        factor integer not null,
        reps integer not null,
        lapses integer not null,
        left integer not null,
        odue integer not null,
        odid integer not null,
        flags integer not null,
        data text not null
      );
      CREATE TABLE revlog (
        id integer primary key, cid integer not null, usn integer not null,
        ease integer not null, ivl integer not null, lastIvl integer not null,
        factor integer not null, time integer not null, type integer not null
      );
      CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
      CREATE INDEX idx_notes_mid ON notes (mid);
      CREATE INDEX idx_cards_nid ON cards (nid);
      CREATE INDEX idx_cards_sched ON cards (did, queue, due);
      CREATE INDEX idx_revlog_cid ON revlog (cid);
      CREATE INDEX idx_notes_usn ON notes (usn);
      CREATE INDEX idx_revlog_usn ON revlog (usn);
    `)

    const modelsJson = { [String(modelId)]: model }
    const crt = Math.floor(nowSec / 86_400) * 86_400
    sqlite.run('INSERT INTO col VALUES(?, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [
      1,
      crt,
      nowSec,
      nowMs,
      JSON.stringify(conf),
      JSON.stringify(modelsJson),
      JSON.stringify(decks),
      JSON.stringify(dconf),
      '{}',
    ])

    let noteId = nowMs
    const esc = (s: string) => String(s ?? '').replace(/¶/g, '')
    // Медиа-файлы колоды: имя файла → байты (одинаковые аудио дедуплицируются по имени-хешу)
    const mediaByName = new Map<string, Uint8Array>()
    for (const [title, group] of byUnit) {
      const did = deckIdByUnit.get(title) as number
      for (const w of group.words) {
        noteId += 1
        const term = esc(w.term.trim())
        const translation = esc(String(w.translation ?? '').split('|').map((t) => t.trim()).filter(Boolean).join(' / '))
        const extraParts = [w.transcription?.trim(), w.example?.trim()].filter(Boolean) as string[]
        // Своя озвучка: файл уезжает в колоду, карточка проигрывает его при показе ответа
        const audio = readWordAudio(w.audioUrl ?? '')
        if (audio) {
          mediaByName.set(audio.fileName, audio.bytes)
          extraParts.push(`[sound:${audio.fileName}]`)
        }
        const extra = esc(extraParts.join('\n'))
        const guid = sha1Hex(`${term}::${translation}`).slice(0, 10)
        const csum = parseInt(sha1Hex(term).slice(0, 8), 16)
        const flds = [term, translation, extra].join('\u001f')
        sqlite.run(
          'INSERT INTO notes VALUES(?, ?, ?, ?, -1, ?, ?, ?, ?, 0, ?)',
          [noteId, guid, modelId, nowSec, '', flds, term, csum, ''],
        )
        sqlite.run(
          'INSERT INTO cards VALUES(?, ?, ?, 0, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?)',
          [noteId, noteId, did, noteId, ''],
        )
      }
    }
    sqlite.close()

    // ── Zip: collection.anki2 + медиафайлы + карта media ──
    const collectionBytes = new Uint8Array(readFileSync(dbFile))
    rmSync(tmpDir, { recursive: true, force: true })
    // Формат Anki: медиафайлы лежат в архиве под именами «0», «1», «2»…,
    // а файл media — JSON «порядковый номер → настоящее имя файла».
    const zipParts: Record<string, Uint8Array | [Uint8Array, { level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }]> = {
      'collection.anki2': [collectionBytes, { level: 6 }],
    }
    const mediaMap: Record<string, string> = {}
    let mediaIndex = 0
    for (const [fileName, bytes] of mediaByName) {
      mediaMap[String(mediaIndex)] = fileName
      zipParts[String(mediaIndex)] = [bytes, { level: 0 }]
      mediaIndex += 1
    }
    zipParts.media = strToU8(JSON.stringify(mediaMap))
    const zipped = zipSync(zipParts)

    const safeName = courseName.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'deck'
    return new NextResponse(new Uint8Array(zipped), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(safeName)}.apkg"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    console.error('[anki-deck] ошибка сборки колоды:', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось собрать колоду' },
      { status: 500 },
    )
  }
}
