import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
const units = await db.unit.findMany({ select: { id: true, title: true, subtitle: true, content: true } })
for (const u of units) {
  const c = u.content
  let stepsCount = null
  let stepTitles = []
  if (c && typeof c === 'object' && Array.isArray(c.steps)) {
    stepsCount = c.steps.length
    stepTitles = c.steps.map(s => `${s.label}|${(s.title||'').slice(0,30)}|blocks:${(s.blocks||[]).length}`)
  }
  console.log(JSON.stringify({ id: u.id, title: u.title, stepsCount, stepTitles }))
}
await db.$disconnect()
