import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { contentTotals, runContentSeed, seedExamPools } from '@/lib/server/content-seed'

// ─── Стартовая рутина хранилища (внешняя база Supabase PostgreSQL) ───────────
//
// ИСТОРИЯ: раньше это была 900-строчная машина выживания файловой SQLite-базы
// (bootstrapIfLost: восстановление файла из снапшотов/зеркал/сида, VACUUM INTO,
// слияние копий, докачка строк). Именно эта логика и порядок приоритетов копий
// хронически затирали прогресс игроков при деплоях и перезапусках.
//
// ВНЕШНЯЯ БАЗА ДЕЛАЕТ ЕЁ НЕНУЖНОЙ: данные живут в Supabase, деплой обновляет
// только код и физически не может затереть базу. Файловых восстановлений больше
// НЕТ НИКАКИХ. Модуль оставлен в урезанном виде ради двух безопасных вещей:
//
//  1) ПИНГ: проверка связи с базой при старте — честная диагностика в лог;
//  2) ДОСЕВ КОНТЕНТА: если в базе нет ни одного курса, наполняем учебный
//     контент аддитивным TS-сидом (content-seed). Сид только ДОБАВЛЯЕТ
//     курсы/юниты/слова/вопросы и никогда не трогает игроков.
//
// Схема при старте НЕ синхронизируется: DDL делает `prisma db push` на этапе
// сборки/обновления (DIRECT_URL), не в рантайме. ЕДИНСТВЕННОЕ исключение ниже —
// аддитивный страховочный DDL для НОВЫХ таблиц (CREATE TABLE IF NOT EXISTS):
// если деплой уехал раньше db push, приложение само создаст недостающую таблицу
// и не будет сыпать 500-ми. Прочие расхождения схемы рантаймом не трогаются.

let seedChecked = false // досев проверяем один раз за жизнь процесса
let schemaEnsured = false // страховочный DDL выполняем один раз за жизнь процесса

