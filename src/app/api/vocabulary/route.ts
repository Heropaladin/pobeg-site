import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'
import { normalizeLang } from '@/lib/langs'
import type { Prisma } from '@prisma/client'

// ─── Глобальный словарь: список/поиск и создание слов ─────────────────────────
// GET  /api/vocabulary?q=привет&lang=es — слова для страницы «Словарь курса» и
//      модалки «Выбрать из словаря» в редакторе урока. lang — код языка курса:
//      фильтр «только слова ЭТОГО языка» (+ слова без языка '' — видно везде).
//      Чтение публичное (ученики и так видят слова уроков).
//      &pool=1 — лёгкий режим для дистракторов тренажёров: только {id, translation}
//      СТРОГО этого языка (правило «в японском тесте нет испанских слов», как
//      в /api/decks/[id]/train) — inline-тренажёр «ГалИНКИ» доливает пул в карточки.
// POST /api/vocabulary — новое слово { word, translation, transcription,
//      audioUrl?, imageUrl?, imageThumbUrl?, language?, playerId?, folderName? }.
//
//      СОЗДАНИЕ СЛОВ ОТКРЫТО ВСЕМ ИГРОКАМ (раньше был god-гейт):
//        • владелец (god-заголовки аккаунта Li) — добавляет в основную папку
//          словаря (folder = ''), как раньше;
//        • обычный игрок ОБЯЗАН назвать папку (folderName, напр. «Мои слова») —
//          сервер подписывает её его логином: «Мои слова (Vasya)». Слова игрока
//          всегда видны, из какой они папки, и не смешиваются с основной папкой.
//      Слово уникально: дубликат (без учёта регистра) отклоняется 409, чтобы
//      аудио грузилось один раз.

const MAX_WORDS = 2000 // потолок выдачи: словарь курса — сотни слов

/** Приводим слово к канонической форме: трим, схлопнутые пробелы */
function normalizeWord(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 120)
    // Фильтр языка (пикер курса): язык совпадает ИЛИ слово без языка ('' — видно везде)
    const lang = normalizeLang(req.nextUrl.searchParams.get('lang'))
    // pool=1: лёгкая выдача дистракторов для тренажёров — только переводы СТРОГО
    // этого языка (без слов-«безъязычных»: там может быть текст другого языка)
    const poolOnly = req.nextUrl.searchParams.get('pool') === '1'
    if (poolOnly && lang) {
      const rows = await db.vocabulary.findMany({
        where: { language: lang, translation: { not: '' } },
        select: { id: true, translation: true },
        orderBy: { createdAt: 'asc' },
        take: 800,
      })
      return NextResponse.json({ pool: rows, total: rows.length })
    }
    const where: Prisma.VocabularyWhereInput = {}
    if (q) {
      where.OR = [
        { word: { contains: q, mode: 'insensitive' } },
        { translation: { contains: q, mode: 'insensitive' } },
      ]
    }
    if (lang) where.language = { in: [lang, ''] }
    const words = await db.vocabulary.findMany({
      where,
      orderBy: { word: 'asc' },
      take: MAX_WORDS,
    })
    return NextResponse.json({ words, total: words.length })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить словарь' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {}
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 })
  }
  try {
    const word = normalizeWord(body.word)
    if (!word) {
      return NextResponse.json({ error: 'Введите слово' }, { status: 400 })
    }

    // ── Папка слова ──
    // Владелец (god) кладёт слова в основную папку (''). Игрок обязан назвать
    // СВОЮ папку — сервер подписывает её логином автора: «Мои слова (Vasya)».
    let folder = ''
    const god = await isAuthorizedGod(req)
    if (!god) {
      const playerId = String(body.playerId ?? '').trim()
      if (!playerId) {
        return NextResponse.json(
          { error: 'Не удалось определить игрока — откройте приложение под своим профилем' },
          { status: 403 },
        )
      }
      const player = await db.playerStats.findUnique({
        where: { id: playerId },
        select: { username: true, name: true },
      })
      if (!player) {
        return NextResponse.json({ error: 'Игрок не найден — обновите страницу и попробуйте снова' }, { status: 403 })
      }
      const folderName = String(body.folderName ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
      if (!folderName) {
        return NextResponse.json(
          { error: 'Назовите папку для своих слов — например «Мои слова»' },
          { status: 400 },
        )
      }
      const author = (player.username || player.name || 'игрок').slice(0, 40)
      folder = `${folderName} (${author})`
    }

    // Дубликаты без учёта регистра («hola» и «Hola» — одно слово): аудио
    // и карточка должны быть в словаре в единственном экземпляре
    const existing = await db.vocabulary.findFirst({
      where: { word: { equals: word, mode: 'insensitive' } },
    })
    if (existing) {
      return NextResponse.json(
        { error: `Слово «${existing.word}» уже есть в словаре`, word: existing },
        { status: 409 },
      )
    }

    const created = await db.vocabulary.create({
      data: {
        word,
        translation: String(body.translation ?? '').trim().slice(0, 500),
        transcription: String(body.transcription ?? '').trim().slice(0, 100),
        audioUrl: String(body.audioUrl ?? '').trim().slice(0, 2000),
        imageUrl: String(body.imageUrl ?? '').trim().slice(0, 2000),
        imageThumbUrl: String(body.imageThumbUrl ?? '').trim().slice(0, 2000),
        language: normalizeLang(body.language),
        folder,
      },
    })
    return NextResponse.json({ word: created }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить слово' }, { status: 500 })
  }
}
