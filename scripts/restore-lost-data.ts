import { PrismaClient } from '@prisma/client'
import { randomBytes, scryptSync } from 'crypto'
import { db } from '../src/lib/db'
import { runContentSeed } from '../src/lib/server/content-seed'

// ─── Одноразовое восстановление потерянных данных (затирание workspace 30.11) ──
//  1. Надгробия для мусорных юнитов 2-4 английского («Еда и напитки», «Семья»,
//     «Путешествия») + их удаление из живой базы — больше не воскреснут никогда.
//  2. Снятие надгробий, блокирующих НУЖНЫЙ контент (юниты 9-12, юнит 4, японский):
//     владелец подтвердил возвращение — сид теперь для них разрешение, а не запрет.
//  3. Удаление тонкой копии «Юнит 1. am/is/are» (пересев 30.11 без шагов) —
//     сид пересоздаст её из снапшот-контента (40 вопросов, 6 шагов, прежний id).
//  4. Пересев: юниты 1-3 (снапшот, шаги), 4 (новый), 9-12, японский курс.
//  5. Игроки: li — из снапшота 26.11 19:06 (xp 606, булочки, лягушка),
//     бубочки галлины — из снапшота 27.11 05:34 (xp 1078, булочки, лягушка).
//     Пароль li сбрасывается на li2026 (старый хеш был сменён прошлым сеансом).

const SNAPSHOT_LI = '/tmp/my-project/db/backups/custom-2026-11-26-19.db'
const SNAPSHOT_GALLINA = '/tmp/my-project/db/backups/custom-2026-11-27-05.db'

const GARBAGE_UNIT_TITLES = ['Юнит 2. Еда и напитки', 'Юнит 3. Семья', 'Юнит 4. Путешествия']

// Названия, которые сид должен ВОСКРЕШАТЬ: любые надгробия на них снимаются
const PERMITTED_UNIT_TITLES = [
  'Юнит 1. am/is/are',
  'Юнит 2. Present continuous (I am doing)',
  'Юнит 3. are you doing? (present continuous questions)',
  'Юнит 4. I do / work / like etc. (present simple)',
  'Юнит 5. I don’t … (present simple negative)',
  'Юнит 6. Do you … ? (present simple questions)',
  'Юнит 7. I am doing (present continuous) and I do (present simple)',
  'Юнит 8. I have … and I’ve got …',
  'Юнит 9. was/were',
  'Юнит 10. worked/got/went etc. (past simple)',
  'Юнит 11. I didn’t … / Did you … ? (past simple negative and questions)',
  'Юнит 12. I was doing (past continuous)',
]
const PERMITTED_COURSE_NAMES = ['Испанский', 'Английский', 'Японский']

function norm(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password.normalize('NFKC'), salt, 32).toString('hex')
  return { salt, hash }
}

