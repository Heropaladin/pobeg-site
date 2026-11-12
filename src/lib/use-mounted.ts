'use client'

import { useSyncExternalStore } from 'react'

const emptySubscribe = () => () => {}

// Гидратационно-безопасное определение монтирования на клиенте
export function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )
}
