'use client'

// ─── Аккаунт игрока: один профиль на всех устройствах ────────────────────────
// Раньше профиль жил в localStorage каждого устройства (свой uuid → свой прогресс).
// Теперь профиль можно закрепить за аккаунтом (имя + пароль): с любого устройства
// вход по этим данным возвращает тот же playerId — и весь серверный прогресс
// (XP-кошелёк, бипки, булочки, ранг) продолжает жить в одном профиле.
//
// На устройстве храним пару имя+пароль для тихого автоматического входа.
// Прогресс живёт ТОЛЬКО на сервере (единая база) — никаких локальных копий
// и «самовосстановления» под профиль устройства, которые раньше затирали
// серверные данные чужими.

import { create } from 'zustand'
import { api } from './api'
import { applyServerStats, usePlayer } from './player'

export interface StoredAuth {
  username: string
  password: string
}

const AUTH_KEY = 'galina:auth-v1'

// Пометка «пользователь уже видел экран входа и выбрал играть гостем»:
// гейт при первом запуске больше не показываем — вход доступен в Профиле и Настройках.
const GATE_SKIP_KEY = 'galina:auth-gate-skip-v1'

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

export function isAuthGateDismissed(): boolean {
  try {
    return window.localStorage.getItem(GATE_SKIP_KEY) === '1'
  } catch {
    return false
  }
}

export function dismissAuthGate(): void {
  try {
    window.localStorage.setItem(GATE_SKIP_KEY, '1')
  } catch {
    // ignore
  }
}

// ─── Реактивное состояние аккаунта ────────────────────────────────────────────
// Один источник правды для UI (профиль, настройки, экран входа): после каждого
// входа/выхода/запуска подписчики автоматически перерисовываются.
interface AuthStore {
  auth: StoredAuth | null
  checked: boolean // localStorage прочитан хотя бы раз на клиенте
  refresh: () => void
  setAuth: (auth: StoredAuth | null) => void
}

export const useAuthState = create<AuthStore>((set) => ({
  auth: null,
  checked: false,
  refresh: () => set({ auth: getStoredAuth(), checked: true }),
  setAuth: (auth) => set({ auth, checked: true }),
}))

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

export interface AuthResult {
  playerId: string
  username: string
  name: string
  avatar: string
  created: boolean // true — аккаунт создан сейчас; false — вошли в существующий
}

/**
 * Единая точка входа/регистрации для всех экранов (гейт при запуске, диалог
 * из Профиля, форма в Настройках). mode 'link' — закрепить аккаунт за текущим
 * профилем (регистрация), mode 'login' — вход по паре имя+пароль.
 * После успеха сохраняет пару в localStorage и обновляет реактивный стор.
 *
 * После выхода из удалённого аккаунта (syncAccountOnLaunch) бэкап статистики
 * старого профиля остаётся в localStorage, но принадлежит другому id —
 * восстановиться им новый профиль не может (api.playerState сверяет id бэкапа).
 */
export async function authenticate(params: {
  username: string
  password: string
  mode: 'login' | 'link'
}): Promise<AuthResult> {
  const profile = usePlayer.getState().profile
  const res = await api.authAccount({
    username: params.username,
    password: params.password,
    mode: params.mode,
    playerId: profile.id,
    name: profile.name,
    avatar: profile.avatar,
  })
  saveAuth({ username: res.username, password: params.password })
  useAuthState.getState().setAuth({ username: res.username, password: params.password })
  await adoptIdentity(res)
  return res
}

/** Выход из аккаунта на этом устройстве: серверный профиль остаётся, вход — по имени и паролю. */
export function logoutAccount(): void {
  clearAuth()
  useAuthState.getState().setAuth(null)
}

/**
 * «Начать с чистого профиля»: устройство отвязывается от серверной строки и
 * получает новый пустой профиль. Нужна, когда профиль на сервере привязан к
 * чужому/старому аккаунту, а владелец устройства хочет завести СВОЙ новый
 * аккаунт: без этого сервер отвечал «профиль уже привязан к «…»» и заблокировал
 * регистрацию. Старый аккаунт остаётся на сервере — вход по имени и паролю.
 */
export function startFreshProfile(): void {
  logoutAccount()
  usePlayer.getState().resetProfileFresh()
}

export interface AccountSyncResult {
  username: string
  playerId: string
  recovered: boolean // true — аккаунт пересоздан после сброса серверной базы
  switched: boolean // true — устройство переключилось на другой профиль (вход с нового устройства)
  deleted?: boolean // true — аккаунт удалён с сервера (не воскрешаем): устройство вышло в гости
  stalePassword?: boolean // true — пароль сохранённого входа сервер отклонил: разлогинили, нужен повторный вход
}

/**
 * Тихий автоматический вход при запуске приложения.
 * - Есть сохранённый аккаунт → логиним и подтягиваем серверный профиль.
 * - Аккаунта нет (удалён god-режимом или сервер потерял базу) — честно
 *   выходим в гостевой режим: НИКАКОГО «воскрешения под профиль устройства».
 *   Раньше каждое устройство пересоздавало аккаунт под своим playerId со своей
   локальной копией статистики — получались «зеркала», перетирающие друг друга.
 *   Прогресс теперь защищает сам сервер (снапшоты + бутстрап при старте);
 *   после настоящей потери базы игрок просто входит заново по имени и паролю.
 */
export async function syncAccountOnLaunch(): Promise<AccountSyncResult | null> {
  if (typeof window === 'undefined') return null
  const auth = getStoredAuth()
  useAuthState.getState().refresh()
  if (!auth) return null
  const before = usePlayer.getState().profile.id

  try {
    // playerId текущего устройства передаём, чтобы сервер слил гостевой профиль
    // этого устройства с аккаунтом (пока база была потеряна, устройство могло
    // наиграть «двойника» с тем же именем — теперь он вольётся в аккаунт)
    const res = await api.authAccount({ ...auth, mode: 'login', playerId: before })
    useAuthState.getState().setAuth(auth)
    await adoptIdentity(res)
    return {
      username: res.username,
      playerId: res.playerId,
      recovered: false,
      switched: res.playerId !== before,
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('Неверный пароль')) {
      // Сохранённый вход протух (пароль сменили на другом устройстве):
      // честно разлогиниваем — в Настройках сразу видно, что нужно войти заново.
      logoutAccount()
      return { username: auth.username, playerId: before, recovered: false, switched: false, stalePassword: true }
    }
    if (!msg.includes('не найден')) {
      // прочие сбои (сеть и т.п.) — не выходим из аккаунта, просто пропускаем авто-вход
      return null
    }
    // Аккаунта на сервере больше нет (удалён god-режимом либо база потерялась
    // несмотря на серверную защиту). Выходим в гостевой режим без воскрешения —
    // сервер — единственный источник правды, локальная копия не должна
    // пересоздавать аккаунт под профилем устройства.
    logoutAccount()
    return { username: auth.username, playerId: before, recovered: false, switched: false, deleted: true }
  }
}
