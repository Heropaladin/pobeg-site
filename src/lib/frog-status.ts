'use client'

import { create } from 'zustand'
import { useEffect } from 'react'
import { api } from './api'
import { usePlayer } from './player'
import type { FrogStateDto } from './frog'

// ─── Глобальный статус лягушки «Побега» (для панели задач) ────────────────────
// Кнопка «Побег» на быстрой панели живая:
//   • лягушка есть, рацион НЕ выполнен → таймер до прихода Оли (полночь игрока);
//   • рацион выполнен (лягушка сыта)  → радостная сытая жаба 🐸;
//   • лягушка съедена Олей            → надгробие ⚰️;
//   • лягушки ещё нет                 → обычный значок 🐇.
// Состояние поллится каждые 30 секунд (только при видимой вкладке) и обновляется
// из самой игры (FrogView) после каждого кормления — значок меняется мгновенно.

interface FrogStatusState {
  state: FrogStateDto | null
  loaded: boolean
  setState: (s: FrogStateDto | null) => void
}

export const useFrogStatus = create<FrogStatusState>((set) => ({
  state: null,
  loaded: false,
  setState: (state) => set({ state, loaded: true }),
}))

// Миллисекунды до ближайшей локальной полуночи игрока (приход Оли / конец дня)
export function msUntilMidnight(now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0)
  return Math.max(0, midnight.getTime() - now.getTime())
}

// Обновить статус с сервера (закрытие дня и восстановление из бэкапа — на сервере)
export async function refreshFrogStatus(): Promise<void> {
  const p = usePlayer.getState().profile
  if (!p?.id) return
  try {
    const res = await api.getFrogState({
      playerId: p.id,
      name: p.name,
      avatar: p.avatar,
      tzOffset: new Date().getTimezoneOffset(),
    })
    useFrogStatus.getState().setState(res.state)
  } catch {
    // сеть моргнула — следующий тик повторит; значок просто остаётся прежним
  }
}

// Событие «обновить бейджи друзей немедленно» (после приёма заявки и т.п.)
export const FRIENDS_BADGE_REFRESH_EVENT = 'galina:friends-badge-refresh'

// Хук-поллер: вешается один раз в корне приложения (app.tsx)
export function useFrogStatusPoll(): void {
  useEffect(() => {
    let alive = true
    const tick = () => {
      if (!alive) return
      if (document.visibilityState !== 'visible') return
      void refreshFrogStatus()
    }
    tick()
    const timer = window.setInterval(tick, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
}
