import { PrismaClient } from '@prisma/client'

/**
 * Единая база данных сервера: внешний PostgreSQL (Supabase).
 *
 * Подключение — ТОЛЬКО по process.env.DATABASE_URL. Никаких файловых фолбэков,
 * проверок диска, зеркал и восстановления из локальных бэкапов: данные живут
 * в Supabase и переживают деплои, пересоздания контейнера и перезапуски.
 * Именно файловые фолбэки («возьми сид», «подними из снапшота») были причиной
 * хронических потерь прогресса — этой логики больше нет нигде.
 *
 * Схема накатывается через `prisma db push` (DIRECT_URL), учебный контент
 * досеивается аддитивно при пустой базе (см. src/lib/server/db-persistence.ts).
 */
// Песочница/дев-стенд: встроенный PostgreSQL (scripts/local-db.mjs, bun run db:up).
// SQLite НЕВОЗМОЖЕН: прод-схема (provider postgresql) генерирует для Json-дефолтов
// DDL «DEFAULT {}», который SQLite не принимает — поэтому дев работает на
// настоящем PostgreSQL из встроенных бинарников (embedded-postgres).
const LOCAL_PG_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/custom'

export function resolveDatabaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL?.trim() || ''
  const isPg = fromEnv.startsWith('postgresql://') || fromEnv.startsWith('postgres://')

  // Прод (Render): DATABASE_URL всегда postgresql://… (Supabase) — как было.
  if (process.env.NODE_ENV === 'production') {
    if (!isPg) {
      throw new Error(
        '[db] В проде DATABASE_URL должен быть postgresql://… (Supabase). ' +
          'Проверь переменные окружения хостинга.'
      )
    }
    return fromEnv
  }

  // Дев/песочница: окружение часто содержит SQLite-заглушку (DATABASE_URL=file:…,
  // экспортируется песочницей ПОВЕРХ .env) — заменяем её встроенным PostgreSQL.
  // Правки в .env не помогут: переменные окружения сильнее файлов .env.
  if (!isPg) {
    return LOCAL_PG_URL
  }
  return fromEnv
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error'],
    datasourceUrl: resolveDatabaseUrl(),
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
