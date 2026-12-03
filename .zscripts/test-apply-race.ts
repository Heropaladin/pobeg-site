/* Тест гонки applyCheckedWord: два применителя на одной строке — задворок один фид */
import { PrismaClient } from '@prisma/client'
import { applyCheckedWord } from '../src/lib/server/frog'

const db = new PrismaClient()
const FROG_ID = 'frog_race_test_1'
const PLAYER_ID = '7361d27c-1296-4c2f-8a01-db59d47391d6'

async function main() {
  // Временная лягушка для теста (не трогает настоящие забеги)
  await db.frogEscape.deleteMany({ where: { id: FROG_ID } })
  const frog = await db.frogEscape.create({
    data: {
      id: FROG_ID,
      playerId: PLAYER_ID,
      frogName: 'Гонка-тест',
      lang: 'es',
      alive: true,
      dayNumber: 1,
      dailyNorm: 10,
    },
  })
  const before = {
    fedToday: frog.fedToday,
    totalWords: frog.totalWords,
    fedWords: (frog.fedWords as unknown[]).length,
  }
  console.log('BEFORE:', before)

  const row = await db.frogWordCheck.create({
    data: {
      frogId: FROG_ID,
      playerId: PLAYER_ID,
      lang: 'es',
      ru: 'гонка',
      word: 'carrera',
      status: 'CHECKING',
      claimedAt: new Date(),
    },
  })

  const payload = {
    id: row.id,
    frogId: FROG_ID,
    playerId: PLAYER_ID,
    ru: 'гонка',
    word: 'carrera',
    lang: 'es',
  }
  // Два применителя ОДНОВРЕМЕННО — как два воркера при оверлапе деплоя
  const [a, b] = await Promise.all([
    applyCheckedWord(payload).catch((e) => ({ error: String(e) })),
    applyCheckedWord(payload).catch((e) => ({ error: String(e) })),
  ])
  console.log('APPLY A:', JSON.stringify(a))
  console.log('APPLY B:', JSON.stringify(b))

  const after = await db.frogEscape.findUnique({ where: { id: FROG_ID } })
  console.log('AFTER:', JSON.stringify({
    fedToday: after?.fedToday,
    totalWords: after?.totalWords,
    fedWords: (after?.fedWords as unknown[] | undefined)?.length,
  }))

  const rowAfter = await db.frogWordCheck.findUnique({ where: { id: row.id } })
  console.log('ROW STATUS:', rowAfter?.status)

  const owned = [(a as { owned?: boolean }).owned, (b as { owned?: boolean }).owned]
  const fedDelta = (after?.fedToday ?? 0) - before.fedToday
  const wordsDelta = ((after?.fedWords as unknown[] | undefined)?.length ?? 0) - before.fedWords
  const pass = owned.filter(Boolean).length === 1 && fedDelta === 1 && wordsDelta === 1
  console.log(pass ? 'GATE OK: один владелец, +1 фид, fedWords не потерялся' : 'GATE FAIL: ' + JSON.stringify({ owned, fedDelta, wordsDelta }))
}

main()
  .finally(async () => {
    await db.frogWordCheck.deleteMany({ where: { frogId: FROG_ID } })
    await db.frogEscape.deleteMany({ where: { id: FROG_ID } })
    await db.$disconnect()
  })
