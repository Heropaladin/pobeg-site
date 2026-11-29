'use client'

// ─── Бэкап друзей и переписки в localStorage ──────────────────────────────────
// Каждый деплой пересоздаёт серверную базу: друзья (FriendLink) и вся переписка
// (FriendMessage) исчезали НАВСЕГДА — статистику/булочки/контент клиент умеет
// возвращать из localStorage, а соц-данные до сих пор не умел.
//
// Решение — снапшоты как у stats-backup/content-backup:
// 1. Каждое успешное обновление списка друзей и открытие чата пишет снапшот:
//    друзья — список id друзей; переписка — последние сообщения каждого диалога.
//    При ЖИВОЙ базе (эпоха та же) снапшот заменяется серверным (удаление друга —
//    честное, не «воскресает»); при смене эпохи — объединяется со старым
//    (сервер после деплоя пуст, всё ценное из прежнего снапшота сохраняем).
// 2. При старте приложения сверяем эпоху: сменилась — отправляем снапшот на
//    /api/player/social/restore (сервер вставляет только недостающее).
//
// Всё хранится ПО ИГРОКУ: на одном устройстве могут по очереди входить разные
// аккаунты — чужие друзья/переписку смешивать нельзя.

import { api } from './api'

const SOCIAL_KEY = 'galina:social-v1'

export interface SocialMessageBackup {
  id: string
  fromId: string
  toId: string
  text: string
  createdAt: string
  editedAt: string | null
  replyToId: string // '' — цитаты нет
}

interface SocialPlayerBackup {
  friends: { friendId: string; createdAt: string }[]
  chats: Record<string, SocialMessageBackup[]> // peerId → сообщения (старые сверху)
  friendsEpoch: string // эпоха на момент последнего снапшота друзей
  chatsEpoch: string // эпоха на момент последнего снапшота переписки
  updatedAt: string
}

interface SocialBackup {
  v: 1
  epoch: string // эпоха последнего успешного restore/первого запуска
  players: Record<string, SocialPlayerBackup>
}

const MAX_PEERS = 30 // сколько диалогов храним (по свежести)
const MAX_MESSAGES_PER_PEER = 100 // сколько сообщений диалога (как отдаёт сервер)

function readRaw(): SocialBackup | null {
  try {
    const raw = window.localStorage.getItem(SOCIAL_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SocialBackup
    if (!parsed || parsed.v !== 1 || typeof parsed.players !== 'object' || !parsed.players) return null
    return { v: 1, epoch: String(parsed.epoch ?? ''), players: parsed.players }
  } catch {
    return null
  }
}

function writeRaw(backup: SocialBackup): void {
  try {
    window.localStorage.setItem(SOCIAL_KEY, JSON.stringify(backup))
  } catch {
    // localStorage недоступен/переполнен — играем без бэкапа
  }
}

function playerOf(backup: SocialBackup, playerId: string): SocialPlayerBackup {
  const existing = backup.players[playerId]
  if (existing) return existing
  return { friends: [], chats: {}, friendsEpoch: '', chatsEpoch: '', updatedAt: '' }
}

// Объединение списков друзей при смене эпохи: всё ценное из обоих списков.
function unionFriends(
  a: { friendId: string; createdAt: string }[],
  b: { friendId: string; createdAt: string }[],
): { friendId: string; createdAt: string }[] {
  const map = new Map<string, { friendId: string; createdAt: string }>()
  for (const f of [...a, ...b]) {
    if (!f?.friendId) continue
    const old = map.get(f.friendId)
    if (!old || (f.createdAt && (!old.createdAt || f.createdAt < old.createdAt))) {
      map.set(f.friendId, { friendId: f.friendId, createdAt: f.createdAt || old?.createdAt || '' })
    }
  }
  return [...map.values()]
}

// Объединение переписки: по id, при конфликте — более длинный текст (правка).
function mergeMessages(
  a: SocialMessageBackup[],
  b: SocialMessageBackup[],
): SocialMessageBackup[] {
  const map = new Map<string, SocialMessageBackup>()
  for (const m of [...a, ...b]) {
    if (!m || !m.fromId || !m.toId || !m.text) continue
    const key = m.id || `${m.fromId}|${m.toId}|${m.createdAt}`
    const old = map.get(key)
    if (!old || m.text.length > old.text.length) map.set(key, m)
  }
  return [...map.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt)).slice(-MAX_MESSAGES_PER_PEER)
}

