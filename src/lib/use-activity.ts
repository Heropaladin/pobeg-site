'use client'

import { useEffect, useRef } from 'react'
import { usePlayer } from './player'
import { api } from './api'

// ─── Хук «текущая активность» для списка друзей (Task 2-b) ──────────────────────
// Вызывается в начале вьюх с активностью (Побег, урок, дуэль, броуГалли):
//   useActivity('frog', 'играет в Побег')
// На монтировании и затем каждые 60 секунд шлёт POST /api/player/activity —
// сервер хранит activityKey/activityLabel/activityAt, список друзей показывает
// «чем занят друг», пока активность свежая (< 15 минут).
// На размонтировании (и когда key становится пустым) — отправляет сброс ('', '').
// Ошибки сети игнорируем молча: активность не критична для игры.

// Отложенный сброс активности: переход между вьюхами с активностью (Побег → дуэль)
// не должен гасить новую активность «старым» сбросом, который ещё в полёте.
// Сброс планируем с небольшой задержкой и отменяем, если тут же началась новая.
let pendingResetTimer: ReturnType<typeof setTimeout> | null = null

function scheduleActivityReset(): void {
  if (pendingResetTimer) clearTimeout(pendingResetTimer)
  pendingResetTimer = setTimeout(() => {
    pendingResetTimer = null
    const pid = usePlayer.getState().profile.id
    if (pid) void api.setActivity(pid, '', '').catch(() => undefined)
  }, 800)
}

function cancelPendingActivityReset(): void {
  if (pendingResetTimer) {
    clearTimeout(pendingResetTimer)
    pendingResetTimer = null
  }
}

export function useActivity(key: string, label: string): void {
  const playerId = usePlayer((s) => s.profile.id)
  // Что сейчас «висит» на сервере ('' — ничего): сбрасываем только то, что выставляли
  const sentKeyRef = useRef('')

  useEffect(() => {
    if (!playerId) return

    // Пустой ключ — активность не ведётся: если раньше выставляли, гасим сразу
    if (!key) {
      if (sentKeyRef.current) {
        sentKeyRef.current = ''
        scheduleActivityReset()
      }
      return
    }

    cancelPendingActivityReset()
    sentKeyRef.current = key
    const push = () => {
      void api.setActivity(playerId, key, label).catch(() => undefined)
    }
    push()
    const timer = window.setInterval(push, 60_000)
    return () => window.clearInterval(timer)
  }, [playerId, key, label])

  // Размонтирование вьюхи: если активность ещё выставлена — сбрасываем (с задержкой,
  // чтобы мгновенный переход на другую вьюху с активностью не стёр её сбросом)
  useEffect(() => {
    return () => {
      if (!sentKeyRef.current) return
      sentKeyRef.current = ''
      scheduleActivityReset()
    }
  }, [])
}
