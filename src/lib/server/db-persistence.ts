import { db } from '@/lib/db'
import { contentTotals, runContentSeed } from '@/lib/server/content-seed'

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
// сборки/обновления (DIRECT_URL), не в рантайме.

let seedChecked = false // досев проверяем один раз за жизнь процесса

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
