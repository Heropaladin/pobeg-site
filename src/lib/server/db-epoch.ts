import { randomUUID } from 'crypto'
import { db } from '@/lib/db'

// «Эпоха» базы данных: случайный id в единственной строке DbMeta.
// Живёт столько же, сколько сам файл БД. Клиент запоминает эпоху в localStorage-бэкапе
// «Моих списков» и сравнивает при каждом запуске: эпоха сменилась — файл БД пересоздавался
// (деплой с перезаливкой), значит нужно восстановить списки из бэкапа.
// При живой базе эпоха та же — удаления списков/слов считаются намеренными.

const EPOCH_KEY = 'epoch'

// Эпоха, вписанная в снапшот БД вручную (симуляция деплоя). Такой маркер
// «путешествует» вместе с файлом базы: клиенты уже видели это значение,
// поэтому после пересоздания базы смена эпохи не детектилась и «Мои списки»
// не восстанавливались из бэкапа. Лечим: считаем её отсутствующей и при
// первом запуске выдаём свежий UUID.
const LEGACY_SNAPSHOT_EPOCHS = new Set(['ffff0000-simulated-deploy-wipe'])

export async function ensureDbEpoch(): Promise<string> {
  const row = await db.dbMeta.findUnique({ where: { id: EPOCH_KEY } })
  if (row?.value && !LEGACY_SNAPSHOT_EPOCHS.has(row.value)) return row.value
  const value = randomUUID()
  try {
    await db.dbMeta.upsert({ where: { id: EPOCH_KEY }, create: { id: EPOCH_KEY, value }, update: { value } })
    return value
  } catch {
    // параллельный запрос уже создал маркер — перечитываем
    const again = await db.dbMeta.findUnique({ where: { id: EPOCH_KEY } })
    return again?.value ?? ''
  }
}
