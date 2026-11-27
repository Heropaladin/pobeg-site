// ─── Хук старта сервера ──────────────────────────────────────────────────────
// При каждом запуске сервера (dev и прод): восстановить игроков из бэкапа,
// если живая база потеряла их, и снять свежий снапшот базы (db/backups/).
//
// ВАЖНО: register() обязан вернуть управление МГНОВЕННО. Next.js ожидает
// завершения register() до готовности первого HTTP-ответа — тяжёлая рутина
// (Prisma-клиенты по бэкапам + VACUUM INTO) задерживала старт, и health-check
// деплоя мог не дождаться ответа. Рутина уходит в фон (setTimeout), ошибки
// изолированы внутри неё.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  setTimeout(() => {
    void (async () => {
      try {
        const { runDbBackupRoutine } = await import('@/lib/server/db-backup')
        await runDbBackupRoutine()
      } catch (error) {
        console.error('[db-backup] стартовая рутина упала:', error)
      }
    })()
  }, 0)
}
