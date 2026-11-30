import fs from 'fs'
import path from 'path'
import { PrismaClient, Prisma } from '@prisma/client'
import { db, resolvedDatabasePath } from '@/lib/db'
import { isCourseTombstoned, isUnitTombstoned, loadTombstoneIndex, recordUnitTombstone } from '@/lib/server/content-tombstone'

// ─── Единая база данных сервера ───────────────────────────────────────────────
//
// ЕДИНСТВЕННАЯ правда о данных — живая база (SQLite-файл). Никаких «слияний
// копий» и зеркал-конкурентов: раньше при старте сервера в живую базу подливались
// строки из всех найденных копий (зеркала в /tmp, бэкапы, сид из пакета), и
// копии перетирали друг друга — появлялись дубли юнитов, воскресали удалённые
// курсы, а «база на телефоне» отличалась от «базы на ПК».
//
// Теперь рутина при старте сервера делает ровно четыре безопасные вещи:
//  1) САМОЛЕЧЕНИЕ: пустые JSON-колонки → '[]' (иначе типизированный клиент
//     падает с «Conversion failed» и все API отдают 500);
//  2) БУТСТРАП: если файла живой базы НЕТ (платформа затёрла при перезаливке) —
//     он восстанавливается ЦЕЛИКОМ из самого свежего снапшота (db/backups/,
//     зеркала) или из сида, приехавшего в пакете деплоя (db/custom.db). Копия
//     цельная: ни частичных слияний, ни «догоняния» строк из старых копий;
//  3) ДОКАЧКА КОНТЕНТА из сида пакета: юниты/слова/вопросы, которых в живой базе
//     ещё нет, добавляются по постоянным id (обновления юнитов, сделанные в
//     песочнице, приезжают с деплоем). Игроки, булочки, чаты и прочие данные
//     игроков НЕ трогаются никогда; надгробия ContentTombstone запрещают
//     воскресать намеренно удалённым юнитам;
//  4) СНАПШОТЫ: раз в 10 минут база снимается (VACUUM INTO — консистентно,
//     безопасно при открытых соединениях) в несколько независимых мест
//     (db/backups/ и зеркала) — чтобы перезаливка платформы не стёрла данные.

const MIRROR_INTERVAL_MS = 10 * 60 * 1000

const ACTIVE_DB = resolvedDatabasePath()

// Места для снапшотов (зеркал). Активный каталог исключается — туда пишут
// обычные часовые бэкапы (db-backup.ts).
function mirrorDirs(): string[] {
  const dirs = new Set<string>(['/tmp/zruntime', '/tmp/my-project/db', '/home/z/my-project/db', '/app/data'])
  dirs.delete(path.dirname(path.resolve(ACTIVE_DB)))
  return [...dirs]
}

// Путь к сиду, приехавшему в пакете деплоя (или лежащему рядом в песочнице).
// В песочнице сид — та же живая база, докачка в этом случае пропускается.
function seedPath(): string | null {
  const projectRoot = process.env.NEXT_PROJECT_ROOT || process.cwd()
  const candidates = [
    path.join(projectRoot, 'db', 'custom.db'),
    path.join(process.cwd(), 'db', 'custom.db'),
    path.join(process.cwd(), 'db', 'seed.db'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && path.resolve(candidate) !== path.resolve(ACTIVE_DB)) return candidate
  }
  return null
}

// ── Удалённые бэкапы прод-базы (прод → песочница → пакет деплоя) ────────────
// Прод каждые 10 минут отправляет снапшот своей базы в песочницу
// (src/lib/server/remote-backup.ts + src/app/api/system/remote-backup).
// Песочница хранит его в workspace (db/remote-backups/), а workspace платформа
// возит с каждым деплоем — значит свежий прод-бэкап ЕСТЬ В ПАКЕТЕ нового
// контейнера. При потере живой базы прод разворачивает его ПЕРВЫМ, до сида:
// так игроки, аккаунты и пароли прод-эпохи переживают перезаливку.
function remoteBackupDirs(): string[] {
  const projectRoot = process.env.NEXT_PROJECT_ROOT || process.cwd()
  return [
    path.join(process.cwd(), 'db', 'remote-backups'),
    path.join(projectRoot, 'db', 'remote-backups'),
  ]
}

interface RemoteBackupFile {
  path: string
  mtime: number
}

function listRemoteBackups(): RemoteBackupFile[] {
  const files: RemoteBackupFile[] = []
  for (const dir of remoteBackupDirs()) {
    try {
      if (!fs.existsSync(dir)) continue
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.db.gz')) continue
        const full = path.join(dir, f)
        try {
          files.push({ path: full, mtime: fs.statSync(full).mtimeMs })
        } catch {
          // исчез между readdir и stat — не критично
        }
      }
    } catch {
      // каталог не читается — пропускаем
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime)
}

