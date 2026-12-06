import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { normalizeLang } from '@/lib/langs'
import type { Prisma } from '@prisma/client'

// ─── Глобальный словарь: список/поиск и создание слов ─────────────────────────
// GET  /api/vocabulary?q=привет&lang=es — слова для страницы «Словарь курса» и
//      модалки «Выбрать из словаря» в редакторе урока. lang — код языка курса:
//      фильтр «только слова ЭТОГО языка» (+ слова без языка '' — видно везде).
//      Чтение публичное (ученики и так видят слова уроков), мутации закрыты
//      god-режимом.
// POST /api/vocabulary — новое слово { word, translation, transcription,
//      audioUrl?, imageUrl?, imageThumbUrl?, language? } (только god). Слово
//      уникально: дубликат (без учёта регистра) отклоняется 409, чтобы аудио
//      грузилось один раз.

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
  const gate = await requireContentGod(req)
  if (gate) return gate
  try {
    const body = (await req.json()) as Record<string, unknown>
    const word = normalizeWord(body.word)
    if (!word) {
      return NextResponse.json({ error: 'Введите слово' }, { status: 400 })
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
      },
    })
    return NextResponse.json({ word: created }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось сохранить слово' }, { status: 500 })
  }
}
