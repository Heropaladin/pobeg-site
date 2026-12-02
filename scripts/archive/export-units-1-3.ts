import { PrismaClient } from '@prisma/client'
import { writeFileSync } from 'fs'

// Одноразовый экспорт английских юнитов 1-3 из снапшота 27.11 (эпоха до затирания)
// в сид-файл prisma/english-units-1-3.ts. Сохраняет id юнитов (прогресс unitsDone
// игроков ссылается на них), слова (включая PHRASE и аудио), правила, вопросы
// (все поля) и шаги урока (body целиком).

const db = new PrismaClient({ datasourceUrl: 'file:/tmp/my-project/db/backups/custom-2026-11-27-05.db' })

interface QRow {
  type: string
  topic: string
  prompt: string
  options: unknown
  correctAnswer: string
  explanation: string
  audioText: string
  audioUrl: string
  imageUrl: string
  ruleTag: string
  minWords: number | null
  requiredTokens: string
}

const TITLES = ['Юнит 1. am/is/are', 'Юнит 2. Present continuous (I am doing)', 'Юнит 3. are you doing? (present continuous questions)']

function ts(value: unknown): string {
  return JSON.stringify(value)
}

async function main(): Promise<void> {
  const course = await db.course.findFirst({ where: { name: 'Английский' } })
  if (!course) throw new Error('Курс «Английский» не найден в снапшоте')

  const out: string[] = []
  out.push(`/**
 * Юниты 1-3 курса «Английский» — восстановлены из снапшота базы 27.11.2026
 * (последний снимок эпохи, потерянной при затирании workspace 30.11).
 * Это ТЕ САМЫЕ юниты, которые жил на сайте: id юнитов сохранены (на них
 * ссылается учебный прогресс игроков unitsDone), шаги урока — целиком,
 * слова включают фразы-карточки (kind: PHRASE), вопросы — со всеми полями
 * (audio, картинки, ruleTag, requiredTokens).
 *
 * Юнит 4 «I do / work / like etc. (present simple)» живёт в english-unit4.ts,
 * юниты 5-8 — в english-units-5-8.ts, юниты 9-12 — в english-units-9-12.ts.
 */

import type { UnitSeed } from './english-units';

export const englishUnits1to3: UnitSeed[] = [`)

  for (const title of TITLES) {
    const unit = await db.unit.findFirst({
      where: { courseId: course.id, title },
      include: {
        words: { orderBy: { order: 'asc' } },
        grammar: { orderBy: { order: 'asc' } },
        steps: { orderBy: { order: 'asc' } },
      },
    })
    if (!unit) {
      throw new Error(`Юнит «${title}» не найден в снапшоте`)
    }
    // Снапшот старой схемы: у Question нет minWords/requiredTokens — выбираем
    // только существующие колонки, новые поля дозаполняем значениями по умолчанию.
    const questions = await db.question.findMany({
      where: { unitId: unit.id },
      orderBy: { createdAt: 'asc' },
      select: {
        type: true,
        topic: true,
        prompt: true,
        options: true,
        correctAnswer: true,
        explanation: true,
        audioText: true,
        audioUrl: true,
        imageUrl: true,
        ruleTag: true,
      },
    })
    console.log(`экспорт: ${unit.title} (слов ${unit.words.length}, правил ${unit.grammar.length}, вопросов ${questions.length}, шагов ${unit.steps.length})`)

    out.push('  {')
    out.push(`    id: ${ts(unit.id)},`)
    out.push(`    title: ${ts(unit.title)},`)
    out.push(`    subtitle: ${ts(unit.subtitle)},`)
    out.push(`    order: ${unit.order},`)
    out.push('    words: [')
    for (const w of unit.words) {
      out.push(`      ${ts({ term: w.term, translation: w.translation, transcription: w.transcription, example: w.example, audioUrl: w.audioUrl, kind: w.kind })},`)
    }
    out.push('    ],')
    out.push('    grammar: [')
    for (const g of unit.grammar) {
      out.push(`      ${ts({ title: g.title, explanation: g.explanation, examples: g.examples, order: g.order })},`)
    }
    out.push('    ],')
    out.push('    questions: [')
    for (const q of questions) {
      const row: QRow = {
        type: q.type,
        topic: q.topic,
        prompt: q.prompt,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        audioText: q.audioText,
        audioUrl: q.audioUrl,
        imageUrl: q.imageUrl,
        ruleTag: q.ruleTag ?? '',
        minWords: 0,
        requiredTokens: '',
      }
      out.push(`      ${ts(row)},`)
    }
    out.push('    ],')
    out.push('    steps: [')
    for (const s of unit.steps) {
      out.push(`      ${ts({ id: s.id, order: s.order, kind: s.kind, title: s.title, subtitle: s.subtitle, body: s.body })},`)
    }
    out.push('    ],')
    out.push('  },')
  }

  out.push(']')
  out.push('')
  writeFileSync('prisma/english-units-1-3.ts', out.join('\n'), 'utf8')
  console.log('записано: prisma/english-units-1-3.ts')
  await db.$disconnect()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
