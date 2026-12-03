import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

const TOPICS = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION'] as const

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

interface Picked {
  id: string
  type: string
  topic: string
  prompt: string
  options: string[] | null
  correctAnswer: string
  explanation: string
  audioText: string
  audioUrl: string
  imageUrl: string
  minWords: number
  requiredTokens: string
}

// POST /api/questions/generate
// body: { courseId, unitIds: string[], totalQuestions, timePerQuestion?, distribution?: { VOCABULARY?, GRAMMAR?, LISTENING?, TRANSLATION? } }
// Используется и соло-практикой (клиентом), и duel-сервисом (server-to-server) — оба игрока дуэли
// получают один и тот же набор, сгенерированный здесь один раз.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const courseId = String(body.courseId ?? '')
    const unitIds: string[] = Array.isArray(body.unitIds) ? body.unitIds.map(String).slice(0, 30) : []
    const total = Math.min(200, Math.max(1, Math.floor(Number(body.totalQuestions) || 10)))
    const distribution = body.distribution && typeof body.distribution === 'object' ? body.distribution : null

    if (!courseId || !unitIds.length) {
      return NextResponse.json({ error: 'Выберите хотя бы один юнит' }, { status: 400 })
    }

    const course = await db.course.findUnique({ where: { id: courseId } })
    if (!course) return NextResponse.json({ error: 'Курс не найден' }, { status: 404 })

    const units = await db.unit.findMany({
      where: { id: { in: unitIds }, courseId },
      orderBy: { order: 'asc' },
    })
    if (!units.length) {
      return NextResponse.json({ error: 'Юниты не найдены в этом курсе' }, { status: 400 })
    }

    const pool = await db.question.findMany({
      where: { unitId: { in: units.map((u) => u.id) } },
    })
    if (!pool.length) {
      return NextResponse.json(
        { error: 'В выбранных юнитах пока нет вопросов. Добавьте их в редакторе юнита.' },
        { status: 400 },
      )
    }

    const used = new Set<string>()
    const selectedIds: string[] = []

    const pickFrom = (candidates: typeof pool, n: number) => {
      const fresh = shuffle(candidates.filter((q) => !used.has(q.id)))
      for (const q of fresh) {
        if (selectedIds.length >= total) break
        if (used.has(q.id)) continue
        used.add(q.id)
        selectedIds.push(q.id)
        if (selectedIds.length >= (n ?? Infinity)) break
      }
    }

    const hasDistribution =
      distribution && TOPICS.some((t) => Number.isFinite(Number(distribution[t])) && Number(distribution[t]) > 0)

    if (hasDistribution) {
      // Раскладка по темам: например 5 грамматики, 5 лексики, 5 аудирования
      for (const topic of TOPICS) {
        const want = Math.floor(Number(distribution![topic]) || 0)
        if (want <= 0) continue
        const topicPool = pool.filter((q) => q.topic === topic)
        let taken = 0
        for (const q of shuffle(topicPool)) {
          if (taken >= want || used.has(q.id) || selectedIds.length >= total) break
          if (used.has(q.id)) continue
          used.add(q.id)
          selectedIds.push(q.id)
          taken++
        }
      }
    } else {
      // Равномерно: round-robin по темам, чтобы темы чередовались
      const byTopic = new Map<string, typeof pool>()
      for (const topic of TOPICS) {
        const list = pool.filter((q) => q.topic === topic)
        if (list.length) byTopic.set(topic, shuffle(list))
      }
      const topicKeys = [...byTopic.keys()]
      let cursor = 0
      while (selectedIds.length < total && topicKeys.length) {
        const key = topicKeys[cursor % topicKeys.length]
        const list = byTopic.get(key)!
        const next = list.find((q) => !used.has(q.id))
        if (next) {
          used.add(next.id)
          selectedIds.push(next.id)
        } else {
          byTopic.delete(key)
          const idx = topicKeys.indexOf(key)
          if (idx >= 0) topicKeys.splice(idx, 1)
          continue
        }
        cursor++
      }
    }

    // Добираем из всего пула, если по темам не хватило
    if (selectedIds.length < total) {
      for (const q of shuffle(pool)) {
        if (selectedIds.length >= total) break
        if (used.has(q.id)) continue
        used.add(q.id)
        selectedIds.push(q.id)
      }
    }

    const finalIds = selectedIds.slice(0, total)
    // Перемешиваем итоговый список: слова, грамматика и аудирование идут вперемешку
    const finalShuffled = shuffle(finalIds)
    const picked = await db.question.findMany({ where: { id: { in: finalShuffled } } })
    const byId = new Map(picked.map((q) => [q.id, q]))
    const questions: Picked[] = finalShuffled
      .map((id) => byId.get(id))
      .filter((q): q is NonNullable<typeof q> => Boolean(q))
      .map((q) => {
        // Перемешиваем варианты ответа: правильный ответ не должен всегда стоять в слоте A.
        // Сравнение ответов идёт по значению (текст варианта), поэтому порядок безопасно менять.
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
          // Требования к текстовому ответу (Task 2-a) — для проверки на клиенте
          minWords: q.minWords,
          requiredTokens: q.requiredTokens,
        }
      })

    return NextResponse.json({
      course: {
        id: course.id,
        name: course.name,
        emoji: course.emoji,
        speechLang: course.speechLang,
      },
      units: units.map((u) => ({ id: u.id, title: u.title })),
      questions,
    })
  } catch (e) {
    console.error('generate error', e)
    return NextResponse.json({ error: 'Не удалось собрать вопросы' }, { status: 500 })
  }
}
