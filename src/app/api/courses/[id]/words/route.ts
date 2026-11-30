import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// GET /api/courses/[id]/words — все словарные слова курса, сгруппированные по юнитам
// (юнит = топик). Используется браузером слов для экспорта колоды Anki:
// напротив каждого слова галочка, юнит можно выделить/снять целиком.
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
          // В браузер слов идут ВСЕ слова юнита, включая фразы-карточки вокабуляра
          // (kind: PHRASE): у юнита 1 английского это единственные слова, и именно
          // на них висят аудиофайлы — они должны уезжать в колоду Anki со звуком.
          orderBy: [{ order: 'asc' }],
          select: {
            id: true,
            term: true,
            translation: true,
            transcription: true,
            example: true,
            audioUrl: true, // свой аудиофайл — уедет в колоду Anki как [sound:]
          },
        },
      },
    })

    return NextResponse.json({
      course,
      units: units
        .map((u) => ({
          id: u.id,
          title: u.title,
          subtitle: u.subtitle,
          words: u.words.filter((w) => w.term.trim() && w.translation.trim()),
        }))
        // Юнит без словарных слов не показываем — выделять в нём нечего
        .filter((u) => u.words.length > 0),
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить слова курса' },
      { status: 500 },
    )
  }
}
