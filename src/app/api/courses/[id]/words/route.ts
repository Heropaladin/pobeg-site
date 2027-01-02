import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// GET /api/courses/[id]/words — все словарные слова курса, сгруппированные по юнитам
// (юнит = топик). Используется браузером слов для экспорта колоды Anki:
// напротив каждого слова галочка, юнит можно выделить/снять целиком.
//
// РАЗДЕЛЕНИЕ СЛОВ И ПРЕДЛОЖЕНИЙ (запрос учителя): записи с kind='QUESTION'
// («I'm scared of dogs», «Steve is ill»…) в СЛОВАРЬ не попадают — они живут в
// отдельной папке «Вопросы курса» (поле sentences в этом же ответе). Словарь —
// только слова: apple, cold, dog.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const course = await db.course.findUnique({
      where: { id },
      select: { id: true, name: true, emoji: true },
    })
    if (!course) return NextResponse.json({ error: 'Курс не найден' }, { status: 404 })

    const units = await db.unit.findMany({
      where: { courseId: id },
      orderBy: [{ order: 'asc' }],
      select: {
        id: true,
        title: true,
        subtitle: true,
        words: {
          orderBy: [{ order: 'asc' }],
          select: {
            id: true,
            term: true,
            translation: true,
            transcription: true,
            example: true,
            audioUrl: true, // свой аудиофайл — уедет в колоду Anki как [sound:]
            kind: true, // WORD — слово; PHRASE — фраза вокабуляра; QUESTION — предложение из папки «Вопросы»
          },
        },
      },
    })

    const sentences: { id: string; title: string; items: { id: string; term: string; translation: string; audioUrl: string }[] }[] = []
    const unitRows = units
      .map((u) => {
        const words = u.words
          .filter((w) => w.kind !== 'QUESTION' && w.term.trim() && w.translation.trim())
          .map(({ id: wid, term, translation, transcription, example, audioUrl }) => ({
            id: wid,
            term,
            translation,
            transcription,
            example,
            audioUrl,
          }))
        // Папка «Вопросы»: предложения курса (kind QUESTION) этого юнита
        const items = u.words
          .filter((w) => w.kind === 'QUESTION' && w.term.trim())
          .map(({ id: wid, term, translation, audioUrl }) => ({ id: wid, term, translation, audioUrl }))
        if (items.length > 0) sentences.push({ id: u.id, title: u.title, items })
        return { id: u.id, title: u.title, subtitle: u.subtitle, words }
      })
      // Юнит без словарных слов не показываем — выделять в нём нечего
      .filter((u) => u.words.length > 0)

    return NextResponse.json({
      course,
      units: unitRows,
      sentences,
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить слова курса' },
      { status: 500 },
    )
  }
}
