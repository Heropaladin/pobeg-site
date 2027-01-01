import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureFourOptions } from '@/lib/distractors'
import { langFromSpeechLang } from '@/lib/langs'

const TOPICS = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION', 'READING'] as const

// Ключи round-robin (без распределения): TRANSLATION показывается внутри
// «лексической» корзины вместе с VOCABULARY, чтобы вопросы перевода всё ещё
// попадали в практику и темы чередовались.
const ROUND_ROBIN_KEYS = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'READING'] as const

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// ─── Умная выдача практики: приоритет по прогрессу игрока ─────────────────────

interface ProgressLite {
  questionId: string
  seenCount: number
  errorCount: number
  lastSeenAt: Date | null
  lastWrongAt: Date | null
}

/**
 * Пул → порядок выдачи по прогрессу игрока:
 *  1) вопросы с ошибками — свежие ошибки вперёд, затем по числу ошибок;
 *  2) ни разу не показанные — в случайном порядке;
 *  3) показанные без ошибок — по давности (давно не показанные вперёд).
 * Перемешивание внутри корзины до стабильной сортировки — тай-брейк:
 * при равных ключах порядок случайный.
 */
function orderPoolByProgress<T extends { id: string }>(pool: T[], progress: Map<string, ProgressLite>): T[] {
  const errors: T[] = []
  const unseen: T[] = []
  const seen: { q: T; lastSeenAt: Date | null }[] = []
  for (const q of pool) {
    const p = progress.get(q.id)
    if (!p || p.seenCount === 0) {
      unseen.push(q)
      continue
    }
    if (p.errorCount > 0) errors.push(q)
    else seen.push({ q, lastSeenAt: p.lastSeenAt })
  }
  shuffle(errors)
  errors.sort((a, b) => {
    const pa = progress.get(a.id)
    const pb = progress.get(b.id)
    const ta = pa?.lastWrongAt?.getTime() ?? 0
    const tb = pb?.lastWrongAt?.getTime() ?? 0
    if (ta !== tb) return tb - ta
    return (pb?.errorCount ?? 0) - (pa?.errorCount ?? 0)
  })
  shuffle(unseen)
  shuffle(seen)
  seen.sort((a, b) => (a.lastSeenAt?.getTime() ?? 0) - (b.lastSeenAt?.getTime() ?? 0))
  return [...errors, ...unseen, ...seen.map((s) => s.q)]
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
// body: { courseId, unitIds: string[], totalQuestions, timePerQuestion?, distribution?: { VOCABULARY?, GRAMMAR?, LISTENING?, TRANSLATION?, READING? }, playerId? }
// Используется и соло-практикой (клиентом), и duel-сервисом (server-to-server) — оба игрока дуэли
// получают один и тот же набор, сгенерированный здесь один раз.
// playerId (необязательно): включить «умную» выдачу — свежие ошибки вперёд,
// потом не показанные, потом давно не показанные. Без playerId (дуэли) —
// прежнее поведение: чистый шафл.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const courseId = String(body.courseId ?? '')
    const unitIds: string[] = Array.isArray(body.unitIds) ? body.unitIds.map(String).slice(0, 30) : []
    const total = Math.min(200, Math.max(1, Math.floor(Number(body.totalQuestions) || 10)))
    const distribution = body.distribution && typeof body.distribution === 'object' ? body.distribution : null
    const playerId = String(body.playerId ?? '').trim()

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

    // Прогресс игрока по вопросам пула (для приоритизации выдачи).
    // QuestionProgress без FK на вопрос — фильтруем по id пула напрямую.
    let progressByQid = new Map<string, ProgressLite>()
    if (playerId) {
      const rows = await db.questionProgress.findMany({
        where: { playerId, questionId: { in: pool.map((q) => q.id) } },
        select: { questionId: true, seenCount: true, errorCount: true, lastSeenAt: true, lastWrongAt: true },
      })
      progressByQid = new Map(rows.map((r) => [r.questionId, r]))
    }
    // Порядок выборки: с прогрессом — приоритет (ошибки вперёд и т.д.),
    // без него — прежний чистый шафл.
    const orderFor = (list: typeof pool) => (playerId ? orderPoolByProgress(list, progressByQid) : shuffle(list))

    const used = new Set<string>()
    const selectedIds: string[] = []

    const pickFrom = (candidates: typeof pool, n: number) => {
      const fresh = orderFor(candidates.filter((q) => !used.has(q.id)))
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
      // Раскладка по темам: например 5 грамматики, 5 лексики, 5 аудирования.
      // VOCABULARY наполняется из обеих лексических корзин (VOCABULARY +
      // TRANSLATION); READING берётся из темы READING.
      for (const topic of TOPICS) {
        const want = Math.floor(Number(distribution![topic]) || 0)
        if (want <= 0) continue
        const topicPool = pool.filter((q) =>
          topic === 'VOCABULARY' ? q.topic === 'VOCABULARY' || q.topic === 'TRANSLATION' : q.topic === topic,
        )
        let taken = 0
        for (const q of orderFor(topicPool)) {
          if (taken >= want || used.has(q.id) || selectedIds.length >= total) break
          if (used.has(q.id)) continue
          used.add(q.id)
          selectedIds.push(q.id)
          taken++
        }
      }
    } else {
      // Равномерно: round-robin по темам, чтобы темы чередовались.
      // TRANSLATION показывается внутри «лексической» корзины (см. ROUND_ROBIN_KEYS).
      const byTopic = new Map<string, typeof pool>()
      for (const topic of ROUND_ROBIN_KEYS) {
        const list = pool.filter((q) =>
          topic === 'VOCABULARY' ? q.topic === 'VOCABULARY' || q.topic === 'TRANSLATION' : q.topic === topic,
        )
        if (list.length) byTopic.set(topic, orderFor(list))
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
      for (const q of orderFor(pool)) {
        if (selectedIds.length >= total) break
        if (used.has(q.id)) continue
        used.add(q.id)
        selectedIds.push(q.id)
      }
    }

    const finalIds = selectedIds.slice(0, total)
    // Без прогресса перемешиваем итоговый список: слова, грамматика и аудирование
    // идут вперемешку. С прогрессом порядок выборки сохраняем как есть — иначе
    // финальный шафл стёр бы приоритет выдачи (ошибки вперёд и т.д.).
    const finalShuffled = playerId ? finalIds : shuffle(finalIds)
    const picked = await db.question.findMany({ where: { id: { in: finalShuffled } } })
    const byId = new Map(picked.map((q) => [q.id, q]))

    // ── Пул для УМНЫХ ДИСТРАКТОРОВ (см. src/lib/distractors.ts): вопросы с 3
    // слабыми вариантами («яблоко» против «90») добираются до 4 похожих.
    // Источники: эталоны других вопросов этих юнитов + переводы словаря языка курса.
    const allPickedOptions = [...picked]
    const langCode = langFromSpeechLang(course.speechLang)
    let vocabTranslations: string[] = []
    try {
      if (langCode) {
        const vocab = await db.vocabulary.findMany({
          where: { language: langCode, translation: { not: '' } },
          select: { translation: true },
          take: 800,
        })
        vocabTranslations = vocab.map((v) => v.translation)
      }
    } catch {
      // словарь недоступен — дистракторы собираются из эталонов других вопросов
    }
    const distractorPool = [
      ...picked.map((q) => q.correctAnswer),
      ...allPickedOptions.flatMap((q) => (Array.isArray(q.options) ? (q.options as string[]) : [])),
      ...vocabTranslations,
    ]

    const questions: Picked[] = finalShuffled
      .map((id) => byId.get(id))
      .filter((q): q is NonNullable<typeof q> => Boolean(q))
      .map((q) => {
        // Перемешиваем варианты ответа: правильный ответ не должен всегда стоять в слоте A.
        // Сравнение ответов идёт по значению (текст варианта), поэтому порядок безопасно менять.
        const rawOptions = Array.isArray(q.options) ? (q.options as string[]) : null
        // Доусиление до 4 похожих вариантов: вопросов с «3 вариантом-яблоком»
        // много и в других юнитах (репорт игрока) — чиним на выдаче, без правки данных
        const ensured =
          q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING'
            ? ensureFourOptions(q.correctAnswer, rawOptions ?? [], distractorPool)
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
