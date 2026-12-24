import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
const rows = await db.$queryRawUnsafe(`SELECT "id","playerName","message","status",length("screenshot") as shot_len,"createdAt" FROM "BugReport" ORDER BY "createdAt" DESC LIMIT 5`)
console.log('latest rows:')
for (const r of rows) console.log(`- ${r.playerName}: ${r.message.slice(0,50)} | screenshot bytes: ${r.shot_len} | ${r.createdAt?.toISOString?.()}`)
await db.$disconnect()
