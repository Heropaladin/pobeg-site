import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { normalizeLang } from '@/lib/langs'

// PATCH  /api/vocabulary/[id] — правка слова Глобального словаря (только god):
//        word, translation, transcription, audioUrl ('' — вернуть «синтез речи»),
//        imageUrl ('' — убрать картинку), imageThumbUrl, language (es|en|…;
//        '' — «видно везде»). Переименование тоже проверяет дубликаты.
// DELETE /api/vocabulary/[id] — удалить слово из словаря (только god). Файлы в
//        Storage не трогаем: карточки уроков хранят только ссылки, а файл может
//        быть ещё нужен другому слову/уроку.

async function findDuplicate(word: string, excludeId: string) {
  if (!word) return null
  return db.vocabulary.findFirst({
    where: { word: { equals: word, mode: 'insensitive' }, id: { not: excludeId } },
  })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = (await req.json()) as Record<string, unknown>
    const data: {
      word?: string
      translation?: string
      transcription?: string
      audioUrl?: string
      imageUrl?: string
      imageThumbUrl?: string
      language?: string
    } = {}

    if (body.word !== undefined) {
      const word = String(body.word ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
      if (!word) return NextResponse.json({ error: 'Слово не может быть пустым' }, { status: 400 })
      const dup = await findDuplicate(word, id)
      if (dup) {
        return NextResponse.json({ error: `Слово «${dup.word}» уже есть в словаре` }, { status: 409 })
      }
      data.word = word
    }
    if (body.translation !== undefined) data.translation = String(body.translation ?? '').trim().slice(0, 500)
    if (body.transcription !== undefined) data.transcription = String(body.transcription ?? '').trim().slice(0, 100)
    if (body.audioUrl !== undefined) data.audioUrl = String(body.audioUrl ?? '').trim().slice(0, 2000)
    if (body.imageUrl !== undefined) data.imageUrl = String(body.imageUrl ?? '').trim().slice(0, 2000)
    if (body.imageThumbUrl !== undefined) data.imageThumbUrl = String(body.imageThumbUrl ?? '').trim().slice(0, 2000)
    if (body.language !== undefined) data.language = normalizeLang(body.language)

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Нет полей для обновления' }, { status: 400 })
    }

    const word = await db.vocabulary.update({ where: { id }, data })
    return NextResponse.json({ word })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить слово словаря' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    await db.vocabulary.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить слово' }, { status: 500 })
  }
}
