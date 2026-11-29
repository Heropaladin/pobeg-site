import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import { PrismaClient } from '@prisma/client'
import type { Prisma } from '@prisma/client'
import { db, resolvedDatabasePath } from '@/lib/db'
import { isCourseTombstoned, isUnitTombstoned, loadTombstoneIndex, recordUnitTombstone, type TombstoneIndex } from '@/lib/server/content-tombstone'

// ─── Персистентность базы: зеркала + слияние копий при старте ────────────────
//
// Проблема, из-за которой аккаунт «Бубочки Галлины» откатился до нуля без деплоя:
// платформа песочницы при перезагрузке восстанавливает проект из снимка, который
// НЕ включает db/custom.db (файл в .gitignore — это защищает прод от затирания
// дев-копией). Вдобавок дев-сервер в разные сессии запускается из разных копий
// проекта (/home/z/my-project или /tmp/my-project) — база «жила» то в одной, то в
// другой, и после ребута оказывалась в копии, которой больше нет. Выглядело как
// «всё хранилось в кэше и стёрлось при выключении компьютера».
//
// Решение — база больше не привязана к одной копии проекта:
// 1. ЗЕРКАЛА: раз в 10 минут живая база снимается (VACUUM INTO — консистентный
//    снапшот, безопасен при открытых соединениях) и раскладывается по нескольким
//    независимым местам: /home/z/my-project/db, /tmp/my-project/db, /tmp/zruntime,
//    /app/data. Куда бы платформа ни перенесла проект и что бы ни стёрла — хотя бы
//    одно зеркало с последними данными выживает. Зеркало НИКОГДА не затирает копию,
//    в которой есть данные, отсутствующие в живой базе (иначе один неудачный запуск
//    слияния уничтожил бы последний источник).
// 2. СЛИЯНИЕ: при старте сервера (и раз в 10 минут вместе с зеркалами) сканируем
//    все известные места (живая база + зеркала + бэкапы) и добавляем в живую базу
//    то, чего в ней нет: игроков (с их булочками, лягушкой, дуэлями), а если
//    контент (курсы/юниты) пуст — и его. Игрок с бОльшим totalXp и свежим lastSeen
//    «побеждает»: прогресс только растёт, поэтому берём самую свежую версию строки.
//    ВАЖНО: копии читаются «сырыми» SELECT-ами (SELECT * FROM …), а не типизированным
//    клиентом — старые копии базы имеют старую схему (без свежих колонок), и
//    PrismaClient.findMany() на них падает с «column does not exist».
// 3. НАДГРОБИЯ: god-режим при удалении профиля пишет строку в DeletedAccount, и
//    слияние никогда не воскрешает удалённые аккаунты (иначе удалённый игрок
//    возвращался бы при каждом перезапуске).
// 4. ПОРЧА ФАЙЛА: если живая база не читается (сбой диска/обрыв), она убирается в
//    карантин, а на её место копируется самая полная из копий.

const MIRROR_INTERVAL_MS = 10 * 60 * 1000
const MAX_CANDIDATES = 8 // сколько копий максимум берём в слияние (свежие первыми)

// Окно «строка только что создана» (сид после пересоздания базы, ensurePlayer при
// первом входе). Если живая строка моложе окна — играть за это время ещё не успели,
// и прогресс из зеркала ВАЖНЕЕ её «свежести». Без этого сид (xp=0, lastSeen=now)
// навсегда блокировал восстановление: зеркало с вчерашним lastSeen проигрывало
// условию «копия не старее живой строки» — именно так «Бубочки Галлины» откатывались
// до нуля после ребута/пересоздания базы, хотя зеркало с прогрессом лежало рядом.
const BRAND_NEW_WINDOW_MS = 10 * 60_000

// Сводка о живой строке игрока, нужная для решения «кто победил».
interface LiveRowInfo {
  totalXp: number
  lastSeen: Date
  createdAt: Date
  username: string | null
  hasPassword: boolean
}

function liveRowIsBrandNew(live: Pick<LiveRowInfo, 'createdAt' | 'lastSeen'>): boolean {
  return live.lastSeen.getTime() - live.createdAt.getTime() < BRAND_NEW_WINDOW_MS
}

// Копия с бОльшим XP побеждает, если она не старее живой строки (обычная защита
// god-правок, снизивших XP) ИЛИ живая строка только что создана (сид/пересоздание
// базы — восстанавливаем прогресс из зеркала поверх нулевого сида).
function candidateWinsOverLive(candXp: number, candLastSeenMs: number, live: LiveRowInfo): boolean {
  if (candXp <= live.totalXp) return false
  if (liveRowIsBrandNew(live)) return true
  return candLastSeenMs >= live.lastSeen.getTime() - 60_000
}

// Каталоги, в которых может лежать другая копия базы (активная база, зеркала, бэкапы)
function candidateDirs(): string[] {
  const dirs = new Set<string>()
  const add = (p: string | undefined) => {
    if (p) dirs.add(p)
  }
  const active = resolvedDatabasePath()
  add(path.dirname(active))
  add(path.join(process.cwd(), 'db'))
  add('/home/z/my-project/db')
  add('/tmp/my-project/db')
  add('/tmp/zruntime')
  add('/app/data')
  add(path.join(process.cwd(), '.next', 'standalone', 'db'))
  return [...dirs]
}

// СИД из деплой-пакета (db/seed.db, next-service-dist/db/seed.db) никогда не
// участвует в слиянии: это снимок дев-базы сборки, а не продолжение прода.
// Мёртвый путь к сиду в db.ts остаётся только как последний рубеж запуска.
function isSeedFile(p: string): boolean {
  return path.basename(p) === 'seed.db'
}

const ACTIVE_DB = resolvedDatabasePath()

interface DbCandidate {
  path: string
  mtime: number
  source: string // человекочитаемое имя для логов
}

function listCandidates(): DbCandidate[] {
  const out: DbCandidate[] = []
  for (const dir of candidateDirs()) {
    // зеркало/копия: custom.db в каталоге (не сама активная база)
    const main = path.join(dir, 'custom.db')
    try {
      if (path.resolve(main) !== path.resolve(ACTIVE_DB) && fs.existsSync(main)) {
        out.push({ path: main, mtime: fs.statSync(main).mtimeMs, source: main })
      }
    } catch {
      // недоступен — пропускаем
    }
    // почасовые снапшоты рядом с этой копией
    const backupsDir = path.join(dir, 'backups')
    try {
      if (fs.existsSync(backupsDir)) {
        for (const f of fs.readdirSync(backupsDir)) {
          if (!f.endsWith('.db') || isSeedFile(f)) continue
          const full = path.join(backupsDir, f)
          out.push({ path: full, mtime: fs.statSync(full).mtimeMs, source: full })
        }
      }
    } catch {
      // нет каталога бэкапов — ок
    }
  }
  return out.filter((c) => !isSeedFile(c.path)).sort((a, b) => b.mtime - a.mtime).slice(0, MAX_CANDIDATES)
}

function openClient(file: string): PrismaClient {
  return new PrismaClient({ datasourceUrl: `file:${file}`, log: [] })
}

// Эпоха копии базы (DbMeta.id='epoch'). Пустая строка — маркера нет: это СИД
// из деплой-пакета (database-runtime-build.sh стирает его) или очень старая
// копия. Сид — снимок ДРУГОЙ базы (дев-песочницы), его строки игроков —
// чужой прогресс: перетирать ими живую базу прода нельзя (классические
// «xp откатилась», «лягушка умерла после деплоя», «аватар вернулся в магазин»).
// Сиду разрешено только ДОПОЛНЯТЬ отсутствующих игроков и поставлять
// надгробия/контент — перезаписывать существующие строки нельзя.
async function readDbEpoch(file: string): Promise<string> {
  const client = openClient(file)
  try {
    const rows = await client.$queryRawUnsafe<{ value?: unknown }[]>(`SELECT value FROM DbMeta WHERE id = 'epoch'`)
    return String(rows[0]?.value ?? '')
  } catch {
    return '' // таблицы нет — сид/старая копия
  } finally {
    await client.$disconnect().catch(() => {})
  }
}

