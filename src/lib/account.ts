'use client'

// ─── Аккаунт игрока: один профиль на всех устройствах ────────────────────────
// Раньше профиль жил в localStorage каждого устройства (свой uuid → свой прогресс).
// Теперь профиль можно закрепить за аккаунтом (имя + пароль): с любого устройства
// вход по этим данным возвращает тот же playerId — и весь серверный прогресс
// (XP-кошелёк, бипки, булочки, ранг, победы) продолжает жить в одном профиле.
//
// На устройстве храним пару имя+пароль для тихого автоматического входа.
// Если серверная база пересоздавалась (деплой) и аккаунт исчез — клиент сам
// пересоздаёт его под текущий профиль, а статистика восстанавливается из
// localStorage-бэкапа (см. stats-backup.ts). Получается самовосстановление.

import { api } from './api'
import { applyServerStats, usePlayer } from './player'

export interface StoredAuth {
  username: string
  password: string
}

const AUTH_KEY = 'galina:auth-v1'

export function getStoredAuth(): StoredAuth | null {
  try {
    const raw = window.localStorage.getItem(AUTH_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredAuth
    if (!parsed || typeof parsed.username !== 'string' || typeof parsed.password !== 'string') return null
    if (!parsed.username || !parsed.password) return null
    return { username: parsed.username, password: parsed.password }
  } catch {
    return null
  }
}

export function saveAuth(auth: StoredAuth): void {
  try {
    window.localStorage.setItem(AUTH_KEY, JSON.stringify({ username: auth.username, password: auth.password }))
  } catch {
    // localStorage недоступен — аккаунт всё равно работает до перезагрузки страницы
  }
}

export function clearAuth(): void {
  try {
    window.localStorage.removeItem(AUTH_KEY)
  } catch {
    // ignore
  }
}

// Принять серверную личность: если аккаунт принадлежит другому playerId
// (вход с нового устройства) — переключаем локальный профиль на него.
async function adoptIdentity(res: { playerId: string; name: string; avatar: string }): Promise<void> {
  const state = usePlayer.getState()
  const patch: { id?: string; name?: string; avatar?: string } = {}
  if (res.playerId && res.playerId !== state.profile.id) {
    patch.id = res.playerId
    if (res.name) patch.name = res.name
    if (res.avatar) patch.avatar = res.avatar
  } else if (res.name && res.name !== state.profile.name) {
    patch.name = res.name
  }
  if (Object.keys(patch).length > 0) state.updateProfile(patch)

  // Сразу подтягиваем серверный прогресс (XP, бипки, булочки, ранг),
  // чтобы вкладки показывали данные аккаунта, а не пустой гостевой профиль
  const fresh = usePlayer.getState().profile
  try {
    const server = await api.playerState({ id: fresh.id, name: fresh.name, avatar: fresh.avatar })
    applyServerStats(server.stats)
    usePlayer.getState().updateProfile({ name: server.stats.name || fresh.name, avatar: server.stats.avatar || fresh.avatar })
  } catch {
    // сервер мог моргнуть — вкладки подтянуты сами при следующем playerState
  }
}

export interface AccountSyncResult {
  username: string
  playerId: string
  recovered: boolean // true — аккаунт пересоздан после сброса серверной базы
  switched: boolean // true — устройство переключилось на другой профиль (вход с нового устройства)
}

/**
 * Тихий автоматический вход при запуске приложения.
 * - Есть сохранённый аккаунт → логиним; если база пересоздавалась и аккаунт
 *   исчез — пересоздаём его под текущий профиль этого устройства.
 * - Аккаунта нет → ничего не делаем (гостевой режим, как раньше).
 */
export async function syncAccountOnLaunch(): Promise<AccountSyncResult | null> {
  if (typeof window === 'undefined') return null
  const auth = getStoredAuth()
  if (!auth) return null
  const before = usePlayer.getState().profile.id

  try {
    const res = await api.authAccount({ ...auth, mode: 'login' })
    await adoptIdentity(res)
    return {
      username: res.username,
      playerId: res.playerId,
      recovered: false,
      switched: res.playerId !== before,
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!msg.includes('не найден')) {
      // неверный пароль и т.п. — не выходим из аккаунта, просто пропускаем авто-вход
      return null
    }
    // Аккаунт исчез (база пересоздавалась) — пересоздаём под текущий playerId.
    // Статистику серверу вернёт restore из localStorage-бэкапа при первом playerState.
    const profile = usePlayer.getState().profile
    const res = await api.authAccount({
      ...auth,
      mode: 'link',
      playerId: profile.id,
      name: profile.name,
      avatar: profile.avatar,
    })
    await adoptIdentity(res)
    return { username: res.username, playerId: res.playerId, recovered: true, switched: res.playerId !== before }
  }
}
