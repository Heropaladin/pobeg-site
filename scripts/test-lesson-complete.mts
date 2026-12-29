// Проверка нового ответа lesson-complete: unsolvedTitles с названиями шагов
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient({ datasourceUrl: 'postgresql://postgres:postgres@127.0.0.1:5432/custom' })

async function main() {
  const unit = await db.unit.findFirst({ select: { id: true, title: true } })
  if (!unit) throw new Error('нет юнитов')
  const playerId = 'test-complete-check'
  await db.playerStats.upsert({ where: { id: playerId }, create: { id: playerId, name: 'Тест' }, update: {} })

  const r = await fetch('http://localhost:3000/api/player/lesson-complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, unitId: unit.id }),
  })
  const res = await r.json()
  console.log('юнит:', unit.title)
  console.log('ok:', res.ok, '| unsolved:', res.unsolved, '| titles:', (res.unsolvedTitles ?? []).slice(0, 5))
  if (res.ok !== false || !(Array.isArray(res.unsolvedTitles) && res.unsolvedTitles.length > 0)) {
    throw new Error('unsolvedTitles не отдаётся')
  }

  await db.playerStats.delete({ where: { id: playerId } }).catch(() => undefined)
  console.log('=== OK ===')
}

main().catch((e) => { console.error('ПРОВАЛ:', e.message); process.exit(1) }).finally(() => db.$disconnect())
