'use client'

// ─── God-режим (инструмент тестирования владельца) ───────────────────────────
// Включается переключателем в «Настройках». Пока включён — в профиле и в чужих
// профилях появляется панель правки XP/бипок/стриков, а в настройках — кнопка
// уборки тестовых профилей. Хранится в localStorage этого устройства, на чужие
// устройства и сервер не влияет.

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface GodModeState {
  enabled: boolean
  setEnabled: (v: boolean) => void
  toggle: () => void
}

export const useGodMode = create<GodModeState>()(
  persist(
    (set) => ({
      enabled: false,
      setEnabled: (v) => set({ enabled: v }),
      toggle: () => set((s) => ({ enabled: !s.enabled })),
    }),
    { name: 'galina:god-mode-v1' },
  ),
)
