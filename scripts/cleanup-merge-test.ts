import { PrismaClient } from '@prisma/client'
const db = new PrismaClient({ datasourceUrl: 'file:/home/z/my-project/db/custom.db' })
const a = await db.playerStats.findFirst({ where: { username: 'тест-дубль' }, select: { id: true, totalXp: true, xp: true, username: true } })
console.log('аккаунт после слияния:', a)
const tomb = a ? await db.deletedAccount.findMany({ where: { name: 'Тест-Дубль' } }) : []
console.log('надгробия дублей:', tomb.map(t => t.id))
if (a) {
  await db.galinasBun.deleteMany({ where: { playerId: a.id } })
  await db.frogEscape.deleteMany({ where: { playerId: a.id } })
  await db.friendLink.deleteMany({ where: { OR: [{ playerId: a.id }, { friendId: a.id }] } })
  await db.friendMessage.deleteMany({ where: { OR: [{ fromId: a.id }, { toId: a.id }] } })
  await db.duelRivalry.deleteMany({ where: { OR: [{ aId: a.id }, { bId: a.id }] } })
  await db.duelRivalDay.deleteMany({ where: { OR: [{ aId: a.id }, { bId: a.id }] } })
  await db.deletedAccount.deleteMany({ where: { OR: [{ id: a.id }, { name: 'Тест-Дубль' }] } })
  await db.playerStats.delete({ where: { id: a.id } })
  console.log('тестовые данные удалены')
}
const left = await db.playerStats.findMany({ select: { username: true, name: true, isTest: true } })
console.log('остались:', left.map(p => `${p.username ?? p.name}${p.isTest ? '(тест)' : ''}`).join(', '))
await db.$disconnect()
