import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
const q = await db.question.findFirst({ select: { id: true } })
console.log(q.id)
await db.$disconnect()
