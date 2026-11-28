'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type FriendDto, type PlayerListItem } from '@/lib/api'
import { DEFAULT_NAV_BUTTONS, usePlayer } from '@/lib/player'
import { isImageAvatar } from '@/lib/shop'
import { useToast } from '@/hooks/use-toast'
import { AvatarView } from './player-avatar'
import { PlayerProfileDialog } from './buns-section'
import { Loader2, UserPlus, X } from 'lucide-react'

// ─── Панель «знакомы?» ────────────────────────────────────────────────────────
// Плавающая панель над панелью задач (открывается пилюлей-лягушкой справа от
// Настроек). Внутри:
//   • Друзья — кто онлайн («лампочка»), был(а) N времени назад, чем занят
//     («играет в Побег», «учит юнит 2…»), добавление по логину, удаление;
//   • Все игроки сервера — тот же статус, добавление/удаление из друзей;
//   • КЛИК ПО ИГРОКУ → панель профиля со статами, как из таблицы лидеров.
// Обновление «оптимально быстро»: пока панель открыта, друзья перечитываются
// каждые 10 секунд, все игроки — каждые 15; статус онлайна сервер считает из
// lastSeen (окно 3 минуты), поэтому «человек зашёл» видно почти сразу.

// Иконка активности по ключу (совпадает с useActivity)
const ACTIVITY_ICONS: Record<string, string> = {
  frog: '🐸',
  study: '📚',
  duel: '⚔️',
  broccoli: '🥦',
  quiz: '🧠',
}

// «был(а) N назад» по ISO-штампу lastSeen: клиент считает сам, сервер гоняет только дату
export function lastSeenText(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 'давно не заходил(а)'
  const diff = Date.now() - t
  if (diff <= 0) return 'онлайн' // часы разошлись — считаем, что только что был
  const min = Math.floor(diff / 60_000)
  if (min < 1) return 'только что'
  if (min < 60) return `был(а) ${min} мин назад`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `был(а) ${hours} ч назад`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'был(а) вчера'
  if (days < 7) return `был(а) ${days} дн. назад`
  // Старше недели — просто дата
  return `был(а) ${new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`
}

// ─── Глобальная лампочка пилюли «знакомы?» ───────────────────────────────────
// Пока приложение открыто, раз в 15 секунд уточняем, сколько друзей онлайн —
// пилюля загорается в пределах одного полла после входа друга.
export function useFriendsOnline(playerId: string): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!playerId) return
    let alive = true
    const tick = () => {
      // В фоне не опрашиваем: вкладка всё равно не видна
      if (document.visibilityState !== 'visible') return
      api
        .friends(playerId)
        .then((res) => {
          if (alive) setCount(res.friends.filter((f) => f.online).length)
        })
        .catch(() => undefined) // сеть моргнула — следующий тик повторит
    }
    tick()
    const timer = window.setInterval(tick, 15_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [playerId])
  return count
}

// ─── Строка игрока (общая для «Друзей» и «Все игроки») ────────────────────────
interface PlayerRowProps {
  id: string
  name: string
  avatar: string
  online: boolean
  lastSeen: string
  activityKey: string
  activityLabel: string
  activityFresh: boolean
  isTest?: boolean
  onOpen: () => void
  action?: React.ReactNode // справа: крестик удаления / плюс добавления
}

