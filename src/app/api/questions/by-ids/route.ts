import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// POST /api/questions/by-ids { ids: string[] } — вопросы по id (для «Работы над ошибками»).
// Варианты ответов перемешиваются, как и в генераторе наборов.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 100) : []
    if (!ids.length) return NextResponse.json({ questions: [] })

    const rows = await db.question.findMany({
      where: { id: { in: ids } },
      include: { unit: { include: { course: true } } },
    })
    const byId = new Map(rows.map((q) => [q.id, q]))
    const ordered = ids.map((id) => byId.get(id)).filter((q): q is NonNullable<typeof q> => Boolean(q))

    const questions = ordered.map((q) => {
      const rawOptions = Array.isArray(q.options) ? (q.options as string[]) : null
      const options =
        rawOptions && rawOptions.length > 1 && (q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING')
          ? shuffle(rawOptions)
          : rawOptions
      return {
        id: q.id,
        type: q.type,
        topic: q.topic,
        prompt: q.prompt,
        options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        audioText: q.audioText,
        audioUrl: q.audioUrl,
        // Требования к текстовому ответу (Task 2-a) — для проверки на клиенте
        minWords: q.minWords,
        requiredTokens: q.requiredTokens,
        speechLang: q.unit?.course?.speechLang || 'es-ES',
      }
    })

    return NextResponse.json({ questions })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить вопросы' }, { status: 500 })
  }
}
