'use client'

// ─── Бейдж значка «Домашка» + звуковые уведомления ──────────────────────────────
// Поллинг раз в 15 секунд (вместе с бейджем друзей):
//   • учитель (аккаунт Li): pendingTeacher — работы, ждущие проверки;
//   • ученик: newStudent — работы, возвращённые с ревью и ещё не открытые.
//
// ЗВУК: при ПЕРВОМ ответе после захода в приложение (работы уже ждут) и при
// КАЖДОМ новом событии в онлайне — отдельная мелодия sfx.homework()
// («пим-пим-пииим»), не путается со звонком сообщений (sfx.notify).
// Отключается в Настройках («Звук домашних заданий», homeworkSound).

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { sfx } from '@/lib/sound'
import { useToast } from '@/hooks/use-toast'

export interface HomeworkBadge {
  pendingTeacher: number
  newStudent: number
  isTeacher: boolean
}

const POLL_MS = 15_000

export function useHomeworkBadge(playerId: string): HomeworkBadge {
  const [badge, setBadge] = useState<HomeworkBadge>({ pendingTeacher: 0, newStudent: 0, isTeacher: false })
  // «Разогрев»: первый ответ после захода — звук приветствия, если работы ждут
  const primed = useRef(false)
  const { toast } = useToast()

  const announce = useCallback((next: HomeworkBadge, was: HomeworkBadge, firstAfterEnter: boolean) => {
    const myCount = next.isTeacher ? next.pendingTeacher : next.newStudent
    const prevCount = was.isTeacher ? was.pendingTeacher : was.newStudent
    const fresh = firstAfterEnter ? myCount > 0 : myCount > prevCount
    if (!fresh) return
    // Голос уведомлений «Домашки» отдельный: настройки → «Звук домашних заданий»
    if (usePlayer.getState().settings.homeworkSound) sfx.homework()
    if (next.isTeacher) {
      toast({
        title: '📒 Новая работа на проверке',
        description: `Работ ждёт проверки: ${next.pendingTeacher}. Папка «Домашка» — ревью, правки, оценка.`,
      })
    } else {
      toast({
        title: '📒 Работа проверена',
        description: 'Преподаватель вернул работу с правками — откройте папку «Домашка».',
      })
    }
  }, [toast])

  const poll = useCallback(
    async (firstAfterEnter = false) => {
      if (!playerId) return
      try {
        const res = await api.getHomeworkBadge(playerId)
        const next: HomeworkBadge = { pendingTeacher: res.pendingTeacher ?? 0, newStudent: res.newStudent ?? 0, isTeacher: Boolean(res.isTeacher) }
        setBadge((prev) => {
          announce(next, prev, firstAfterEnter || !primed.current)
          return next
        })
        primed.current = true
      } catch {
        // сеть моргнула — повторим на следующем тике
      }
    },
    [playerId, announce],
  )

  useEffect(() => {
    if (!playerId) return
    void poll(true)
    const timer = window.setInterval(() => void poll(false), POLL_MS)
    // Ручное обновление после действий (сдал работу / отправил ревью / прочитал)
    const refresh = () => void poll(false)
    window.addEventListener('galina:homework-badge-refresh', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('galina:homework-badge-refresh', refresh)
    }
  }, [playerId, poll])

  return badge
}

/** Разбудить бейдж после действий с работами (сдача, ревью, прочтение) */
export function refreshHomeworkBadge(): void {
  window.dispatchEvent(new CustomEvent('galina:homework-badge-refresh'))
}
