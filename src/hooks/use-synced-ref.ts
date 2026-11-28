'use client'

import { useEffect, useRef } from 'react'

// ─── Ref, всегда синхронный с последним закоммиченным значением ────────────────
// Классический паттерн «latest value» для колбэков/таймеров: значение
// обновляется в useEffect (не во время рендера — этого требует
// react-hooks/refs), поэтому колбэки и асинхронные операции всегда видят
// актуальные данные, а не снимок на момент первого рендера.
export function useSyncedRef<T>(value: T) {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}
