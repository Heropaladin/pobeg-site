import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
// Тестовый игрок «Тестер» (test-a-0): многословное желание на булочку 1
const p = await db.playerStats.findUnique({ where: { id: 'test-a-0000000000000000000000' } }).catch(() => null)
const tester = p ?? (await db.playerStats.findFirst({ where: { name: 'Тестер' } }))
if (!tester) { console.log('tester not found'); process.exit(1) }
const buns = await db.galinasBun.findMany({ where: { playerId: tester.id } })
console.log('tester id:', tester.id, 'buns:', buns.length)
const bun1 = buns.find((b) => b.index === 1)
if (!bun1) { console.log('bun1 missing'); process.exit(1) }
await db.galinasBun.update({
  where: { id: bun1.id },
  data: { giftText: 'Поход в булочную Галлины и новые беспроводные наушники', giftState: 'WISH', giftUpdatedAt: new Date() },
})
console.log('wish set on bun index 1 for', tester.name)
await db.$disconnect()
