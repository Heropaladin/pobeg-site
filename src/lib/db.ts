import fs from 'fs'
import path from 'path'
import { PrismaClient } from '@prisma/client'

/**
 * Устойчивый поиск файла базы данных SQLite.
 *
 * Проблема: в деплой-среде переменная DATABASE_URL из .env может указывать
 * на путь, которого не существует (например, абсолютный путь песочницы,
 * где проект собирался). Тогда Prisma падает с "Error code 14: Unable to
 * open the database file", API отдают 500 и деплой не проходит health-check.
 *
 * Решение: если файл по DATABASE_URL не найден — откатываемся к БД,
 * лежащей внутри самого проекта (db/custom.db, коммитится в git).
 */
function resolveDatabaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL
  if (fromEnv) {
    const rawPath = fromEnv.replace(/^file:/, '')
    if (fs.existsSync(rawPath)) return fromEnv
  }

  // Корень проекта, зашитый на этапе сборки (работает при любом cwd),
  // затем обычный cwd (bun run start всегда запускается из корня проекта).
  // Постоянная база прода (/app/data/custom.db) — создаётся start.sh один раз
  // и переживает деплои; seed.db — сид из пакета. Кандидаты проверяются по
  // порядку, используется первый существующий файл.
  const projectRoot = process.env.NEXT_PROJECT_ROOT || process.cwd()
  const candidates = [
    '/app/data/custom.db',
    path.join(projectRoot, 'db', 'custom.db'),
    path.join(process.cwd(), 'db', 'custom.db'),
    path.join(process.cwd(), 'db', 'seed.db'),
    path.join(process.cwd(), '.next', 'standalone', 'db', 'custom.db'),
  ]

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return `file:${candidate}`
  }

  // Ничего не найдено — возвращаем первый кандидат, чтобы ошибка была явной.
  return `file:${candidates[0]}`
}

// Путь к файлу активной базы (без префикса file:). Нужен серверным утилитам
// (бэкапы, зеркала, восстановление), чтобы работать с той же базой, что и клиент.
export function resolvedDatabasePath(): string {
  return resolveDatabaseUrl().replace(/^file:/, '')
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['query'],
    datasourceUrl: resolveDatabaseUrl(),
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
