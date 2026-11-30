// ─── Синхронизация схемы SQLite: пакетная база → постоянная база проде ───────
// Постоянная база (например /app/data/custom.db) создаётся один раз и живёт
// между деплоями. Со временем схема проекта меняется (новые модели Prisma),
// но постоянную базу нельзя пересоздавать — в ней живой прогресс игроков.
//
// Этот скрипт ДОСТРАИВАЕТ схему: новые таблицы, новые колонки, новые индексы.
// Он НИКОГДА не удаляет и не переименовывает — данные не трогаются в принципе.
//
// Использование: bun db-schema-sync.mjs <source.db> <target.db>
//   (или node db-schema-sync.mjs … — рантайм определяется автоматически)
//   source — база из деплой-пакета (схема всегда свежая, prisma db push при сборке)
//   target — постоянная база проде (переживает деплои)
// Скрипт всегда завершается с кодом 0: сбой синка не должен валить старт.

import fs from 'fs'

// ── Два рантайма: bun:sqlite в образе есть всегда, но подстрахуемся node ─────
// API совместимы (prepare/run/get/all/exec/close), отличается только конструктор
// и имя опции read-only (bun: readonly, node: readOnly).
let openDatabase
try {
  const bunSqlite = await import('bun:sqlite')
  // ВАЖНО: bun:sqlite падает («bad parameter») на ПУСТОМ объекте опций —
  // передаём второй аргумент только когда он реально нужен.
  openDatabase = (p, opts = {}) =>
    opts.readonly ? new bunSqlite.Database(p, { readonly: true }) : new bunSqlite.Database(p)
  console.log('[db-schema-sync] рантайм: bun:sqlite')
} catch {
  const { DatabaseSync } = await import('node:sqlite')
  // node:sqlite так же не терпит пустых/undefined опций — передаём только по нужде
  openDatabase = (p, opts = {}) => (opts.readonly ? new DatabaseSync(p, { readOnly: true }) : new DatabaseSync(p))
  console.log('[db-schema-sync] рантайм: node:sqlite')
}

const args = process.argv.slice(2)
const sourcePath = args[0]
const targetPath = args[1]

function finish(msg) {
  console.log(`[db-schema-sync] ${msg}`)
  process.exit(0)
}

if (!sourcePath || !targetPath) finish('использование: db-schema-sync.mjs <source.db> <target.db> — пропускаем')
if (!fs.existsSync(sourcePath)) finish(`source ${sourcePath} не найден — пропускаем`)
if (!fs.existsSync(targetPath)) finish(`target ${targetPath} не найден — пропускаем`)

// Внутренние таблицы SQLite/Prisma схеме проекта не принадлежат
const INTERNAL = new Set(['sqlite_sequence', 'sqlite_stat1', 'sqlite_stat4', '_prisma_migrations'])

let src, dst
try {
  src = openDatabase(sourcePath, { readonly: true })
} catch (e) {
  finish(`source не открылся (${String(e)}) — пропускаем`)
}
try {
  dst = openDatabase(targetPath)
} catch (e) {
  finish(`target не открылся (${String(e)}) — пропускаем`)
}

try {
  // WAL как у prisma sqlite по умолчанию; безопасно звать повторно
  dst.exec('PRAGMA journal_mode=WAL;')
} catch {
  // не критично
}

let createdTables = 0
let addedColumns = 0
let createdIndexes = 0
const problems = []

try {
  const dstTableNames = new Set(
    dst.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
  )

  const tables = src
    .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL")
    .all()
    .filter((t) => !INTERNAL.has(t.name) && !String(t.name).startsWith('sqlite_'))

  for (const t of tables) {
    try {
      if (!dstTableNames.has(t.name)) {
        // Таблица новая — создаём целиком (sql из sqlite_master без IF NOT EXISTS,
        // но мы сюда попадаем только когда таблицы гарантированно нет)
        dst.exec(t.sql)
        createdTables++
        continue
      }

      // Таблица есть — дозачествляем недостающие колонки.
      // PRAGMA table_info не переваривает кавычки в bun:sqlite — используем
      // табличную функцию pragma_table_info(?) с параметром.
      const colsStmt = dst.prepare('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?)')
      const srcCols = src.prepare('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?)').all(t.name)
      const dstCols = colsStmt.all(t.name)
      for (const c of srcCols) {
        if (dstCols.some((d) => d.name === c.name)) continue
        // PRIMARY KEY нельзя добавить через ALTER TABLE — и он не появляется у существующей таблицы
        if (c.pk) continue
        const isJson = String(c.type || '').toUpperCase().includes('JSON')
        // JSON-колонки: дефолт из пакета выглядит как [] — SQLite материализует
        // его ПУСТОЙ СТРОКОЙ, и типизированный Prisma-клиент падает на всех строках
        // («Inconsistent column data») — API отдают 500, health-check деплоя не
        // проходит. Пишем корректный строковый литерал DEFAULT '[]'.
        let def = `"${c.name}" ${c.type || 'TEXT'}`
        if (c.notnull) def += ' NOT NULL'
        if (isJson) def += ` DEFAULT '[]'`
        else if (c.dflt_value !== null && c.dflt_value !== undefined) def += ` DEFAULT ${c.dflt_value}`
        try {
          dst.exec(`ALTER TABLE "${String(t.name).replace(/"/g, '""')}" ADD COLUMN ${def}`)
          addedColumns++
          if (isJson) {
            // Существующие строки могли получить пустую строку — нормализуем сразу
            try {
              dst.exec(
                `UPDATE "${String(t.name).replace(/"/g, '""')}" SET "${c.name}" = '[]' WHERE "${c.name}" = ''`,
              )
            } catch {
              // не критично — живая база самолечится при старте сервера
            }
          }
        } catch (e) {
          // Например, NOT NULL без DEFAULT на непустой таблице — не валим старт
          problems.push(`${t.name}.${c.name}: ${String(e)}`)
        }
      }
    } catch (e) {
      problems.push(`${t.name}: ${String(e)}`)
    }
  }

  // Индексы: дозачествляем все недостающие (в т.ч. уникальные, объявленные в schema.prisma)
  const indexes = src.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all()
  for (const i of indexes) {
    if (!i.sql) continue
    if (INTERNAL.has(i.name)) continue
    // INSERT IF NOT EXISTS в CREATE [UNIQUE] INDEX, чтобы повторный запуск был безопасен
    const sql = String(i.sql).replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+/i, (_m, u) => `CREATE ${u || ''}INDEX IF NOT EXISTS `)
    try {
      dst.exec(sql)
      createdIndexes++
    } catch {
      // индекс с таким именем уже есть — норма
    }
  }
} catch (e) {
  problems.push(`sync: ${String(e)}`)
}

try {
  src.close()
  dst.close()
} catch {
  // ignore
}

if (problems.length > 0) {
  console.log('[db-schema-sync] предупреждения (не критично):')
  for (const p of problems) console.log(`  - ${p}`)
}
finish(
  `готово: таблиц создано ${createdTables}, колонок добавлено ${addedColumns}, индексов ${createdIndexes}` +
    (problems.length > 0 ? `, предупреждений ${problems.length}` : ', без ошибок'),
)
