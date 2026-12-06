import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { normalizeUnitContent } from '@/lib/lesson-content'

interface ImportedExample {
  text?: unknown
  translation?: unknown
}
interface ImportedWord {
  term?: unknown
  translation?: unknown
  transcription?: unknown
  example?: unknown
}
interface ImportedGrammar {
  title?: unknown
  explanation?: unknown
  examples?: ImportedExample[]
}
interface ImportedQuestion {
  type?: unknown
  topic?: unknown
  prompt?: unknown
  options?: unknown
  correctAnswer?: unknown
  explanation?: unknown
  audioText?: unknown
  audioUrl?: unknown
}
interface ImportedUnit {
  title?: unknown
  subtitle?: unknown
  words?: ImportedWord[]
  grammar?: ImportedGrammar[]
  questions?: ImportedQuestion[]
  /** Блочный контент юнита целиком (Unit.content JSONB): { steps: [{ blocks: [...] }] }
   *  Типы блоков — src/lib/lesson-content.ts: text | badge_rule | vocabulary |
   *  quiz | table | media | word_assembly | infinite_drill */
  content?: unknown
}
interface ImportedCourse {
  name?: unknown
  emoji?: unknown
  speechLang?: unknown
  description?: unknown
  units?: ImportedUnit[]
}

// POST /api/import — импорт контента из JSON-файла (экспорт можно сделать в настройках).
// Курсы с тем же названием дополняются юнитами, новые — создаются. Только god.
// Юнит может нести блочный контент (content.steps) — он сохраняется в Unit.content;
// если юнит с тем же названием уже есть в курсе и в файле только блочный контент
// (без слов/грамматики/вопросов), существующий юнит ОБНОВЛЯЕТСЯ — без дублей.
export async function POST(req: NextRequest) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  try {
    const body = await req.json()
    const courses: ImportedCourse[] = Array.isArray(body.courses) ? body.courses : []
    if (!courses.length) return NextResponse.json({ error: 'В файле нет курсов' }, { status: 400 })

    const stats = { courses: 0, units: 0, steps: 0, words: 0, grammar: 0, questions: 0 }

    for (const c of courses) {
      const name = String(c.name ?? '').trim()
      if (!name) continue
      const existing = await db.course.findFirst({ where: { name } })
      const course =
        existing ??
        (await db.course.create({
          data: {
            name,
            emoji: String(c.emoji || '🌍').slice(0, 8),
            speechLang: String(c.speechLang || 'es-ES'),
            description: String(c.description || '').slice(0, 300),
            order: await db.course.count(),
          },
        }))
      if (!existing) stats.courses++

      const units = Array.isArray(c.units) ? c.units : []
      let unitOrder = await db.unit.count({ where: { courseId: course.id } })
      for (const u of units) {
        const title = String(u.title ?? '').trim()
        if (!title) continue
        const subtitle = String(u.subtitle || '').slice(0, 200)

        // Блочный контент юнита: санитизация normalizeUnitContent (битые шаги/блоки
        // выкидываются) → Unit.content JSONB. Пустой/битый контент — просто пропускаем
        const normalizedContent = u.content ? normalizeUnitContent(u.content) : null
        const contentJson = normalizedContent && normalizedContent.steps.length
          ? (JSON.parse(JSON.stringify(normalizedContent)) as Prisma.InputJsonValue)
          : null

        const words = Array.isArray(u.words) ? u.words : []
        const cleanWords = words
          .map((w) => ({
            term: String(w.term ?? '').trim(),
            translation: String(w.translation ?? '').trim(),
            transcription: String(w.transcription ?? '').trim(),
            example: String(w.example ?? '').trim(),
          }))
          .filter((w) => w.term && w.translation)
        const grammar = Array.isArray(u.grammar) ? u.grammar : []
        const questions = Array.isArray(u.questions) ? u.questions : []

        // Повторный импорт блочного юнита (без legacy-данных): обновляем
        // существующий юнит с тем же названием вместо создания дубля
        const sameTitle = await db.unit.findFirst({ where: { courseId: course.id, title }, select: { id: true } })
        const legacyData = cleanWords.length > 0 || grammar.length > 0 || questions.length > 0
        if (sameTitle && contentJson && !legacyData) {
          await db.unit.update({
            where: { id: sameTitle.id },
            data: { subtitle, content: contentJson },
          })
          stats.units++
          stats.steps += normalizedContent!.steps.length
          continue
        }

        const unit = await db.unit.create({
          data: { courseId: course.id, title, subtitle, order: unitOrder++ },
        })
        stats.units++
        if (contentJson) {
          await db.unit.update({ where: { id: unit.id }, data: { content: contentJson } })
          stats.steps += normalizedContent!.steps.length
        }

        if (cleanWords.length) {
          await db.word.createMany({
            data: cleanWords.map((w, i) => ({ ...w, unitId: unit.id, order: i })),
          })
          stats.words += cleanWords.length
        }

        let gOrder = 0
        for (const g of grammar) {
          const gTitle = String(g.title ?? '').trim()
          const gExpl = String(g.explanation ?? '').trim()
          if (!gTitle || !gExpl) continue
          const examples = (Array.isArray(g.examples) ? g.examples : [])
            .map((e) => ({ text: String(e?.text ?? '').trim(), translation: String(e?.translation ?? '').trim() }))
            .filter((e) => e.text)
          await db.grammarRule.create({
            data: { unitId: unit.id, title: gTitle, explanation: gExpl, examples, order: gOrder++ },
          })
          stats.grammar++
        }

        for (const q of questions) {
          const type = String(q.type ?? '')
          const topic = String(q.topic ?? '')
          const prompt = String(q.prompt ?? '').trim()
          const correctAnswer = String(q.correctAnswer ?? '').trim()
          if (!type || !topic || !prompt || !correctAnswer) continue
          const options = Array.isArray(q.options)
            ? q.options.map((o) => String(o).trim()).filter(Boolean)
            : []
          await db.question.create({
            data: {
              unitId: unit.id,
              type,
              topic,
              prompt,
              options: options.length ? options : undefined,
              correctAnswer,
              explanation: String(q.explanation ?? '').trim(),
              audioText: String(q.audioText ?? '').trim(),
              audioUrl: String(q.audioUrl ?? '').trim(),
            },
          })
          stats.questions++
        }
      }
    }

    return NextResponse.json({ ok: true, stats }, { status: 201 })
  } catch (e) {
    console.error('import error', e)
    return NextResponse.json({ error: 'Не удалось импортировать файл' }, { status: 500 })
  }
}
