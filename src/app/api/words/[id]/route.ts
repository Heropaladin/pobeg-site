import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// PATCH /api/words/[id] — правка слова в редакторе юнита (только god):
//  - term, translation, transcription, example — текстовые поля
//    (в translation варианты перевода можно хранить через «|» — засчитывается любой)
//  - audioUrl: "/audio/xxx.mp3" — свой звук вместо синтеза речи; "" — убрать аудио
//  - kind: WORD (слово словаря юнита) | PHRASE (фраза-карточка вокабуляра) |
//          QUESTION (предложение курса — живёт в папке «Вопросы»)
const WORD_KINDS = ['WORD', 'PHRASE', 'QUESTION']

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = (await req.json()) as Record<string, unknown>
    const data: {
      term?: string
      translation?: string
      transcription?: string
      example?: string
      audioUrl?: string
      kind?: string
    } = {}

    if (body.term !== undefined) {
      const term = String(body.term ?? '').trim().slice(0, 200)
      if (!term) return NextResponse.json({ error: 'Слово не может быть пустым' }, { status: 400 })
      data.term = term
    }
    if (body.translation !== undefined) {
      const translation = String(body.translation ?? '').trim().slice(0, 500)
      if (!translation) return NextResponse.json({ error: 'Перевод не может быть пустым' }, { status: 400 })
      data.translation = translation
    }
    if (body.transcription !== undefined) data.transcription = String(body.transcription ?? '').trim().slice(0, 100)
    if (body.example !== undefined) data.example = String(body.example ?? '').trim().slice(0, 500)
    if (body.audioUrl !== undefined) {
      if (typeof body.audioUrl !== 'string') {
        return NextResponse.json({ error: 'Ожидается поле audioUrl (строка)' }, { status: 400 })
      }
      data.audioUrl = body.audioUrl.trim().slice(0, 500)
    }
    if (body.kind !== undefined) {
      const kind = String(body.kind ?? '')
      if (!WORD_KINDS.includes(kind)) {
        return NextResponse.json({ error: 'kind должен быть WORD, PHRASE или QUESTION' }, { status: 400 })
      }
      data.kind = kind
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Нет полей для обновления' }, { status: 400 })
    }

    const word = await db.word.update({ where: { id }, data })
    return NextResponse.json({ word })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить слово' }, { status: 500 })
  }
}

// DELETE /api/words/[id] — удаление слова (только god)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    await db.word.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить слово' }, { status: 500 })
  }
}
