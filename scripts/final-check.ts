import { PrismaClient } from '@prisma/client'
const db = new PrismaClient({ datasourceUrl: 'file:/home/z/my-project/db/custom.db' })
const g = await db.playerStats.findFirst({ where: { username: null, name: 'Игрок' } })
if (g) {
  await db.galinasBun.deleteMany({ where: { playerId: g.id } })
  await db.frogEscape.deleteMany({ where: { playerId: g.id } })
  await db.friendLink.deleteMany({ where: { OR: [{ playerId: g.id }, { friendId: g.id }] } })
  await db.friendMessage.deleteMany({ where: { OR: [{ fromId: g.id }, { toId: g.id }] } })
  await db.playerStats.delete({ where: { id: g.id } })
  console.log('гостевой тест-профиль «Игрок» удалён:', g.id)
} else {
  console.log('гостевого тест-профиля нет')
}
const left = await db.playerStats.findMany({ select: { username: true, name: true } })
console.log('остались:', left.map(p => p.username ?? p.name).join(', '))
await db.$disconnect()
