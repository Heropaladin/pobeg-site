// Разовая операция для «бубочки галлины»: осмотр данных перед лечением.
// READ-ONLY: ничего не пишет, только печатает состояние игрока и лягушек.
// Запуск: bun scripts/inspect-bubochki.mts
import { db } from '../src/lib/db'

async function main() {
  const term = process.argv[2] ?? 'бубочк'
  const players = await db.playerStats.findMany({
    where: {
      OR: [
        { username: { contains: term } },
        { name: { contains: term } },
      ],
    },
    take: 10,
  })
  const galina = await db.playerStats.findMany({
    where: {
      OR: [
        { username: { contains: 'галлин' } },
        { name: { contains: 'галлин' } },
        { username: { contains: 'bubochk' } },
      ],
    },
    take: 10,
  })
  const all = [...players, ...galina.filter((g) => !players.some((p) => p.id === g.id))]
  if (all.length === 0) {
    console.log('Игрок не найден по запросу:', term)
    const sample = await db.playerStats.findMany({ take: 30, orderBy: { lastSeen: 'desc' }, select: { id: true, username: true, name: true, lastSeen: true } })
    console.log('Последние активные игроки:')
    for (const s of sample) console.log(' -', JSON.stringify({ id: s.id, username: s.username, name: s.name, lastSeen: s.lastSeen }))
    return
  }
  for (const p of all) {
    console.log('=== Игрок ===')
    console.log(JSON.stringify({
      id: p.id,
      username: p.username,
      name: p.name,
      bips: p.bips,
      studyStreak: p.studyStreak,
      lastStudyDay: p.lastStudyDay,
      tzOffsetMinutes: p.tzOffsetMinutes,
      xp: p.xp,
      lastSeen: p.lastSeen,
    }, null, 2))
    const frogs = await db.frogEscape.findMany({
      where: { playerId: p.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, frogName: true, lang: true, alive: true, dayNumber: true,
        totalWords: true, fedToday: true, repeatedToday: true, lastDayKey: true,
        doneDayKey: true, extendMinutes: true, ritualTotal: true, ritualBurned: true,
        bootstrap: true, godUnlocked: true, tzOffsetMinutes: true, updatedAt: true,
      },
    })
    console.log('Лягушки:')
    for (const f of frogs) console.log(' -', JSON.stringify(f))
    const now = new Date()
    const local = new Date(now.getTime() - (p.tzOffsetMinutes || 0) * 60000)
    console.log('Локальный день игрока сейчас:', local.toISOString().slice(0, 10), '(UTC сейчас:', now.toISOString(), ')')
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
