'use client'

import { useEffect } from 'react'
import { useSyncedRef } from './use-synced-ref'

// ─── Enter как кнопка «Далее» ─────────────────────────────────────────────────
// Пока active=true, нажатие Enter (вне полей ввода) вызывает action —
// как у Duolingo: ответил → reveal → Enter жмёт «Далее», тянуться мышкой
// не нужно. Поля ввода игнорируются: там Enter отправляет ответ/форму.

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  )
}

export function useEnterAction(active: boolean, action: () => void) {
  const actionRef = useSyncedRef(action)

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (isTypingTarget(e.target)) return
      e.preventDefault()
      actionRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
