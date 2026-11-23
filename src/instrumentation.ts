// ─── Хук старта сервера ──────────────────────────────────────────────────────
// При каждом запуске сервера (dev и прод): восстановить игроков из бэкапа,
// если живая база потеряла их, и снять свежий снапшот базы (db/backups/).
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  try {
    const { runDbBackupRoutine } = await import('@/lib/server/db-backup')
    await runDbBackupRoutine()
  } catch (error) {
    console.error('[db-backup] стартовая рутина упала:', error)
  }
}
