import { randomUUID } from 'crypto'
import { db } from '@/lib/db'

// «Эпоха» базы данных: случайный id в единственной строке DbMeta.
// Живёт столько же, сколько сам файл БД. Клиент запоминает эпоху в localStorage-бэкапе
// «Моих списков» и сравнивает при каждом запуске: эпоха сменилась — файл БД пересоздавался
// (деплой с перезаливкой), значит нужно восстановить списки из бэкапа.
// При живой базе эпоха та же — удаления списков/слов считаются намеренными.

const EPOCH_KEY = 'epoch'

export async function ensureDbEpoch(): Promise<string> {
  const row = await db.dbMeta.findUnique({ where: { id: EPOCH_KEY } })
  if (row?.value) return row.value
  const value = randomUUID()
  try {
    await db.dbMeta.create({ data: { id: EPOCH_KEY, value } })
    return value
  } catch {
    // параллельный запрос уже создал маркер — перечитываем
    const again = await db.dbMeta.findUnique({ where: { id: EPOCH_KEY } })
    return again?.value ?? ''
  }
}
