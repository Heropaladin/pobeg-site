'use client'

// ─── Бейдж «Баг-репорты» для учителя (god-аккаунт Li) ────────────────────────────
// Репорты из плавающей кнопки «🐞» раньше лежали в Настройках молча: игроки
// репортили баги, а преподаватель узнавал об этом, только если сама открывала
// раздел. Теперь поллинг раз в 30 секунд (пока открыто приложение и включён
// god-аккаунт): число новых репортов — красный бейдж на значке «Настройки»,
// появление новых — тост + звук (тот же канал, что у «Домашки»).
//
// 403 (сохранённый пароль Li не подошёл) — поллинг останавливается: не спамим
// сервер заведомо отклоняемыми запросами. Раздел в Настройках честно подскажет
// перезайти в аккаунт.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, api } from '@/lib/api'
import { sfx } from '@/lib/sound'
import { useToast } from '@/hooks/use-toast'

const POLL_MS = 30_000

export function useBugReportsBadge(enabled: boolean): number {
  const [newCount, setNewCount] = useState(0)
  const primed = useRef(false) // первый ответ после захода — без звука
  const stopped = useRef(false) // 403 — сохранённый пароль не подходит, поллинг бессмыслен
  const { toast } = useToast()
  const poll = useCallback(
    async (firstAfterEnter = false) => {
      if (!enabled || stopped.current) return
      try {
        const res = await api.getBugReports()
        const count = res.newCount ?? 0
        setNewCount((prev) => {
          const fresh = firstAfterEnter || !primed.current ? count > 0 : count > prev
          if (fresh) {
            if (!firstAfterEnter && primed.current) sfx.notify() // новые в онлайне — со звуком
            toast({
              title: '🐞 Новый баг-репорт',
              description: `Новых репортов: ${count}. Раздел «Баг-репорты» в Настройках — текст, игрок, экран и задание.`,
            })
          }
          return count
        })
        primed.current = true
      } catch (e) {
        // 403 — пароль Li не подошёл: останавливаем поллинг (подскажет раздел в Настройках)
        if (e instanceof ApiError && e.status === 403) stopped.current = true
        // прочие сбои (сеть/500) — повторим на следующем тике
      }
    },
    [enabled, toast],
  )

  useEffect(() => {
    if (!enabled) {
      // god-аккаунт выключился — сбрасываем флаги (счётчик гасим в возврате:
      // enabled ? newCount : 0), чтобы при включении снова отработал «первый заход»
      primed.current = false
      stopped.current = false
      return
    }
    void poll(true)
    const timer = window.setInterval(() => void poll(false), POLL_MS)
    // Свежий счётчик после действий учителя (пометил исправленным / удалил)
    const refresh = () => void poll(false)
    window.addEventListener('galina:bugreports-badge-refresh', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('galina:bugreports-badge-refresh', refresh)
    }
  }, [enabled, poll])

  // god-аккаунт выключен — бейдж всегда 0, даже если счётчик успел набежать
  return enabled ? newCount : 0
}
