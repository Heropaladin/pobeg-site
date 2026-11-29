import fs from 'fs'
import path from 'path'
import { PrismaClient } from '@prisma/client'

/**
 * Единая база данных сервера: ОДИН файл SQLite на окружение.
 *
 * Прод (деплой-пакет): база живёт в /app/data/custom.db — каталог данных
 * контейнера, который создаётся один раз и переживает перезапуски. Если файла
 * ещё нет, при старте сервера он целиком восстанавливается из снапшота или из
 * сида, приехавшего в пакете деплоя (db/custom.db внутри .next/standalone),
 * — см. src/lib/server/db-persistence.ts (bootstrapIfLost).
 *
 * Песочница: база живёт в db/custom.db проекта (тот же путь указывает .env).
 *
 * Никаких «зеркал-конкурентов»: остальные копии — только односторонние
 * резервные снапшоты, которые никогда не подливаются в живую базу построчно.
 */
function isWritableDir(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true })
    const probe = path.join(dir, `.write-probe-${process.pid}`)
    fs.writeFileSync(probe, 'ok')
    fs.unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

function resolveDatabaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL
  if (fromEnv) {
    const rawPath = fromEnv.replace(/^file:/, '')
    // Явный .env — главный источник (песочница и прод с настроенным окружением).
    // Файл может отсутствовать (платформа стёрла базу) — путь всё равно берём:
    // рутина старта восстановит базу по нему из снапшота/сида.
    if (fs.existsSync(rawPath) || (path.isAbsolute(rawPath) && isWritableDir(path.dirname(rawPath)))) {
      return fromEnv
    }
  }

  // Прод: постоянный каталог данных контейнера.
  if (isWritableDir('/app/data')) return 'file:/app/data/custom.db'

  // Песочница без .env: база внутри проекта.
  const projectRoot = process.env.NEXT_PROJECT_ROOT || process.cwd()
  const candidates = [
    path.join(projectRoot, 'db', 'custom.db'),
    path.join(process.cwd(), 'db', 'custom.db'),
    path.join(process.cwd(), 'db', 'seed.db'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return `file:${candidate}`
  }
  return `file:${candidates[0]}`
}

// Путь к файлу активной базы (без префикса file:). Нужен серверным утилитам
// (бутстрап, снапшоты), чтобы работать с той же базой, что и клиент.
export function resolvedDatabasePath(): string {
  return resolveDatabaseUrl().replace(/^file:/, '')
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['error'],
    datasourceUrl: resolveDatabaseUrl(),
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
