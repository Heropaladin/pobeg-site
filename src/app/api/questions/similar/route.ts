import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Похожие вопросы для механики пенальти ────────────────────────────────────
// POST /api/questions/similar { questionId, excludeIds?: string[], count?: number }
// → до `count` (по умолчанию 5) похожих вопросов: сначала того же ruleTag,
// затем той же темы. Используется соло-практикой: игрок ошибся —
// в очередь добавляются похожие вопросы на то же правило.

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      questionId?: unknown
      excludeIds?: unknown
      count?: unknown
    }
    const questionId = String(body.questionId ?? '')
    if (!questionId) return NextResponse.json({ error: 'Нужен questionId' }, { status: 400 })
    const count = Math.min(10, Math.max(1, Math.floor(Number(body.count) || 5)))
    const exclude = new Set<string>(
      Array.isArray(body.excludeIds) ? body.excludeIds.map((x) => String(x)).slice(0, 500) : [questionId],
    )
    exclude.add(questionId)

    const source = await db.question.findUnique({ where: { id: questionId } })
    if (!source) return NextResponse.json({ error: 'Вопрос не найден' }, { status: 404 })

    // Пул: вопросы того же юнита (правки контента изолированы по юнитам)
    const pool = await db.question.findMany({
      where: { unitId: source.unitId, id: { notIn: [...exclude] } },
    })

    // Приоритет: то же правило (ruleTag) → та же тема → остальное
    const sameRule = source.ruleTag ? pool.filter((q) => q.ruleTag && q.ruleTag === source.ruleTag) : []
    const sameRuleIds = new Set(sameRule.map((q) => q.id))
    const sameTopic = pool.filter((q) => q.topic === source.topic && !sameRuleIds.has(q.id))
    const sameTopicIds = new Set(sameTopic.map((q) => q.id))
    const rest = pool.filter((q) => !sameRuleIds.has(q.id) && !sameTopicIds.has(q.id))
    const picked = [...shuffle(sameRule), ...shuffle(sameTopic), ...shuffle(rest)].slice(0, count)

    const questions = picked.map((q) => {
      // Варианты перемешиваются: правильный ответ не должен стоять всегда первым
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
        imageUrl: q.imageUrl,
        ruleTag: q.ruleTag,
        minWords: q.minWords,
        requiredTokens: q.requiredTokens,
      }
    })

    return NextResponse.json({ questions })
  } catch (e) {
    console.error('similar error', e)
    return NextResponse.json({ error: 'Не удалось подобрать похожие вопросы' }, { status: 500 })
  }
}