async function countPlayers(client: PrismaClient): Promise<number> {
  const rows = await client.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) as n FROM PlayerStats`)
  return Number(rows[0]?.n ?? 0)
}

async function sumTotalXp(client: PrismaClient): Promise<number> {
  try {
    const rows = await client.$queryRawUnsafe<{ s: bigint | null }[]>(`SELECT SUM(totalXp) as s FROM PlayerStats`)
    return Number(rows[0]?.s ?? 0)
  } catch {
    return 0
  }
}

// «Сырое» чтение таблицы: SELECT * возвращает ровно те колонки, что есть в копии.
// Старые копии не знают новых колонок (activityKey и т.п.) — типизированный
// findMany() на них падает, поэтому только raw.
async function rawAll(client: PrismaClient, table: string): Promise<Record<string, unknown>[]> {
  try {
    return (await client.$queryRawUnsafe(`SELECT * FROM "${table}"`)) as Record<string, unknown>[]
  } catch {
    return [] // таблицы нет в старой копии — считаем пустой
  }
}

function toDate(v: unknown, fallback = new Date()): Date {
  if (v instanceof Date) return v
  if (typeof v === 'number') return new Date(v)
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) return new Date(n)
    const parsed = new Date(v)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return fallback
}

// Json-колонки: сырой SELECT возвращает строку, типизированный create ждёт объект
function toJson<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined) return fallback
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T
    } catch {
      return fallback
    }
  }
  return v as T
}

// Json-поля для Prisma: строка/объект → допустимый InputJsonValue (null недопустим —
// такие колонки в схеме обязательны, подставляем пустой массив)
function jsonInput(v: unknown): Prisma.InputJsonValue {
  const parsed = toJson<unknown>(v, [])
  return (parsed ?? []) as Prisma.InputJsonValue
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

// ── Перенос надгробий из копий в живую базу ─────────────────────────────────
// Надгробия (ContentTombstone) и удалённые аккаунты (DeletedAccount) —
// присоединяемый журнал: объединение строк из ЛЮБОЙ копии безопасно. Раньше
// копии только читались для фильтрации слияния, но в живую базу не писались —
// после пересоздания базы (wipe /app/data) надгробия прода исчезали, и зеркала
// с сид воскрешали удалённые юниты. Теперь: сид из пакета (в котором есть
// надгробия дев-базы) при первом старте прода переносит их в живую базу — и
// healContent вычищает воскресший контент сразу же, без второго перезапуска.
async function importTombstones(candidates: DbCandidate[]): Promise<{ tombstones: number; accounts: number }> {
  const res = { tombstones: 0, accounts: 0 }
  try {
    const liveTs = await db.contentTombstone.findMany({ select: { kind: true, courseId: true, courseName: true, unitId: true, title: true } })
    const liveKeys = new Set(
      liveTs.map((t) => `${t.kind}|${t.courseId}|${t.courseName}|${t.unitId}|${t.title}`),
    )
    const liveAcc = new Set((await db.deletedAccount.findMany({ select: { id: true } }).catch(() => [])).map((a) => a.id))
    for (const cand of candidates) {
      const client = openClient(cand.path)
      try {
        for (const t of await rawAll(client, 'ContentTombstone')) {
          const kind = String(t.kind ?? '') === 'course' ? 'course' : 'unit'
          const courseId = String(t.courseId ?? '')
          const courseName = String(t.courseName ?? '')
          const unitId = String(t.unitId ?? '')
          const title = String(t.title ?? '')
          const key = `${kind}|${courseId}|${courseName}|${unitId}|${title}`
          if (liveKeys.has(key)) continue
          await db.contentTombstone
            .create({ data: { kind, courseId, courseName, unitId, title, deletedAt: toDate(t.deletedAt) } })
            .catch(() => {})
          liveKeys.add(key)
          res.tombstones++
        }
        for (const a of await rawAll(client, 'DeletedAccount')) {
          const id = typeof a.id === 'string' ? a.id : null
          if (!id || liveAcc.has(id)) continue
          await db.deletedAccount
            .create({
              data: {
                id,
                username: typeof a.username === 'string' ? a.username : '',
                name: typeof a.name === 'string' ? a.name : '',
                deletedAt: toDate(a.deletedAt),
              },
            })
            .catch(() => {})
          liveAcc.add(id)
          res.accounts++
        }
      } catch {
        // таблиц нет в старой копии — пропускаем
      } finally {
        await client.$disconnect().catch(() => {})
      }
    }
  } catch (e) {
    console.error('[db-persistence] перенос надгробий не удался:', e instanceof Error ? e.message : e)
  }
  if (res.tombstones || res.accounts) {
    console.log(`[db-persistence] надгробия перенесены в живую базу: контент ${res.tombstones}, аккаунты ${res.accounts}`)
  }
  return res
}

// ── Защита от испорченного файла базы ─────────────────────────────────────────
async function quarantineIfBroken(): Promise<boolean> {
  try {
    await countPlayers(db)
    return false // живая база читается
  } catch {
    console.error('[db-persistence] живая база не читается — пробую заменить копией')
  }
  const candidates = listCandidates()
  const best = await pickRichest(candidates)
  if (!best) return false
  const stamp = new Date().toISOString().replace(/[:T.]/g, '-')
  try {
    fs.renameSync(ACTIVE_DB, `${ACTIVE_DB}.broken-${stamp}`)
    for (const suffix of ['-wal', '-shm']) {
      const side = ACTIVE_DB + suffix
      if (fs.existsSync(side)) {
        try {
          fs.renameSync(side, side + `.broken-${stamp}`)
        } catch {
          // занят — не критично
        }
      }
    }
    fs.copyFileSync(best.path, ACTIVE_DB)
    console.error(`[db-persistence] база заменена копией ${best.source}; старый файл в карантине (.broken-${stamp}). Требуется перезапуск сервера.`)
    return true
  } catch (e) {
    console.error('[db-persistence] не удалось заменить испорченную базу:', e instanceof Error ? e.message : e)
    return false
  }
}

async function pickRichest(candidates: DbCandidate[]): Promise<DbCandidate | null> {
  let best: { cand: DbCandidate; players: number; xp: number } | null = null
  for (const cand of candidates) {
    const client = openClient(cand.path)
    try {
      const players = await countPlayers(client)
      if (players === 0) continue
      const xp = await sumTotalXp(client)
      if (!best || players > best.players || (players === best.players && xp > best.xp)) {
        best = { cand, players, xp }
      }
    } catch {
      // не читается — пропускаем
    } finally {
      await client.$disconnect().catch(() => {})
    }
  }
  return best?.cand ?? null
}

// ── Слияние копий в живую базу ────────────────────────────────────────────────
// full=true — стартовый прогон (контент + всё остальное); full=false — лёгкий
// периодический прогон (игроки/друзья/переписка/булочки). Контент тяжёлый
// (сотни строк на копию), на живой базе между перезапусками сервера он не
// пересоздаётся — повторять его каждые 10 минут незачем и даже вредно:
// долгая запись держала блокировку SQLite, и API подвисали.
// Возвращает число добавленных/обновлённых игроков (для лога).
async function mergeFromCandidates(full = true): Promise<number> {
  // 1. Надгробия: union из живой базы и всех кандидатов (удаление могло быть
  //    в прошлой сессии, когда активной была другая копия базы).
  const tombstones = new Set<string>()
  for (const row of await rawAll(db, 'DeletedAccount')) {
    if (typeof row.id === 'string') tombstones.add(row.id)
  }

  const livePlayers = await db.playerStats.findMany()
  const liveById = new Map<string, LiveRowInfo>(
    livePlayers.map((p) => [
      p.id,
      { totalXp: p.totalXp, lastSeen: p.lastSeen, createdAt: p.createdAt, username: p.username, hasPassword: Boolean(p.passwordHash) },
    ]),
  )
  const liveUsernames = new Set(livePlayers.map((p) => p.username).filter(Boolean) as string[])
  let touched = 0
  let addedContent = 0

  const candidates = listCandidates()
  // Периодический прогон (full=false): берём только несколько самых свежих
  // копий — полная обкатка всех кандидатов (до 16) со всеми игроками каждые
  // 10 минут излишне тяжела. Стартовый прогон смотрит все копии целиком.
  const scanCandidates = full ? candidates : candidates.slice(0, 4)

  // Эпоха каждой копии: пустая — сид/чужой снимок, ему нельзя перетирать
  // живых игроков (см. readDbEpoch)
  const epochByPath = new Map<string, string>()
  for (const cand of scanCandidates) {
    epochByPath.set(cand.path, await readDbEpoch(cand.path).catch(() => ''))
  }

  // Живой индекс: множества id (сканируем живую базу один раз вместо тысячи
  // findUnique — это и быстрее, и бережёт SQLite-блокировку записи)
  const idx = await loadLiveIndex()

  // 2. Контент: переносим недостающее ИЗ ВСЕХ копий, ТОЛЬКО при старте
  //    сервера. Раньше условие «живых курсов нет» пропускало слияние, когда сид
  //    уже создавал курсы — и юниты, созданные игроками в задеплоенном
  //    приложении, терялись навсегда. Надгробия ContentTombstone не дают
  //    воскресить намеренно удалённое.
  if (full) {
    try {
      addedContent = await mergeContent(candidates, idx)
    } catch (e) {
      console.error('[db-persistence] перенос контента не удался:', e instanceof Error ? e.message : e)
    }
  }

  // 2.5 Кастомные аватарки магазина — переносим ВСЕГДА (добавляем недостающие):
  //    они не «контент курса», и терялись при пересоздании базы, даже когда
  //    курсы уже были в сида — «постоянно скидываются аватарки».
  try {
    await mergeShopAvatars(full ? candidates : scanCandidates, idx)
  } catch (e) {
    console.error('[db-persistence] перенос аватарок не удался:', e instanceof Error ? e.message : e)
  }

  // 3. Игроки и их данные — из каждой копии, свежие первыми.
  for (const cand of scanCandidates) {
    if (path.resolve(cand.path) === path.resolve(ACTIVE_DB)) continue
    const client = openClient(cand.path)
    try {
      for (const row of await rawAll(client, 'DeletedAccount')) {
        if (typeof row.id === 'string') tombstones.add(row.id)
      }
      const players = await rawAll(client, 'PlayerStats')
      if (players.length === 0) continue

      // Имущество игроков (булочки/лягушка) читаем ОДИН раз на копию
      const candBuns = await rawAll(client, 'GalinasBun')
      const candFrogs = await rawAll(client, 'FrogEscape')

      for (const r of players) {
        const id = typeof r.id === 'string' ? r.id : null
        if (!id || tombstones.has(id)) continue
        const candXp = Number(r.totalXp) || 0
        const candLastSeen = toDate(r.lastSeen, new Date(0))
        // Сид/чужой снимок (без эпохи): только дополняем отсутствующих игроков,
        // существующие строки живой базы не трогаем — иначе чужой прогресс
        // перетирает прод («xp откатилась», «лягушка умерла после деплоя»)
        const candIsSeed = !(epochByPath.get(cand.path) ?? '')
        const live = liveById.get(id)
        if (!live) {
          // Копируем username только если он не занят другим живым игроком
          const username = typeof r.username === 'string' && r.username && !liveUsernames.has(r.username) ? r.username : null
          if (username) liveUsernames.add(username)
          await db.playerStats.create({ data: playerCreateData(r, username) as Prisma.PlayerStatsUncheckedCreateInput })
          liveById.set(id, {
            totalXp: candXp,
            lastSeen: candLastSeen,
            createdAt: toDate(r.createdAt),
            username,
            hasPassword: Boolean(r.passwordHash),
          })
          touched++
          await mergePlayerBelongings(candBuns, candFrogs, id, idx)
        } else if (!candIsSeed && candidateWinsOverLive(candXp, candLastSeen.getTime(), live)) {
          // Копия с бОльшим XP и (не старее живой строки ИЛИ живая строка — свежий
          // сид) — берём её версию строки: прогресс и имя/аватар возвращаются на
          // место (god-правки, снизившие XP, по-прежнему защищены проверкой
          // свежести). username не трогаем: логин — идентичность, а не статистика.
          await db.playerStats.update({ where: { id }, data: playerUpdateData(r) as Prisma.PlayerStatsUncheckedUpdateInput })
          liveById.set(id, { ...live, totalXp: candXp, lastSeen: candLastSeen })
          touched++
          await mergePlayerBelongings(candBuns, candFrogs, id, idx)
        } else {
          // Игрок жив в обеих копиях и копия не «победила» — всё равно добавляем
          // недостающее имущество (булочки с желаниями, лягушка): раньше булочки
          // существовали только в копии и терялись («текст в булочках желаний»)
          await mergePlayerBelongings(candBuns, candFrogs, id, idx)
        }
        if (live && !live.hasPassword && !candIsSeed) {
          // Аккаунт существовал только в копии (живая строка — свежий сид без пароля):
          // переносим хеш пароля и логин, иначе вход в аккаунт потерян навсегда.
          const candHash = typeof r.passwordHash === 'string' ? r.passwordHash : ''
          const candSalt = typeof r.passwordSalt === 'string' ? r.passwordSalt : ''
          if (candHash && candSalt) {
            const candUsername = typeof r.username === 'string' && r.username.trim() ? r.username.trim() : null
            const data: Record<string, unknown> = { passwordHash: candHash, passwordSalt: candSalt }
            if (candUsername && !live.username && !liveUsernames.has(candUsername)) {
              data.username = candUsername
              liveUsernames.add(candUsername)
            }
            await db.playerStats
              .update({ where: { id }, data })
              .catch(() => {}) // логин мог быть занят другим профилем — не критично
            live.hasPassword = true
            if (typeof data.username === 'string') live.username = data.username
          }
        }
      }

      // Дуэльные счёты и соперничества: добавляем недостающие строки
      await mergeRivalTables(client, idx)
      // Связки «друзья»: без этого после пересоздания базы список друзей терялся,
      // хотя сами игроки восстанавливались — «не сохраняются друзья»
      await mergeFriendLinks(client, idx)
      // Заявки в друзья: ждущие решения терялись при пересоздании базы
      await mergeFriendRequests(client, idx)
      // Переписка (FriendMessage): раньше не переносилась ВООБЩЕ — чат исчезал
      // при каждом пересоздании базы («переписка не сохраняется»)
      await mergeFriendMessages(client, idx)
    } catch (e) {
      console.error(`[db-persistence] копия ${cand.source} не подошла:`, e instanceof Error ? e.message || JSON.stringify(e) : e)
    } finally {
      await client.$disconnect().catch(() => {})
    }
  }

  if (touched > 0) console.log(`[db-persistence] слияние: перенесено/обновлено игроков: ${touched}`)
  if (addedContent > 0) console.log(`[db-persistence] контент восстановлен из копии: ${addedContent} строк`)
  return touched
}

// Строка PlayerStats из сырой копии → данные для create в живой базе.
// Новые колонки (activityKey и т.п.) в старых копиях отсутствуют — их не задаём,
// Prisma подставит дефолты из схемы.
function playerCreateData(r: Record<string, unknown>, username: string | null) {
  const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)
  return {
    id: String(r.id),
    username,
    passwordHash: typeof r.passwordHash === 'string' ? r.passwordHash : '',
    passwordSalt: typeof r.passwordSalt === 'string' ? r.passwordSalt : '',
    name: typeof r.name === 'string' && r.name ? r.name : 'Игрок',
    avatar: typeof r.avatar === 'string' && r.avatar ? r.avatar : '🦙',
    avatarGen: num(r.avatarGen),
    xp: num(r.xp),
    totalXp: num(r.totalXp),
    rating: num(r.rating),
    wins: num(r.wins),
    losses: num(r.losses),
    ties: num(r.ties),
    streak: num(r.streak),
    bestStreak: num(r.bestStreak),
    bestSpeedrun: num(r.bestSpeedrun),
    weeklyPoints: num(r.weeklyPoints),
    league: num(r.league),
    owned: jsonInput(r.owned ?? []),
    studyStreak: num(r.studyStreak),
    bestStudyStreak: num(r.bestStudyStreak),
    bips: num(r.bips),
    bunsEarned: num(r.bunsEarned),
    lastStudyDay: typeof r.lastStudyDay === 'string' ? r.lastStudyDay : '',
    tzOffsetMinutes: num(r.tzOffsetMinutes),
    unitsCompleted: num(r.unitsCompleted),
    wordsLearned: num(r.wordsLearned),
    unitsDone: jsonInput(r.unitsDone ?? []),
    weekStart: toDate(r.weekStart),
    lastSeen: toDate(r.lastSeen),
    createdAt: toDate(r.createdAt),
    mmr: num(r.mmr),
    rankLeague: num(r.rankLeague),
    rankDiv: num(r.rankDiv),
    lp: num(r.lp),
    demotionShield: num(r.demotionShield),
    promoBestOf: num(r.promoBestOf),
    promoWins: num(r.promoWins),
    promoLosses: num(r.promoLosses),
    isTest: Boolean(r.isTest),
  }
}

// Обновление существующего игрока более свежей версией из копии (без username)
function playerUpdateData(r: Record<string, unknown>) {
  const data = playerCreateData(r, null) as Record<string, unknown>
  delete data.id
  delete data.username
  delete data.createdAt
  return data
}

// ─── Индекс живой базы: множества id для дешёвой проверки «есть ли уже строка» ──
// Раньше каждый переносимый ряд проверялся отдельным findUnique: на десятке
// копий с сотнями строк это десятки тысяч запросов на старте — SQLite надолго
// блокировался записью, API подвисали, а bun падал (invalid opcode под
// нагрузкой). Теперь живая база сканируется ОДИН раз; дальше проверки идут по
// множествам в памяти, а вставленные строки добавляются в те же множества —
// это заодно защищает от дублей между копиями.
interface LiveIndex {
  bunIds: Set<string>
  bunSlots: Set<string> // `${playerId}|${index}` — уникальная пара из схемы
  bunUpdated: Set<string> // слоты, в которые слияние УЖЕ записало желание из копии (новейшая копия первая)
  frogPlayerIds: Set<string>
  frogUpdated: Set<string> // игроки, чья лягушка УЖЕ восстановлена из новейшей копии в этом прогоне
  linkPairs: Set<string> // `${playerId}|${friendId}`
  requestIds: Set<string>
  messageIds: Set<string>
  rivalPairs: Set<string> // pairKey соперничества
  rivalDayIds: Set<string>
  shopAvatarIds: Set<string>
  shopAvatarUrls: Set<string>
  customAvatarUrls: Set<string>
  courseIds: Set<string>
  unitIds: Set<string>
  stepIds: Set<string>
  wordIds: Set<string>
  grammarIds: Set<string>
  questionIds: Set<string>
  broccoliListIds: Set<string>
  broccoliWordIds: Set<string>
}

async function loadLiveIndex(): Promise<LiveIndex> {
  const [buns, frogs, links, requests, messages, rivals, rivalDays, shop, custom, courses, units, steps, words, grammar, questions, broccoliLists, broccoliWords] =
    await Promise.all([
      db.galinasBun.findMany({ select: { id: true, playerId: true, index: true } }),
      db.frogEscape.findMany({ select: { playerId: true } }),
      db.friendLink.findMany({ select: { playerId: true, friendId: true } }),
      db.friendRequest.findMany({ select: { id: true } }),
      db.friendMessage.findMany({ select: { id: true } }),
      db.duelRivalry.findMany({ select: { pairKey: true } }),
      db.duelRivalDay.findMany({ select: { id: true } }),
      db.shopAvatar.findMany({ select: { id: true, url: true } }),
      db.customAvatar.findMany({ select: { url: true } }),
      db.course.findMany({ select: { id: true } }),
      db.unit.findMany({ select: { id: true } }),
      db.lessonStep.findMany({ select: { id: true } }),
      db.word.findMany({ select: { id: true } }),
      db.grammarRule.findMany({ select: { id: true } }),
      db.question.findMany({ select: { id: true } }),
      db.broccoliList.findMany({ select: { id: true } }),
      db.broccoliWord.findMany({ select: { id: true } }),
    ])
  return {
    bunIds: new Set(buns.map((b) => b.id)),
    bunSlots: new Set(buns.map((b) => `${b.playerId}|${b.index}`)),
    bunUpdated: new Set<string>(),
    frogPlayerIds: new Set(frogs.map((f) => f.playerId)),
    frogUpdated: new Set<string>(),
    linkPairs: new Set(links.map((l) => `${l.playerId}|${l.friendId}`)),
    requestIds: new Set(requests.map((r) => r.id)),
    messageIds: new Set(messages.map((m) => m.id)),
    rivalPairs: new Set(rivals.map((r) => r.pairKey)),
    rivalDayIds: new Set(rivalDays.map((d) => d.id)),
    shopAvatarIds: new Set(shop.map((s) => s.id)),
    shopAvatarUrls: new Set(shop.map((s) => s.url)),
    customAvatarUrls: new Set(custom.map((s) => s.url)),
    courseIds: new Set(courses.map((c) => c.id)),
    unitIds: new Set(units.map((u) => u.id)),
    stepIds: new Set(steps.map((s) => s.id)),
    wordIds: new Set(words.map((w) => w.id)),
    grammarIds: new Set(grammar.map((g) => g.id)),
    questionIds: new Set(questions.map((q) => q.id)),
    broccoliListIds: new Set(broccoliLists.map((l) => l.id)),
    broccoliWordIds: new Set(broccoliWords.map((w) => w.id)),
  }
}

// Булочки и лягушка конкретного игрока: добавляем недостающие строки.
// Строки копии передаются готовыми списками (читаются ОДИН раз на копию, а не
// на каждого игрока), проверки существования — по множествам живого индекса.
//
// ВАЖНО (лягушка и желания булочек после деплоя): раньше строки только
// ДОБАВЛЯЛИСЬ — если сервер успел создать пустую строку (новую лягушку при
// первом визите игрока после сброса базы, пустые слоты булочек), копия с
// настоящими данными (21 скормленное слово, живая лягушка, тексты желаний)
// навсегда пропускалась: «лягушка умирает после каждого деплоя и считает,
// что слов было 2, а не 21», «текст в булочках желаний исчез». Теперь:
//   • свежесозданная строка (обновлена-создана < окна новизны) — это пустышка
//     после сброса базы, данные копии её ПЕРЕЗАПИСЫВАЮТ;
//   • копия с более свежим updatedAt тоже побеждает (прогресс-счётчики при
//     этом берутся по максимуму — назад откатываться нельзя).
async function mergePlayerBelongings(
  candBuns: Record<string, unknown>[],
  candFrogs: Record<string, unknown>[],
  playerId: string,
  idx: LiveIndex,
): Promise<void> {
  for (const b of candBuns) {
    if (b.playerId !== playerId) continue
    const id = typeof b.id === 'string' ? b.id : null
    if (!id || idx.bunIds.has(id)) continue
    const index = Number(b.index) || 0
    const slotKey = `${playerId}|${index}`
    const candText = typeof b.giftText === 'string' ? b.giftText : ''
    const candState = typeof b.giftState === 'string' && b.giftState ? b.giftState : 'WISH'
    const candUpdatedAt = b.giftUpdatedAt ? toDate(b.giftUpdatedAt, new Date(0)) : null
    if (idx.bunSlots.has(slotKey)) {
      // Слот занят живой строкой. Если в ней нет желания, а в копии есть —
      // переносим желание в живую строку (после сброса базы сервер создаёт
      // пустые слоты, и копия с настоящими текстами раньше пропускалась).
      if (idx.bunUpdated.has(slotKey)) continue // новейшая копия уже записала своё — более старую не применяем
      const live = await db.galinasBun.findFirst({ where: { playerId, index } })
      if (!live) continue
      const liveNewer = live.giftUpdatedAt && (!candUpdatedAt || live.giftUpdatedAt.getTime() >= candUpdatedAt.getTime())
      if (liveNewer || (live.giftText.trim().length >= candText.trim().length && !live.giftUpdatedAt)) continue
      await db.galinasBun
        .update({
          where: { id: live.id },
          data: {
            giftText: candText,
            giftState: candState,
            giftUpdatedAt: candUpdatedAt,
          },
        })
        .catch(() => {})
      idx.bunUpdated.add(slotKey)
      continue
    }
    await db.galinasBun
      .create({
        data: {
          id,
          playerId,
          index,
          source: typeof b.source === 'string' ? b.source : 'streak',
          giftText: candText,
          giftState: candState,
          giftUpdatedAt: candUpdatedAt,
          createdAt: toDate(b.createdAt),
        },
      })
      .catch(() => {})
    idx.bunIds.add(id)
    idx.bunSlots.add(slotKey)
  }
  for (const f of candFrogs) {
    if (f.playerId !== playerId) continue
    const cand = {
      frogName: typeof f.frogName === 'string' && f.frogName ? f.frogName : 'Лягушка',
      alive: Boolean(f.alive),
      dayNumber: Number(f.dayNumber) || 1,
      dailyNorm: Number(f.dailyNorm) || 10,
      fedToday: Number(f.fedToday) || 0,
      totalWords: Number(f.totalWords) || 0,
      escapes: Number(f.escapes) || 0,
      deaths: Number(f.deaths) || 0,
      bestTotalWords: Number(f.bestTotalWords) || 0,
      lastDayKey: typeof f.lastDayKey === 'string' ? f.lastDayKey : '',
      tzOffsetMinutes: Number(f.tzOffsetMinutes) || 0,
      fedWords: jsonInput(f.fedWords ?? []),
      // JSON-колонку обряда задаём ЯВНО: SQLite-дефолт [] материализуется пустой
      // строкой, на которой типизированные чтения падают (normalizeJsonColumns
      // подстрахует, но дешевле не создавать мусор)
      ritualQueue: jsonInput(f.ritualQueue ?? []),
      ritualTotal: Number(f.ritualTotal) || 0,
      ritualBurned: Number(f.ritualBurned) || 0,
      createdAt: toDate(f.createdAt),
      updatedAt: toDate(f.updatedAt),
    }
    if (idx.frogPlayerIds.has(playerId)) {
      // Живая лягушка уже есть. Если она свежесозданная пустышка (сброс базы,
      // первый визит игрока) — перезаписываем её настоящим состоянием из копии:
      // иначе после каждого деплоя игрок получал новую/мёртвую лягушку с нулём
      // слов вместо своей. Прожитую строку (игрок уже действовал: воскресил,
      // покормил) копия перезаписывает ТОЛЬКО по явной свежести updatedAt —
      // totalWords сбрасывается между забегами, «богатство» тут не критерий:
      // мёртвый старый забег из зеркала не должен убивать новый живой.
      if (idx.frogUpdated.has(playerId)) continue // новейшая копия уже применена
      const live = await db.frogEscape.findUnique({ where: { playerId } })
      if (!live) continue
      const liveIsBrandNew = live.updatedAt.getTime() - live.createdAt.getTime() < BRAND_NEW_WINDOW_MS
      const candWords = Array.isArray(cand.fedWords) ? cand.fedWords.length : 0
      const liveWords = Array.isArray(live.fedWords) ? live.fedWords.length : 0
      let apply: boolean
      if (liveIsBrandNew) {
        // Пустышка после сброса базы: копия побеждает, если несёт больше
        // скормленных слов (историю забега) или живое состояние при мёртвой
        // живой строке. Активную игру (живая строка со словами) не трогаем.
        apply =
          (candWords > liveWords && !(live.alive && !cand.alive && liveWords > 0)) ||
          (cand.alive && !live.alive)
      } else {
        apply = cand.updatedAt.getTime() > live.updatedAt.getTime() + 60_000
      }
      if (!apply) continue
      await db.frogEscape
        .update({
          where: { playerId },
          data: {
            // Прогресс-счётчики — по максимуму (назад откатываться нельзя)
            totalWords: Math.max(cand.totalWords, live.totalWords),
            escapes: Math.max(cand.escapes, live.escapes),
            deaths: Math.max(cand.deaths, live.deaths),
            bestTotalWords: Math.max(cand.bestTotalWords, live.bestTotalWords),
            // Состояние — из победившей копии
            frogName: cand.frogName || live.frogName,
            alive: cand.alive,
            dayNumber: cand.dayNumber,
            dailyNorm: cand.dailyNorm,
            fedToday: cand.fedToday,
            lastDayKey: cand.lastDayKey,
            tzOffsetMinutes: cand.tzOffsetMinutes,
            fedWords: (candWords >= liveWords ? cand.fedWords : (live.fedWords ?? [])) as Prisma.InputJsonValue,
            ritualQueue:
              (cand.ritualTotal >= live.ritualTotal ? cand.ritualQueue : (live.ritualQueue ?? [])) as Prisma.InputJsonValue,
            ritualTotal: Math.max(cand.ritualTotal, live.ritualTotal),
            ritualBurned: cand.ritualTotal >= live.ritualTotal ? cand.ritualBurned : live.ritualBurned,
            updatedAt: new Date(),
          },
        })
        .catch(() => {})
      idx.frogUpdated.add(playerId)
      continue
    }
    await db.frogEscape.create({ data: { playerId, ...cand } }).catch(() => {})
    idx.frogPlayerIds.add(playerId)
  }
}

// Дуэльные таблицы: добавить недостающие строки по ключам
async function mergeRivalTables(from: PrismaClient, idx: LiveIndex): Promise<void> {
  for (const r of await rawAll(from, 'DuelRivalry')) {
    const pairKey = typeof r.pairKey === 'string' ? r.pairKey : null
    if (!pairKey || idx.rivalPairs.has(pairKey)) continue
    await db.duelRivalry
      .create({
        data: {
          pairKey,
          aId: String(r.aId ?? ''),
          bId: String(r.bId ?? ''),
          startedAt: toDate(r.startedAt),
          lastDuelAt: toDate(r.lastDuelAt),
          bunsA: Number(r.bunsA) || 0,
          bunsB: Number(r.bunsB) || 0,
          updatedAt: toDate(r.updatedAt),
        },
      })
      .catch(() => {})
    idx.rivalPairs.add(pairKey)
  }
  for (const d of await rawAll(from, 'DuelRivalDay')) {
    const id = typeof d.id === 'string' ? d.id : null
    if (!id || idx.rivalDayIds.has(id)) continue
    await db.duelRivalDay
      .create({
        data: {
          id,
          pairKey: String(d.pairKey ?? ''),
          day: String(d.day ?? ''),
          aId: String(d.aId ?? ''),
          bId: String(d.bId ?? ''),
          aWins: Number(d.aWins) || 0,
          bWins: Number(d.bWins) || 0,
          beepGiven: typeof d.beepGiven === 'string' ? d.beepGiven : '',
          beepAt: d.beepAt ? toDate(d.beepAt) : null,
          settledAt: d.settledAt ? toDate(d.settledAt) : null,
        },
      })
      .catch(() => {})
    idx.rivalDayIds.add(id)
  }
}

// Связки друзей: добавляем недостающие пары (playerId+friendId уникальны).
// Ссылки на удалённых игроков безвредны — список друзей их молча пропускает.
async function mergeFriendLinks(from: PrismaClient, idx: LiveIndex): Promise<void> {
  for (const l of await rawAll(from, 'FriendLink')) {
    const playerId = typeof l.playerId === 'string' ? l.playerId : null
    const friendId = typeof l.friendId === 'string' ? l.friendId : null
    if (!playerId || !friendId) continue
    const pair = `${playerId}|${friendId}`
    if (idx.linkPairs.has(pair)) continue
    await db.friendLink
      .create({
        data: {
          ...(typeof l.id === 'string' && l.id ? { id: l.id } : {}),
          playerId,
          friendId,
          createdAt: toDate(l.createdAt),
        },
      })
      .catch(() => {}) // гонка с параллельным добавлением — не критично
    idx.linkPairs.add(pair)
  }
}

// Заявки в друзья (PENDING): обе стороны должны существовать в живой базе (FK).
// Решённые заявки удаляются из живой базы намеренно — восстанавливаем только
// строки, которых нет вовсе, и только ждущие решения.
async function mergeFriendRequests(from: PrismaClient, idx: LiveIndex): Promise<void> {
  for (const r of await rawAll(from, 'FriendRequest')) {
    const id = typeof r.id === 'string' ? r.id : null
    const fromId = typeof r.fromId === 'string' ? r.fromId : null
    const toId = typeof r.toId === 'string' ? r.toId : null
    if (!id || !fromId || !toId || idx.requestIds.has(id)) continue
    const status = typeof r.status === 'string' && r.status ? r.status : 'PENDING'
    if (status !== 'PENDING') continue
    await db.friendRequest
      .create({
        data: {
          id,
          fromId,
          toId,
          status,
          message: typeof r.message === 'string' ? r.message : '',
          createdAt: toDate(r.createdAt),
        },
      })
      .catch(() => {}) // FK (игрок ещё не восстановлен) — пропускаем
    idx.requestIds.add(id)
  }
}

// Переписка (FriendMessage): раньше не переносилась вовсе — при пересоздании
// базы чат исчезал целиком. Вставляем только недостающие сообщения; цитаты
// (replyToId) присоединяем вторым проходом — цель должна существовать в базе.
async function mergeFriendMessages(from: PrismaClient, idx: LiveIndex): Promise<void> {
  const rows = await rawAll(from, 'FriendMessage')
  const inserted: { id: string; replyToId: string }[] = []
  for (const m of rows) {
    const id = typeof m.id === 'string' ? m.id : null
    const fromId = typeof m.fromId === 'string' ? m.fromId : null
    const toId = typeof m.toId === 'string' ? m.toId : null
    const text = typeof m.text === 'string' ? m.text : null
    if (!id || !fromId || !toId || !text || idx.messageIds.has(id)) continue
    await db.friendMessage
      .create({
        data: {
          id,
          fromId,
          toId,
          text: text.slice(0, 1000),
          readAt: m.readAt ? toDate(m.readAt) : null,
          editedAt: m.editedAt ? toDate(m.editedAt) : null,
          createdAt: toDate(m.createdAt),
        },
      })
      .catch(() => {}) // FK (игрок ещё не восстановлен) — пропускаем
    idx.messageIds.add(id)
    const replyToId = typeof m.replyToId === 'string' && m.replyToId ? m.replyToId : ''
    if (replyToId && replyToId !== id) inserted.push({ id, replyToId })
  }
  for (const r of inserted) {
    if (!idx.messageIds.has(r.replyToId)) continue
    await db.friendMessage.update({ where: { id: r.id }, data: { replyToId: r.replyToId } }).catch(() => {})
  }
}

// Кастомные аватарки магазина: добавляем недостающие id (imageData лежит в строке —
// файлы на диск не нужны), переносим при каждом слиянии независимо от контента курсов.
async function mergeShopAvatars(candidates: DbCandidate[], idx: LiveIndex): Promise<number> {
  let n = 0
  for (const cand of candidates) {
    const client = openClient(cand.path)
    try {
      for (const s of await rawAll(client, 'ShopAvatar')) {
        const id = String(s.id ?? '')
        const url = String(s.url ?? '')
        if (!id || idx.shopAvatarIds.has(id) || (url && idx.shopAvatarUrls.has(url))) continue
        await db.shopAvatar
          .create({
            data: {
              id,
              url: url || `avatars/custom/merged-${id}.png`,
              name: String(s.name ?? 'Кастомный аватар'),
              price: Number(s.price) || 500,
              imageData: String(s.imageData ?? ''),
              createdAt: toDate(s.createdAt),
            },
          })
          .catch(() => {})
        idx.shopAvatarIds.add(id)
        if (url) idx.shopAvatarUrls.add(url)
        n++
      }
      // «Свои аватарки» (base64-копии файлов): без переноса при пересоздании базы
      // файл и копия пропадали вместе — аватарка игрока «скидывалась» на 404
      for (const s of await rawAll(client, 'CustomAvatar')) {
        const url = String(s.url ?? '')
        if (!url || idx.customAvatarUrls.has(url)) continue
        await db.customAvatar
          .create({
            data: {
              id: String(s.id ?? randomUUID()),
              url,
              imageData: String(s.imageData ?? ''),
              createdAt: toDate(s.createdAt),
            },
          })
          .catch(() => {})
        idx.customAvatarUrls.add(url)
        n++
      }
    } catch {
      // таблицы нет в старой копии — пропускаем
    } finally {
      await client.$disconnect().catch(() => {})
    }
  }
  return n
}

// Контент (курсы, юниты, слова, вопросы, шаги, грамматика, списки брокколи, магазин).
// UNION-слияние со ВСЕХ копий (свежие первыми): каждая копия добавляет то, чего
// нет в живой базе. Раньше контент брали только из одной «самой полной» копии —
// если она была старее другой (например, в ней ещё жили удалённые/заменённые
// юниты, а новые юниты — в другой копии), свежий контент терялся навсегда:
// «пропали новые юниты после обновления».
// Надгробия ContentTombstone фильтруют удалённое владельцем: бэкапы и зеркала
// его не воскрешают.
async function mergeContent(candidates: DbCandidate[], idx: LiveIndex): Promise<number> {
  // Индекс надгробий: живая база + ВСЕ копии (удаление могло быть в прошлой
  // сессии, когда активной была другая копия базы — без union воскрешали бы
  // намеренно удалённые юниты из старых зеркал).
  const tombstones: TombstoneIndex = await loadTombstoneIndex().catch(() => ({
    unitIds: new Set(),
    unitKeys: new Set(),
    courseIds: new Set(),
    courseKeys: new Set(),
  }))
  try {
    const liveTombstones = await rawAll(db, 'ContentTombstone')
    for (const t of liveTombstones) {
      const name = String(t.courseName ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
      if (String(t.kind ?? '') === 'course') {
        tombstones.courseIds.add(String(t.courseId ?? ''))
        tombstones.courseKeys.add(String(t.title ?? '').trim().toLowerCase())
        if (name) tombstones.courseKeys.add(name)
      } else {
        if (t.unitId) tombstones.unitIds.add(String(t.unitId))
        tombstones.unitKeys.add(`${String(t.courseId ?? '')}|${String(t.title ?? '').trim().toLowerCase()}`)
        // Матчинг по ИМЕНИ курса: id курсов меняются между эпохами базы, имя — нет
        if (name) tombstones.unitKeys.add(`${name}|${String(t.title ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`)
      }
    }
  } catch {
    // таблицы нет — пропускаем
  }

  // ── Живые курсы/юниты: карта соответствия id снапшота → живой курс ──────
  // Копии БД и клиентские снапшоты хранят курсы под id ПРОШЛЫХ эпох (база
  // пересоздавалась — seed создал курсы заново под новыми id). Без сверки по
  // ИМЕНИ курса слияние создавало бы второй «Испанский», а юниты — дубли
  // («в испанском дубликаты», «у телефона база отличается от ПК»). Юниты
  // дедуплицируются по нормализованному названию внутри курса.
  function normTitle(s: string): string {
    return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  }
  const liveCourseRows = await db.course.findMany({ select: { id: true, name: true } })
  const liveCourseByName = new Map<string, string>() // нормализованное имя → id живого курса
  const liveCourseNameById = new Map<string, string>()
  for (const c of liveCourseRows) {
    liveCourseByName.set(normTitle(c.name), c.id)
    liveCourseNameById.set(c.id, c.name)
  }
  const liveUnitRows = await db.unit.findMany({ select: { id: true, courseId: true, title: true } })
  const liveUnitTitlesByCourse = new Map<string, Set<string>>()
  for (const u of liveUnitRows) {
    let set = liveUnitTitlesByCourse.get(u.courseId)
    if (!set) {
      set = new Set<string>()
      liveUnitTitlesByCourse.set(u.courseId, set)
    }
    set.add(normTitle(u.title))
  }
  const courseMap = new Map<string, string>() // id курса из копии → id живого курса

  let n = 0
  try {
    for (const cand of candidates) {
      const client = openClient(cand.path)
      try {
        // Надгробия этой копии — тоже в общий запрет воскрешения
        for (const t of await rawAll(client, 'ContentTombstone')) {
          const name = String(t.courseName ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
          if (String(t.kind ?? '') === 'course') {
            tombstones.courseIds.add(String(t.courseId ?? ''))
            tombstones.courseKeys.add(String(t.title ?? '').trim().toLowerCase())
            if (name) tombstones.courseKeys.add(name)
          } else {
            if (t.unitId) tombstones.unitIds.add(String(t.unitId))
            tombstones.unitKeys.add(`${String(t.courseId ?? '')}|${String(t.title ?? '').trim().toLowerCase()}`)
            if (name) tombstones.unitKeys.add(`${name}|${String(t.title ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`)
          }
        }
        // ── Курсы: по id ИЛИ по имени (id меняются между эпохами, имя — нет) ──
        for (const c of await rawAll(client, 'Course')) {
          const id = String(c.id ?? '')
          const name = String(c.name ?? '')
          if (!id) continue
          if (idx.courseIds.has(id)) {
            courseMap.set(id, id)
            continue
          }
          const sameNameId = name ? liveCourseByName.get(normTitle(name)) : undefined
          if (sameNameId) {
            // Живой курс с тем же именем уже есть — юниты копии льём в НЕГО,
            // второй курс не создаём (дедуп по имени)
            courseMap.set(id, sameNameId)
            continue
          }
          if (isCourseTombstoned(tombstones, id, name)) continue
          await db.course.create({ data: { id, name: name || 'Курс', emoji: String(c.emoji ?? '🌍'), speechLang: String(c.speechLang ?? 'en-US'), description: String(c.description ?? ''), order: Number(c.order) || 0, createdAt: toDate(c.createdAt) } }).catch(() => {})
          idx.courseIds.add(id)
          liveCourseByName.set(normTitle(name), id)
          liveCourseNameById.set(id, name || 'Курс')
          courseMap.set(id, id)
          n++
        }
        // ── Юниты: в целевой курс (по карте имён), дедуп по названию ──
        for (const u of await rawAll(client, 'Unit')) {
          const id = String(u.id ?? '')
          const candCourseId = String(u.courseId ?? '')
          const title = String(u.title ?? '')
          if (!id || idx.unitIds.has(id)) continue
          // Целевой курс: родной id, иначе — живой курс с тем же именем
          const targetCourseId = idx.courseIds.has(candCourseId) ? candCourseId : courseMap.get(candCourseId)
          if (!targetCourseId) continue // курс не найден ни в одной копии — юнит без родителя
          const targetCourseName = liveCourseNameById.get(targetCourseId) ?? ''
          if (isUnitTombstoned(tombstones, targetCourseId, id, title, targetCourseName)) continue
          // Дедуп по названию: юнит с тем же именем уже живёт в курсе (создан
          // сидом/другой копией) — копия с прежним id создала бы ДУБЛЬ
          const titles = liveUnitTitlesByCourse.get(targetCourseId)
          if (title && titles?.has(normTitle(title))) continue
          await db.unit.create({ data: { id, courseId: targetCourseId, title: title || 'Юнит', subtitle: String(u.subtitle ?? ''), order: Number(u.order) || 0, createdAt: toDate(u.createdAt) } }).catch(() => {})
          idx.unitIds.add(id)
          if (title) {
            let set = liveUnitTitlesByCourse.get(targetCourseId)
            if (!set) {
              set = new Set<string>()
              liveUnitTitlesByCourse.set(targetCourseId, set)
            }
            set.add(normTitle(title))
          }
          n++
        }
        // ── Шаги/слова/грамматика/вопросы — только для живых юнитов ──
        const unitAlive = (unitId: string) => idx.unitIds.has(unitId)
        for (const s of await rawAll(client, 'LessonStep')) {
          const id = String(s.id ?? '')
          if (!id || idx.stepIds.has(id) || !unitAlive(String(s.unitId ?? ''))) continue
          await db.lessonStep.create({ data: { id, unitId: String(s.unitId ?? ''), order: Number(s.order) || 0, kind: String(s.kind ?? 'THEORY'), title: String(s.title ?? ''), subtitle: String(s.subtitle ?? ''), body: jsonInput(s.body ?? {}) } }).catch(() => {})
          idx.stepIds.add(id)
          n++
        }
        for (const w of await rawAll(client, 'Word')) {
          const id = String(w.id ?? '')
          if (!id || idx.wordIds.has(id) || !unitAlive(String(w.unitId ?? ''))) continue
          await db.word.create({ data: { id, unitId: String(w.unitId ?? ''), term: String(w.term ?? ''), translation: String(w.translation ?? ''), transcription: String(w.transcription ?? ''), example: String(w.example ?? ''), audioUrl: String(w.audioUrl ?? ''), kind: String(w.kind ?? 'WORD'), order: Number(w.order) || 0 } }).catch(() => {})
          idx.wordIds.add(id)
          n++
        }
        for (const g of await rawAll(client, 'GrammarRule')) {
          const id = String(g.id ?? '')
          if (!id || idx.grammarIds.has(id) || !unitAlive(String(g.unitId ?? ''))) continue
          await db.grammarRule.create({ data: { id, unitId: String(g.unitId ?? ''), title: String(g.title ?? ''), explanation: String(g.explanation ?? ''), examples: jsonInput(g.examples ?? []), order: Number(g.order) || 0 } }).catch(() => {})
          idx.grammarIds.add(id)
          n++
        }
        for (const q of await rawAll(client, 'Question')) {
          const id = String(q.id ?? '')
          if (!id || idx.questionIds.has(id) || !unitAlive(String(q.unitId ?? ''))) continue
          await db.question
            .create({
              data: {
                id,
                unitId: String(q.unitId ?? ''),
                type: String(q.type ?? 'TEXT_INPUT'),
                topic: String(q.topic ?? 'VOCABULARY'),
                prompt: String(q.prompt ?? ''),
                options: (toJson<string[] | null>(q.options, null) ?? undefined) as Prisma.InputJsonValue | undefined,
                correctAnswer: String(q.correctAnswer ?? ''),
                explanation: String(q.explanation ?? ''),
                audioText: String(q.audioText ?? ''),
                audioUrl: String(q.audioUrl ?? ''),
                imageUrl: String(q.imageUrl ?? ''),
                ruleTag: String(q.ruleTag ?? ''),
                minWords: Number(q.minWords) || 0,
                requiredTokens: String(q.requiredTokens ?? ''),
                createdAt: toDate(q.createdAt),
              },
            })
            .catch(() => {})
          idx.questionIds.add(id)
          n++
        }
        // ── Списки брокколи и магазин (вне курсов) ──
        for (const l of await rawAll(client, 'BroccoliList')) {
          const id = String(l.id ?? '')
          if (!id || idx.broccoliListIds.has(id)) continue
          await db.broccoliList.create({ data: { id, name: String(l.name ?? ''), emoji: String(l.emoji ?? '🥦'), createdAt: toDate(l.createdAt), updatedAt: toDate(l.updatedAt) } }).catch(() => {})
          idx.broccoliListIds.add(id)
          n++
        }
        for (const w of await rawAll(client, 'BroccoliWord')) {
          const id = String(w.id ?? '')
          if (!id || idx.broccoliWordIds.has(id)) continue
          const listId = String(w.listId ?? '')
          if (!idx.broccoliListIds.has(listId)) continue
          await db.broccoliWord.create({ data: { id, listId, term: String(w.term ?? ''), translation: String(w.translation ?? ''), altTranslations: String(w.altTranslations ?? ''), order: Number(w.order) || 0 } }).catch(() => {})
          idx.broccoliWordIds.add(id)
          n++
        }
        for (const s of await rawAll(client, 'ShopAvatar')) {
          const id = String(s.id ?? '')
          const url = String(s.url ?? '')
          if (!id || idx.shopAvatarIds.has(id) || (url && idx.shopAvatarUrls.has(url))) continue
          await db.shopAvatar.create({ data: { id, url: url || `avatars/custom/merged-${id}.png`, name: String(s.name ?? 'Кастомный аватар'), price: Number(s.price) || 500, imageData: String(s.imageData ?? ''), createdAt: toDate(s.createdAt) } }).catch(() => {})
          idx.shopAvatarIds.add(id)
          if (url) idx.shopAvatarUrls.add(url)
          n++
        }
      } catch {
        // эта копия не читается — остальные продолжат
      } finally {
        await client.$disconnect().catch(() => {})
      }
    }
  } catch (e) {
    console.error('[db-persistence] перенос контента прерван:', e instanceof Error ? e.message : e)
  }
  return n
}

// Есть ли в копии данные, которых нет в живой базе (и которые слияние бы перенесло)?
// Если да — зеркало эту копию НЕ затирает.
async function copyHasUnmergedData(copy: string): Promise<boolean> {
  const client = openClient(copy)
  try {
    const tombstones = new Set<string>()
    for (const row of await rawAll(client, 'DeletedAccount')) {
      if (typeof row.id === 'string') tombstones.add(row.id)
    }
    for (const row of await rawAll(db, 'DeletedAccount')) {
      if (typeof row.id === 'string') tombstones.add(row.id)
    }
    const livePlayers = await db.playerStats.findMany()
    const liveById = new Map<string, LiveRowInfo>(
      livePlayers.map((p) => [
        p.id,
        { totalXp: p.totalXp, lastSeen: p.lastSeen, createdAt: p.createdAt, username: p.username, hasPassword: Boolean(p.passwordHash) },
      ]),
    )
    for (const r of await rawAll(client, 'PlayerStats')) {
      const id = typeof r.id === 'string' ? r.id : null
      if (!id || tombstones.has(id)) continue
      const live = liveById.get(id)
      if (!live) return true
      const candXp = Number(r.totalXp) || 0
      const candLastSeen = toDate(r.lastSeen, new Date(0))
      // Тот же предикат, что в слиянии: иначе зеркало с прогрессом сочтлось бы
      // «переносимым» в живую базу и… было бы затёрто нулевым сидом.
      if (candidateWinsOverLive(candXp, candLastSeen.getTime(), live)) return true
      // Аккаунт есть только в копии (живая строка без пароля) — тоже не затирать
      if (!live.hasPassword && typeof r.passwordHash === 'string' && r.passwordHash) return true
    }
    // Лягушки: копия может знать лягушку, которой нет в живой базе, или иметь
    // больше скормленных слов (после сброса базы живая строка — пустышка).
    // Без проверки зеркало затирало бы копию с настоящей лягушкой нулевым снапшотом.
    const liveFrogs = await db.frogEscape
      .findMany({ select: { playerId: true, totalWords: true } })
      .catch(() => [] as { playerId: string; totalWords: number }[])
    const liveFrogByPlayer = new Map(liveFrogs.map((f) => [f.playerId, f.totalWords]))
    for (const f of await rawAll(client, 'FrogEscape')) {
      const pid = typeof f.playerId === 'string' ? f.playerId : null
      if (!pid || tombstones.has(pid)) continue
      const candTotal = Number(f.totalWords) || 0
      if (!liveFrogByPlayer.has(pid)) return true
      if (candTotal > (liveFrogByPlayer.get(pid) ?? 0)) return true
    }
    // Желания булочек: в копии текст богаче живой строки — зеркало затирать нельзя
    const liveBuns = await db.galinasBun
      .findMany({ select: { playerId: true, index: true, giftText: true } })
      .catch(() => [] as { playerId: string; index: number; giftText: string }[])
    const liveBunSlot = new Map(liveBuns.map((b) => [`${b.playerId}|${b.index}`, String(b.giftText ?? '')]))
    for (const b of await rawAll(client, 'GalinasBun')) {
      const pid = typeof b.playerId === 'string' ? b.playerId : null
      if (!pid || tombstones.has(pid)) continue
      const key = `${pid}|${Number(b.index) || 0}`
      const candText = String(typeof b.giftText === 'string' ? b.giftText : '')
      const liveText = liveBunSlot.get(key)
      if (liveText === undefined) return true // слота нет вовсе — данные есть только в копии
      if (candText.trim().length > liveText.trim().length) return true
    }
    // Переписка и заявки: в копии строк больше, чем в живой базе — там есть
    // неперенесённые сообщения (слияние их добавит, зеркало затирать нельзя)
    const liveMsgCount = await db.friendMessage.count().catch(() => -1)
    if (liveMsgCount >= 0) {
      const candMsgCount = Number(
        (await client.$queryRawUnsafe<{ n: bigint }[]>('SELECT COUNT(*) as n FROM FriendMessage').catch(() => []))[0]?.n ?? 0,
      )
      if (candMsgCount > liveMsgCount) return true
    }
    const liveReqCount = await db.friendRequest.count().catch(() => -1)
    if (liveReqCount >= 0) {
      const candReqCount = Number(
        (await client.$queryRawUnsafe<{ n: bigint }[]>('SELECT COUNT(*) as n FROM FriendRequest').catch(() => []))[0]?.n ?? 0,
      )
      if (candReqCount > liveReqCount) return true
    }
    return false
  } catch {
    return false // нечитаемую копию затирать можно — данных из неё всё равно не достать
  } finally {
    await client.$disconnect().catch(() => {})
  }
}

// ── Зеркала: раскладываем снапшот живой базы по независимым местам ────────────
async function mirrorOnce(): Promise<void> {
  if (!fs.existsSync(ACTIVE_DB)) return
  const targets = candidateDirs().filter((d) => path.resolve(d) !== path.dirname(path.resolve(ACTIVE_DB)))
  for (const dir of targets) {
    try {
      const target = path.join(dir, 'custom.db')
      // Защита: не затираем копию, в которой есть неперенесённые данные
      if (fs.existsSync(target) && (await copyHasUnmergedData(target))) {
        console.warn(`[db-persistence] зеркало пропущено, в копии есть неперенесённые данные: ${target}`)
        continue
      }
      fs.mkdirSync(dir, { recursive: true })
      const tmp = path.join(dir, `.custom-mirror-${process.pid}.tmp`)
      try {
        fs.unlinkSync(tmp)
      } catch {
        // не было
      }
      await db.$queryRawUnsafe(`VACUUM INTO '${tmp}'`)
      fs.renameSync(tmp, target)
      // Старые WAL-файлы чужой версии базы больше неактуальны — убираем, чтобы
      // следующий открывший не применил их к новому файлу.
      for (const suffix of ['-wal', '-shm']) {
        try {
          fs.unlinkSync(target + suffix)
        } catch {
          // не было
        }
      }
    } catch {
      // каталог не записываем (например /app в песочнице) — зеркала в остальных местах хватит
    }
  }
}

const ROUTINE_KEY = '__galinaDbPersistenceRoutine'

// ── Самолечение контента: дубли и легаси-юниты ────────────────────────────────
// Следствия «разных баз» телефона и ПК: юнит-дубли (один курс содержит два юнита
// с тем же названием под разными id — сид создал новый, снапшот/зеркало вернули
// старый) и курс-дубли по имени. Чиним при каждом старте сервера:
//   1) курс-дубли по нормализованному имени: живёт самый «богатый» (больше юнитов),
//      остальные удаляются каскадом;
//   2) юнит-дубли по (курс + название): живёт самый «богатый» (больше слов/вопросов/
//      правил/шагов), остальные удаляются — «в испанском дубликаты юнитов»;
//   3) легаси-юниты испанского, заменённые по учебнику, вычищаются НАВСЕГДА:
//      надгробие (с именем курса) + удаление — зеркала, бэкапы и клиентские
//      снапшоты больше не смогут их воскресить.
const LEGACY_SPANISH_UNIT_TITLES = [
  'Юнит 1. Приветствия и знакомство',
  'Юнит 2. Семья',
  'Юнит 3. Числа и возраст',
]

// Порядок юнитов «Юнит N …» в испанском: Юнит 0 → order -1 (перед всеми),
// Юнит 1/2/3 → 0/1/2. Чинит разъехавшийся порядок после слияний копий.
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
      // Живёт самый «богатый» юнитами; ничья — самый старый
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

    // 2.5) Контент, совпадающий с надгробиями живой базы, вычищаем. Слияние
    //    приносит юниты из копий/сида под новыми id; надгробие (по id ИЛИ по
    //    паре «имя курса + название») запрещает им жить в живой базе. Без
    //    этого шага воскресший из копии юнит оставался бы в базе до ручного
    //    удаления («ты подгрузил удаленные юниты», «добавил лишние в английский»).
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
        if (!aliveCourseIds.has(u.courseId)) continue // курс удалили выше — юнит ушёл каскадом
        if (
          isUnitTombstoned(tombIdx, u.courseId, u.id, u.title, courseNameById.get(u.courseId) ?? '')
        ) {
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

/** Запускается один раз при старте сервера (src/instrumentation.ts). */
export async function runPersistenceRoutine(): Promise<void> {
  const g = globalThis as Record<string, unknown>
  if (g[ROUTINE_KEY]) return // уже запущено (переживает hot-reload)
  g[ROUTINE_KEY] = true

  console.log(`[db-persistence] активная база: ${ACTIVE_DB}`)

  // Сначала самолечение пустых JSON-значений: typed-клиент на них падает раньше,
  // чем мы успеем что-то слить (см. normalizeJsonColumns)
  await normalizeJsonColumns()
  // Колонка надгробий courseName: прод-база могла не пройти prisma db push
  await ensureTombstoneCourseNameColumn()

  const quarantined = await quarantineIfBroken().catch(() => false)
  if (quarantined) return // база заменена — ждём перезапуск сервера

  // Надгробия из копий/сида — в живую базу ДО healContent и слияния: тогда
  // вычистка по надгробиям удаляет воскресший контент уже при этом запуске,
  // а слияние не приносит его обратно
  try {
    await importTombstones(listCandidates())
  } catch (e) {
    console.error('[db-persistence] перенос надгробий упал:', e instanceof Error ? e.message : e)
  }

  // Дедуп/чистка контента ДО слияния: надгробия легаси-юнитов должны попасть в
  // живую базу раньше, чем слияние принесёт старое из зеркал и снапшотов
  try {
    const healed = await healContent()
    if (healed.courseDupes || healed.unitDupes || healed.legacy || healed.orders || healed.tombstoned) {
      console.log(`[db-persistence] самолечение контента: дубли курсов ${healed.courseDupes}, дубли юнитов ${healed.unitDupes}, легаси ${healed.legacy}, порядок ${healed.orders}, по надгробиям ${healed.tombstoned}`)
    }
  } catch (e) {
    console.error('[db-persistence] самолечение контента упало:', e instanceof Error ? e.message : e)
  }

  try {
    await mergeFromCandidates(true)
  } catch (e) {
    console.error('[db-persistence] слияние не удалось:', e instanceof Error ? e.message : e)
  }
  try {
    await mirrorOnce()
  } catch (e) {
    console.error('[db-persistence] зеркала не удались:', e instanceof Error ? e.message : e)
  }

  const timer = setInterval(() => {
    void (async () => {
      try {
        // Периодический прогон — лёгкий (без контента, 4 свежие копии): тяжёлое
        // слияние держало блокировку записи SQLite, и API подвисали
        await normalizeJsonColumns()
        await mergeFromCandidates(false)
      } catch {
        // слияние не удалось — зеркала всё равно обновим (защита копий включена)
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
  const mirrors = candidateDirs()
    .filter((d) => path.resolve(d) !== path.dirname(path.resolve(ACTIVE_DB)))
    .map((d) => ({ dir: d, exists: fs.existsSync(path.join(d, 'custom.db')), writable: probeWrite(d) }))
  let playerCount = 0
  try {
    playerCount = await countPlayers(db)
  } catch {
    playerCount = -1 // база не читается
  }
  return { activeDb: ACTIVE_DB, dirWritable: probeWrite(dir), playerCount, mirrors }
}