/** Развернуть свежий прод-бэкап (.db.gz) во временный .db и вернуть его путь. */
async function materializeRemoteBackup(): Promise<string | null> {
  const newest = listRemoteBackups()[0]
  if (!newest) return null
  try {
    const { gunzipSync } = await import('zlib')
    const plain = gunzipSync(fs.readFileSync(newest.path))
    const tmp = `${ACTIVE_DB}.remote-restore-${process.pid}.tmp`
    fs.writeFileSync(tmp, plain)
    // Быстрая проверка, что внутри действительно SQLite
    const probe = openClient(tmp)
    try {
      await probe.$queryRawUnsafe(`SELECT COUNT(*) as n FROM PlayerStats`)
    } catch {
      console.error('[db-persistence] прод-бэкап не читается как SQLite:', newest.path)
      await probe.$disconnect().catch(() => {})
      try {
        fs.unlinkSync(tmp)
      } catch {
        // не критично
      }
      return null
    } finally {
      await probe.$disconnect().catch(() => {})
    }
    console.log(`[db-persistence] найден прод-бэкап в пакете: ${path.basename(newest.path)}`)
    return tmp
  } catch (e) {
    console.error('[db-persistence] разворачивание прод-бэкапа не удалось:', e instanceof Error ? e.message : e)
    return null
  }
}

function openClient(file: string): PrismaClient {
  return new PrismaClient({ datasourceUrl: `file:${file}` })
}

async function countPlayers(client: PrismaClient): Promise<number> {
  const rows = (await client.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) as n FROM PlayerStats`)) ?? []
  return Number(rows[0]?.n ?? 0)
}

// ── Самолечение JSON-колонок ──────────────────────────────────────────────────
// SQLite-колонки JSONB добавляются со странным DEFAULT []: SQLite трактует это
// как пустую СТРОКУ — и в существующих строках (ALTER TABLE ADD COLUMN) и в
// новых, если INSERT не задал поле явно. Типизированный Prisma-клиент на такой
// строке падает с «Inconsistent column data: Conversion failed» — все API
// лягушки/профиля отдают 500, health-check деплоя не проходит. Чиним: пустые
// текстовые значения любых JSON-колонок превращаем обратно в '[]' (сам вызов
// дешёвый: по одному UPDATE на JSON-колонку, обычно 0 строк).
async function normalizeJsonColumns(): Promise<void> {
  try {
    const tables = await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations'`,
    )
    for (const t of tables) {
      let cols: { name: string; type: string }[] = []
      try {
        cols = await db.$queryRawUnsafe<{ name: string; type: string }[]>(
          `SELECT name, type FROM pragma_table_info(?)`,
          t.name,
        )
      } catch {
        continue
      }
      for (const c of cols) {
        if (!String(c.type ?? '').toUpperCase().includes('JSON')) continue
        try {
          const res = await db.$executeRawUnsafe(
            `UPDATE "${String(t.name).replace(/"/g, '""')}" SET "${String(c.name).replace(/"/g, '""')}" = '[]' WHERE "${String(c.name).replace(/"/g, '""')}" = ''`,
          )
          if (res > 0) console.warn(`[db-persistence] нормализовано пустых JSON-значений: ${t.name}.${c.name} → '[]' (${res})`)
        } catch {
          // таблица может не существовать в этой базе — не критично
        }
      }
    }
  } catch (e) {
    console.error('[db-persistence] нормализация JSON-колонок не удалась:', e instanceof Error ? e.message : e)
  }
}

