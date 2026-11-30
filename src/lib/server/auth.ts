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
 *   При входе гостевые профили-«двойники» с тем же именем сливаются в аккаунт.
 */
// ── Слияние гостевых дублей с аккаунтом при входе ────────────────────────────
// ПОЧЕМУ: когда серверная база терялась (деплой с перезаливкой), устройство на
// время оставалось «гостем» — сервер создавал свежий профиль с тем же отображаемым
// именем. После восстановления базы/входа в аккаунт получалось два профиля с одним
// именем («две бубочки галлины» в списках). При входе по имени+паролю все гостевые
// профили с тем же именем сливаются в аккаунт: друзья, переписка, булочки, лягушка
// и наигранные счётчики переезжают, дубль удаляется с надгробием.
//
// Мержим только СВОЙ дубль — профиль текущего устройства (playerId) либо молчащий
// больше трёх суток (брошенный). Чужой активный тёзку не трогаем.
async function mergeGuestDuplicates(accountId: string, username: string, currentDevicePlayerId?: string): Promise<number> {
  const guests = await db.playerStats.findMany({ where: { username: null } })
  const STALE_MS = 3 * 24 * 60 * 60 * 1000
  const dupes = guests.filter((g) => {
    if (g.id === accountId) return false
    if (normalizeUsername(g.name) !== username) return false
    const stale = Date.now() - g.lastSeen.getTime() > STALE_MS
    return g.id === currentDevicePlayerId || stale
  })
  let merged = 0
  for (const g of dupes) {
    try {
      // Друзья: обе стороны переносим на аккаунт (конфликт уникальности пары — дроп строки)
      const links = await db.friendLink.findMany({ where: { OR: [{ playerId: g.id }, { friendId: g.id }] } })
      for (const l of links) {
        const newPlayerId = l.playerId === g.id ? accountId : l.playerId
        const newFriendId = l.friendId === g.id ? accountId : l.friendId
        await db.friendLink.delete({ where: { id: l.id } }).catch(() => {})
        if (newPlayerId === newFriendId) continue // самодружба — не переносим
        await db.friendLink
          .upsert({
            where: { playerId_friendId: { playerId: newPlayerId, friendId: newFriendId } },
            create: { playerId: newPlayerId, friendId: newFriendId },
            update: {},
          })
          .catch(() => {})
      }
      // Переписка и заявки
      await db.friendMessage.updateMany({ where: { fromId: g.id }, data: { fromId: accountId } })
      await db.friendMessage.updateMany({ where: { toId: g.id }, data: { toId: accountId } })
      await db.friendRequest.deleteMany({ where: { OR: [{ fromId: g.id }, { toId: g.id }] } })
      // Булочки: переносим в конец склада аккаунта (индексы уникальны в паре с playerId)
      const buns = await db.galinasBun.findMany({ where: { playerId: g.id }, orderBy: { index: 'asc' } })
      if (buns.length > 0) {
        const maxIndex = await db.galinasBun.aggregate({ where: { playerId: accountId }, _max: { index: true } })
        let nextIndex = (maxIndex._max.index ?? 0) + 1
        for (const b of buns) {
          await db.galinasBun.update({ where: { id: b.id }, data: { playerId: accountId, index: nextIndex++ } }).catch(() => {})
        }
      }
      // Лягушка: у аккаунта мёртвая/нет — живая лягушка гостя ценнее
      const [accFrog, guestFrog] = await Promise.all([
        db.frogEscape.findUnique({ where: { playerId: accountId } }),
        db.frogEscape.findUnique({ where: { playerId: g.id } }),
      ])
      if (guestFrog) {
        if (!accFrog) {
          await db.frogEscape.update({ where: { playerId: g.id }, data: { playerId: accountId } })
        } else if (!accFrog.alive && guestFrog.alive) {
          await db.frogEscape.delete({ where: { playerId: accountId } }).catch(() => {})
          await db.frogEscape.update({ where: { playerId: g.id }, data: { playerId: accountId } })
        } else {
          await db.frogEscape.delete({ where: { playerId: g.id } }).catch(() => {})
        }
      }
      // Соперничества пары с гостем не переносим (пересоздадутся при следующей дуэли)
      await db.duelRivalry.deleteMany({ where: { OR: [{ aId: g.id }, { bId: g.id }] } })
      await db.duelRivalDay.deleteMany({ where: { OR: [{ aId: g.id }, { bId: g.id }] } })
      // Наигранные счётчики гостя прибавляем к аккаунту (это один человек, два профиля)
      // — ничего не теряется, если гость успел поиграть до слияния
      const acc = await db.playerStats.findUnique({ where: { id: accountId } })
      if (acc) {
        const accOwned = Array.isArray(acc.owned) ? (acc.owned as string[]) : []
        const guestOwned = Array.isArray(g.owned) ? (g.owned as string[]) : []
        const accUnits = Array.isArray(acc.unitsDone) ? (acc.unitsDone as string[]) : []
        const guestUnits = Array.isArray(g.unitsDone) ? (g.unitsDone as string[]) : []
        await db.playerStats.update({
          where: { id: accountId },
          data: {
            xp: acc.xp + g.xp,
            totalXp: acc.totalXp + g.totalXp,
            rating: acc.rating + g.rating,
            wins: acc.wins + g.wins,
            losses: acc.losses + g.losses,
            ties: acc.ties + g.ties,
            streak: Math.max(acc.streak, g.streak),
            bestStreak: Math.max(acc.bestStreak, g.bestStreak),
            bestSpeedrun: Math.max(acc.bestSpeedrun, g.bestSpeedrun),
            weeklyPoints: Math.max(acc.weeklyPoints, g.weeklyPoints),
            studyStreak: Math.max(acc.studyStreak, g.studyStreak),
            bestStudyStreak: Math.max(acc.bestStudyStreak, g.bestStudyStreak),
            bips: acc.bips + g.bips,
            bunsEarned: Math.max(acc.bunsEarned, g.bunsEarned),
            unitsCompleted: acc.unitsCompleted + g.unitsCompleted,
            wordsLearned: acc.wordsLearned + g.wordsLearned,
            owned: [...new Set([...accOwned, ...guestOwned])],
            unitsDone: [...new Set([...accUnits, ...guestUnits])],
            lastSeen: new Date(),
          },
        })
      }
      // Надгробие + удаление дубля (восстановления из бэкапов не будет — это дубль)
      await db.deletedAccount.upsert({ where: { id: g.id }, create: { id: g.id, username: '', name: g.name }, update: {} })
      await db.playerStats.delete({ where: { id: g.id } })
      merged++
      console.log(`[auth] гостевой дубль «${g.name}» (${g.id}) слит с аккаунтом «${username}» (${accountId})`)
    } catch (e) {
      console.error('[auth] слияние гостевого дубля не удалось:', e instanceof Error ? e.message : e)
    }
  }
  return merged
}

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
    // Сливаем гостевых «двойников» (профили устройств, созданные пока база была потеряна)
    await mergeGuestDuplicates(existing.id, username, params.playerId)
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
