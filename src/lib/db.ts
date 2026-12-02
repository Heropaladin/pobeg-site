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
export function resolveDatabaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL
  if (!fromEnv) {
    throw new Error(
      '[db] DATABASE_URL не задан. Внешняя база (Supabase PostgreSQL) обязательна: ' +
        'пропиши DATABASE_URL (postgresql://…) в .env или в окружении среды запуска.'
    )
  }
  if (fromEnv.startsWith('file:')) {
    throw new Error(
      '[db] DATABASE_URL указывает на файл (file:), а проект работает только с внешней ' +
        'PostgreSQL-базой. Замени на строку подключения Supabase (postgresql://…).'
    )
  }
  return fromEnv
}

/**
 * Legacy-экспорт для серверных утилит эпохи SQLite. Для внешней БД файла нет —
 * вернётся ''. Все потребители обязаны воспринимать '' как «файловой базы нет»
 * и отключать файловые рутины (так теперь и делают remote-backup / db-backup).
 */
export function resolvedDatabasePath(): string {
  const url = process.env.DATABASE_URL ?? ''
  return url.startsWith('file:') ? url.replace(/^file:/, '') : ''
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