/** Новые таблицы, которых может не быть в базе, пока `prisma db push` не добрался до Supabase */
async function ensureNewTables(): Promise<void> {
  // Детальный прогресс урока по шагам (model LessonProgress) — фича
  // «перезагрузка не сбрасывает задания + серверная валидация завершения урока»
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "LessonProgress" (
      "id" TEXT NOT NULL,
      "playerId" TEXT NOT NULL,
      "unitId" TEXT NOT NULL,
      "stepId" TEXT NOT NULL,
      "data" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "LessonProgress_pkey" PRIMARY KEY ("id")
    )
  `)
  await db.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "LessonProgress_playerId_unitId_stepId_key" ON "LessonProgress"("playerId", "unitId", "stepId")`,
  )
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "LessonProgress_playerId_unitId_idx" ON "LessonProgress"("playerId", "unitId")`,
  )

  // Баг-репорты (model BugReport) — быстрая кнопка «🐞» в игре. Без этой
  // страховки репорты игроков на проде падали с 500 («table does not exist»),
  // и обратная связь от учеников не доходила до преподавателя вообще.
  // Скриншот репорта — data-URL в самой строке (удаление репорта удаляет и его);
  // колонка добивается аддитивно для баз, созданных до появления скриншотов.
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "BugReport" (
      "id"          TEXT NOT NULL,
      "playerId"    TEXT NOT NULL DEFAULT '',
      "playerName"  TEXT NOT NULL DEFAULT '',
      "message"     TEXT NOT NULL,
      "contextView" TEXT NOT NULL DEFAULT '',
      "contextUnit" TEXT NOT NULL DEFAULT '',
      "contextTask" TEXT NOT NULL DEFAULT '',
      "contextText" TEXT NOT NULL DEFAULT '',
      "screenshot"  TEXT NOT NULL DEFAULT '',
      "status"      TEXT NOT NULL DEFAULT 'new',
      "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "fixedAt"     TIMESTAMP(3),
      CONSTRAINT "BugReport_pkey" PRIMARY KEY ("id")
    )
  `)
  await db.$executeRawUnsafe(
    `ALTER TABLE "BugReport" ADD COLUMN IF NOT EXISTS "screenshot" TEXT NOT NULL DEFAULT ''`,
  )
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BugReport_status_idx" ON "BugReport"("status")`)
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BugReport_createdAt_idx" ON "BugReport"("createdAt")`)

  // Домашние задания (model HomeworkSubmission) — сдача работ и ревью учителя
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "HomeworkSubmission" (
      "id"               TEXT NOT NULL,
      "blockId"          TEXT NOT NULL,
      "unitId"           TEXT NOT NULL,
      "unitTitle"        TEXT NOT NULL DEFAULT '',
      "taskTitle"        TEXT NOT NULL DEFAULT '',
      "taskInstructions" TEXT NOT NULL DEFAULT '',
      "kind"             TEXT NOT NULL DEFAULT 'translation',
      "studentId"        TEXT NOT NULL,
      "studentName"      TEXT NOT NULL DEFAULT '',
      "studentAvatar"    TEXT NOT NULL DEFAULT '',
      "studentText"      TEXT NOT NULL DEFAULT '',
      "reviewHtml"       TEXT NOT NULL DEFAULT '',
      "reviewComment"    TEXT NOT NULL DEFAULT '',
      "grade"            TEXT NOT NULL DEFAULT '',
      "status"           TEXT NOT NULL DEFAULT 'submitted',
      "teacherDeletedAt" TIMESTAMP(3),
      "studentDeletedAt" TIMESTAMP(3),
      "submittedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "reviewedAt"       TIMESTAMP(3),
      "studentReadAt"    TIMESTAMP(3),
      "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt"        TIMESTAMP(3) NOT NULL,
      CONSTRAINT "HomeworkSubmission_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "HomeworkSubmission_blockId_studentId_key" UNIQUE ("blockId", "studentId")
    )
  `)
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "HomeworkSubmission_status_idx" ON "HomeworkSubmission"("status")`,
  )
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "HomeworkSubmission_studentId_idx" ON "HomeworkSubmission"("studentId")`,
  )
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "HomeworkSubmission_unitId_idx" ON "HomeworkSubmission"("unitId")`,
  )

  // Попытки юнитов + экзамены на языковой уровень (prisma/sql/0003 — то же самое
  // для ручного применения на проде). Названия таблиц — @@map из schema.prisma.
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "unit_attempts" (
      "id"         TEXT NOT NULL,
      "player_id"  TEXT NOT NULL,
      "unit_id"    TEXT NOT NULL,
      "correct"    INTEGER NOT NULL DEFAULT 0,
      "wrong"      INTEGER NOT NULL DEFAULT 0,
      "percent"    INTEGER NOT NULL DEFAULT 0,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "unit_attempts_pkey" PRIMARY KEY ("id")
    )
  `)
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "unit_attempts_player_id_unit_id_idx" ON "unit_attempts"("player_id", "unit_id")`,
  )
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "exams" (
      "id"             TEXT NOT NULL,
      "language"       TEXT NOT NULL DEFAULT '',
      "code"           TEXT NOT NULL DEFAULT '',
      "title"          TEXT NOT NULL DEFAULT '',
      "description"    TEXT NOT NULL DEFAULT '',
      "unit_ids"       JSONB NOT NULL DEFAULT '[]',
      "min_words"      INTEGER NOT NULL DEFAULT 80,
      "min_word_level" INTEGER NOT NULL DEFAULT 2,
      "question_ids"   JSONB NOT NULL DEFAULT '[]',
      "pass_percent"   INTEGER NOT NULL DEFAULT 80,
      "order"          INTEGER NOT NULL DEFAULT 0,
      "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "exams_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "exams_language_code_key" UNIQUE ("language", "code")
    )
  `)
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "exam_attempts" (
      "id"         TEXT NOT NULL,
      "exam_id"    TEXT NOT NULL,
      "player_id"  TEXT NOT NULL,
      "correct"    INTEGER NOT NULL DEFAULT 0,
      "total"      INTEGER NOT NULL DEFAULT 0,
      "percent"    INTEGER NOT NULL DEFAULT 0,
      "passed"     BOOLEAN NOT NULL DEFAULT false,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "exam_attempts_pkey" PRIMARY KEY ("id")
    )
  `)
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "exam_attempts_exam_id_player_id_idx" ON "exam_attempts"("exam_id", "player_id")`,
  )
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "exam_attempts_player_id_idx" ON "exam_attempts"("player_id")`,
  )
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "player_language_levels" (
      "id"         TEXT NOT NULL,
      "player_id"  TEXT NOT NULL,
      "language"   TEXT NOT NULL,
      "level"      TEXT NOT NULL DEFAULT '',
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "player_language_levels_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "player_language_levels_player_id_language_key" UNIQUE ("player_id", "language")
    )
  `)
  // Тренажёры: пул предложений времён + статистика ответов (адаптивная повторяемость).
  // Таблицы создаются db push на деплое — страховка на случай, если деплой уехал раньше.
  // Имена колонок в точности как в schema.prisma (без @map — camelCase в кавычках).
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "tense_cards" (
      "id"           TEXT NOT NULL,
      "tense"        TEXT NOT NULL,
      "sentenceType" TEXT NOT NULL DEFAULT 'affirmative',
      "ru"           TEXT NOT NULL,
      "en"           TEXT NOT NULL,
      "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt"    TIMESTAMP(3) NOT NULL,
      CONSTRAINT "tense_cards_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "tense_cards_tense_sentenceType_ru_key" UNIQUE ("tense", "sentenceType", "ru")
    )
  `)
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "trainer_stats" (
      "id"         TEXT NOT NULL,
      "playerId"   TEXT NOT NULL,
      "kind"       TEXT NOT NULL,
      "key"        TEXT NOT NULL,
      "correct"    INTEGER NOT NULL DEFAULT 0,
      "wrong"      INTEGER NOT NULL DEFAULT 0,
      "lastWrongAt" TIMESTAMP(3),
      "lastSeenAt"  TIMESTAMP(3),
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "trainer_stats_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "trainer_stats_playerId_kind_key_key" UNIQUE ("playerId", "kind", "key")
    )
  `)
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "trainer_stats_playerId_kind_idx" ON "trainer_stats"("playerId", "kind")`,
  )
}

