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
// Серверная база — единственная правда: забег лягушки живёт в ней, и значок
// показывает её состояние сразу после загрузки приложения.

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

// ─── Активная лягушка (их у игрока несколько — по одной на язык) ──────────────
// Выбор хранится в localStorage: значок «Побега» на панели задач и сама игра
// открывают именно её. Если frogId устарел (лягушка удалена) — сервер вернёт
// первую лягушку, клиент обновит выбор из ответа.
const FROG_ACTIVE_KEY = 'galina:frog-active'

export function getActiveFrogId(playerId: string): string | undefined {
  try {
    const raw = window.localStorage.getItem(FROG_ACTIVE_KEY)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as { pid: string; fid: string }
    if (parsed && parsed.pid === playerId && parsed.fid) return parsed.fid
  } catch {
    // приватный режим — открываем первую лягушку
  }
  return undefined
}

export function setActiveFrogId(playerId: string, frogId: string): void {
  try {
    window.localStorage.setItem(FROG_ACTIVE_KEY, JSON.stringify({ pid: playerId, fid: frogId }))
  } catch {
    // приватный режим — выбор просто не запомнится
  }
}

// Миллисекунды до ближайшей локальной полуночи игрока (приход Оли / конец дня)
export function msUntilMidnight(now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0)
  return Math.max(0, midnight.getTime() - now.getTime())
}

// Обновить статус с сервера (закрытие дня — на сервере). Открываем активную
// лягушку (переключатель в «Побеге»), чтобы значок панели задач показывал её.
export async function refreshFrogStatus(): Promise<boolean> {
  const p = usePlayer.getState().profile
  if (!p?.id) return false
  try {
    const res = await api.getFrogState({
      playerId: p.id,
      frogId: getActiveFrogId(p.id),
      name: p.name,
      avatar: p.avatar,
      tzOffset: new Date().getTimezoneOffset(),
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
