import { PrismaClient } from '@prisma/client'
import fs from 'fs'

const targets: string[] = [
  '/home/z/my-project/db/custom.db',
  '/home/z/my-project/db/backups/custom-2026-11-30-05.db',
  '/tmp/my-project/db/backups/custom-2026-11-26-19.db',
  '/tmp/my-project/db/backups/custom-2026-11-27-05.db',
  '/tmp/my-project/db/backups/custom-2026-11-25-08.db',
  '/tmp/my-project/db/backups/custom-2026-11-23-16.db',
]

async function inspect(file: string) {
  console.log(`\n========== ${file} ==========`)
  if (!fs.existsSync(file)) {
    console.log('нет файла')
    return
  }
  const client = new PrismaClient({ datasourceUrl: `file:${file}` })
  try {
    const courses = await client.course.findMany({
      select: { id: true, name: true, _count: { select: { units: true } } },
      orderBy: { order: 'asc' },
    })
    for (const c of courses) {
      console.log(`курс: ${c.name} (${c.id.slice(0, 8)}) — юнитов: ${c._count.units}`)
      const units = await client.unit.findMany({
        where: { courseId: c.id },
        select: { id: true, title: true, order: true, _count: { select: { words: true, questions: true } } },
        orderBy: { order: 'asc' },
      })
      for (const u of units) {
        console.log(`   [${u.order}] ${u.title} — слов: ${u._count.words}, вопросов: ${u._count.questions}`)
      }
    }
    try {
      const players = await client.playerStats.findMany({
        select: { id: true, username: true, buns: true, totalXp: true, createdAt: true },
      })
      console.log(`игроки (${players.length}):`)
      for (const p of players) {
        console.log(`   ${p.username} (id=${p.id.slice(0, 10)}, buns=${p.buns}, xp=${p.totalXp}, создан=${p.createdAt?.toISOString?.() ?? p.createdAt})`)
      }
    } catch (e) {
      console.log('игроки: ошибка', (e as Error).message)
    }
    try {
      const ts = await client.contentTombstone.findMany()
      console.log(`надгробия контента (${ts.length}):`)
      for (const t of ts) {
        console.log(`   [${t.kind}] course=${t.courseName || t.courseId.slice(0, 8)} unit=${t.unitId?.slice(0, 8) ?? '-'} title="${t.title}" (${t.deletedAt?.toISOString?.() ?? ''})`)
      }
    } catch {
      console.log('надгробия: таблицы нет')
    }
    try {
      const da = await client.deletedAccount.findMany()
      console.log(`надгробия аккаунтов (${da.length}):`)
      for (const a of da) {
        console.log(`   id=${a.id.slice(0, 10)} login=${(a as unknown as { login?: string }).login ?? '?'}`)
      }
    } catch {
      console.log('надгробия аккаунтов: таблицы нет')
    }
  } catch (e) {
    console.log('ОШИБКА:', (e as Error).message)
  } finally {
    await client.$disconnect().catch(() => {})
  }
}

for (const t of targets) {
  await inspect(t)
}
