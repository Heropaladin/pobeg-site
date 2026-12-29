#!/usr/bin/env node
// ─── Песочница/дев-стенд: встроенный PostgreSQL (bun run db:up) ───────────────
// Поднимает настоящий PostgreSQL из встроенных бинарников (embedded-postgres)
// на 127.0.0.1:5432, пользователь postgres/postgres, база custom — ровно тот
// адрес, который ждёт src/lib/db.ts (LOCAL_PG_URL). Данные живут в db/pgdata
// (в .gitignore — бинарные файлы БД не коммитятся).
//
// Использование: `bun run db:up` — инициализирует кластер (если ещё нет),
// стартует сервер и создаёт базу custom; скрипт завершается, PostgreSQL
// остаётся работать в фоне (отсоединяемый child).

import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = path.join(ROOT, 'db', 'pgdata')

const PORT = Number(process.env.LOCAL_PG_PORT || 5432)

async function main() {
  // embedded-postgres — ESM-only: импортируем динамически, чтобы top-level
  // сообщения об ошибках печатались понятно
  const { default: EmbeddedPostgres } = await import('embedded-postgres')

  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: 'postgres',
    password: 'postgres',
    port: PORT,
    persistent: true,
  })

  if (!existsSync(path.join(DATA_DIR, 'PG_VERSION'))) {
    console.log(`[local-db] initdb в ${DATA_DIR}…`)
    await pg.initialise()
  }

  console.log(`[local-db] стартую PostgreSQL на 127.0.0.1:${PORT}…`)
  await pg.start()

  // База custom: создаём, если сервер поднялся с пустым кластером
  try {
    await pg.createDatabase('custom')
    console.log('[local-db] база «custom» создана')
  } catch {
    // уже существует — норма при повторном запуске
  }

  console.log('[local-db] PostgreSQL работает в фоне. Остановить: kill (pid в db/pgdata/postmaster.pid)')
  // Отпускаем процесс: postgres-сервер остаётся жить (persistent-режим)
  process.exit(0)
}

main().catch((err) => {
  // «порт занят» — значит сервер уже запущен: это не ошибка
  const msg = String(err?.message ?? err)
  if (/EADDRINUSE|already/i.test(msg)) {
    console.log('[local-db] PostgreSQL уже запущен — ок')
    process.exit(0)
  }
  console.error('[local-db] не удалось поднять базу:', msg)
  process.exit(1)
})
