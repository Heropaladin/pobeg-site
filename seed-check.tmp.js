const { PrismaClient } = require('@prisma/client')
const db = new PrismaClient({ datasourceUrl: 'file:/tmp/fc-sim/appdata1/custom.db', log: [] })
db.playerStats.findMany({ select: { name: true, username: true, avatar: true, xp: true, totalXp: true } })
  .then(r => { console.log(JSON.stringify(r, null, 1)); return db.$disconnect() })
