import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { db } from '@/lib/db'
import { ensurePlayer } from './players'

// ─── Аккаунты игроков: один профиль на всех устройствах ──────────────────────
// Профиль игрока (PlayerStats) привязан к playerId. Раньше playerId генерировался
// в localStorage, поэтому каждое устройство получало отдельный прогресс.
// Теперь профиль можно закрепить за аккаунтом (имя + пароль): войдя с любого
// устройства, игрок продолжает со своего XP, бипок, булочек и ранга.
//
// Пароли хранятся как scrypt-хеш с индивидуальной солью. В localStorage клиент
// держит пару имя+пароль для тихого автоматического входа — это игра, а не банк.

export const USERNAME_MIN = 2
export const USERNAME_MAX = 20
export const PASSWORD_MIN = 4
export const PASSWORD_MAX = 64

export interface AuthError extends Error {
  status: number
}

function authError(message: string, status: number): AuthError {
  const err = new Error(message) as AuthError
  err.status = status
  return err
}

// Приводим имя к канонической форме: нижний регистр, схлопнутые пробелы.
// Хранится именно нормализованное имя — тогда «Вася» и «вася» — один аккаунт.
export function normalizeUsername(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

export function validateCredentials(username: string, password: string): string | null {
  const name = normalizeUsername(username)
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) {
    return `Имя игрока: от ${USERNAME_MIN} до ${USERNAME_MAX} символов`
  }
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name)) {
    return 'Имя может содержать буквы, цифры, пробел, точку, дефис и подчёркивание'
  }
  const passError = validatePassword(password)
  if (passError) return passError
  return null
}

// Пароль проверяем отдельно: смена пароля не должна требовать повторной валидации логина.
export function validatePassword(password: string): string | null {
  const pass = String(password ?? '')
  if (pass.length < PASSWORD_MIN || pass.length > PASSWORD_MAX) {
    return `Пароль: от ${PASSWORD_MIN} до ${PASSWORD_MAX} символов`
  }
  return null
}

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password.normalize('NFKC'), salt, 32).toString('hex')
  return { salt, hash }
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false
  const candidate = scryptSync(password.normalize('NFKC'), salt, 32)
  const expected = Buffer.from(expectedHash, 'hex')
  if (candidate.length !== expected.length) return false
  return timingSafeEqual(candidate, expected)
}

export interface AuthResult {
  playerId: string
  username: string
  name: string
  avatar: string
  created: boolean // true — аккаунт создан сейчас; false — вошли в существующий
}

/**
 * mode 'link' — закрепить аккаунт за профилем (создание аккаунта из Настроек).
 *   Имя занято + пароль совпал → возвращаем существующий аккаунт (это вход).
 *   Имя занято + пароль не совпал → отказ: имя принадлежит другому игроку.
 *   Имя свободно → создаём аккаунт у текущего playerId (прогресс остаётся на месте).
 * mode 'login' — вход с нового устройства: только по точной паре имя+пароль.
 */
export async function authAccount(params: {
  username: string
  password: string
  mode: 'login' | 'link'
  playerId?: string
  name?: string
  avatar?: string
}): Promise<AuthResult> {
  const username = normalizeUsername(params.username)
  const password = String(params.password ?? '')
  const invalid = validateCredentials(username, password)
  if (invalid) throw authError(invalid, 400)

  const existing = await db.playerStats.findUnique({ where: { username } })
  if (params.mode === 'login') {
    if (!existing) {
      throw authError('Аккаунт с таким именем не найден', 404)
    }
    if (!verifyPassword(password, existing.passwordSalt, existing.passwordHash)) {
      throw authError('Неверный пароль', 401)
    }
    await db.playerStats.update({ where: { id: existing.id }, data: { lastSeen: new Date() } })
    return { playerId: existing.id, username, name: existing.name, avatar: existing.avatar, created: false }
  }

  // mode 'link'
  if (existing) {
    // Имя уже занято: совпадёт пароль — это вход в тот самый аккаунт
    if (verifyPassword(password, existing.passwordSalt, existing.passwordHash)) {
      await db.playerStats.update({ where: { id: existing.id }, data: { lastSeen: new Date() } })
      return { playerId: existing.id, username, name: existing.name, avatar: existing.avatar, created: false }
    }
    throw authError('Это имя уже занято другим игроком. Войдите в аккаунт или выберите другое имя.', 409)
  }

  const playerId = String(params.playerId ?? '').trim()
  if (!playerId) throw authError('playerId обязателен для создания аккаунта', 400)
  const { stats } = await ensurePlayer({ id: playerId, name: params.name, avatar: params.avatar })
  // Защита от молчаливого переименования аккаунта: профиль уже привязан к другому
  // логину — перезаписывать username нельзя (иначе настоящий логин затирается и
  // владелец теряет доступ к аккаунту). Тот же логин + верный пароль обработан
  // выше (ветка existing), сюда попадают только попытки переименовать.
  if (stats.username && stats.username !== username) {
    throw authError(
      `Этот профиль уже привязан к аккаунту «${stats.username}». Войдите в него по имени и паролю, либо нажмите «Начать с чистого профиля» — устройство получит новый профиль, а старый аккаунт останется на сервере.`,
      409,
    )
  }
  const { salt, hash } = hashPassword(password)
  const updated = await db.playerStats.update({
    where: { id: stats.id },
    data: { username, passwordHash: hash, passwordSalt: salt, lastSeen: new Date() },
  })
  return { playerId: updated.id, username, name: updated.name, avatar: updated.avatar, created: true }
}
