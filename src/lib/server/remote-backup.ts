// ─── Реверс-бэкапы прода (ОТКЛЮЧЕНЫ: внешняя база Supabase) ──────────────────
//
// ИСТОРИЯ: база жила файлом внутри контейнера прода и умирала при каждом
// перезаливке, поэтому прод VACUUM-ом снимал снапшоты и пуш/пулл возил их
// между продом и песочницей, а старт-рутина восстанавливала файл из снапшота.
// Эта перевозка копий и была главным источником затирания прогресса.
//
// ТЕПЕРЬ база внешняя (Supabase PostgreSQL): деплои и пересоздания контейнера
// её не трогают, снапшоты-файлы не существуют по определению. Все рутины
// ниже — честные no-op, оставлены ради совместимости старых вызовов.

const EXTERNAL_DB_REASON =
  'База внешняя (Supabase PostgreSQL) — файловые снапшоты не существуют'

export function remoteOrigin(): string {
  const fromEnv = process.env.GALINA_REMOTE_ORIGIN?.trim()
  return (fromEnv || 'https://e1gky9hfhvp0-d.space-z.ai').replace(/\/+$/, '')
}

/** Снапшот базы. С внешней БД снапшотов нет — всегда null. */
export async function snapshotGzipped(): Promise<{ bytes: Uint8Array; plainSize: number } | null> {
  console.warn(`[remote-backup] snapshotGzipped: ${EXTERNAL_DB_REASON}`)
  return null
}

/** Одна отправка снапшота в песочницу. Отключено навсегда. */
export async function pushRemoteBackupOnce(): Promise<boolean> {
  return false
}

/** Плановые вытягивания снапшотов прода. Отключено: с внешней БД не нужно. */
export function startRemoteBackupPull(): void {
  // no-op — раньше песочница раз в 10 минут тянула SQLite-файл прода
}

/** Плановые отправки снапшотов в песочницу. Отключено: с внешней БД не нужно. */
export function startRemoteBackupPush(): void {
  // no-op
}