// ── Снапшот списка друзей (вызывается из api.friends после каждого ответа) ────
export function captureFriendsBackup(playerId: string, friends: { id: string }[], epoch: string): void {
  if (!playerId || typeof window === 'undefined') return
  try {
    const backup = readRaw() ?? { v: 1 as const, epoch: '', players: {} }
    const p = playerOf(backup, playerId)
    const now = new Date().toISOString()
    const serverList = friends.filter((f) => f?.id).map((f) => ({ friendId: f.id, createdAt: '' }))
    if (p.friendsEpoch && epoch && p.friendsEpoch !== epoch) {
      // Сервер пересоздавался после прошлого снапшота — берём всё ценное
      p.friends = unionFriends(p.friends, serverList)
    } else {
      // Живая база: сервер авторитетен (удаление друга — честное)
      p.friends = serverList
    }
    p.friendsEpoch = epoch || p.friendsEpoch
    p.updatedAt = now
    backup.players[playerId] = p
    writeRaw(backup)
  } catch {
    // бэкап не критичен
  }
}

// ── Снапшот переписки (вызывается из api.chat после каждого ответа) ───────────
export function captureChatBackup(
  playerId: string,
  peerId: string,
  messages: {
    id: string
    fromId: string
    mine: boolean
    text: string
    createdAt: string
    editedAt: string | null
    replyTo: { id: string } | null
  }[],
  epoch: string,
): void {
  if (!playerId || !peerId || typeof window === 'undefined') return
  try {
    const backup = readRaw() ?? { v: 1 as const, epoch: '', players: {} }
    const p = playerOf(backup, playerId)
    const now = new Date().toISOString()
    const serverMsgs: SocialMessageBackup[] = messages
      .filter((m) => m && m.text && m.createdAt)
      .map((m) => ({
        id: m.id,
        fromId: m.fromId,
        toId: m.fromId === playerId ? peerId : playerId,
        text: m.text.slice(0, 1000),
        createdAt: m.createdAt,
        editedAt: m.editedAt ?? null,
        replyToId: m.replyTo?.id ?? '',
      }))
    const prev = p.chats[peerId]
    if (p.chatsEpoch && epoch && p.chatsEpoch !== epoch) {
      p.chats[peerId] = mergeMessages(prev ?? [], serverMsgs)
    } else {
      // Живая база: сервер авторитетен (правки/удаления честные)
      p.chats[peerId] = serverMsgs
    }
    p.chatsEpoch = epoch || p.chatsEpoch
    p.updatedAt = now

    // Ограничиваем число хранимых диалогов (по свежести обновления)
    const entries = Object.entries(p.chats)
    if (entries.length > MAX_PEERS) {
      entries.sort((a, b) => {
        const lastA = a[1][a[1].length - 1]?.createdAt ?? ''
        const lastB = b[1][b[1].length - 1]?.createdAt ?? ''
        return lastB.localeCompare(lastA)
      })
      p.chats = Object.fromEntries(entries.slice(0, MAX_PEERS))
    }

    backup.players[playerId] = p
    writeRaw(backup)
  } catch {
    // бэкап не критичен
  }
}

