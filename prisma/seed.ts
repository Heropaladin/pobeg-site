/**
 * CLI-обёртка сида. Вся логика живёт в src/lib/server/content-seed.ts —
 * ЕДИНЫЙ источник: её же вызывает рутина старта сервера, когда живая база
 * осталась без контента (платформа затёрла workspace).
 *
 * Запуск: cd /home/z/my-project && bun run prisma/seed.ts
 *
 * Сид аддитивен: наполняет БД контентом и НИКОГДА ничего не удаляет
 * (подробности и правила — в шапке content-seed.ts).
 */

// Работаем ТОЛЬКО с внешней базой: file:-фолбэк удалён вместе с SQLite-эрой
// (старый фолбэк на db/custom.db при postgres-провайдере ломал Prisma).
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.startsWith('postgresql')) {
  console.error('[seed] Нужен postgres-DATABASE_URL (Supabase) в .env — сид работает только с внешней базой.')
  process.exit(1)
}

import { PrismaClient } from '@prisma/client'
import { runContentSeed, contentTotals } from '../src/lib/server/content-seed'

const prisma = new PrismaClient()

main()
  .then(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
  .catch(async (err) => {
    console.error('❌ Ошибка сидирования:', err)
    await prisma.$disconnect()
    process.exit(1)
  })

async function main(): Promise<void> {
  const stats = await runContentSeed(prisma)
  const totals = await contentTotals(prisma)

  console.log('\n══════════════ ИТОГИ СИДА (аддитивный) ══════════════')
  console.log(`Создано курсов:      ${stats.coursesCreated}`)
  console.log(`Создано юнитов:      ${stats.unitsCreated}`)
  console.log(`Добавлено слов:      ${stats.wordsCreated}`)
  console.log(`Добавлено правил:    ${stats.grammarCreated}`)
  console.log(`Добавлено вопросов:  ${stats.questionsCreated} (пропущено валидацией: ${stats.skipped})`)
  console.log(`Добавлено шагов:     ${stats.stepsCreated}`)
  console.log(`Починено эталонов:   ${stats.answersFixed}`)

  const courseRows = await prisma.course.findMany({
    orderBy: { order: 'asc' },
    include: {
      units: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        include: { _count: { select: { words: true, grammar: true, questions: true } } },
      },
    },
  })

  for (const course of courseRows) {
    const words = course.units.reduce((s, u) => s + u._count.words, 0)
    const grammar = course.units.reduce((s, u) => s + u._count.grammar, 0)
    const questions = course.units.reduce((s, u) => s + u._count.questions, 0)
    console.log(
      `\n${course.emoji} ${course.name} (${course.speechLang}) — юнитов: ${course.units.length}, слов: ${words}, правил: ${grammar}, вопросов: ${questions}`,
    )
    for (const unit of course.units) {
      console.log(
        `   • ${unit.title} — слов: ${unit._count.words}, правил: ${unit._count.grammar}, вопросов: ${unit._count.questions}`,
      )
    }
  }
  void totals
  console.log('\n🌱 Сид завершён успешно — ничего не удалено и не перетёрто.')
}
