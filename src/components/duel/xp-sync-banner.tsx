'use client'

// ─── Плашка статуса синхронизации прогресса ──────────────────────────────────
// «Отправляем прогресс…» / «Нет связи — повтор отправки…» / «Прогресс доставлен».
// Видна только когда есть что отправлять или сеть восстанавливается: игрок
// всегда понимает, доставлен ли его XP/прогресс до сервера, а не молчит
// вместе с проглоченной ошибкой.

import { useSyncStatus } from '@/lib/sync-status'
import { CloudOff, CloudUpload, CheckCircle2, Loader2 } from 'lucide-react'

export function XpSyncBanner({ lifted = false }: { lifted?: boolean }) {
  const phase = useSyncStatus((s) => s.phase)
  const pendingXp = useSyncStatus((s) => s.pendingXp)
  const pendingStudy = useSyncStatus((s) => s.pendingStudy)
  const deliveredFlash = useSyncStatus((s) => s.deliveredFlash)

  const pending = pendingXp + pendingStudy
  const visible = phase !== 'idle' || deliveredFlash
  if (!visible) return null

  const waiting = phase === 'waiting'
  const sending = phase === 'sending'

  return (
    <div
      // Над нижней панелью задач; в полноэкранной игре (панель скрыта) — над краем экрана
      className={`fixed left-1/2 z-50 -translate-x-1/2 ${lifted ? 'bottom-4' : 'bottom-24'} px-4`}
      role="status"
      aria-live="polite"
    >
      <div
        className={`flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold shadow-lg backdrop-blur ${
          deliveredFlash && phase === 'idle'
            ? 'border-teal-200 bg-teal-50/95 text-teal-700'
            : waiting
              ? 'border-amber-200 bg-amber-50/95 text-amber-700'
              : 'border-gray-200 bg-white/95 text-gray-600'
        }`}
      >
        {deliveredFlash && phase === 'idle' ? (
          <>
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            <span>Прогресс доставлен на сервер</span>
          </>
        ) : waiting ? (
          <>
            <CloudOff className="h-4 w-4 shrink-0" aria-hidden />
            <span>Нет связи. Прогресс сохранён — повтор отправки…</span>
          </>
        ) : (
          <>
            <CloudUpload className="h-4 w-4 shrink-0" aria-hidden />
            <span>Отправляем прогресс…</span>
          </>
        )}
        {sending && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
        {pending > 0 && (
          <span className="rounded-full bg-black/10 px-2 py-0.5 tabular-nums" aria-label={`${pending} в очереди`}>
            {pending}
          </span>
        )}
      </div>
    </div>
  )
}
