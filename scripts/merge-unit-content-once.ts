/**
 * Разовая синхронизация: слить шаги-задания (тест/сборка/ввод) в предыдущие
 * теории (топики) во ВСЕХ юнитах с блочным контентом. Тот же вызов, что делает
 * редактор при загрузке и сервер при сохранении (mergeTaskStepsIntoTheories) —
 * но прямо в базе, чтобы объединённая структура появилась сразу, без ручного
 * «Сохранить» в редакторе. Повторный запуск безопасен (слияние идемпотично).
 *
 * Запуск: DATABASE_URL=... bun run scripts/merge-unit-content-once.ts
 */
import { PrismaClient, Prisma } from '@prisma/client'
import { mergeTaskStepsIntoTheories, type UnitContent } from '../src/lib/lesson-content'

const db = new PrismaClient()

async function main() {
  const units = await db.unit.findMany({
    where: { content: { not: Prisma.AnyNull } },
    select: { id: true, title: true, content: true },
  })
  let touched = 0
  for (const unit of units) {
    const content = unit.content as UnitContent | null
    if (!content || !Array.isArray(content.steps) || content.steps.length === 0) continue
    const before = content.steps.length
    const { content: mergedContent, merged } = mergeTaskStepsIntoTheories(content)
    const after = mergedContent.steps.length
    if (after !== before && merged > 0) {
      await db.unit.update({
        where: { id: unit.id },
        data: { content: JSON.parse(JSON.stringify({ steps: mergedContent.steps })) },
      })
      console.log(`«${unit.title}»: шагов ${before} → ${after} (прикреплено заданий: ${merged})`)
      touched += 1
    }
  }
  console.log(`Готово. Обновлено юнитов: ${touched}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
