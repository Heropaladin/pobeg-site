// ─── Хук старта сервера ──────────────────────────────────────────────────────
// База — внешний PostgreSQL (Supabase): её нельзя «потерять» перезапуском или
// деплоем, поэтому стартовые рутины делают только безопасные вещи:
//  1) пинг связи с базой + аддитивный досев контента, если база пуста
//     (db-persistence.ts — урезанная версия без каких-либо файловых восстановлений);
//  2) БЫВШИЕ рутины удалены: pull/push прод-снапшотов (remote-backup) и часовые
//     снапшоты с «воскрешением» игроков (db-backup) — с внешней базой они не
//     нужны, а их «восстановления» были источником затирания прогресса.
//
// ВАЖНО: register() обязан вернуть управление МГНОВЕННО — рутина уходит в фон.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  setTimeout(() => {
    void (async () => {
      try {
        const { runPersistenceRoutine } = await import('@/lib/server/db-persistence')
        await runPersistenceRoutine()
      } catch (error) {
        console.error('[db-persistence] стартовая рутина упала:', error)
      }
      // Одноразовые системные сообщения игрокам (см. sysmsg-bootstrap.ts):
      // выставляются после стартовой рутины, когда связь с базой уже проверена
      try {
        const { runSysmsgBootstrap } = await import('@/lib/server/sysmsg-bootstrap')
        await runSysmsgBootstrap()
      } catch (error) {
        console.error('[sysmsg-bootstrap] стартовая рутина упала:', error)
      }
    })()
  }, 0)
}