// Дописать одно отправленное/отредактированное сообщение в бэкап сразу после
// успешного POST/PATCH: сообщение, отправленное прямо перед деплоем, не потеряется.
export function captureChatBackupOne(
  playerId: string,
  peerId: string,
  message: {
    id: string
    fromId: string
    text: string
    createdAt: string
    editedAt?: string | null
    replyTo?: { id: string } | null
  },
): void {
  if (!playerId || !peerId || typeof window === 'undefined') return
  try {
    const backup = readRaw() ?? { v: 1 as const, epoch: '', players: {} }
    const p = playerOf(backup, playerId)
    const msg: SocialMessageBackup = {
      id: message.id,
      fromId: message.fromId,
      toId: message.fromId === playerId ? peerId : playerId,
      text: String(message.text ?? '').slice(0, 1000),
      createdAt: message.createdAt,
      editedAt: message.editedAt ?? null,
      replyToId: message.replyTo?.id ?? '',
    }
    const list = p.chats[peerId] ?? []
    const idx = list.findIndex((m) => m.id === msg.id)
    if (idx >= 0) list[idx] = { ...list[idx], ...msg }
    else list.push(msg)
    p.chats[peerId] = list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-MAX_MESSAGES_PER_PEER)
    p.updatedAt = new Date().toISOString()
    backup.players[playerId] = p
    writeRaw(backup)
  } catch {
    // бэкап не критичен
  }
}

export function readSocialBackup(playerId: string): SocialPlayerBackup | null {
  if (!playerId || typeof window === 'undefined') return null
  const backup = readRaw()
  if (!backup) return null
  const p = backup.players[playerId]
  if (!p) return null
  return { ...p, friends: Array.isArray(p.friends) ? p.friends : [], chats: p.chats ?? {} }
}

// Запомнить эпоху при первом запуске (снапшотов ещё нет — фиксируем точку отсчёта)
export function noteSocialEpoch(epoch: string): void {
  if (!epoch || typeof window === 'undefined') return
  const backup = readRaw()
  if (backup && backup.epoch === epoch) return
  writeRaw({ v: 1, epoch, players: backup?.players ?? {} })
}

export interface SocialRestoreReport {
  restored: boolean
  friends: number
  messages: number
}

let restoreInFlight: Promise<SocialRestoreReport | null> | null = null

// Восстановить друзей и переписку, если база пересоздавалась (эпоха сменилась).
// Вызывается при старте приложения; параллельные вызовы схлопываются в один.
export async function restoreSocial(playerId: string): Promise<SocialRestoreReport | null> {
  if (!playerId || typeof window === 'undefined') return null
  if (restoreInFlight) return restoreInFlight
  restoreInFlight = (async (): Promise<SocialRestoreReport | null> => {
    const backup = readRaw()
    if (!backup) {
      // Снапшота ещё нет — фиксируем текущую эпоху как точку отсчёта
      try {
        const { epoch } = await api.getDbEpoch()
        noteSocialEpoch(epoch)
      } catch {
        // сервер недоступен — попробуем при следующем запуске
      }
      return null
    }

    let epoch = ''
    try {
      const res = await api.getDbEpoch()
      epoch = String(res.epoch ?? '')
    } catch {
      return null // сервер недоступен — попробуем при следующем запуске
    }
    if (!epoch) return null

    const p = backup.players[playerId]
    if (!p) {
      writeRaw({ v: 1, epoch, players: backup.players })
      return null // этому игроку восстанавливать нечего
    }

    const dbReset = Boolean(backup.epoch) && backup.epoch !== epoch
    if (!dbReset) {
      // База живая — отметим эпоху (для свежесозданного бэкапа)
      if (backup.epoch !== epoch) writeRaw({ v: 1, epoch, players: backup.players })
      return null
    }

    // База пересоздавалась: собираем друзей и ВСЕ сообщения всех диалогов
    const messages: SocialMessageBackup[] = []
    for (const list of Object.values(p.chats)) {
      if (Array.isArray(list)) messages.push(...list)
    }
    try {
      const res = await api.socialRestore({
        playerId,
        friends: p.friends,
        messages: messages.slice(-500),
      })
      // Успех: запоминаем новую эпоху, чтобы не восстанавливать повторно
      writeRaw({ v: 1, epoch: String(res.dbEpoch ?? epoch), players: backup.players })
      return { restored: true, friends: res.friends, messages: res.messages }
    } catch {
      // Не удалось — снапшот сохранён, повторим при следующем запуске
      return null
    }
  })()
  try {
    return await restoreInFlight
  } finally {
    restoreInFlight = null
  }
}
