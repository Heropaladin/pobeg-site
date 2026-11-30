// ─── Хук старта сервера ──────────────────────────────────────────────────────
// При каждом запуске сервера (dev и прод):
// 0) ПЕРВЫМ ДЕЛОМ: тянущий демон прод-бэкапов (песочница) / пушер (прод).
//    Раньше он стоял ПОСЛЕ тяжёлых await-рутин персистентности — если какая-то
//    из них зависала или падала до него, прод-бэкапы не тянулись ВООБЩЕ
//    (песочница месяцами жила без db/remote-backups/, и каждый деплой поднимал
//    прод на чистом сиде, стирая игроков). Теперь пулл стартует мгновенно и
//    независимо от судьбы остальных рутин.
// 1) персистентность: заменить испорченную базу копией, разложить свежие зеркала;
// 2) восстановить игроков из бэкапа, если живая база потеряла их, и снять
//    почасовой снапшот (db/backups/).
//
// ВАЖНО: register() обязан вернуть управление МГНОВЕННО. Next.js ожидает
// завершения register() до готовности первого HTTP-ответа — тяжёлая рутина
// (Prisma-клиенты по копиям + VACUUM INTO) задерживала старт, и health-check
// деплоя мог не дождаться ответа. Рутина уходит в фон (setTimeout), ошибки
// изолированы внутри неё.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  setTimeout(() => {
    void (async () => {
      try {
        // Песочница: тянем снапшот прода в db/remote-backups/ (реверс-бэкап).
        // В проде это no-op — там работает пуш (см. remote-backup.ts).
        const { startRemoteBackupPull } = await import('@/lib/server/remote-backup')
        startRemoteBackupPull()
      } catch (error) {
        console.error('[remote-backup] пул-рутина упала:', error)
      }
      try {
        const { runPersistenceRoutine } = await import('@/lib/server/db-persistence')
        await runPersistenceRoutine()
      } catch (error) {
        console.error('[db-persistence] стартовая рутина упала:', error)
      }
      try {
        const { runDbBackupRoutine } = await import('@/lib/server/db-backup')
        await runDbBackupRoutine()
      } catch (error) {
        console.error('[db-backup] стартовая рутина упала:', error)
      }
    })()
  }, 0)
}
