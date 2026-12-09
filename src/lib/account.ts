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
  // Основное хранилище — localStorage; если пара была спасена в sessionStorage
  // (fallback saveAuth при недоступном localStorage) — читаем оттуда.
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = store.getItem(AUTH_KEY)
      if (!raw) continue
      const parsed = JSON.parse(raw) as StoredAuth
      if (!parsed || typeof parsed.username !== 'string' || typeof parsed.password !== 'string') continue
      if (!parsed.username || !parsed.password) continue
      return { username: parsed.username, password: parsed.password }
    } catch {
      // битая JSON-запись или недоступный store — пробуем следующий
    }
  }
  return null
}

/**
 * Сохранить пару входа. НЕ глотаем ошибки молча (раньше при недоступном
 * localStorage сессия терялась незаметно: страница перезагрузилась —
 * и игрок внезапно гость). Стратегия:
 *   1) localStorage — основной (переживает закрытие браузера);
 *   2) sessionStorage — фолбэк (переживает перезагрузку вкладки);
 *   3) память стора — последний рубеж (аккаунт жив, пока жива вкладка).
 * Возвращает true, если пара сохранена на диск, false — только в памяти.
 */
export function saveAuth(auth: StoredAuth): boolean {
  const payload = JSON.stringify({ username: auth.username, password: auth.password })
  try {
    window.localStorage.setItem(AUTH_KEY, payload)
    return true
  } catch (e) {
    console.warn('[auth] localStorage недоступен (приватный режим/переполнен) — пробую sessionStorage:', e)
  }
  try {
    window.sessionStorage.setItem(AUTH_KEY, payload)
    console.warn('[auth] вход сохранён в sessionStorage (fallback): после закрытия вкладки потребуется повторный вход')
    return true
  } catch (e) {
    console.error('[auth] не удалось сохранить вход даже в sessionStorage:', e)
  }
  // Последний рубеж: держим пару в реактивном сторе — сессия не потеряется,
  // пока открыта вкладка, а в Настройках видно, что вход не сохранён на диск.
  useAuthState.getState().setAuth({ username: auth.username, password: auth.password })
  return false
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
// ЗАЩИТА ЛОКАЛЬНЫХ ДАННЫХ: перезаписываем локальный профиль/прогресс ТОЛЬКО
// по валидному ответу сервера. Ошибка сети, сбой сервера или пустые/чужие
// данные локальное состояние НЕ трогают — никакой «пересинхронизации в ноль».
async function adoptIdentity(res: { playerId: string; name: string; avatar: string }): Promise<void> {
  const state = usePlayer.getState()
  if (!res || typeof res.playerId !== 'string' || res.playerId.length === 0) {
    // Сервер не смог подтвердить личность — локальный профиль остаётся как был.
    console.warn('[auth] сервер вернул пустой playerId — локальный профиль не тронут')
    return
  }
  const patch: { id?: string; name?: string; avatar?: string } = {}
  if (res.playerId !== state.profile.id) {
    patch.id = res.playerId
    if (res.name) patch.name = res.name
    if (res.avatar) patch.avatar = res.avatar
  } else if (res.name && res.name !== state.profile.name) {
    patch.name = res.name
  }
  if (Object.keys(patch).length > 0) state.updateProfile(patch)

  // Сразу подтягиваем серверный прогресс (XP, бипки, булочки, ранг),
  // чтобы вкладки показывали данные аккаунта, а не пустой гостевой профиль.
  const fresh = usePlayer.getState().profile
  try {
    const server = await api.playerState({ id: fresh.id, name: fresh.name, avatar: fresh.avatar })
    const stats = server?.stats
    // Пустые или ЧУЖИЕ данные не перезаписывают локальный прогресс:
    // stats обязаны существовать, быть численными и принадлежать тому же playerId.
    const statsValid =
      !!stats &&
      typeof stats.totalXp === 'number' && Number.isFinite(stats.totalXp) &&
      typeof stats.id === 'string' && stats.id === fresh.id
    if (!statsValid) {
      console.warn('[auth] сервер вернул пустую/чужую статистику — локальный прогресс не перезаписан')
      return
    }
    applyServerStats(stats)
    usePlayer.getState().updateProfile({ name: stats.name || fresh.name, avatar: stats.avatar || fresh.avatar })
  } catch (e) {
    // Сеть/сервер моргнули — оставляем локальные данные как есть; вкладки
    // подтянутся сами при следующем успешном playerState.
    console.warn('[auth] серверный прогресс не подтянут (сеть/сервер) — локальные данные сохранены:', e)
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
  let res: AuthResult
  try {
    res = await api.authAccount({
      username: params.username,
      password: params.password,
      mode: params.mode,
      playerId: profile.id,
      name: profile.name,
      avatar: profile.avatar,
    })
  } catch (e) {
    // Сетевые сбои превращаются в «Неверный пароль»? Нет — честно называем
    // причину: браузер отдаёт «Failed to fetch» / «Load failed» / таймаут,
    // и игрок должен понять, что проблема в связи, а не в пароле.
    const msg = e instanceof Error ? e.message : String(e)
    if (/failed to fetch|networkerror|load failed|terminated|aborted|долго не отвечает/i.test(msg)) {
      throw new Error('Нет связи с сервером — проверьте интернет и попробуйте ещё раз (пароль здесь ни при чём)')
    }
    throw e
  }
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
