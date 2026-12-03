import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

interface IncomingWord {
  term?: unknown
  translation?: unknown
  transcription?: unknown
  example?: unknown
  audioUrl?: unknown
  kind?: unknown
}

// POST /api/units/[id]/words — пакетное добавление слов (только god)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const list: IncomingWord[] = Array.isArray(body.words) ? body.words : []
    const clean = list
      .map((w) => ({
        term: String(w.term ?? '').trim(),
        translation: String(w.translation ?? '').trim(),
        transcription: String(w.transcription ?? '').trim(),
        example: String(w.example ?? '').trim(),
        // Свой звук слова (пусто — синтез речи по TTS)
        audioUrl: String(w.audioUrl ?? '').trim().slice(0, 500),
        // WORD — слово словаря юнита (идёт в тест слов); PHRASE — фраза-карточка
        kind: String(w.kind ?? 'WORD') === 'PHRASE' ? 'PHRASE' : 'WORD',
      }))
      .filter((w) => w.term && w.translation)
    if (!clean.length) {
      return NextResponse.json({ error: 'Нет корректных слов (нужны слово и перевод)' }, { status: 400 })
    }
    const unit = await db.unit.findUnique({ where: { id } })
    if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })
    const base = await db.word.count({ where: { unitId: id } })
    await db.word.createMany({
      data: clean.map((w, i) => ({ ...w, unitId: id, order: base + i })),
    })
    const total = await db.word.count({ where: { unitId: id } })
    return NextResponse.json({ added: clean.length, total }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось добавить слова' }, { status: 500 })
  }
}