async function main(): Promise<void> {
  console.log('=== 1. Колонка courseName у надгробий (самолечение схемы) ===')
  try {
    const cols = await db.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM pragma_table_info('ContentTombstone')`)
    if (!cols.some((c) => c.name === 'courseName')) {
      await db.$executeRawUnsafe(`ALTER TABLE "ContentTombstone" ADD COLUMN "courseName" TEXT NOT NULL DEFAULT ''`)
      console.log('добавлена ContentTombstone.courseName')
    }
  } catch (e) {
    console.log('пропущено:', e instanceof Error ? e.message : e)
  }

  const english = await db.course.findFirst({ where: { name: 'Английский' } })
  if (!english) throw new Error('Курс «Английский» не найден в живой базе')

  console.log('=== 2. Надгробия на мусорные юниты 2-4 + их удаление ===')
  for (const title of GARBAGE_UNIT_TITLES) {
    const dupes = await db.unit.findMany({ where: { courseId: english.id, title }, select: { id: true } })
    for (const u of dupes) {
      // Повторная запись того же надгробия не критична (без skipDuplicates — Prisma 7)
      await db.contentTombstone
        .create({ data: { kind: 'unit', courseId: english.id, courseName: english.name, unitId: u.id, title } })
        .catch(() => {})
    }
    for (const u of dupes) {
      await db.unit.delete({ where: { id: u.id } })
      console.log(`удалён мусорный юнит: ${title} (${u.id})`)
    }
    if (dupes.length === 0) console.log(`мусорного юнита в базе нет (надгробие всё равно записано): ${title}`)
  }

  console.log('=== 3. Снятие надгробий с нужного контента ===')
  const tombs = await db.contentTombstone.findMany()
  const permittedUnits = new Set(PERMITTED_UNIT_TITLES.map(norm))
  const permittedCourses = new Set(PERMITTED_COURSE_NAMES.map(norm))
  for (const t of tombs) {
    const blocksUnit = t.kind === 'unit' && permittedUnits.has(norm(t.title))
    const blocksCourse = t.kind === 'course' && permittedCourses.has(norm(t.title))
    if (blocksUnit || blocksCourse) {
      await db.contentTombstone.delete({ where: { id: t.id } })
      console.log(`снято надгробие: [${t.kind}] «${t.title}»`)
    }
  }

  console.log('=== 4. Удаление тонкого «Юнит 1. am/is/are» (сид пересоздаст из снапшота) ===')
  const thinUnit1 = await db.unit.findFirst({
    where: { courseId: english.id, title: 'Юнит 1. am/is/are' },
    select: { id: true, createdAt: true, _count: { select: { steps: true } } },
  })
  if (thinUnit1 && thinUnit1._count.steps === 0) {
    await db.unit.delete({ where: { id: thinUnit1.id } })
    console.log(`удалён тонкий юнит 1 (${thinUnit1.id}, без шагов)`)
  } else if (thinUnit1) {
    console.log('юнит 1 уже со шагами — не трогаю')
  } else {
    console.log('юнита 1 в базе нет — сид создаст')
  }

  console.log('=== 5. Пересев контента ===')
  const stats = await runContentSeed(db)
  console.log(
    `пересев: курсов ${stats.coursesCreated}, юнитов ${stats.unitsCreated}, шагов ${stats.stepsCreated}, слов ${stats.wordsCreated}, правил ${stats.grammarCreated}, вопросов ${stats.questionsCreated}, пропущено ${stats.skipped}, эталонов починено ${stats.answersFixed}`,
  )

  console.log('=== 6. Игроки ===')
  // Снапшоты старой схемы: у PlayerStats нет activityKey/activityLabel/activityAt,
  // у FrogEscape нет godUnlocked/ritualQueue/ritualTotal/ritualBurned — выбираем
  // только существующие там колонки, остальные останутся с дефолтами.
  const PLAYER_COLS = {
    id: true,
    username: true,
    passwordHash: true,
    passwordSalt: true,
    name: true,
    avatar: true,
    avatarGen: true,
    xp: true,
    totalXp: true,
    rating: true,
    wins: true,
    losses: true,
    ties: true,
    streak: true,
    bestStreak: true,
    bestSpeedrun: true,
    weeklyPoints: true,
    league: true,
    owned: true,
    studyStreak: true,
    bestStudyStreak: true,
    bips: true,
    bunsEarned: true,
    lastStudyDay: true,
    tzOffsetMinutes: true,
    unitsCompleted: true,
    wordsLearned: true,
    unitsDone: true,
    weekStart: true,
    lastSeen: true,
    createdAt: true,
    mmr: true,
    rankLeague: true,
    rankDiv: true,
    lp: true,
    demotionShield: true,
    promoBestOf: true,
    promoWins: true,
    promoLosses: true,
    isTest: true,
  } as const
  const bakLi = new PrismaClient({ datasourceUrl: `file:${SNAPSHOT_LI}` })
  const bakG = new PrismaClient({ datasourceUrl: `file:${SNAPSHOT_GALLINA}` })

  try {
    const liRow = (await bakLi.playerStats.findFirst({ where: { username: 'li' }, select: PLAYER_COLS })) ?? null
    const gRow = await bakG.playerStats.findFirst({ where: { username: { contains: 'бубочки' } }, select: PLAYER_COLS })
    if (!liRow) throw new Error('li не найден в снапшоте 26.11')
    if (!gRow) throw new Error('бубочки галлины не найдена в снапшоте 27.11')
    console.log(`li: id=${liRow.id}, xp=${liRow.xp}, totalXp=${liRow.totalXp}, owned=${(liRow.owned as unknown[] | null)?.length ?? 0}, unitsDone=${(liRow.unitsDone as unknown[] | null)?.length ?? 0}`)
    console.log(`бубочки: id=${gRow.id}, xp=${gRow.xp}, totalXp=${gRow.totalXp}, owned=${(gRow.owned as unknown[] | null)?.length ?? 0}, unitsDone=${(gRow.unitsDone as unknown[] | null)?.length ?? 0}`)

    for (const [player, bak, label] of [
      [liRow, bakLi, 'li'],
      [gRow, bakG, 'бубочки галлины'],
    ] as const) {
      // 6.1. Убираем надгробия аккаунта (если когда-то был «god-удалён»)
      await db.deletedAccount.deleteMany({ where: { id: player.id } })

      // 6.2. Upsert полной строки PlayerStats (Json-поля могут быть null в снапшоте)
      const data = { ...player, owned: player.owned ?? [], unitsDone: player.unitsDone ?? [] }
      await db.playerStats.upsert({
        where: { id: player.id },
        create: data,
        update: data,
      })
      console.log(`${label}: строка PlayerStats восстановлена (xp=${player.xp}, totalXp=${player.totalXp}, streak=${player.studyStreak}, bips=${player.bips})`)

      // 6.3. Булочки Галлины
      const buns = await bak.galinasBun.findMany({ where: { playerId: player.id } })
      await db.galinasBun.deleteMany({ where: { playerId: player.id } })
      if (buns.length > 0) await db.galinasBun.createMany({ data: buns })
      console.log(`${label}: булочек восстановлено ${buns.length}`)

      // 6.4. Лягушка Побега (только колонки снапшота — ритуал/godUnlocked останутся как есть)
      const frog = await bak.frogEscape.findUnique({
        where: { playerId: player.id },
        select: {
          frogName: true,
          alive: true,
          dayNumber: true,
          dailyNorm: true,
          fedToday: true,
          totalWords: true,
          escapes: true,
          deaths: true,
          bestTotalWords: true,
          lastDayKey: true,
          tzOffsetMinutes: true,
          fedWords: true,
        },
      })
      if (frog) {
        await db.frogEscape.upsert({ where: { playerId: player.id }, create: { playerId: player.id, ...frog }, update: frog })
        console.log(`${label}: лягушка восстановлена («${frog.frogName}», alive=${frog.alive}, день ${frog.dayNumber}, слов ${frog.totalWords})`)
      } else {
        await db.frogEscape.deleteMany({ where: { playerId: player.id } })
        console.log(`${label}: лягушки в снапшоте не было — в живой базе тоже удалена (начнёт новый забег)`)
      }

      // 6.5. Соперничество дуэлей пары li ↔ бубочки
      const pairKey = [liRow.id, gRow.id].sort().join('|')
      for (const bak2 of [bakLi, bakG]) {
        const riv = await bak2.duelRivalry.findUnique({ where: { pairKey } })
        if (riv) {
          await db.duelRivalry.upsert({ where: { pairKey }, create: riv, update: riv })
          console.log(`${label}: соперничество пары восстановлено (bunsA=${riv.bunsA}, bunsB=${riv.bunsB})`)
          break
        }
      }
      const rivalDays = await bakG.duelRivalDay.findMany({ where: { pairKey } })
      for (const d of rivalDays) {
        await db.duelRivalDay.upsert({ where: { id: d.id }, create: d, update: d })
      }
      if (rivalDays.length > 0) console.log(`дневных счётов пары восстановлено: ${rivalDays.length}`)
    }

    // 6.6. Пароль li: прошлые сеансы его меняли, владелец не мог войти. Сброс на li2026.
    const { salt, hash } = hashPassword('li2026')
    await db.playerStats.update({ where: { id: liRow.id }, data: { passwordHash: hash, passwordSalt: salt, username: 'li' } })
    console.log('пароль li сброшен на li2026 (владелец сменит в Настройках)')

    // 6.7. Свежий тестовый «тест-деплой» — помечаем isTest (god-панель чистит)
    await db.playerStats.updateMany({ where: { username: 'тест-деплой' }, data: { isTest: true } })

    // 6.8. Дружба li ↔ бубочки: в снапшотах 26-27.11 таблиц FriendLink ещё не было,
    // но пара точно дружила — восстанавливаем линк напрямую
    await db.friendLink.upsert({
      where: { playerId_friendId: { playerId: liRow.id, friendId: gRow.id } },
      create: { playerId: liRow.id, friendId: gRow.id },
      update: {},
    })
    await db.friendLink.upsert({
      where: { playerId_friendId: { playerId: gRow.id, friendId: liRow.id } },
      create: { playerId: gRow.id, friendId: liRow.id },
      update: {},
    })
    console.log('дружба li ↔ бубочки галлины восстановлена')
  } finally {
    await bakLi.$disconnect().catch(() => {})
    await bakG.$disconnect().catch(() => {})
  }

  console.log('=== 7. Итог ===')
  const courses = await db.course.findMany({
    orderBy: { order: 'asc' },
    include: { units: { orderBy: { order: 'asc' }, select: { title: true, order: true, _count: { select: { words: true, questions: true, steps: true } } } } },
  })
  for (const c of courses) {
    console.log(`${c.emoji} ${c.name}: юнитов ${c.units.length}`)
    for (const u of c.units) console.log(`   [${u.order}] ${u.title} — слов ${u._count.words}, вопросов ${u._count.questions}, шагов ${u._count.steps}`)
  }
  const players = await db.playerStats.findMany({ select: { username: true, name: true, xp: true, totalXp: true, isTest: true } })
  console.log('игроки:', players.map((p) => `${p.username ?? p.name} (xp=${p.totalXp}${p.isTest ? ', тест' : ''})`).join(', '))
}

main()
  .then(async () => {
    await db.$disconnect()
    process.exit(0)
  })
  .catch(async (e) => {
    console.error('ОШИБКА ВОССТАНОВЛЕНИЯ:', e)
    await db.$disconnect()
    process.exit(1)
  })