function PlayerRow({
  id,
  name,
  avatar,
  online,
  lastSeen,
  activityKey,
  activityLabel,
  activityFresh,
  isTest,
  onOpen,
  action,
}: PlayerRowProps) {
  void id // id используется родителем для action; здесь нужен только key
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-orange-50 bg-white px-3 py-2 transition hover:bg-orange-50/60">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Открыть профиль игрока ${name}`}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="relative shrink-0">
          <span className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-orange-50 text-2xl" aria-hidden>
            <AvatarView avatar={avatar} fill={isImageAvatar(avatar)} />
          </span>
          {/* Лампочка онлайна: горит зелёным и пульсирует, тусклая — офлайн */}
          <span
            aria-hidden
            className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${
              online ? 'animate-pulse bg-emerald-500 shadow-[0_0_6px_1px_rgba(16,185,129,0.7)]' : 'bg-gray-300'
            }`}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-black text-gray-900">{name}</span>
            {isTest && (
              <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-400">тест</span>
            )}
          </span>
          <span className="mt-0.5 block text-[11px] font-bold">
            {online ? (
              <span className="inline-flex items-center gap-1 text-emerald-600">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
                сейчас онлайн
              </span>
            ) : (
              <span className="text-gray-400">{lastSeenText(lastSeen)}</span>
            )}
          </span>
          {activityFresh && activityLabel && (
            <span className="mt-1 block">
              <span
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-600"
                title={activityLabel}
              >
                <span aria-hidden>{ACTIVITY_ICONS[activityKey] ?? '✨'}</span>
                <span className="truncate">{activityLabel}</span>
              </span>
            </span>
          )}
        </span>
      </button>
      {action}
    </li>
  )
}

interface FriendsPanelProps {
  open: boolean
  onClose: () => void
}

export function FriendsPanel({ open, onClose }: FriendsPanelProps) {
  const { toast } = useToast()
  const playerId = usePlayer((s) => s.profile.id)
  const friendsLabel = usePlayer((s) => s.settings.navButtons.friends?.label ?? DEFAULT_NAV_BUTTONS.friends.label)
  const [friends, setFriends] = useState<FriendDto[] | null>(null)
  const [players, setPlayers] = useState<PlayerListItem[] | null>(null)
  const [login, setLogin] = useState('')
  const [adding, setAdding] = useState(false)
  const [viewId, setViewId] = useState<string | null>(null)
  const [viewOpen, setViewOpen] = useState(false)

  const openProfile = useCallback((id: string) => {
    setViewId(id)
    setViewOpen(true)
  }, [])

  // Загрузка + быстрый полл, пока панель открыта
  useEffect(() => {
    if (!open || !playerId) return
    let alive = true
    const loadFriends = () =>
      api
        .friends(playerId)
        .then((res) => {
          if (alive) setFriends(res.friends)
        })
        .catch(() => {
          if (alive) setFriends((cur) => cur ?? []) // сеть моргнула — ждём полла
        })
    const loadPlayers = () =>
      api
        .players(playerId)
        .then((res) => {
          if (alive) setPlayers(res.players)
        })
        .catch(() => {
          if (alive) setPlayers((cur) => cur ?? null)
        })
    loadFriends()
    loadPlayers()
    const friendsTimer = window.setInterval(loadFriends, 10_000)
    const playersTimer = window.setInterval(loadPlayers, 15_000)
    return () => {
      alive = false
      window.clearInterval(friendsTimer)
      window.clearInterval(playersTimer)
    }
  }, [open, playerId])

  const patchPlayer = (id: string, patch: { isFriend?: boolean }) => {
    setPlayers((cur) => (cur ? cur.map((p) => (p.id === id ? { ...p, ...patch } : p)) : cur))
  }

  const addFriend = async (usernameRaw?: string) => {
    const username = (usernameRaw ?? login).trim()
    if (!username || adding || !playerId) return
    setAdding(true)
    try {
      const res = await api.addFriend(playerId, username)
      setFriends((cur) => {
        const list = (cur ?? []).filter((f) => f.id !== res.friend.id)
        return [res.friend, ...list]
      })
      patchPlayer(res.friend.id, { isFriend: true })
      setLogin('')
      toast({ title: 'Друг добавлен', description: `${res.friend.name} — теперь видно, кто онлайн и чем занят` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось добавить друга',
        variant: 'destructive',
      })
    } finally {
      setAdding(false)
    }
  }

  const removeFriend = async (f: { id: string; name: string }) => {
    if (!playerId) return
    try {
      await api.removeFriend(playerId, f.id)
      setFriends((cur) => (cur ? cur.filter((x) => x.id !== f.id) : cur))
      patchPlayer(f.id, { isFriend: false })
      toast({ title: 'Друг удалён', description: `${f.name} убран из списка` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось удалить друга',
        variant: 'destructive',
      })
    }
  }

  if (!open) return null

  const onlineCount = friends?.filter((f) => f.online).length ?? 0
  const others = players?.filter((p) => !p.isFriend) ?? []
  const friendIds = new Set((friends ?? []).map((f) => f.id))

  return (
    <div
      role="dialog"
      aria-label={`Панель ${friendsLabel}`}
      className="fixed inset-x-2 bottom-[72px] z-50 sm:inset-x-auto sm:right-3 sm:w-[380px]"
      style={{ bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="nice-scroll max-h-[68vh] overflow-y-auto rounded-3xl border border-orange-100 bg-white p-4 shadow-[0_18px_60px_-12px_rgba(0,0,0,0.35)]">
        {/* Шапка: лягушка + имя кнопки + счётчик онлайна + закрыть */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-2 text-base font-black text-gray-900">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-900 text-xl text-white" aria-hidden>
              🐸
            </span>
            <span className="truncate">{friendsLabel}</span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
                onlineCount > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-400'
              }`}
            >
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full ${onlineCount > 0 ? 'animate-pulse bg-emerald-500' : 'bg-gray-300'}`}
              />
              {onlineCount} онлайн
            </span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="shrink-0 rounded-full p-1.5 text-gray-400 transition hover:bg-orange-50 hover:text-gray-600"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {/* Добавление друга по логину: Enter тоже работает */}
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void addFriend()
          }}
        >
          <Input
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder="логин друга"
            maxLength={24}
            aria-label="Логин друга"
            className="h-10 min-w-0 flex-1 rounded-2xl"
          />
          <Button
            type="submit"
            disabled={!login.trim() || adding}
            className="h-10 shrink-0 rounded-2xl bg-teal-500 font-black hover:bg-teal-600 disabled:opacity-40"
          >
            {adding ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <UserPlus className="mr-1 h-4 w-4" />} Добавить
          </Button>
        </form>

        {/* Друзья */}
        {friends === null ? (
          <div className="grid place-items-center py-5 text-teal-500">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <ul className="space-y-1.5">
            {friends.length === 0 && (
              <li className="rounded-2xl bg-teal-50/60 px-3 py-2.5 text-center text-xs font-semibold text-teal-800">
                Пока никого. Добавьте друга по логину или нажмите «+» в списке всех игроков.
              </li>
            )}
            {friends.map((f) => (
              <PlayerRow
                key={f.id}
                id={f.id}
                name={f.name}
                avatar={f.avatar}
                online={f.online}
                lastSeen={f.lastSeen}
                activityKey={f.activityKey}
                activityLabel={f.activityLabel}
                activityFresh={f.activityFresh}
                onOpen={() => openProfile(f.id)}
                action={
                  <button
                    type="button"
                    onClick={() => void removeFriend(f)}
                    aria-label={`Удалить из друзей ${f.name}`}
                    title={`Удалить ${f.name} из друзей`}
                    className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                }
              />
            ))}
          </ul>
        )}

        {/* Все игроки: клик — профиль со статами как в топе, «+» — добавить в друзья */}
        <h3 className="mb-1.5 mt-4 text-xs font-black uppercase tracking-wide text-gray-400">Все игроки</h3>
        {players === null ? (
          <div className="grid place-items-center py-4 text-teal-500">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : others.length === 0 ? (
          <p className="py-2 text-center text-xs font-semibold text-gray-400">Других игроков пока нет</p>
        ) : (
          <ul className="space-y-1.5">
            {others.map((p) => (
              <PlayerRow
                key={p.id}
                id={p.id}
                name={p.name}
                avatar={p.avatar}
                online={p.online}
                lastSeen={p.lastSeen}
                activityKey={p.activityKey}
                activityLabel={p.activityLabel}
                activityFresh={p.activityFresh}
                isTest={p.isTest}
                onOpen={() => openProfile(p.id)}
                action={
                  <button
                    type="button"
                    onClick={() => void addFriend(p.name)}
                    aria-label={`Добавить в друзей ${p.name}`}
                    title={`Добавить ${p.name} в друзья`}
                    className="shrink-0 rounded-full bg-teal-50 p-1.5 text-teal-600 transition hover:bg-teal-100 hover:text-teal-700"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden />
                  </button>
                }
              />
            ))}
          </ul>
        )}
        {players && players.length > 0 && friendIds.size > 0 && (
          <p className="mt-2 text-center text-[11px] font-semibold text-gray-300">
            Друзья показаны в списке выше
          </p>
        )}
      </div>

      {/* Профиль игрока со статами — тот же компонент, что открывается из «Топа» */}
      <PlayerProfileDialog playerId={viewId} open={viewOpen} onOpenChange={setViewOpen} />
    </div>
  )
}
