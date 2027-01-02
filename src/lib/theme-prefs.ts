'use client'

// ─── Тема игрока: кастомные картинки кнопок и «Побега» ────────────────────────
// Настройки → «Кастомизация»: god-кнопка (вкл/выкл), кнопка «Побега», Ольга,
// лягушка, фон игры. Каждый игрок правит СВОЮ тему (god — и чужую через
// god-панель, но тема хранится по playerId). URL-ы живут на сервере
// (DbMeta «theme:<playerId>») — тема видна на всех устройствах.

import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { usePlayer } from './player'

export interface ThemePrefs {
  godOn?: string // картинка кнопки GOD MODE во включённом виде
  godOff?: string // картинка кнопки GOD MODE выключенной
  pobegBtn?: string // картинка кнопки «Побег» на панели задач
  olga?: string // картинка Оли в «Побеге» (подглядывает из-за панели)
  frog?: string // картинка лягушки в сцене «Побега»
  bg?: string // фон сцены «Побега»
}

export const EMPTY_THEME: ThemePrefs = {}

let cache: { id: string; prefs: ThemePrefs } | null = null
const listeners = new Set<(prefs: ThemePrefs) => void>()

function emit(): void {
  for (const fn of listeners) fn(cache?.prefs ?? EMPTY_THEME)
}

/** Подписка на тему текущего игрока: грузит с сервера один раз и кеширует */
export function useThemePrefs(): ThemePrefs {
  const playerId = usePlayer((s) => s.profile.id)
  const [prefs, setPrefs] = useState<ThemePrefs>(cache?.id === playerId ? cache.prefs : EMPTY_THEME)

  useEffect(() => {
    if (!playerId) return
    let alive = true
    const apply = (p: ThemePrefs) => {
      if (alive) setPrefs(p)
    }
    listeners.add(apply)
    if (cache?.id !== playerId) {
      api
        .getThemePrefs(playerId)
        .then((res) => {
          cache = { id: playerId, prefs: res.prefs ?? {} }
          emit()
        })
        .catch(() => undefined)
    } else {
      apply(cache.prefs)
    }
    return () => {
      alive = false
      listeners.delete(apply)
    }
  }, [playerId])

  return prefs
}

/** Сохранить патч темы (со стороны «Настроек»): сервер мержит, кеш обновляется */
export function saveThemePrefs(patch: Partial<ThemePrefs>): Promise<void> {
  const playerId = usePlayer.getState().profile.id
  return api
    .setThemePrefs({ playerId, patch })
    .then((res) => {
      cache = { id: playerId, prefs: res.prefs ?? {} }
      emit()
    })
}

/** Загрузить картинку темы: возвращает публичный URL (Supabase или локальный) */
export function uploadThemeImage(file: File): Promise<string> {
  return api.uploadThemeImage(file).then((res) => res.url)
}

/** Перезагрузить тему (после god-правки чужой темы из панели) */
export const useReloadThemePrefs = (): (() => void) => {
  return useCallback(() => {
    const playerId = usePlayer.getState().profile.id
    if (!playerId) return
    api
      .getThemePrefs(playerId)
      .then((res) => {
        cache = { id: playerId, prefs: res.prefs ?? {} }
        emit()
      })
      .catch(() => undefined)
  }, [])
}
