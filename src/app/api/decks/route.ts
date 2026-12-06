import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { normalizeLang } from '@/lib/langs'

// ─── ГалИНКИ: колоды игрока ──────────────────────────────────────────────────────
// GET  /api/decks?playerId=…   — список колод с счётчиками (всего слов / пора повторить)
// POST /api/decks              — создать колоду. Тело: { playerId, name, language,
//                                vocabularyIds? } — слова из Глобального словаря,
//                                или { playerId, name, courseId, wordIds? } — слова
//                                юнитов курса (модалка экспорта в Anki): каждый Word
//                                находит себе запись Vocabulary (по термину, при
//                                отсутствии — создаётся из полей слова).

interface DeckListItem {
  id: string
  name: string
  language: string
  createdAt: string
  total: number
  due: number
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim()
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  try {
    const decks = await db.deck.findMany({
      where: { userId: playerId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, language: true, createdAt: true },
    })
    const now = new Date()
    const items = await db.deckItem.findMany({
      where: { deck: { userId: playerId } },
      select: { deckId: true, srsDue: true },
    })
    const byDeck = new Map<string, { total: number; due: number }>()
    for (const it of items) {
      const acc = byDeck.get(it.deckId) ?? { total: 0, due: 0 }
      acc.total += 1
      if (it.srsDue && it.srsDue.getTime() <= now.getTime()) acc.due += 1
      byDeck.set(it.deckId, acc)
    }
    const result: DeckListItem[] = decks.map((d) => ({
      ...d,
      createdAt: d.createdAt.toISOString(),
      total: byDeck.get(d.id)?.total ?? 0,
      due: byDeck.get(d.id)?.due ?? 0,
    }))
    return NextResponse.json({ decks: result })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить колоды' }, { status: 500 })
  }
}

/** Word (слова юнитов курса) → записи Глобального словаря: ищем по терминам одним
 *  батч-запросом, при отсутствии — создаём из полей слова (как делала миграция
 *  легаси-слов). Быстро даже для сотен слов: 3 запроса вместо N. */
async function resolveVocabularyIds(wordIds: string[], courseId: string): Promise<string[]> {
  const course = await db.course.findUnique({ where: { id: courseId }, select: { speechLang: true } })
  if (!course) throw new Error('Курс не найден')
  const language = normalizeLang(String(course.speechLang).split(/[-_]/)[0])
  const words = await db.word.findMany({ where: { id: { in: wordIds } } })
  const terms = [...new Set(words.map((w) => w.term.trim()).filter(Boolean))]
  if (terms.length === 0) return []

  // Совпадения со словарём без учёта регистра — одним запросом
  const existing = await db.vocabulary.findMany({
    where: { word: { in: terms, mode: 'insensitive' } },
    select: { id: true, word: true },
  })
  const byLower = new Map(existing.map((v) => [v.word.toLowerCase(), v.id]))

  // Отсутствующие — создаём пачкой из полей слов юнита
  const missing = words.filter((w) => w.term.trim() && !byLower.has(w.term.trim().toLowerCase()))
  if (missing.length > 0) {
    await db.vocabulary.createMany({
      data: missing.map((w) => ({
        word: w.term.trim().slice(0, 120),
        translation: w.translation.trim().slice(0, 500),
        transcription: w.transcription.trim().slice(0, 100),
        audioUrl: w.audioUrl.trim().slice(0, 2000),
        language,
      })),
      skipDuplicates: true,
    })
    // Перечитываем: нужны id свежесозданных строк (+ совпадения могли появиться)
    const refreshed = await db.vocabulary.findMany({
      where: { word: { in: terms, mode: 'insensitive' } },
      select: { id: true, word: true },
    })
    for (const v of refreshed) if (!byLower.has(v.word.toLowerCase())) byLower.set(v.word.toLowerCase(), v.id)
  }

  // Термин каждого слова → id словаря (дубликаты терминов дают один id —
  // дубль в колоде отсечёт createMany skipDuplicates по уникальному индексу)
  const ids: string[] = []
  for (const w of words) {
    const id = byLower.get(w.term.trim().toLowerCase())
    if (id) ids.push(id)
  }
  return [...new Set(ids)]
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    const name = String(body.name ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
    const language = normalizeLang(body.language)
    if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
    if (!name) return NextResponse.json({ error: 'Введите название колоды' }, { status: 400 })
    if (!language) return NextResponse.json({ error: 'Укажите язык колоды (например es или en)' }, { status: 400 })

    const player = await db.playerStats.findUnique({ where: { id: playerId }, select: { id: true } })
    if (!player) return NextResponse.json({ error: 'Игрок не найден' }, { status: 404 })

    // Слова колоды: либо сразу vocabularyIds (Глобальный словарь), либо wordIds
    // юнитов курса (модалка «Слова курса») — они разрешаются в Vocabulary.
    let vocabularyIds: string[] = Array.isArray(body.vocabularyIds)
      ? (body.vocabularyIds as unknown[]).map((v) => String(v).trim()).filter(Boolean).slice(0, 500)
      : []
    if (typeof body.courseId === 'string' && Array.isArray(body.wordIds) && body.wordIds.length > 0) {
      const wordIds = (body.wordIds as unknown[]).map((v) => String(v).trim()).filter(Boolean).slice(0, 500)
      vocabularyIds = await resolveVocabularyIds(wordIds, body.courseId)
    }

    const deck = await db.deck.create({
      data: {
        userId: playerId,
        name,
        language,
        items:
          vocabularyIds.length > 0
            ? {
                create: vocabularyIds.map((vocabularyId) => ({
                  vocabularyId,
                  // новые слова «пора показывать» сразу: попадают в бейдж и первую тренировку
                  srsDue: new Date(),
                  masteryLevel: 1,
                  levelProgress: 0,
                })),
              }
            : undefined,
      },
      include: { items: true },
    })
    return NextResponse.json({ deck: { id: deck.id, name: deck.name, language: deck.language }, added: deck.items.length })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Не удалось создать колоду'
    return NextResponse.json({ error: msg.includes('Курс не найден') ? msg : 'Не удалось создать колоду' }, { status: 500 })
  }
}
