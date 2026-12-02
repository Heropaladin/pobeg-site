'use client'

// ─── Общий статус синхронизации прогресса (XP + бипки) ───────────────────────
// Единый источник правды для плашки «нет сети / повтор отправки»: и очередь XP
// (xp-sync.ts), и очередь бипок (study-day-queue.ts) сообщают сюда своё
// состояние. Никаких молчаливых потерь: игрок всегда видит, что происходит
// с его прогрессом.

import { create } from 'zustand'

export type SyncPhase = 'idle' | 'sending' | 'waiting'

interface SyncStatusState {
  phase: SyncPhase
  pendingXp: number // XP-события в очереди, ждут доставки
  pendingStudy: number // бипки в очереди, ждут доставки
  deliveredFlash: boolean // короткая зелёная отметка «доставлено» после успеха
  setPhase: (phase: SyncPhase) => void
  setCounts: (counts: { pendingXp?: number; pendingStudy?: number }) => void
  pulseDelivered: () => void
}

let flashTimer: ReturnType<typeof setTimeout> | null = null

export const useSyncStatus = create<SyncStatusState>((set) => ({
  phase: 'idle',
  pendingXp: 0,
  pendingStudy: 0,
  deliveredFlash: false,
  setPhase: (phase) => set({ phase }),
  setCounts: (counts) => set((s) => ({ ...counts, deliveredFlash: s.deliveredFlash })),
  // Успешная доставка: зелёный импульс на ~2.5 секунды
  pulseDelivered: () => {
    set({ deliveredFlash: true })
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => set({ deliveredFlash: false }), 2500)
  },
}))
