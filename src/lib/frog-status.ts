'use client'

import { create } from 'zustand'
import { useEffect } from 'react'
import { api } from './api'
import { usePlayer } from './player'
import type { FrogStateDto } from './frog'
import { readFrogBackup } from './frog-backup'

// ─── Глобальный статус лягушки «Побега» (для панели задач) ────────────────────
// Кнопка «Побег» на быстрой панели живая:
//   • лягушка есть, рацион НЕ выполнен → таймер до прихода Оли (полночь игрока);
//   • рацион выполнен (лягушка сыта)  → радостная сытая жаба 🐸;
//   • лягушка съедена Олей            → надгробие ⚰️;
//   • лягушки ещё нет                 → обычный значок 🐇.
// Состояние поллится каждые 30 секунд (только при видимой вкладке) и обновляется
// из самой игры (FrogView) после каждого кормления — значок меняется мгновенно.
//
// ВАЖНО: полл шлёт ЛОКАЛЬНЫЙ БЭКАП лягушки вместе с запросом. Раньше бэкап
// уходил только из самой игры — поэтому после потери строки FrogEscape на
// сервере (затёртая база) значок на панели задач показывал кролика 🐇 «лягушки
// нет», и таймер появлялся ЛИШЬ после входа в «Побег» (именно там уходил бэкап
// и сервер восстанавливал забег). Теперь восстановление происходит уже первым
// фоновым запросом — таймер на панели задач появляется сразу после загрузки
// приложения, без входа в игру.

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
export async function refreshFrogStatus(): Promise<boolean> {
  const p = usePlayer.getState().profile
  if (!p?.id) return false
  try {
    const res = await api.getFrogState({
      playerId: p.id,
      name: p.name,
      avatar: p.avatar,
      tzOffset: new Date().getTimezoneOffset(),
      // Бэкап лягушки: как в самой игре — если серверная база пересоздана
      // (exists:false), сервер восстановит забег уже из фонового запроса
      // и значок «Побега» на панели задач оживёт без входа в игру.
      backup: readFrogBackup(p.id) ?? undefined,
    })
    useFrogStatus.getState().setState(res.state)
    return true
  } catch {
    // сеть моргнула — следующий тик повторит; значок просто остаётся прежним
    return false
  }
}

// Хук-поллер: вешается один раз в корне приложения (app.tsx).
// Первый тик — сразу при монтировании; если профиль ещё не готов или сеть
// моргнула — быстрый повтор через 3 секунды (а не через полминуты: раньше
// из-за этого таймер «Побега» на панели задач «появлялся только после входа
// в игру»). Дальше обычный ритм — раз в 30 секунд.
export function useFrogStatusPoll(): void {
  useEffect(() => {
    let alive = true
    let retries = 0
    let fastTimer = 0
    const tick = () => {
      if (!alive) return
      if (document.visibilityState !== 'visible') return
      void refreshFrogStatus().then((ok) => {
        // первые неудачи (профиль не готов, компиляция роута, сеть) — повторяем
        // быстро, пока статус не загрузится; максимум 5 быстрых попыток
        if (!ok && retries < 5) {
          retries += 1
          window.clearTimeout(fastTimer)
          fastTimer = window.setTimeout(tick, 3000)
        }
      })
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
      window.clearTimeout(fastTimer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
}
