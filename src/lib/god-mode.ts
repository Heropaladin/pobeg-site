'use client'

// ─── God-режим (инструмент тестирования владельца) ───────────────────────────
// Включается переключателем в «Настройках». Пока включён — в профиле и в чужих
// профилях появляется панель правки XP/бипок, а в настройках — кнопка уборки
// тестовых профилей. Хранится в localStorage этого устройства, на чужие
// устройства и сервер не влияет.
//
// ДОСТУП: god-режим разрешён ТОЛЬКО аккаунту Li (см. GOD_USERNAME). У других
// игроков переключатель не отображается, а сервер требует учётные данные
// аккаунта Li и отклоняет god-запросы всех остальных (403).

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// Единственный аккаунт с god-правами. Сравнение — по нормализованному логину
// (нижний регистр, схлопнутые пробелы), как на сервере (normalizeUsername).
export const GOD_USERNAME = 'li'

export function normalizeUsernameClient(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

// Текущий пользователь — владелец god-режима?
export function isGodAccount(username: string | null | undefined): boolean {
  return normalizeUsernameClient(username) === GOD_USERNAME
}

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