// ── Самолечение схемы: колонка courseName у ContentTombstone ─────────────────
// Прод-база могла пережить деплой без prisma db push — типизированный клиент
// падал бы на отсутствующей колонке, и все надгробия «терялись» (воскрешение
// удалённых юнитов). Добавляем колонку сырым ALTER TABLE, если её нет.
async function ensureTombstoneCourseNameColumn(): Promise<void> {
  try {
    const cols = await db.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM pragma_table_info('ContentTombstone')`)
    if (cols.some((c) => c.name === 'courseName')) return
    await db.$executeRawUnsafe(`ALTER TABLE "ContentTombstone" ADD COLUMN "courseName" TEXT NOT NULL DEFAULT ''`)
    console.warn('[db-persistence] ContentTombstone.courseName добавлен сырым ALTER TABLE')
  } catch {
    // таблицы может не быть вовсе (свежая база до db push) — не критично
  }
}

// ── Список снапшотов (зеркала + часовые бэкапы), свежие первыми ───────────────
interface SnapshotFile {
  path: string
  mtime: number
}

function listSnapshots(): SnapshotFile[] {
  const files: SnapshotFile[] = []
  const dirs = [...mirrorDirs()]
  // Каталог часовых бэкапов рядом с живой базой (db/backups/)
  dirs.push(path.join(path.dirname(path.resolve(ACTIVE_DB)), 'backups'))
  // И бэкап-подкаталоги зеркал (зеркало может жить рядом со старой папкой backups)
  dirs.push(...mirrorDirs().map((d) => path.join(d, 'backups')))
  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir)) continue
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.db')) continue
        const full = path.join(dir, f)
        try {
          files.push({ path: full, mtime: fs.statSync(full).mtimeMs })
        } catch {
          // исчез между readdir и stat — не критично
        }
      }
    } catch {
      // каталог не читается — пропускаем
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime)
}

function sidecarWipe(file: string): void {
  for (const suffix of ['-wal', '-shm']) {
    try {
      fs.unlinkSync(file + suffix)
    } catch {
      // не было
    }
  }
}

// Нормализация для матчинга надгробий: регистр и двойные пробелы не важны
function normKey(s: string): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

/** Целостно скопировать файл-снапшот в живой путь (atomically, с очисткой WAL-хвостов). */
async function copySnapshotToLive(snapshot: string): Promise<boolean> {
  try {
    fs.mkdirSync(path.dirname(ACTIVE_DB), { recursive: true })
    const tmp = `${ACTIVE_DB}.restore-${process.pid}.tmp`
    try {
      fs.unlinkSync(tmp)
    } catch {
      // не было
    }
    fs.copyFileSync(snapshot, tmp)
    // Убедимся, что копия читается как SQLite, прежде чем подменять живой файл.
    // Ждём закрытия соединения: иначе проверка могла бы дописать WAL в tmp-путь
    // уже после переименования.
    const probe = openClient(tmp)
    try {
      await probe.$queryRawUnsafe(`SELECT COUNT(*) as n FROM PlayerStats`)
    } catch {
      console.error('[db-persistence] снапшот не читается как SQLite:', snapshot)
      await probe.$disconnect().catch(() => {})
      try {
        fs.unlinkSync(tmp)
      } catch {
        // не критично
      }
      return false
    } finally {
      await probe.$disconnect().catch(() => {})
    }
    sidecarWipe(ACTIVE_DB)
    fs.renameSync(tmp, ACTIVE_DB)
    sidecarWipe(ACTIVE_DB)
    console.log(`[db-persistence] живая база восстановлена целиком из снапшота: ${snapshot}`)
    return true
  } catch (e) {
    console.error('[db-persistence] восстановление из снапшота не удалось:', e instanceof Error ? e.message : e)
    return false
  }
}

// ── Бутстрап: живой файл отсутствует или не читается ───────────────────────────
// Платформа при перезаливке проекта может стереть файл базы. Тогда живая база
// восстанавливается ЦЕЛИКОМ из лучшего доступного источника:
//   НА ПРОДЕ — прод-бэкап из пакета деплоя (db/remote-backups/) ПЕРВЫМ: это
//   состояние прода на момент прошлого деплоя (игроки, аккаунты, пароли).
//   Зеркала и сид — только фолбэки: в /tmp-зеркалах могут лежать копии чужих
//   эпох, а сид — срез песочницы без прогресса прода. Раньше порядок был
//   «зеркала → прод-бэкап → сид», и затирание игроков повторялось каждый деплой.
//   В ПЕСОЧНИЦЕ — наоборот: локальные зеркала роднее (собственные данные),
//   прод-бэкап песочнице чужой.
function isProdRuntime(): boolean {
  return process.env.NODE_ENV === 'production'
}

async function applyRemoteBackup(): Promise<boolean> {
  const remote = await materializeRemoteBackup()
  if (!remote) return false
  const ok = await copySnapshotToLive(remote)
  try {
    fs.unlinkSync(remote)
  } catch {
    // не критично
  }
  return ok
}

async function applyBestSnapshot(): Promise<boolean> {
  const snapshots = listSnapshots().filter((s) => path.resolve(s.path) !== path.resolve(ACTIVE_DB))
  if (snapshots.length === 0) return false
  return copySnapshotToLive(snapshots[0].path)
}

async function bootstrapIfLost(): Promise<boolean> {
  const seed = seedPath()
  const restoreSeed = (): Promise<boolean> => (seed ? copySnapshotToLive(seed) : Promise.resolve(false))
  if (!fs.existsSync(ACTIVE_DB)) {
    console.warn('[db-persistence] файла живой базы нет — восстанавливаю из снапшота/сида')
    if (isProdRuntime()) {
      // Прод: игроки важнее всего — прод-бэкап из пакета первым делом
      if (await applyRemoteBackup()) return true
      if (await applyBestSnapshot()) return true
      return restoreSeed()
    }
    if (await applyBestSnapshot()) return true
    if (await applyRemoteBackup()) return true
    return restoreSeed()
  }
  // Файл есть, но не читается (битый) — карантин + замена снапшотом/сидом
  try {
    await countPlayers(db)
    return false // живая база читается
  } catch {
    console.error('[db-persistence] живая база не читается — пробую заменить копией')
  }
  const stamp = new Date().toISOString().replace(/[:T.]/g, '-')
  try {
    fs.renameSync(ACTIVE_DB, `${ACTIVE_DB}.broken-${stamp}`)
    for (const suffix of ['-wal', '-shm']) {
      const side = ACTIVE_DB + suffix
      if (fs.existsSync(side)) {
        try {
          fs.renameSync(side, side + `.broken-${stamp}`)
        } catch {
          // занят другим процессом — не критично
        }
      }
    }
  } catch (e) {
    console.error('[db-persistence] не удалось убрать битый файл в карантин:', e instanceof Error ? e.message : e)
  }
  if (isProdRuntime()) {
    if (await applyRemoteBackup()) return true
    if (await applyBestSnapshot()) return true
    return restoreSeed()
  }
  if (await applyBestSnapshot()) return true
  if (await applyRemoteBackup()) return true
  return restoreSeed()
}

// ── Докачка контента из сида пакета ───────────────────────────────────────────
// Сид (db/custom.db внутри пакета деплоя) содержит актуальный учебный контент,
// подготовленный в песочнице: юниты 5–8 английского, испанские замены, японский
// курс. В живую базу добавляется ТОЛЬКО недостающее, по постоянным id:
//   - курс отсутствует → курс + все его юниты/слова/грамматика/вопросы/шаги;
//   - курс есть, юнита нет → юнит + все его слова/вопросы/шаги;
//   - юнит есть → ничего (правки юнита, сделанные игроками в проде, главнее);
//   - надгробия ContentTombstone сида добавляются в живую базу: они запрещают
//     жить и контенту сида, и старым копиям (healContent вычищает сразу).
// Данные игроков (PlayerStats, булочки, чаты, лягушки…) не трогаются НИКОГДА.
async function syncContentFromSeed(): Promise<{
  courses: number
  units: number
  tombstones: number
  tombstonesRemoved: number
  stepsHealed: number
  audioHealed: number
}> {
  const res = { courses: 0, units: 0, tombstones: 0, tombstonesRemoved: 0, stepsHealed: 0, audioHealed: 0 }
  const seed = seedPath()
  if (!seed) return res
  const client = openClient(seed)
  try {
    // ── Разрешения на воскрешение: сид ГОСПОДСТВУЕТ над старыми надгробиями ──
    // Если владелец вернул контент (юниты 9-12 и т.п.), в живой базе могли остаться
    // старые надгробия «удалено навсегда» прошлых эпох — они вычистили бы только что
    // привезённые юниты на этапе healContent. Сид — самое свежее решение владельца:
    // всё, что в нём ЕСТЬ, обязано жить, и надгробия на это содержимое снимаются.
    try {
      const seedCourses = await client.course.findMany({ select: { id: true, name: true, units: { select: { title: true } } } })
      const protectedCourseNames = new Set<string>()
      const protectedUnitKeys = new Set<string>()
      for (const c of seedCourses) {
        protectedCourseNames.add(normKey(c.name))
        for (const u of c.units) {
          protectedUnitKeys.add(`${c.id}|${normKey(u.title)}`)
          protectedUnitKeys.add(`${normKey(c.name)}|${normKey(u.title)}`)
        }
      }
      const liveTs = await db.contentTombstone.findMany()
      for (const t of liveTs) {
        const isProtected =
          (t.kind === 'course' && protectedCourseNames.has(normKey(t.title))) ||
          (t.kind === 'unit' &&
            (protectedUnitKeys.has(`${t.courseId}|${normKey(t.title)}`) ||
              (!!t.courseName && protectedUnitKeys.has(`${normKey(t.courseName)}|${normKey(t.title)}`))))
        if (isProtected) {
          await db.contentTombstone.delete({ where: { id: t.id } }).catch(() => {})
          res.tombstonesRemoved++
          console.log(`[db-persistence] снято устаревшее надгробие (контент возвращён владельцем): «${t.title}»`)
        }
      }
    } catch (e) {
      console.error('[db-persistence] сверка надгробий с сидом не удалась:', e instanceof Error ? e.message : e)
    }

    // Надгробия сида → в живую базу (присоединяемый журнал, безопасно)
    try {
      const liveTs = await db.contentTombstone.findMany({ select: { kind: true, courseId: true, courseName: true, unitId: true, title: true } })
      const liveKeys = new Set(liveTs.map((t) => `${t.kind}|${t.courseId}|${t.courseName}|${t.unitId}|${t.title}`))
      const seedTs = await client.contentTombstone.findMany()
      for (const t of seedTs) {
        const key = `${t.kind}|${t.courseId}|${t.courseName}|${t.unitId}|${t.title}`
        if (liveKeys.has(key)) continue
        await db.contentTombstone
          .create({
            data: {
              kind: t.kind,
              courseId: t.courseId,
              courseName: t.courseName,
              unitId: t.unitId,
              title: t.title,
              deletedAt: t.deletedAt,
            },
          })
          .catch(() => {})
        liveKeys.add(key)
        res.tombstones++
      }
    } catch (e) {
      console.error('[db-persistence] перенос надгробий из сида не удался:', e instanceof Error ? e.message : e)
    }

    const liveCourseIds = new Set((await db.course.findMany({ select: { id: true } })).map((c) => c.id))
    const liveUnitIds = new Set((await db.unit.findMany({ select: { id: true } })).map((u) => u.id))

    for (const course of await client.course.findMany({ include: { units: { include: { words: true, grammar: true, questions: true, steps: true } } } })) {
      if (!liveCourseIds.has(course.id)) {
        // Целиком новый курс: курс + все вложенные юниты
        await db.course
          .create({
            data: {
              id: course.id,
              name: course.name,
              emoji: course.emoji,
              speechLang: course.speechLang,
              description: course.description,
              order: course.order,
              createdAt: course.createdAt,
              units: {
                create: course.units.map((u) => ({
                  id: u.id,
                  title: u.title,
                  subtitle: u.subtitle,
                  order: u.order,
                  createdAt: u.createdAt,
                  words: { create: u.words.map((w) => ({ ...w })) },
                  grammar: {
                    create: u.grammar.map((g) => ({
                      id: g.id,
                      title: g.title,
                      explanation: g.explanation,
                      examples: (g.examples ?? []) as Prisma.InputJsonValue,
                      order: g.order,
                    })),
                  },
                  questions: {
                    create: u.questions.map((q) => ({
                      id: q.id,
                      type: q.type,
                      topic: q.topic,
                      prompt: q.prompt,
                      options: (q.options ?? Prisma.JsonNull) as Prisma.InputJsonValue | typeof Prisma.JsonNull,
                      correctAnswer: q.correctAnswer,
                      explanation: q.explanation,
                      audioText: q.audioText,
                      audioUrl: q.audioUrl,
                      imageUrl: q.imageUrl,
                      ruleTag: q.ruleTag,
                      minWords: q.minWords,
                      requiredTokens: q.requiredTokens,
                      createdAt: q.createdAt,
                    })),
                  },
                  steps: {
                    create: u.steps.map((s) => ({
                      id: s.id,
                      order: s.order,
                      kind: s.kind,
                      title: s.title,
                      subtitle: s.subtitle,
                      body: (s.body ?? []) as Prisma.InputJsonValue,
                    })),
                  },
                })),
              },
            },
          })
          .then(() => {
            res.courses++
            res.units += course.units.length
            console.log(`[db-persistence] из сида добавлен курс «${course.name}» (${course.units.length} юнитов)`)
          })
          .catch((e) => console.error(`[db-persistence] курс сида «${course.name}» не добавлен:`, e instanceof Error ? e.message : e))
        continue
      }
      // Курс живёт: докачиваем только недостающие юниты целиком
      for (const u of course.units) {
        // ── Долечивание деградировавших копий существующих юнитов ────────────
        // Юнит есть, но это «тонкая» копия эпохи пересева: без шагов урока и с
        // словами без аудио (деградация при пересоздании базы из старого сида).
        // Сид — эталон: досыпаем ШАГИ, если их ноль, и АУДИО словам, если его нет.
        // Ручные правки (тексты, варианты, порядок) по-прежнему не трогаются.
        if (liveUnitIds.has(u.id) && (u.steps?.length || u.words.some((w) => w.audioUrl))) {
          try {
            const live = await db.unit.findUnique({
              where: { id: u.id },
              select: { id: true, steps: { select: { id: true } }, words: { select: { id: true, term: true, audioUrl: true } } },
            })
            if (live) {
              // Шаги: в живом юните ноль, в сиде есть — восстанавливаем поток урока
              if (live.steps.length === 0 && u.steps?.length) {
                await db.lessonStep
                  .createMany({
                    data: u.steps.map((s) => ({
                      ...(s.id ? { id: s.id } : {}),
                      unitId: u.id,
                      order: s.order ?? 0,
                      kind: s.kind,
                      title: s.title,
                      subtitle: s.subtitle ?? '',
                      body: (s.body ?? {}) as Prisma.InputJsonValue,
                    })),
                  })
                  .catch(() => {})
                const stepsNow = await db.lessonStep.count({ where: { unitId: u.id } })
                if (stepsNow > 0) {
                  res.stepsHealed += stepsNow
                  console.log(`[db-persistence] юнит «${u.title}»: восстановлено шагов урока — ${stepsNow}`)
                }
              }
              // Аудио: слово существует, но без озвучки, а в сиде она есть
              let audioHealed = 0
              for (const w of u.words) {
                if (!w.audioUrl) continue
                const liveWord = live.words.find((lw) => lw.term === w.term)
                if (liveWord && !liveWord.audioUrl) {
                  await db.word.update({ where: { id: liveWord.id }, data: { audioUrl: w.audioUrl } }).catch(() => {})
                  audioHealed++
                }
              }
              if (audioHealed > 0) {
                res.audioHealed += audioHealed
                console.log(`[db-persistence] юнит «${u.title}»: проставлено аудио словам — ${audioHealed}`)
              }
            }
          } catch (e) {
            console.error(`[db-persistence] долечивание юнита «${u.title}» не удалось:`, e instanceof Error ? e.message : e)
          }
        }
        if (liveUnitIds.has(u.id)) continue
        await db.unit
          .create({
            data: {
              id: u.id,
              courseId: course.id,
              title: u.title,
              subtitle: u.subtitle,
              order: u.order,
              createdAt: u.createdAt,
              words: { create: u.words.map((w) => ({ ...w })) },
              grammar: {
                create: u.grammar.map((g) => ({
                  id: g.id,
                  title: g.title,
                  explanation: g.explanation,
                  examples: (g.examples ?? []) as Prisma.InputJsonValue,
                  order: g.order,
                })),
              },
              questions: {
                create: u.questions.map((q) => ({
                  id: q.id,
                  type: q.type,
                  topic: q.topic,
                  prompt: q.prompt,
                  options: (q.options ?? Prisma.JsonNull) as Prisma.InputJsonValue | typeof Prisma.JsonNull,
                  correctAnswer: q.correctAnswer,
                  explanation: q.explanation,
                  audioText: q.audioText,
                  audioUrl: q.audioUrl,
                  imageUrl: q.imageUrl,
                  ruleTag: q.ruleTag,
                  minWords: q.minWords,
                  requiredTokens: q.requiredTokens,
                  createdAt: q.createdAt,
                })),
              },
              steps: {
                create: u.steps.map((s) => ({
                  id: s.id,
                  order: s.order,
                  kind: s.kind,
                  title: s.title,
                  subtitle: s.subtitle,
                  body: (s.body ?? []) as Prisma.InputJsonValue,
                })),
              },
            },
          })
          .then(() => {
            res.units++
            console.log(`[db-persistence] из сида добавлен юнит «${u.title}»`)
          })
          .catch((e) => console.error(`[db-persistence] юнит сида «${u.title}» не добавлен:`, e instanceof Error ? e.message : e))
      }
    }
  } finally {
    await client.$disconnect().catch(() => {})
  }
  return res
}

// ── Снапшоты (зеркала) ────────────────────────────────────────────────────────
// VACUUM INTO — консистентный снапшот, безопасен при открытых соединениях.
// Зеркало — ЧИСТАЯ резервная копия: оно никогда не подливается в живую базу
// построчно (это и было источником дублей), только целиком при бутстрапе.
async function mirrorOnce(): Promise<void> {
  if (!fs.existsSync(ACTIVE_DB)) return
  for (const dir of mirrorDirs()) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      const target = path.join(dir, 'custom.db')
      const tmp = path.join(dir, `.custom-mirror-${process.pid}.tmp`)
      try {
        fs.unlinkSync(tmp)
      } catch {
        // не было
      }
      await db.$queryRawUnsafe(`VACUUM INTO '${tmp}'`)
      fs.renameSync(tmp, target)
      sidecarWipe(target)
    } catch {
      // каталог не записываем (например /app в песочнице) — зеркала в остальных местах хватит
    }
  }
}

// ── Самолечение контента: дубли и легаси-юниты ────────────────────────────────
// Юнит-дубли (один курс содержит два юнита с тем же названием под разными id)
// и курс-дубли по имени — следы старой эпохи слияний. Чиним при каждом старте:
//   1) курс-дубли по нормализованному имени: живёт самый «богатый», остальные
//      удаляются каскадом;
//   2) юнит-дубли по (курс + название): живёт самый «богатый», остальные удаляются;
//   3) контент, совпадающий с надгробиями, вычищается (по id ИЛИ по паре
//      «имя курса + название»);
//   4) легаси-юниты испанского вычищаются навсегда (надгробие + удаление).
const LEGACY_SPANISH_UNIT_TITLES = [
  'Юнит 1. Приветствия и знакомство',
  'Юнит 2. Семья',
  'Юнит 3. Числа и возраст',
]

function unitOrderFromTitle(title: string): number | null {
  const m = /^юнит\s+(\d+)/i.exec(String(title ?? '').trim())
  if (!m) return null
  const num = Number(m[1])
  return Number.isFinite(num) ? num - 1 : null
}

async function healContent(): Promise<{ courseDupes: number; unitDupes: number; legacy: number; orders: number; tombstoned: number }> {
  const res = { courseDupes: 0, unitDupes: 0, legacy: 0, orders: 0, tombstoned: 0 }
  try {
    const courses = await db.course.findMany({
      select: { id: true, name: true, createdAt: true, _count: { select: { units: true } } },
    })

    // 1) Курс-дубли по имени
    const byName = new Map<string, typeof courses>()
    for (const c of courses) {
      const key = String(c.name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
      if (!key) continue
      const arr = byName.get(key) ?? []
      arr.push(c)
      byName.set(key, arr)
    }
    for (const group of byName.values()) {
      if (group.length <= 1) continue
      const sorted = [...group].sort((a, b) => b._count.units - a._count.units || a.createdAt.getTime() - b.createdAt.getTime())
      const keep = sorted[0]
      for (const dup of sorted.slice(1)) {
        await db.course.delete({ where: { id: dup.id } }).catch(() => {})
        res.courseDupes++
        console.warn(`[db-persistence] курс-дубль «${dup.name}» (${dup.id}) удалён — остался «${keep.name}» (${keep.id})`)
      }
    }

    // 2) Юнит-дубли по (курс + нормализованное название)
    const units = await db.unit.findMany({
      select: {
        id: true,
        courseId: true,
        title: true,
        createdAt: true,
        _count: { select: { words: true, grammar: true, questions: true, steps: true } },
      },
    })
    const byCourseTitle = new Map<string, typeof units>()
    for (const u of units) {
      const key = `${u.courseId}|${String(u.title ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`
      const arr = byCourseTitle.get(key) ?? []
      arr.push(u)
      byCourseTitle.set(key, arr)
    }
    for (const group of byCourseTitle.values()) {
      if (group.length <= 1) continue
      const sorted = [...group].sort(
        (a, b) =>
          b._count.words + b._count.grammar + b._count.questions + b._count.steps -
          (a._count.words + a._count.grammar + a._count.questions + a._count.steps) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      )
      const keep = sorted[0]
      for (const dup of sorted.slice(1)) {
        await db.unit.delete({ where: { id: dup.id } }).catch(() => {})
        res.unitDupes++
        console.warn(`[db-persistence] юнит-дубль «${dup.title}» (${dup.id}) удалён — остался ${keep.id}`)
      }
    }

    // 2.5) Контент, совпадающий с надгробиями живой базы, вычищаем
    try {
      const tombIdx = await loadTombstoneIndex()
      const allCourses = await db.course.findMany({ select: { id: true, name: true } })
      for (const c of allCourses) {
        if (isCourseTombstoned(tombIdx, c.id, c.name)) {
          await db.course.delete({ where: { id: c.id } }).catch(() => {})
          res.tombstoned++
          console.warn(`[db-persistence] курс по надгробию вычищен: «${c.name}» (${c.id})`)
        }
      }
      const aliveCourses = await db.course.findMany({ select: { id: true, name: true } })
      const courseNameById = new Map(aliveCourses.map((c) => [c.id, c.name]))
      const aliveCourseIds = new Set(aliveCourses.map((c) => c.id))
      const allUnits = await db.unit.findMany({ select: { id: true, courseId: true, title: true } })
      for (const u of allUnits) {
        if (!aliveCourseIds.has(u.courseId)) continue
        if (isUnitTombstoned(tombIdx, u.courseId, u.id, u.title, courseNameById.get(u.courseId) ?? '')) {
          await db.unit.delete({ where: { id: u.id } }).catch(() => {})
          res.tombstoned++
          console.warn(`[db-persistence] юнит по надгробию вычищен: «${u.title}» (${u.id})`)
        }
      }
    } catch (e) {
      console.error('[db-persistence] вычистка контента по надгробиям не удалась:', e instanceof Error ? e.message : e)
    }

    // 3) Легаси-юниты испанского: надгробие с именем курса + удаление
    const spanish = await db.course.findFirst({ where: { name: 'Испанский' }, select: { id: true, name: true } })
    if (spanish) {
      const spanishUnits = await db.unit.findMany({ where: { courseId: spanish.id }, select: { id: true, title: true, order: true } })
      const legacyKeys = new Set(LEGACY_SPANISH_UNIT_TITLES.map((t) => t.trim().toLowerCase().replace(/\s+/g, ' ')))
      const survivors: { id: string; title: string; order: number }[] = []
      for (const u of spanishUnits) {
        const key = String(u.title ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
        if (legacyKeys.has(key)) {
          await recordUnitTombstone({ id: u.id, courseId: spanish.id, title: u.title }, spanish.name)
          await db.unit.delete({ where: { id: u.id } }).catch(() => {})
          res.legacy++
          console.warn(`[db-persistence] легаси-юнит испанского «${u.title}» вычищен навсегда (надгробие записано)`)
        } else {
          survivors.push(u)
        }
      }
      // 4) Порядок испанских юнитов «Юнит N …» → order N-1 (Юнит 0 первым, order -1)
      for (const u of survivors) {
        const wanted = unitOrderFromTitle(u.title)
        if (wanted !== null && u.order !== wanted) {
          await db.unit.update({ where: { id: u.id }, data: { order: wanted } }).catch(() => {})
          res.orders++
        }
      }
    }
  } catch (e) {
    console.error('[db-persistence] самолечение контента не удалось:', e instanceof Error ? e.message : e)
  }
  return res
}

const ROUTINE_KEY = '__galinaDbPersistenceRoutine'

/** Запускается один раз при старте сервера (src/instrumentation.ts). */
export async function runPersistenceRoutine(): Promise<void> {
  const g = globalThis as Record<string, unknown>
  if (g[ROUTINE_KEY]) return // уже запущено (переживает hot-reload)
  g[ROUTINE_KEY] = true

  console.log(`[db-persistence] активная база: ${ACTIVE_DB}`)

  await normalizeJsonColumns()
  await ensureTombstoneCourseNameColumn()

  const restored = await bootstrapIfLost().catch((e) => {
    console.error('[db-persistence] бутстрап не удался:', e instanceof Error ? e.message : e)
    return false
  })

  // Докачка контента из сида пакета (только недостающее, игроки не трогаются)
  try {
    const synced = await syncContentFromSeed()
    if (synced.courses || synced.units || synced.tombstones || synced.tombstonesRemoved || synced.stepsHealed || synced.audioHealed) {
      console.log(
        `[db-persistence] докачка контента из сида: курсов ${synced.courses}, юнитов ${synced.units}, надгробий +${synced.tombstones}/-${synced.tombstonesRemoved}, шагов долечено ${synced.stepsHealed}, аудио долечено ${synced.audioHealed}`,
      )
    }
  } catch (e) {
    console.error('[db-persistence] докачка контента из сида не удалась:', e instanceof Error ? e.message : e)
  }

  // ── Аварийный пересев: база пережила затирание, а контента в ней НЕТ ────────
  // Случай песочницы: платформа стёрла workspace, база пересоздалась пустой,
  // игроки вернулись из бэкапа, а сида-файла из пакета деплоя рядом нет
  // (в песочнице сид — та же живая база, syncContentFromSeed её пропускает).
  // Раньше курсы оставались пустыми навсегда («ты удалил хорошие юниты»), теперь
  // контент восстанавливается из TS-сида: аддитивно, с уважением надгробий.
  try {
    const courseCount = await db.course.count()
    if (courseCount === 0) {
      const { runContentSeed } = await import('@/lib/server/content-seed')
      const stats = await runContentSeed(db)
      console.log(
        `[db-persistence] база без контента — пересеяно из TS-сида: курсов ${stats.coursesCreated}, юнитов ${stats.unitsCreated}, слов ${stats.wordsCreated}, вопросов ${stats.questionsCreated}, эталонов починено ${stats.answersFixed}`,
      )
    }
  } catch (e) {
    console.error('[db-persistence] аварийный пересев не удался:', e instanceof Error ? e.message : e)
  }

  // Плановая отправка прод-базы в песочницу (no-op вне прода). ВАЖНО: запускаем
  // ДО раннего return после бутстрапа — иначе в восстановленном контейнере прод
  // никогда не начал бы отправлять свои бэкапы.
  try {
    const { startRemoteBackupPush } = await import('@/lib/server/remote-backup')
    startRemoteBackupPush()
  } catch (e) {
    console.error('[db-persistence] пушер прод-бэкапов не запустился:', e instanceof Error ? e.message : e)
  }

  if (restored) return // база заменена файлом — ждём перезапуск сервера

  try {
    const healed = await healContent()
    if (healed.courseDupes || healed.unitDupes || healed.legacy || healed.orders || healed.tombstoned) {
      console.log(`[db-persistence] самолечение контента: дубли курсов ${healed.courseDupes}, дубли юнитов ${healed.unitDupes}, легаси ${healed.legacy}, порядок ${healed.orders}, по надгробиям ${healed.tombstoned}`)
    }
  } catch (e) {
    console.error('[db-persistence] самолечение контента упало:', e instanceof Error ? e.message : e)
  }

  try {
    await mirrorOnce()
  } catch (e) {
    console.error('[db-persistence] зеркала не удались:', e instanceof Error ? e.message : e)
  }

  const timer = setInterval(() => {
    void (async () => {
      try {
        await normalizeJsonColumns()
      } catch {
        // попробуем в следующий раз
      }
      try {
        await mirrorOnce()
      } catch {
        // попробуем в следующий раз
      }
    })()
  }, MIRROR_INTERVAL_MS)
  if (typeof timer.unref === 'function') timer.unref()
}

// ── Диагностика хранилища (god-панель / Настройки) ──────────────────────────
export interface StorageDiagnostics {
  activeDb: string
  dirWritable: boolean
  playerCount: number
  mirrors: { dir: string; exists: boolean; writable: boolean }[]
}

export async function storageDiagnostics(): Promise<StorageDiagnostics> {
  const dir = path.dirname(ACTIVE_DB)
  const probeWrite = (target: string): boolean => {
    try {
      fs.mkdirSync(target, { recursive: true })
      const probe = path.join(target, `.write-probe-${process.pid}`)
      fs.writeFileSync(probe, 'ok')
      fs.unlinkSync(probe)
      return true
    } catch {
      return false // только чтение / нет прав
    }
  }
  const mirrors = mirrorDirs().map((d) => ({ dir: d, exists: fs.existsSync(path.join(d, 'custom.db')), writable: probeWrite(d) }))
  let playerCount = 0
  try {
    playerCount = await countPlayers(db)
  } catch {
    playerCount = -1 // база не читается
  }
  return { activeDb: ACTIVE_DB, dirWritable: probeWrite(dir), playerCount, mirrors }
}
