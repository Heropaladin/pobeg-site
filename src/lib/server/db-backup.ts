import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'fs'
import path from 'path'
import { PrismaClient } from '@prisma/client'
import { db } from '@/lib/db'

// ─── Авто-бэкап базы и восстановление игроков при потере данных ──────────────
// Проблема: при деплое/пересоздании файла базы игроки (аккаунты, XP, бипки,
// ранги) терялись безвозвратно — клиент мог восстановить только свою статистику
// из localStorage-бэкапа. Теперь сервер сам делает снапшоты базы и умеет
// вернуть игроков, если живая база опустела (деплой с перезаливкой, сбой db:push).
//
// Как работает:
// 1. При старте сервера и каждый час — снапшот через `VACUUM INTO` в db/backups/
//    (консистентная копия, безопасна при живых соединениях). Храним 48 последних.
// 2. При старте — если в текущей базе 0 игроков, а в свежем бэкапе игроки есть:
//    возвращаем PlayerStats + булочки + дуэльные записи из самого свежего бэкапа.
//    Контент (курсы/юниты) пересоздаётся обычным образом, DbMeta (маркер эпохи)
//    не трогаем — клиент сам восстановит «Мои списки» из localStorage.

const HOURLY_MS = 60 * 60 * 1000
/* 12 снапшотов (~6 МБ) достаточно: restore использует только 3 свежих.
   Раньше хранили 48 — папка разрасталась до ~24 МБ и утяжеляла workspace,
   который платформа возит с каждым деплоем (одна из причин падения деплоя). */
const MAX_BACKUPS = 12

function dbPath(): string {
  const url = process.env.DATABASE_URL ?? ''
  const raw = url.replace(/^file:/, '').trim()
  if (!raw) return path.join(process.cwd(), 'db', 'custom.db')
  return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw)
}

const DB_FILE = dbPath()
const BACKUP_DIR = path.join(path.dirname(DB_FILE), 'backups')

interface BackupFile {
  name: string
  path: string
  mtime: number
}

function listBackups(): BackupFile[] {
  if (!existsSync(BACKUP_DIR)) return []
  return readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const full = path.join(BACKUP_DIR, f)
      return { name: f, path: full, mtime: statSync(full).mtimeMs }
    })
    .sort((a, b) => b.mtime - a.mtime) // свежие первыми
}

function pruneBackups(): void {
  const files = listBackups()
  for (const old of files.slice(MAX_BACKUPS)) {
    try {
      unlinkSync(old.path)
    } catch {
      // занят другим процессом — уберём в следующий раз
    }
  }
}

/** Консистентный снапшот текущей базы (SQLite VACUUM INTO). */
async function backupOnce(): Promise<string | null> {
  if (!existsSync(DB_FILE)) return null
  mkdirSync(BACKUP_DIR, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 13).replace(/[:T]/g, '-') // YYYY-MM-DD-HH
  const target = path.join(BACKUP_DIR, `custom-${stamp}.db`)
  if (existsSync(target)) return null // за этот час бэкап уже есть
  await db.$queryRawUnsafe(`VACUUM INTO '${target}'`)
  pruneBackups()
  console.log(`[db-backup] снапшот создан: ${path.basename(target)}`)
  return target
}

/** Восстановить игроков из свежего бэкапа, если в живой базе их 0. */
async function restorePlayersIfLost(): Promise<number> {
  const backups = listBackups()
  if (backups.length === 0) return 0

  let liveCount = -1
  try {
    const rows = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) as n FROM PlayerStats`)
    liveCount = Number(rows[0]?.n ?? 0)
  } catch {
    return 0 // таблицы ещё нет (свежая база до db:push) — восстанавливать нечего/рано
  }
  if (liveCount > 0) return 0 // в живой базе есть игроки — ничего не трогаем

  for (const backup of backups.slice(0, 3)) {
    const bak = new PrismaClient({ datasourceUrl: `file:${backup.path}` })
    try {
      // Надгробия удалённых аккаунтов: god-удаление должно оставаться навсегда —
      // восстановление не воскрешает игроков из надгробия.
      let tombstoned = new Set<string>()
      try {
        tombstoned = new Set((await db.deletedAccount.findMany({ select: { id: true } })).map((a) => a.id))
      } catch {
        // таблицы нет (свежая база) — надгробий нет
      }
      const players = (await bak.playerStats.findMany()).filter((p) => !tombstoned.has(p.id))
      if (players.length === 0) continue

      // Json-поля могут прийти как null (JsonValue) — createMany принимает только
      // валидный InputJson; приводим к безопасному виду, иначе сборка падает на TS.
      const safePlayers = players.map((p) => ({
        ...p,
        owned: p.owned ?? [],
        unitsDone: p.unitsDone ?? [],
      }))
      await db.playerStats.createMany({ data: safePlayers })
      try {
        const buns = await bak.galinasBun.findMany()
        if (buns.length > 0) await db.galinasBun.createMany({ data: buns })
      } catch (e) {
        console.error('[db-backup] булочки не восстановлены:', e instanceof Error ? e.message : e)
      }
      try {
        const rivalries = await bak.duelRivalry.findMany()
        if (rivalries.length > 0) await db.duelRivalry.createMany({ data: rivalries })
      } catch (e) {
        console.error('[db-backup] соперничества не восстановлены:', e instanceof Error ? e.message : e)
      }
      try {
        const rivalDays = await bak.duelRivalDay.findMany()
        if (rivalDays.length > 0) await db.duelRivalDay.createMany({ data: rivalDays })
      } catch (e) {
        console.error('[db-backup] дневные счёты дуэлей не восстановлены:', e instanceof Error ? e.message : e)
      }

      console.log(`[db-backup] база была пуста — восстановлено игроков: ${players.length} (из ${backup.name})`)
      return players.length
    } catch (e) {
      console.error(`[db-backup] бэкап ${backup.name} не подошёл:`, e instanceof Error ? e.message : e)
    } finally {
      await bak.$disconnect().catch(() => {})
    }
  }
  return 0
}

const ROUTINE_KEY = '__galinaDbBackupRoutine'

/** Запускается один раз при старте сервера (src/instrumentation.ts). */
export async function runDbBackupRoutine(): Promise<void> {
  const g = globalThis as Record<string, unknown>
  if (g[ROUTINE_KEY]) return // уже запущено (переживает hot-reload)
  g[ROUTINE_KEY] = true

  try {
    await restorePlayersIfLost()
  } catch (e) {
    console.error('[db-backup] восстановление не удалось:', e instanceof Error ? e.message : e)
  }
  try {
    await backupOnce()
  } catch (e) {
    console.error('[db-backup] бэкап не удался:', e instanceof Error ? e.message : e)
  }

  const timer = setInterval(() => {
    backupOnce().catch((e) => console.error('[db-backup] часовой бэкап не удался:', e instanceof Error ? e.message : e))
  }, HOURLY_MS)
  if (typeof timer.unref === 'function') timer.unref()
}