// ── Самолечение в рантайме: таблица может отсутствовать и ПОСЛЕ старта ──
// Роуты /api/bugreport при ошибке P2021 («table does not exist») вызывают
// ensureBugReportTable(): создаём недостающее и повторяем запрос. Кэш на процесс:
// повторные вызовы после успеха — no-op, а гонка параллельных запросов сходится
// на одном общем промисе.
let bugTablePromise: Promise<void> | null = null
export function ensureBugReportTable(): Promise<void> {
  bugTablePromise ??= (async () => {
    try {
      await db.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "BugReport" (
          "id"          TEXT NOT NULL,
          "playerId"    TEXT NOT NULL DEFAULT '',
          "playerName"  TEXT NOT NULL DEFAULT '',
          "message"     TEXT NOT NULL,
          "contextView" TEXT NOT NULL DEFAULT '',
          "contextUnit" TEXT NOT NULL DEFAULT '',
          "contextTask" TEXT NOT NULL DEFAULT '',
          "contextText" TEXT NOT NULL DEFAULT '',
          "screenshot"  TEXT NOT NULL DEFAULT '',
          "status"      TEXT NOT NULL DEFAULT 'new',
          "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "fixedAt"     TIMESTAMP(3),
          CONSTRAINT "BugReport_pkey" PRIMARY KEY ("id")
        )
      `)
      // База, созданная до появления скриншотов: добиваем колонку безболезненно
      await db.$executeRawUnsafe(
        `ALTER TABLE "BugReport" ADD COLUMN IF NOT EXISTS "screenshot" TEXT NOT NULL DEFAULT ''`,
      )
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BugReport_status_idx" ON "BugReport"("status")`)
      await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "BugReport_createdAt_idx" ON "BugReport"("createdAt")`)
    } catch (e) {
      bugTablePromise = null // упало — следующий запрос попробует снова
      throw e
    }
  })()
  return bugTablePromise
}

/** true — ошибка «таблица не существует» (P2021): стоит создать и повторить */
export function isMissingTableError(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2021'
}

export async function runPersistenceRoutine(): Promise<void> {
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? '').host
    } catch {
      return '(не задан)'
    }
  })()

  // 1) Пинг связи с базой
  try {
    const row = await db.$queryRaw<{ ok: number }[]>`SELECT 1 as ok`
    console.log(`[db-persistence] связь с внешней базой OK (${host}), SELECT 1 → ${row[0]?.ok}`)
  } catch (e) {
    console.error('[db-persistence] внешняя база недоступна:', e instanceof Error ? e.message : e)
    return // дальше без базы нечего делать
  }

  // 1.5) Страховочный DDL для новых таблиц (аддитивный, безопасен при повторах)
  if (!schemaEnsured) {
    schemaEnsured = true
    try {
      await ensureNewTables()
      console.log('[db-persistence] схема новых таблиц проверена (LessonProgress/BugReport/HomeworkSubmission на месте)')
    } catch (e) {
      schemaEnsured = false // повторим на следующем старте
      console.error('[db-persistence] страховочный DDL не удался:', e instanceof Error ? e.message : e)
    }
  }

  // 1.7) Сид экзаменов с готовыми пулами вопросов (аддитивный, идемпотентный):
  // выполняется ВСЕГДА независимо от наличия курсов — пул Pre-A1 должен доехать
  // и в живую базу (см. seedExamPools: существующие секции не перетираются).
  try {
    await seedExamPools(db, (m) => console.log(`[db-persistence] ${m}`))
  } catch (e) {
    console.error('[db-persistence] сид экзаменов не удался:', e instanceof Error ? e.message : e)
  }

  // 2) Досев учебного контента, если база пуста
  if (seedChecked) return
  seedChecked = true
  try {
    const totals = await contentTotals(db)
    if (totals.courses > 0) {
      console.log(
        `[db-persistence] контент на месте: курсов ${totals.courses}, юнитов ${totals.units}, слов ${totals.words}, вопросов ${totals.questions}`
      )
      return
    }
    const stats = await runContentSeed(db, (m) => console.log(`[db-persistence] ${m}`))
    console.log(
      `[db-persistence] база была без контента — пересеяно из TS-сида: курсов ${stats.coursesCreated}, юнитов ${stats.unitsCreated}, слов ${stats.wordsCreated}, вопросов ${stats.questionsCreated}`
    )
  } catch (e) {
    console.error('[db-persistence] досев контента не удался:', e instanceof Error ? e.message : e)
  }
}

// ─── Диагностика хранилища для god-панели (/api/system/storage) ──────────────
// Формат сохранён прежним (activeDb/dirWritable/playerCount/mirrors), значения —
// честные для внешней базы: файлов и зеркал больше нет.
export interface StorageDiagnostics {
  activeDb: string
  dirWritable: boolean
  playerCount: number
  mirrors: { dir: string; exists: boolean; writable: boolean }[]
}

export async function storageDiagnostics(): Promise<StorageDiagnostics> {
  let playerCount = -1
  try {
    playerCount = await db.playerStats.count()
  } catch {
    playerCount = -1 // база недоступна
  }
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? '').host
    } catch {
      return '(не задан)'
    }
  })()
  return {
    activeDb: `Supabase PostgreSQL (внешняя, ${host})`,
    dirWritable: true, // записи на диск больше нет — база удалённая
    playerCount,
    mirrors: [], // зеркал-файлов больше нет
  }
}
