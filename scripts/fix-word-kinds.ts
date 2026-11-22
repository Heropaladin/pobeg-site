// Разовая правка данных: помечаем фразы юнита 1 как kind='PHRASE'.
// Юнит 1 ведётся по учебнику и состоит только из фраз-карточек (am/is/are),
// отдельных слов для теста у него нет. Скрипт НЕ пересоздаёт юнит — id и
// прогресс игроков сохраняются. Запуск: bun scripts/fix-word-kinds.ts
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

async function main() {
  const unit = await db.unit.findFirst({ where: { title: { contains: 'am/is/are' } } })
  if (!unit) throw new Error('Юнит am/is/are не найден в базе')

  const updated = await db.word.updateMany({
    where: { unitId: unit.id, kind: { not: 'PHRASE' } },
    data: { kind: 'PHRASE' },
  })
  console.log(`Юнит «${unit.title}»: помечено фраз kind='PHRASE': ${updated.count}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
