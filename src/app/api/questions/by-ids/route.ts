import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureFourOptions } from '@/lib/distractors'
import { langFromSpeechLang } from '@/lib/langs'

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// POST /api/questions/by-ids { ids: string[] } — вопросы по id (для «Работы над ошибками»).
// Варианты ответов перемешиваются, как и в генераторе наборов; вопросы с 3 слабыми
// вариантами добираются до 4 похожих (см. src/lib/distractors.ts — репорт про
// «яблоко» против «90»).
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

    // Пул дистракторов: эталоны всех загруженных вопросов + словарь языка курса
    // (язык берём от курса первого вопроса — «работа над ошибками» обычно в одном курсе)
    const langCode = langFromSpeechLang(ordered[0]?.unit?.course?.speechLang ?? '')
    let pool: string[] = ordered.map((q) => q.correctAnswer)
    try {
      if (langCode) {
        const vocab = await db.vocabulary.findMany({
          where: { language: langCode, translation: { not: '' } },
          select: { translation: true },
          take: 800,
        })
        pool = [...pool, ...vocab.map((v) => v.translation)]
      }
    } catch {
      // словарь недоступен — дистракторы из эталонов вопросов
    }

    const questions = ordered.map((q) => {
      const rawOptions = Array.isArray(q.options) ? (q.options as string[]) : null
      const ensured =
        q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING'
          ? ensureFourOptions(q.correctAnswer, rawOptions ?? [], pool)
          : null
      const finalOptions = ensured ?? rawOptions
      const options =
        finalOptions && finalOptions.length > 1 && (q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING')
          ? shuffle(finalOptions)
          : finalOptions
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
