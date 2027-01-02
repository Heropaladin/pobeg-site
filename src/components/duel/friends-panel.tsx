'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToastAction } from '@/components/ui/toast'
import { api, type ChatMessageDto, type FriendDto, type FriendRequestDto, type PlayerListItem } from '@/lib/api'
import { DEFAULT_NAV_BUTTONS, usePlayer } from '@/lib/player'
import { isImageAvatar } from '@/lib/shop'
import { useToast } from '@/hooks/use-toast'
import { AvatarView } from './player-avatar'
import { PlayerProfileDialog } from './buns-section'
import { ArrowLeft, Check, ChevronDown, Clock, Loader2, Maximize2, MessageCircle, Minimize2, Pencil, Reply, Send, Trash2, UserPlus, X } from 'lucide-react'
import { isGodAccount, useGodMode } from '@/lib/god-mode'
import { useAuthState } from '@/lib/account'
import { sfx } from '@/lib/sound'

// ─── Панель «знакомы?» ────────────────────────────────────────────────────────
// Плавающая панель над панелью задач (открывается пилюлей-лягушкой справа от
// Настроек). Внутри:
//   • Заявки — входящие заявки в друзья: принять / отклонить. О новой заявке
//     player узнаёт по уведомлению-тосту и красному бейджу на пилюле;
//   • Друзья — ЕДИНЫЙ список: друг онлайн («лампочка»), был(а) N времени назад,
//     чем занят, чат (💬) и удаление. ДРУЗЬЯ И ЖОПЫ ОБЪЕДИНЕНЫ: попавший в
//     список «Жопа» автоматически становится другом и помечен бейджем-жабой
//     «жопа» У ОБОИХ (и владелец видит жертву, и жертва владельца);
//   • «Будешь моей жопой?» — входящие jopa-заявки: у жертвы две кнопки (✓ и ✗),
//     но выбор фиктивный — ЛЮБОЙ ответ добавляет её в список зовущего И В
//     ДРУЗЬЯ (автоматически), и приносит тост «Как будто у тебя был выбор...»;
//   • Все игроки — «+» заявка в друзья, жаба — послать «Будешь моей жопой?»;
//   • КЛИК ПО ИГРОКУ → панель профиля со статами, как из таблицы лидеров.
// Обновление «оптимально быстро»: пока панель открыта, друзья перечитываются
// каждые 10 секунд, чат — каждые 4; статус онлайна сервер считает из lastSeen
// (окно 3 минуты), поэтому «человек зашёл» видно почти сразу.

// Иконка активности по ключу (совпадает с useActivity)
const ACTIVITY_ICONS: Record<string, string> = {
  frog: '🐸',
  study: '📚',
  duel: '⚔️',
  broccoli: '🥦',
  quiz: '🧠',
  chat: '💬',
}

// Иконка-жаба из ЖОПА-бейджа: кнопки «Будешь моей жопой?» и значок списка
const JOPA_ICON = '/jopa-icon.png'

// id собеседника, чей чат открыт ПРЯМО СЕЙЧАС. Глобальный поллер уведомлений
// (useFriendsBadge) сверяется с ним: новые сообщения из открытого чата не
// «звенят» дважды — в самой ленте звучит короткий тихий «тик» (sfx.notifySoft).
let activeChatPeerId: string | null = null

// Свёрнутый режим панели (localStorage): видно ТОЛЬКО «Друзья» и «Жопы», а окно
// сжимается до размера, где помещаются все строки (2 строки — на 2 строки).
const COMPACT_KEY = 'galina:friends-compact'

function readCompactPreference(): boolean {
  try {
    return window.localStorage.getItem(COMPACT_KEY) === '1'
  } catch {
    return false
  }
}

function writeCompactPreference(value: boolean): void {
  try {
    window.localStorage.setItem(COMPACT_KEY, value ? '1' : '0')
  } catch {
    // приватный режим — запоминать не обязательно
  }
}

// ── Клик по уведомлению ──
// Тост «новое сообщение» открывает диалог с автором, тост «заявка в друзья» —
// панель «знакомы?». Реализация через window-события: тост живёт в хуке бейджа,
// а панель открывает App (владелец state-а). Корневой App слушает оба события.
export function dispatchOpenFriendsPanel(): void {
  window.dispatchEvent(new CustomEvent('galina:open-friends'))
}
export function dispatchOpenFriendsChat(peerId: string): void {
  window.dispatchEvent(new CustomEvent('galina:open-friends-chat', { detail: { peerId } }))
}
// Клик по уведомлению о заявке: панель разворачивается (даже если была свернута
// до списка друзей) — сразу видно, кто приглашает, с кнопками принять/отклонить
export function dispatchShowFriendRequests(): void {
  window.dispatchEvent(new CustomEvent('galina:friends-show-requests'))
  window.dispatchEvent(new CustomEvent('galina:open-friends'))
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

// ─── Бейдж пилюли «знакомы?» ──────────────────────────────────────────────────
// Пока приложение открыто, раз в 15 секунд уточняем друзей/заявки/чат:
//   • online   — лампочка на пилюле горит, ТОЛЬКО когда кто-то из друзей онлайн
//     (без друзей в онлайне индикатора нет вовсе — пусто, а не серая точка);
//   • requests — красный бейдж с числом входящих заявок + тост о новой заявке;
//   • unread   — непрочитанные сообщения в чатах друзей (общий счётчик).
export interface FriendsBadge {
  online: number
  requests: number
  unread: number
  jopaOnline: number // сколько из списка «Жопа» сейчас онлайн — значок пилюли меняется на ЖОПА-бейдж
  incomingNames: string // имена авторов входящих заявок (для тоста)
}

export function useFriendsBadge(playerId: string): FriendsBadge {
  const [badge, setBadge] = useState<FriendsBadge>({ online: 0, requests: 0, unread: 0, jopaOnline: 0, incomingNames: '' })
  const prevRef = useRef<{
    requests: number
    jopaRequests: number // «Будешь моей жопой?» — входящие jopa-заявки (для тоста)
    unreadByFriend: Record<string, number>
    primed: boolean // первый тик только снимает базу — без «динь-дона» на старых непрочитанных
  }>({ requests: 0, jopaRequests: 0, unreadByFriend: {}, primed: false })
  const { toast } = useToast()

  useEffect(() => {
    if (!playerId) return
    let alive = true
    const tick = () => {
      // Опрашиваем И В ФОНЕ: сообщение должно «дзвякать» звуком, даже когда
      // открыта другая вкладка (браузер сам притормозит таймер — звук всё равно дойдёт;
      // тосты невидимой вкладке не мешают). Плюс раз в видимой вкладке — мгновенный
      // дотик по visibilitychange (обработчик ниже).
      api
        .friends(playerId)
        .then((res) => {
          if (!alive) return
          // «others» — НЕ-друзья с непрочитанными сообщениями (писать можно любому
          // игроку, так что и непрочитанное приходит не только от друзей)
          const others = res.others ?? []
          const jopas = res.jopas ?? []
          const online = res.friends.filter((f) => f.online).length
          const jopaOnline = jopas.filter((j) => j.online).length
          const unread =
            res.friends.reduce((sum, f) => sum + (f.unread || 0), 0) +
            others.reduce((sum, p) => sum + (p.unread || 0), 0)
          const names = res.incoming.map((r) => r.player.name).join(', ')
          const requests = res.incoming.length
          const jopaIncoming = res.jopaIncoming ?? []
          const jopaRequests = jopaIncoming.length

          // ── УВЕДОМЛЕНИЯ О НОВЫХ СООБЩЕНИЯХ ──
          // Считаем дельту непрочитанных по КАЖДОМУ собеседнику (друг или нет):
          // звонит только по-настоящему новое сообщение. Если чат с этим
          // человеком открыт (activeChatPeerId) — глобальный «динь-дон» не
          // нужен: в ленте звучит короткий тихий «тик» (sfx.notifySoft).
          const prev = prevRef.current
          const freshSenders: { id: string; name: string }[] = []
          for (const f of [...res.friends, ...others]) {
            const was = prev.unreadByFriend[f.id] ?? 0
            const now = f.unread || 0
            if (now > was && f.id !== activeChatPeerId) freshSenders.push({ id: f.id, name: f.name })
          }
          const { msgSound } = usePlayer.getState().settings
          if (prev.primed && freshSenders.length > 0) {
            if (msgSound) sfx.notify()
            toast({
              title: '💬 Новое сообщение',
              description: `${freshSenders.map((s) => s.name).join(', ')} прислал(а) сообщение — нажмите «Открыть», чтобы ответить в диалоге.`,
              action:
                freshSenders.length === 1 ? (
                  <ToastAction
                    altText="Открыть диалог"
                    onClick={() => dispatchOpenFriendsChat(freshSenders[0].id)}
                  >
                    Открыть
                  </ToastAction>
                ) : (
                  <ToastAction altText="Открыть список друзей" onClick={() => dispatchOpenFriendsPanel()}>
                    К друзьям
                  </ToastAction>
                ),
            })
          }
          // Новая заявка в друзья → колокольчик + тост, из которого можно СРАЗУ
          // принять или отклонить (запрос учителя: «нажав на уведомление ничего
          // не происходит — сделай чтобы сразу показывалась информация кто
          // приглашает, и кнопки принять и отклонить»). Кнопка «Открыть» разворачивает
          // панель даже если она была свернута
          if (prev.primed && requests > prev.requests && names) {
            if (msgSound) sfx.notify()
            const fresh = res.incoming[0]
            const answerRequest = async (accept: boolean) => {
              if (!fresh) return
              try {
                if (accept) {
                  const res2 = await api.acceptFriendRequest(playerId, fresh.id)
                  toast({ title: 'Теперь вы друзья', description: `${fresh.player.name} — ${res2.message}` })
                } else {
                  await api.declineFriendRequest(playerId, fresh.id)
                  toast({ title: 'Заявка отклонена', description: `${fresh.player.name} не добавлен(а) в друзья.` })
                }
                window.dispatchEvent(new CustomEvent('galina:friends-badge-refresh'))
              } catch (e) {
                toast({
                  title: e instanceof Error ? e.message : 'Не удалось обработать заявку',
                  variant: 'destructive',
                })
              }
            }
            toast({
              title: '👥 Заявка в друзья',
              description: `${names} приглашает в друзья — примите или отклоните прямо здесь.`,
              action: (
                <span className="flex gap-1">
                  <ToastAction altText="Принять заявку" onClick={() => void answerRequest(true)}>
                    Принять
                  </ToastAction>
                  <ToastAction altText="Отклонить заявку" onClick={() => void answerRequest(false)}>
                    Отклонить
                  </ToastAction>
                  <ToastAction altText="Открыть панель друзей" onClick={() => dispatchShowFriendRequests()}>
                    Открыть
                  </ToastAction>
                </span>
              ),
            })
          }
          // «Будешь моей жопой?» — у жертвы две кнопки, но ВЫБОРА НЕТ: и галочка,
          // и крестик добавляют её в список зовущего. Отвечаем прямо из тоста.
          const freshJopa = jopaIncoming.length > prev.jopaRequests ? jopaIncoming[jopaIncoming.length - 1] : null
          if (prev.primed && freshJopa) {
            if (msgSound) sfx.notify()
            const answer = () =>
              api
                .jopaAnswer(playerId, freshJopa.id)
                .then((r) => {
                  window.dispatchEvent(new CustomEvent('galina:friends-badge-refresh'))
                  toast({
                    title: '🪶 Как будто у тебя был выбор...',
                    description: `${freshJopa.player.name} внёс(ла) тебя в свой список «Жопа». Теперь вы автоматически друзья — бейдж «жопа» видят оба.`,
                  })
                })
                .catch(() => undefined)
            toast({
              title: '🪶 Будешь моей жопой?',
              description: `${freshJopa.player.name} предлагает тебе стать его жопой. Решай скорее — правда, от решения тут ничего не зависит.`,
              action: (
                <span className="flex gap-1">
                  <ToastAction altText="Быть жопой" onClick={() => void answer()}>
                    Быть жопой
                  </ToastAction>
                  <ToastAction altText="Отказаться" onClick={() => void answer()}>
                    Отказаться
                  </ToastAction>
                </span>
              ),
            })
          }
          prevRef.current = {
            requests,
            jopaRequests,
            unreadByFriend: Object.fromEntries(
              [...res.friends, ...others, ...jopas].map((f) => [f.id, f.unread || 0]),
            ),
            primed: true,
          }
          setBadge({ online, requests, unread, jopaOnline, incomingNames: names })
        })
        .catch(() => undefined) // сеть моргнула — следующий тик повторит
    }
    tick()
    // Каждые 6 секунд — сообщения долетают до «динь-дона» не позже 6 секунд
    // после отправки (в фоне браузер притормозит — но не потеряет)
    const timer = window.setInterval(tick, 6_000)
    // Приняли/отклонили заявку в панели — бейдж на пилюле обновляется немедленно
    const onForce = () => tick()
    window.addEventListener('galina:friends-badge-refresh', onForce)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('galina:friends-badge-refresh', onForce)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [playerId, toast])
  return badge
}

// ─── Строка игрока (общая для «Друзей», «Все игроки» и заявок) ────────────────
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
  unread?: number // непрочитанные сообщения (только у друзей)
  jopaBadge?: boolean // бейдж «жопа» (друзья и жопы объединены — видят оба)
  onOpen: () => void
  onChat?: () => void // 💬 — открыть чат (только у друзей)
  action?: React.ReactNode // справа: заявки/добавление/удаление
}

function PlayerRow({ id, name, avatar, online, lastSeen, activityKey, activityLabel, activityFresh, isTest, unread = 0, jopaBadge = false, onOpen, onChat, action }: PlayerRowProps) {
  void id // id используется родителем для action; здесь нужен только key
  return (
    <li className="flex items-center gap-1 rounded-2xl border border-orange-50 bg-white px-3 py-2 transition hover:bg-orange-50/60">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Открыть профиль игрока ${name}`}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="relative shrink-0">
          {/* relative ОБЯЗАТЕЛЕН: картинка-аватар позиционируется absolute inset-0
              относительно ближайшего позиционированного предка — без relative
              здесь контейнер не был containing block, overflow-hidden не резал
              углы, и картинка торчала КВАДРАТОМ из круглой плашки */}
          <span className="relative grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-orange-50 text-2xl" aria-hidden>
            <AvatarView avatar={avatar} fill={isImageAvatar(avatar)} />
          </span>
          {/* Лампочка онлайна: горит зелёным и пульсирует; офлайн — точки нет вовсе */}
          {online && (
            <span
              aria-hidden
              className="absolute -bottom-0.5 -right-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-emerald-500 shadow-[0_0_6px_1px_rgba(16,185,129,0.7)]"
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-black text-gray-900">{name}</span>
            {/* БЕЙДЖ «ЖОПА»: друг из списка «Жопа» (в любую сторону — бейдж видят оба).
                Клик по бейджу открывает профиль, как и клик по имени. */}
            {jopaBadge && (
              <img
                src={JOPA_ICON}
                alt="жопа"
                title="Жопа — попал(а) в список «Жопа» и автоматически стал(а) другом"
                className="h-5 w-5 shrink-0 rounded-full object-cover ring-1 ring-teal-900/30"
                aria-label="Жопа"
              />
            )}
            {isTest && (
              <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-400">тест</span>
            )}
            {unread > 0 && (
              <span className="shrink-0 rounded-full bg-teal-500 px-1.5 py-0.5 text-[9px] font-black text-white">{unread}</span>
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
      {/* 💬 чат с другом (с бейджем непрочитанного) */}
      {onChat && (
        <button
          type="button"
          onClick={onChat}
          aria-label={`Написать ${name}`}
          title={`Написать ${name}`}
          className="relative shrink-0 rounded-full bg-orange-50 p-1.5 text-orange-500 transition hover:bg-orange-100 hover:text-orange-600"
        >
          <MessageCircle className="h-4 w-4" aria-hidden />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[9px] font-black text-white">
              {unread}
            </span>
          )}
        </button>
      )}
      {action}
    </li>
  )
}

// ─── Чат с игроком (внутри панели) ───────────────────────────────────────────
// Писать можно ЛЮБОМУ игроку — не только другу (сервер больше не требует
// дружбу). Возможности: отправка (оптимистично), ОТВЕТ на сообщение
// (reply-цитата в пузыре и над полем ввода), ПРАВКА своего сообщения
// (штамп «изменено»), галочки прочтения и тихий звук на новое входящее.
// Пока чат открыт, лента помечает сообщения прочитанными на сервере
// (бейдж гаснет, собеседник видит ✓✓).
function ChatView({ playerId, peer, onBack }: { playerId: string; peer: FriendDto; onBack: () => void }) {
  const { toast } = useToast()
  const [messages, setMessages] = useState<ChatMessageDto[] | null>(null)
  const [peerInfo, setPeerInfo] = useState<FriendDto>(peer)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  // Reply: сообщение, на которое отвечаем (цитата над полем ввода + в пузыре)
  const [replyTo, setReplyTo] = useState<ChatMessageDto | null>(null)
  // Правка своего сообщения: id редактируемого + текущий текст
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // id сообщений прошлой загрузки: по разнице замечаем НОВЫЕ входящие для тихого звука
  const seenIdsRef = useRef<Set<string> | null>(null)

  // Автофокус: панель чата открылась — ввод сразу ловит клавиатуру (без клика мышкой)
  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 60)
    return () => window.clearTimeout(t)
  }, [])

  // Чат открыт → запоминаем собеседника глобально: глобальный колокольчик
  // (useFriendsBadge) не звенит на сообщения ЭТОГО чата
  useEffect(() => {
    activeChatPeerId = peer.id
    return () => {
      activeChatPeerId = null
    }
  }, [peer.id])

  // Загрузка + полл каждые 2 секунды, пока чат открыт (быстрая пересылка сообщений).
  // Поллим и в фоновых вкладках — чтобы звук нового сообщения дошёл и туда;
  // прочитанным помечаем только на видимой вкладке (иначе бейдж гас бы незаметно).
  useEffect(() => {
    let alive = true
    const load = (markRead: boolean) =>
      api
        .chat(playerId, peer.id, markRead)
        .then((res) => {
          if (!alive) return
          setMessages(res.messages)
          setPeerInfo((cur) => ({ ...cur, ...res.peer, unread: markRead ? 0 : cur.unread }))
          // Новые входящие (не виденные раньше) → короткий тихий «тик»
          const seen = seenIdsRef.current
          if (seen) {
            const hasFresh = res.messages.some((m) => !m.mine && !seen.has(m.id))
            if (hasFresh && usePlayer.getState().settings.msgSound) sfx.notifySoft()
          }
          seenIdsRef.current = new Set(res.messages.map((m) => m.id))
        })
        .catch(() => undefined)
    load(true)
    const timer = window.setInterval(() => {
      load(document.visibilityState === 'visible')
    }, 2_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [playerId, peer.id])

  // «Липкое дно»: автопрокрутка ТОЛЬКО когда читатель у нижнего края ленты.
  // Иначе чат бесконечно тянул вниз при каждом полле, и вверх прокрутить было
  // невозможно — листаешь, а через 2 секунды тебя возвращает в конец.
  const stickToBottomRef = useRef(true)
  const firstLoadRef = useRef(false)
  const [showJumpDown, setShowJumpDown] = useState(false)

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
    stickToBottomRef.current = true
    setShowJumpDown(false)
  }, [])

  const onFeedScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    stickToBottomRef.current = nearBottom
    setShowJumpDown(!nearBottom)
  }, [])

  useEffect(() => {
    if (messages === null) return
    if (!firstLoadRef.current) {
      // Первая загрузка: открываем чат на самом свежем сообщении, без анимации
      firstLoadRef.current = true
      scrollToBottom()
    } else if (stickToBottomRef.current) {
      // Дочитываем: новые сообщения подтягивают ленту вниз только у нижнего края
      scrollToBottom(true)
    }
  }, [messages, scrollToBottom])

  const send = useCallback(async () => {
    const value = text.trim()
    if (!value || sending) return
    stickToBottomRef.current = true // своё сообщение всегда докручивает ленту до конца
    const replySnapshot = replyTo
    const optimistic: ChatMessageDto = {
      id: `tmp-${Date.now()}`,
      fromId: playerId,
      mine: true,
      text: value,
      createdAt: new Date().toISOString(),
      read: false,
      editedAt: null,
      replyTo: replySnapshot ? { id: replySnapshot.id, fromId: replySnapshot.fromId, text: replySnapshot.text } : null,
    }
    setMessages((cur) => [...(cur ?? []), optimistic]) // сообщение видно мгновенно
    setText('')
    setReplyTo(null)
    try {
      const res = await api.sendChat(playerId, peer.id, value, replySnapshot?.id)
      setMessages((cur) => (cur ?? []).map((m) => (m.id === optimistic.id ? res.message : m)))
    } catch (e) {
      // Не вышло — убираем «оптимистичное» сообщение и объясняем
      setMessages((cur) => (cur ?? []).filter((m) => m.id !== optimistic.id))
      setText(value)
      setReplyTo(replySnapshot)
      toast({
        title: 'Чат',
        description: e instanceof Error ? e.message : 'Сообщение не отправилось',
        variant: 'destructive',
      })
    } finally {
      setSending(false)
      inputRef.current?.focus() // после отправки клавиатура снова в поле
    }
  }, [playerId, peer.id, sending, text, replyTo, toast])

  // Сохранить правку своего сообщения: оптимистично меняем текст локально,
  // при сбое — откат. Сервер ставит штамп editedAt («изменено» в пузыре).
  const saveEdit = useCallback(async () => {
    if (!editingId) return
    const value = editText.trim()
    if (!value) return
    const before = messages?.find((m) => m.id === editingId) ?? null
    if (!before) {
      setEditingId(null)
      setEditText('')
      return
    }
    const patched: ChatMessageDto = { ...before, text: value, editedAt: new Date().toISOString() }
    setMessages((cur) => (cur ?? []).map((m) => (m.id === editingId ? patched : m)))
    setEditingId(null)
    setEditText('')
    try {
      const res = await api.editChat(playerId, editingId, value)
      setMessages((cur) => (cur ?? []).map((m) => (m.id === editingId ? res.message : m)))
    } catch (e) {
      setMessages((cur) => (cur ?? []).map((m) => (m.id === editingId ? before : m)))
      toast({
        title: 'Чат',
        description: e instanceof Error ? e.message : 'Не удалось изменить сообщение',
        variant: 'destructive',
      })
    } finally {
      inputRef.current?.focus()
    }
  }, [editingId, editText, messages, playerId, toast])

  const startEdit = (m: ChatMessageDto) => {
    setReplyTo(null)
    setEditingId(m.id)
    setEditText(m.text)
    inputRef.current?.focus()
  }

  const cancelEdit = () => {
    setEditingId(null)
    setEditText('')
  }

  const startReply = (m: ChatMessageDto) => {
    cancelEdit()
    setReplyTo(m)
    inputRef.current?.focus()
  }

  // Кнопки «ответить/править» на пузыре сообщения (двигаются по стороне)
  const actionButtons = (m: ChatMessageDto, align: 'before' | 'after') => {
    const canEdit = m.mine && !m.id.startsWith('tmp-') // оптимистичное править рано — его ещё нет на сервере
    const cls =
      'shrink-0 rounded-full bg-white/80 p-1.5 text-gray-300 opacity-70 transition hover:bg-orange-50 hover:text-teal-500 group-hover:opacity-100'
    const before = align === 'before' // свои: кнопки слева от пузыря
    return (
      <span className={`flex shrink-0 gap-0.5 ${before ? 'order-first' : ''}`}>
        <button
          type="button"
          onClick={() => startReply(m)}
          aria-label="Ответить на сообщение"
          title="Ответить"
          className={cls}
        >
          <Reply className="h-3.5 w-3.5" />
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => startEdit(m)}
            aria-label="Изменить сообщение"
            title="Изменить"
            className={cls}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
      </span>
    )
  }

  return (
    <div className="flex max-h-[68vh] min-h-0 flex-col">
      {/* Шапка чата: назад + собеседник */}
      <div className="mb-2 flex items-center gap-2 border-b border-orange-100 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Назад к списку"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-gray-500 transition hover:bg-orange-50 hover:text-gray-700"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <span className="relative shrink-0">
          {/* relative — см. комментарий в PlayerRow: без него квадратная аватарка */}
          <span className="relative grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-orange-50 text-2xl" aria-hidden>
            <AvatarView avatar={peerInfo.avatar} fill={isImageAvatar(peerInfo.avatar)} />
          </span>
          {peerInfo.online && (
            <span aria-hidden className="absolute -bottom-0.5 -right-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-emerald-500" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black text-gray-900">{peerInfo.name}</div>
          <div className="text-[11px] font-bold text-gray-400">
            {peerInfo.online ? 'сейчас онлайн' : lastSeenText(peerInfo.lastSeen)}
          </div>
        </div>
      </div>

      {/* Лента сообщений: автоскролл — только у нижнего края (см. stickToBottom);
          если отлистали вверх — кнопка «вниз» вернёт к свежим сообщениям.
          min-h-220px: absolute-лента сама высоту не создаёт — без минимума
          контейнер схлопывался (особенно в свёрнутой панели). */}
      <div className="relative min-h-[220px] flex-1">
        <div
          ref={scrollRef}
          onScroll={onFeedScroll}
          className="nice-scroll absolute inset-0 flex flex-col gap-1.5 overflow-y-auto rounded-2xl bg-orange-50/50 p-2.5"
        >
          {messages === null ? (
            <div className="grid place-items-center py-6 text-teal-500">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <p className="py-8 text-center text-xs font-semibold text-gray-400">
              Сообщений пока нет. Напишите первым!
            </p>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`group flex items-center gap-1 ${m.mine ? 'justify-end' : 'justify-start'}`}>
                {/* Свои: кнопки ответить/править слева; чужие — справа (reply) */}
                {m.mine && actionButtons(m, 'before')}
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-sm font-semibold shadow-sm ${
                    m.mine ? 'bg-teal-500 text-white' : 'border border-orange-100 bg-white text-gray-800'
                  }`}
                >
                  {/* Цитата (reply) над текстом сообщения */}
                  {m.replyTo && (
                    <span
                      className={`mb-1 block max-w-full truncate rounded-lg border-l-2 px-2 py-0.5 text-[11px] font-bold ${
                        m.mine ? 'border-white/70 bg-white/15 text-teal-50' : 'border-orange-300 bg-orange-50 text-gray-500'
                      }`}
                      title={m.replyTo.text}
                    >
                      {m.replyTo.text}
                    </span>
                  )}
                  <span className="block whitespace-pre-wrap break-words">{m.text}</span>
                  <span className={`mt-0.5 block text-right text-[9px] font-bold ${m.mine ? 'text-teal-100' : 'text-gray-300'}`}>
                    {new Date(m.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                    {m.editedAt && ' · изменено'}
                    {m.mine && (m.read ? ' ✓✓' : ' ✓')}
                  </span>
                </div>
                {!m.mine && actionButtons(m, 'after')}
              </div>
            ))
          )}
        </div>
        {/* Кнопка «вниз к свежим»: видна, пока читатель где-то в истории */}
        {showJumpDown && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            aria-label="Прокрутить к свежим сообщениям"
            title="Вниз к свежим сообщениям"
            className="absolute bottom-2 right-2 z-10 grid h-9 w-9 place-items-center rounded-full border border-orange-100 bg-white text-teal-600 shadow-md transition hover:bg-teal-50 active:scale-95"
          >
            <ChevronDown className="h-5 w-5" aria-hidden />
          </button>
        )}
      </div>

      {/* Полоса «отвечаем на…» / «правим…» над вводом */}
      {(replyTo || editingId) && (
        <div className="mt-2 flex items-center gap-2 rounded-2xl border border-orange-100 bg-orange-50/70 px-3 py-2">
          {editingId ? (
            <>
              <Pencil className="h-4 w-4 shrink-0 text-orange-500" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-xs font-bold text-gray-600">
                Правим сообщение: {editText || '—'}
              </span>
              <button
                type="button"
                onClick={cancelEdit}
                aria-label="Отменить правку"
                title="Отменить правку"
                className="shrink-0 rounded-full p-1 text-gray-400 transition hover:bg-white hover:text-gray-600"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </>
          ) : (
            <>
              <Reply className="h-4 w-4 shrink-0 text-teal-500" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-black text-teal-600">Отвечаем {peer.name}</span>
                <span className="block truncate text-xs font-semibold text-gray-500">{replyTo?.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label="Отменить ответ"
                title="Отменить ответ"
                className="shrink-0 rounded-full p-1 text-gray-400 transition hover:bg-white hover:text-gray-600"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </>
          )}
        </div>
      )}

      {/* Ввод: Enter отправляет сообщение (в режиме правки — сохраняет) */}
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (editingId) void saveEdit()
          else void send()
        }}
      >
        <Input
          ref={inputRef}
          value={editingId ? editText : text}
          onChange={(e) => (editingId ? setEditText(e.target.value) : setText(e.target.value))}
          placeholder={editingId ? 'новый текст сообщения…' : 'сообщение…'}
          maxLength={1000}
          aria-label="Текст сообщения"
          className="h-11 min-w-0 flex-1 rounded-2xl"
        />
        <Button
          type="submit"
          disabled={editingId ? !editText.trim() : !text.trim() || sending}
          aria-label={editingId ? 'Сохранить правку' : 'Отправить сообщение'}
          className="h-11 w-11 shrink-0 rounded-2xl bg-teal-500 p-0 hover:bg-teal-600 disabled:opacity-40"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : editingId ? (
            <Check className="h-4 w-4" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </form>
    </div>
  )
}

// ─── Основная панель ──────────────────────────────────────────────────────────

interface FriendsPanelProps {
  open: boolean
  onClose: () => void
  onBadgeRefresh?: () => void // уведомить пилюлю (после приёма/удаления заявок)
  // Клик по уведомлению «новое сообщение»: открыть диалог с этим другом.
  // После открытия диалога родитель сбрасывает значение в null.
  chatWithPeerId?: string | null
  onChatHandled?: () => void
}

export function FriendsPanel({ open, onClose, onBadgeRefresh, chatWithPeerId, onChatHandled }: FriendsPanelProps) {
  const { toast } = useToast()
  const playerId = usePlayer((s) => s.profile.id)
  const friendsLabel = usePlayer((s) => s.settings.navButtons.friends?.label ?? DEFAULT_NAV_BUTTONS.friends.label)
  // God-режим: только владелец (Li) может убрать игрока из пожизненного списка «Жопа»
  const godEnabled = useGodMode((s) => s.enabled)
  const auth = useAuthState((s) => s.auth)
  const godActive = godEnabled && isGodAccount(auth?.username)
  const [friends, setFriends] = useState<FriendDto[] | null>(null)
  const [jopaIncoming, setJopaIncoming] = useState<FriendRequestDto[]>([])
  const [jopaOutgoing, setJopaOutgoing] = useState<FriendRequestDto[]>([])
  const [incoming, setIncoming] = useState<FriendRequestDto[]>([])
  const [outgoing, setOutgoing] = useState<FriendRequestDto[]>([])
  const [players, setPlayers] = useState<PlayerListItem[] | null>(null)
  const [login, setLogin] = useState('')
  const [adding, setAdding] = useState(false)
  const [viewId, setViewId] = useState<string | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  // Свёрнутый режим: видно ТОЛЬКО список друзей, окно сжимается до размера,
  // где помещаются все друзья (2 друга — окно на 2 друга). Запоминаем выбор.
  // И всё равно показываем входящие заявки (свернутая панель — не повод
  // пропустить заявку: тост разворачивает панель, но и в свёрнутом виде
  // приглашения видны с кнопками принять/отклонить)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    setCompact(readCompactPreference())
  }, [])
  // Тост «заявка в друзья» (кнопка «Открыть») разворачивает свернутую панель
  useEffect(() => {
    const onShowRequests = () => setCompact(false)
    window.addEventListener('galina:friends-show-requests', onShowRequests)
    return () => window.removeEventListener('galina:friends-show-requests', onShowRequests)
  }, [])
  const toggleCompact = useCallback(() => {
    setCompact((cur) => {
      const next = !cur
      writeCompactPreference(next)
      return next
    })
  }, [])
  // Чат: с кем переписываемся (openId=null → списки). Писать можно ЛЮБОМУ игроку,
  // не только другу — собеседник ищется и в друзьях, и в списке всех игроков.
  const [chatPeer, setChatPeer] = useState<FriendDto | null>(null)

  // Не-друг из списка игроков как собеседник чата: у PlayerListItem нет unread
  const playerToPeer = useCallback(
    (p: PlayerListItem): FriendDto => ({ ...p, unread: 0 }),
    [],
  )

  // Клик по уведомлению «новое сообщение»: открыть диалог с этим человеком.
  // Сначала ищем в друзьях; если это не друг — подтягиваем список всех игроков
  // (чат доступен любому игроку) и открываем диалог с ним.
  useEffect(() => {
    if (!chatWithPeerId || !playerId) return
    let alive = true
    const finish = (peer: FriendDto | undefined | null) => {
      if (peer && alive) {
        setChatPeer(peer)
        onChatHandled?.()
      }
      return Boolean(peer)
    }
    const loadPlayersAndFinish = async () => {
      const pl = await api.players(playerId).catch(() => null)
      if (!alive || !pl) return
      setPlayers(pl.players)
      const found = pl.players.find((p) => p.id === chatWithPeerId)
      if (found) finish(playerToPeer(found))
    }
    if (friends) {
      // Друг ищется в кэше; не-друг — в списке всех игроков (онлайн-подгрузка)
      if (finish(friends.find((f) => f.id === chatWithPeerId))) return
      const cached = players?.find((p) => p.id === chatWithPeerId)
      if (cached) {
        finish(playerToPeer(cached))
        return
      }
      void loadPlayersAndFinish()
      return
    }
    void api
      .friends(playerId)
      .then(async (res) => {
        if (!alive) return
        setFriends(res.friends)
        setJopaIncoming(res.jopaIncoming ?? [])
        setJopaOutgoing(res.jopaOutgoing ?? [])
        setIncoming(res.incoming)
        setOutgoing(res.outgoing)
        const friend = res.friends.find((f) => f.id === chatWithPeerId)
        if (friend) {
          finish(friend)
          return
        }
        // Не в друзьях — ищем в списке игроков (в ответе friends он приходит
        // как «other» с непрочитанными или в общем списке /api/players)
        const other = (res.others ?? []).find((p) => p.id === chatWithPeerId)
        if (other) {
          finish(other)
          return
        }
        await loadPlayersAndFinish()
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [chatWithPeerId, playerId, friends, players, playerToPeer])

  const openProfile = useCallback((id: string) => {
    setViewId(id)
    setViewOpen(true)
  }, [])

  // Загрузка + быстрый полл, пока панель открыта
  const loadFriends = useCallback(
    (quiet = false) => {
      if (!playerId) return
      return api
        .friends(playerId)
        .then((res) => {
          setFriends(res.friends)
          setJopaIncoming(res.jopaIncoming ?? [])
          setJopaOutgoing(res.jopaOutgoing ?? [])
          setIncoming(res.incoming)
          setOutgoing(res.outgoing)
        })
        .catch(() => {
          if (!quiet) setFriends((cur) => cur ?? []) // сеть моргнула — ждём полла
        })
    },
    [playerId],
  )

  useEffect(() => {
    if (!open || !playerId) return
    let alive = true
    const loadPlayers = () =>
      api
        .players(playerId)
        .then((res) => {
          if (alive) setPlayers(res.players)
        })
        .catch(() => undefined)
    loadFriends()
    loadPlayers()
    const friendsTimer = window.setInterval(() => void loadFriends(true), 10_000)
    const playersTimer = window.setInterval(loadPlayers, 15_000)
    return () => {
      alive = false
      window.clearInterval(friendsTimer)
      window.clearInterval(playersTimer)
    }
  }, [open, playerId, loadFriends])

  const patchPlayer = (id: string, patch: { isFriend?: boolean; isJopa?: boolean; requestState?: PlayerListItem['requestState'] }) => {
    setPlayers((cur) => (cur ? cur.map((p) => (p.id === id ? { ...p, ...patch } : p)) : cur))
  }

  // Отправить заявку: по id из списка игроков или по логину из поля ввода
  const sendRequest = async (opts?: { friendId?: string; usernameRaw?: string }) => {
    const username = (opts?.usernameRaw ?? login).trim()
    if (!opts?.friendId && !username) return
    if (adding || !playerId) return
    setAdding(true)
    try {
      const res = await api.requestFriend({ playerId, friendId: opts?.friendId, username: username || undefined })
      setOutgoing((cur) => [...cur, res.request])
      if (opts?.friendId) patchPlayer(opts.friendId, { requestState: 'sent' })
      if (!opts?.friendId) setLogin('')
      toast({ title: 'Заявка отправлена', description: res.message.replace(/^Заявка отправлена:\s*/, '') })
      void loadFriends(true)
      onBadgeRefresh?.()
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось отправить заявку',
        variant: 'destructive',
      })
    } finally {
      setAdding(false)
    }
  }

  // Принять заявку (из раздела «Заявки» или по ✓ в списке игроков)
  const acceptRequest = async (requestId: string, playerHint?: { id: string; name: string }) => {
    if (!playerId) return
    try {
      const res = await api.acceptFriendRequest(playerId, requestId)
      setIncoming((cur) => cur.filter((r) => r.id !== requestId))
      if (playerHint) patchPlayer(playerHint.id, { isFriend: true, requestState: 'none' })
      setFriends((cur) => {
        const list = (cur ?? []).filter((f) => f.id !== res.friend.id)
        return [res.friend, ...list]
      })
      void loadFriends(true)
      onBadgeRefresh?.()
      toast({ title: 'Теперь вы друзья', description: res.message })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось принять заявку',
        variant: 'destructive',
      })
    }
  }

  // Отклонить заявку
  const declineRequest = async (requestId: string) => {
    if (!playerId) return
    try {
      await api.declineFriendRequest(playerId, requestId)
      setIncoming((cur) => cur.filter((r) => r.id !== requestId))
      onBadgeRefresh?.()
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось отклонить заявку',
        variant: 'destructive',
      })
    }
  }

  // Отозвать свою заявку
  const cancelRequest = async (requestId: string, playerHint?: { id: string }) => {
    if (!playerId) return
    try {
      await api.cancelFriendRequest(playerId, requestId)
      setOutgoing((cur) => cur.filter((r) => r.id !== requestId))
      if (playerHint) patchPlayer(playerHint.id, { requestState: 'none' })
      onBadgeRefresh?.()
    } catch {
      // заявка уже решена другой стороной — просто перечитаем
      void loadFriends(true)
    }
  }

  const removeFriend = async (f: { id: string; name: string }) => {
    if (!playerId) return
    try {
      await api.removeFriend(playerId, f.id)
      setFriends((cur) => (cur ? cur.filter((x) => x.id !== f.id) : cur))
      patchPlayer(f.id, { isFriend: false })
      void loadFriends(true)
      onBadgeRefresh?.()
      toast({ title: 'Друг удалён', description: `${f.name} убран из списка` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось удалить друга',
        variant: 'destructive',
      })
    }
  }

  // «Будешь моей жопой?»: по id из списка игроков или по логину из поля ввода.
  // Ответ жертвы ни на что не влияет — она всё равно окажется в списке зовущего.
  const sendJopa = async (opts?: { friendId?: string; usernameRaw?: string }) => {
    const username = (opts?.usernameRaw ?? login).trim()
    if (!opts?.friendId && !username) return
    if (adding || !playerId) return
    setAdding(true)
    try {
      const res = await api.jopaAdd({ playerId, friendId: opts?.friendId, username: username || undefined })
      if (opts?.friendId) patchPlayer(opts.friendId, { isJopa: true })
      if (!opts?.friendId) setLogin('')
      toast({ title: '🪶 Будешь моей жопой?', description: res.message })
      void loadFriends(true)
      onBadgeRefresh?.()
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось отправить заявку',
        variant: 'destructive',
      })
    } finally {
      setAdding(false)
    }
  }

  // Ответ жертвы «Будешь моей жопой?» — ЛЮБОЙ (✓ или ✗): исход один,
  // жертва в списке зовущего и тост «Как будто у тебя был выбор...»
  const answerJopa = async (requestId: string, name: string) => {
    if (!playerId) return
    try {
      const res = await api.jopaAnswer(playerId, requestId)
      setJopaIncoming((cur) => cur.filter((r) => r.id !== requestId))
      void loadFriends(true)
      onBadgeRefresh?.()
      toast({
        title: '🪶 Как будто у тебя был выбор...',
        description: `${res.message} Теперь вы автоматически друзья: ${name} в списке твоих друзей с бейджем «жопа» — а ты в его.`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось ответить',
        variant: 'destructive',
      })
    }
  }

  // Отозвать свою исходящую jopa-заявку (жертва ещё не ответила)
  const cancelJopaRequest = async (requestId: string) => {
    if (!playerId) return
    try {
      await api.jopaCancel(playerId, requestId)
      setJopaOutgoing((cur) => cur.filter((r) => r.id !== requestId))
      onBadgeRefresh?.()
    } catch {
      // заявка уже отвечена другой стороной — перечитываем
      void loadFriends(true)
    }
  }

  // Убрать из «Жопы» — ТОЛЬКО god (Li): сервер отклонит всех остальных (403).
  const godRemoveJopa = async (j: { id: string; name: string }) => {
    if (!playerId) return
    try {
      await api.godJopaRemove(playerId, j.id)
      patchPlayer(j.id, { isJopa: false })
      void loadFriends(true)
      onBadgeRefresh?.()
      toast({ title: 'God: убран из «Жопы»', description: `${j.name} освобождён(а) от пожизненного звания` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось убрать из «Жопы»',
        variant: 'destructive',
      })
    }
  }

  if (!open) return null

  const onlineCount = friends?.filter((f) => f.online).length ?? 0
  const others = players?.filter((p) => !p.isFriend) ?? []
  const friendIds = new Set((friends ?? []).map((f) => f.id))
  // Жопы теперь ВНУТРИ общего списка друзей (бейдж «жопа») — и онлайн-счётчик
  // для значка пилюли считается по бейджам (в обе стороны)
  const jopaOnlineCount = friends?.filter((f) => f.jopa && f.online).length ?? 0

  // Секция «Друзья» — ЕДИНЫЙ список: жопа автоматически друг и помечена бейджем
  // «жопа» у ОБОИХ (и владелец видит жертву, и жертва владельца). В свёрнутом
  // окне (compact) видны ТОЛЬКО друзья, и окно сжимается до размера, где
  // помещаются все строки (2 строки — окно на 2 строки, без пустого места).
  const friendsSection = (
    <>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-gray-400">
        Друзья
        {(jopaOnlineCount ?? 0) > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-teal-900 px-2 py-0.5 text-[10px] font-black text-white">
            <img src={JOPA_ICON} alt="" aria-hidden className="h-3.5 w-3.5 rounded-full object-cover" />
            {jopaOnlineCount} онлайн
          </span>
        )}
      </h3>
      {friends === null ? (
        <div className="grid place-items-center py-5 text-teal-500">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <ul className="space-y-1.5">
          {friends.length === 0 && (
            <li className="rounded-2xl bg-teal-50/60 px-3 py-2.5 text-center text-xs font-semibold text-teal-800">
              Пока никого. Отправьте заявку по логину или нажмите «+» в списке всех игроков — друг должен её принять.
              А ещё можно нажать жабу «Жопа» — попавший в список автоматически станет другом.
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
              unread={f.unread}
              jopaBadge={Boolean(f.jopa)}
              onOpen={() => openProfile(f.id)}
              onChat={() => setChatPeer(f)}
              action={
                <span className="flex shrink-0 items-center gap-0.5">
                  {/* God (Li) может отпустить жопу — снять бейдж «жопа» пожизненного списка */}
                  {godActive && f.jopa === 'mine' && (
                    <button
                      type="button"
                      onClick={() => void godRemoveJopa(f)}
                      aria-label={`God-режим: убрать ${f.name} из списка «Жопа»`}
                      title="God-режим: убрать из «Жопы» (для всех остальных список пожизненный)"
                      className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void removeFriend(f)}
                    aria-label={`Удалить из друзей ${f.name}`}
                    title={f.jopa ? `Удалить из друзей (но из «Жопы» не выйти: ${f.name} останется другом)` : `Удалить ${f.name} из друзей`}
                    className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </span>
              }
            />
          ))}
        </ul>
      )}
    </>
  )

  return (
    <div
      role="dialog"
      aria-label={`Панель ${friendsLabel}`}
      className="fixed inset-x-2 bottom-[72px] z-50 sm:inset-x-auto sm:right-3 sm:w-[380px]"
      style={{ bottom: 'calc(72px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="nice-scroll max-h-[68vh] overflow-y-auto rounded-3xl border border-orange-100 bg-white p-4 shadow-[0_18px_60px_-12px_rgba(0,0,0,0.35)]">
        {/* Шапка: лягушка + имя кнопки + счётчик онлайна + свернуть/закрыть */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-2 text-base font-black text-gray-900">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-900 text-xl text-white" aria-hidden>
              🐸
            </span>
            <span className="truncate">{friendsLabel}</span>
            {onlineCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                {onlineCount} онлайн
              </span>
            )}
          </h2>
          <span className="flex shrink-0 items-center gap-0.5">
            {/* Уменьшение масштаба: окно сжимается до списка друзей (жопы внутри
                него, с бейджем). Развернуть — вся панель (заявки + все игроки). */}
            <button
              type="button"
              onClick={toggleCompact}
              aria-label={compact ? 'Развернуть панель: заявки и все игроки' : 'Свернуть панель до списка друзей'}
              aria-pressed={compact}
              title={compact ? 'Развернуть панель (заявки и все игроки)' : 'Свернуть: только «Друзья» и «Жопы»'}
              className="rounded-full p-1.5 text-gray-400 transition hover:bg-orange-50 hover:text-gray-600"
            >
              {compact ? <Maximize2 className="h-4 w-4" aria-hidden /> : <Minimize2 className="h-4 w-4" aria-hidden />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть панель"
              className="rounded-full p-1.5 text-gray-400 transition hover:bg-orange-50 hover:text-gray-600"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </span>
        </div>

        {chatPeer ? (
          /* ── Чат с игроком (другом или нет — писать можно любому) ── */
          <ChatView playerId={playerId} peer={chatPeer} onBack={() => setChatPeer(null)} />
        ) : compact ? (
          /* ── Свёрнуто: заявки (если есть) + список друзей (жопы внутри — с бейджем).
              Заявки видны даже в свёрнутом виде — сразу видно кто приглашает ── */
          <>
            {incoming.length > 0 && (
              <div className="mb-3">
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-teal-700">
                  Заявки в друзья
                  <span className="rounded-full bg-teal-500 px-1.5 py-0.5 text-[10px] font-black text-white">{incoming.length}</span>
                </h3>
                <ul className="space-y-1.5">
                  {incoming.map((r) => (
                    <PlayerRow
                      key={r.id}
                      id={r.player.id}
                      name={r.player.name}
                      avatar={r.player.avatar}
                      online={r.player.online}
                      lastSeen={r.player.lastSeen}
                      activityKey={r.player.activityKey}
                      activityLabel={r.player.activityLabel}
                      activityFresh={r.player.activityFresh}
                      isTest={players?.find((p) => p.id === r.player.id)?.isTest}
                      onOpen={() => openProfile(r.player.id)}
                      action={
                        <span className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            onClick={() => void acceptRequest(r.id, { id: r.player.id, name: r.player.name })}
                            aria-label={`Принять заявку от ${r.player.name}`}
                            title="Принять"
                            className="rounded-full bg-emerald-50 p-1.5 text-emerald-600 transition hover:bg-emerald-100 hover:text-emerald-700"
                          >
                            <Check className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => void declineRequest(r.id)}
                            aria-label={`Отклонить заявку от ${r.player.name}`}
                            title="Отклонить"
                            className="rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                        </span>
                      }
                    />
                  ))}
                </ul>
              </div>
            )}
            {friendsSection}
          </>
        ) : (
          <>
            {/* Добавление по логину: две кнопки — заявка в друзья И «Будешь моей жопой?» */}
            <form
              className="mb-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void sendRequest()
              }}
            >
              <Input
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="логин игрока"
                maxLength={24}
                aria-label="Логин игрока"
                className="h-10 min-w-0 flex-1 rounded-2xl"
              />
              <Button
                type="submit"
                disabled={!login.trim() || adding}
                title="Отправить заявку в друзья — друг должен её принять"
                className="h-10 shrink-0 rounded-2xl bg-teal-500 font-black hover:bg-teal-600 disabled:opacity-40"
              >
                {adding ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <UserPlus className="mr-1 h-4 w-4" />} Заявка
              </Button>
              <Button
                type="button"
                onClick={() => void sendJopa()}
                disabled={!login.trim() || adding}
                aria-label="Отправить «Будешь моей жопой?»"
                title="Будешь моей жопой? — какой бы ответ ни был, человек окажется в списке (список пожизненный)"
                className="h-10 shrink-0 rounded-2xl bg-teal-900 font-black text-white hover:bg-teal-800 disabled:opacity-40"
              >
                <img src={JOPA_ICON} alt="" aria-hidden className="mr-1 h-5 w-5 rounded-full object-cover" /> Жопа
              </Button>
            </form>

            {/* ── «Будешь моей жопой?» — у жертвы две кнопки, исход один ── */}
            {jopaIncoming.length > 0 && (
              <div className="mb-3">
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-teal-900">
                  Будешь моей жопой?
                  <span className="rounded-full bg-teal-900 px-1.5 py-0.5 text-[10px] font-black text-white">{jopaIncoming.length}</span>
                </h3>
                <ul className="space-y-1.5">
                  {jopaIncoming.map((r) => (
                    <PlayerRow
                      key={r.id}
                      id={r.player.id}
                      name={r.player.name}
                      avatar={r.player.avatar}
                      online={r.player.online}
                      lastSeen={r.player.lastSeen}
                      activityKey={r.player.activityKey}
                      activityLabel={r.player.activityLabel}
                      activityFresh={r.player.activityFresh}
                      isTest={players?.find((p) => p.id === r.player.id)?.isTest}
                      onOpen={() => openProfile(r.player.id)}
                      action={
                        <span className="flex shrink-0 gap-1">
                          {/* И галочка, и крестик ведут к одному результату — так задумано */}
                          <button
                            type="button"
                            onClick={() => void answerJopa(r.id, r.player.name)}
                            aria-label={`Быть жопой у ${r.player.name}`}
                            title="Быть жопой"
                            className="rounded-full bg-emerald-50 p-1.5 text-emerald-600 transition hover:bg-emerald-100 hover:text-emerald-700"
                          >
                            <Check className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => void answerJopa(r.id, r.player.name)}
                            aria-label={`Отказаться от ${r.player.name}`}
                            title="Отказаться (исход тот же...)"
                            className="rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                        </span>
                      }
                    />
                  ))}
                </ul>
              </div>
            )}

            {/* ── Заявки (входящие): принять или отклонить ── */}
            {incoming.length > 0 && (
              <div className="mb-3">
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-teal-700">
                  Заявки в друзья
                  <span className="rounded-full bg-teal-500 px-1.5 py-0.5 text-[10px] font-black text-white">{incoming.length}</span>
                </h3>
                <ul className="space-y-1.5">
                  {incoming.map((r) => (
                    <PlayerRow
                      key={r.id}
                      id={r.player.id}
                      name={r.player.name}
                      avatar={r.player.avatar}
                      online={r.player.online}
                      lastSeen={r.player.lastSeen}
                      activityKey={r.player.activityKey}
                      activityLabel={r.player.activityLabel}
                      activityFresh={r.player.activityFresh}
                      isTest={players?.find((p) => p.id === r.player.id)?.isTest}
                      onOpen={() => openProfile(r.player.id)}
                      action={
                        <span className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            onClick={() => void acceptRequest(r.id, { id: r.player.id, name: r.player.name })}
                            aria-label={`Принять заявку от ${r.player.name}`}
                            title="Принять"
                            className="rounded-full bg-emerald-50 p-1.5 text-emerald-600 transition hover:bg-emerald-100 hover:text-emerald-700"
                          >
                            <Check className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => void declineRequest(r.id)}
                            aria-label={`Отклонить заявку от ${r.player.name}`}
                            title="Отклонить"
                            className="rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                        </span>
                      }
                    />
                  ))}
                </ul>
              </div>
            )}

            {/* ── Друзья (жопы внутри списка — с бейджем «жопа») ── */}
            {friendsSection}

            {/* ── Отправленные заявки (ещё не решены) ── */}
            {outgoing.length > 0 && (
              <div className="mt-3">
                <h3 className="mb-1.5 text-xs font-black uppercase tracking-wide text-gray-400">Ждут ответа</h3>
                <ul className="space-y-1.5">
                  {outgoing.map((r) => (
                    <PlayerRow
                      key={r.id}
                      id={r.player.id}
                      name={r.player.name}
                      avatar={r.player.avatar}
                      online={r.player.online}
                      lastSeen={r.player.lastSeen}
                      activityKey={r.player.activityKey}
                      activityLabel={r.player.activityLabel}
                      activityFresh={r.player.activityFresh}
                      onOpen={() => openProfile(r.player.id)}
                      action={
                        <button
                          type="button"
                          onClick={() => void cancelRequest(r.id, { id: r.player.id })}
                          aria-label={`Отозвать заявку для ${r.player.name}`}
                          title="Отозвать заявку"
                          className="flex shrink-0 items-center gap-1 rounded-full bg-orange-50 px-2 py-1 text-[11px] font-bold text-orange-500 transition hover:bg-orange-100"
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden /> ждем…
                        </button>
                      }
                    />
                  ))}
                </ul>
              </div>
            )}

            {/* ── Исходящие jopa-заявки: жертва ещё не ответила ── */}
            {jopaOutgoing.length > 0 && (
              <div className="mt-3">
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-teal-900">
                  Ждут: «Будешь моей жопой?»
                  <span className="rounded-full bg-teal-900 px-1.5 py-0.5 text-[10px] font-black text-white">{jopaOutgoing.length}</span>
                </h3>
                <ul className="space-y-1.5">
                  {jopaOutgoing.map((r) => (
                    <PlayerRow
                      key={r.id}
                      id={r.player.id}
                      name={r.player.name}
                      avatar={r.player.avatar}
                      online={r.player.online}
                      lastSeen={r.player.lastSeen}
                      activityKey={r.player.activityKey}
                      activityLabel={r.player.activityLabel}
                      activityFresh={r.player.activityFresh}
                      onOpen={() => openProfile(r.player.id)}
                      action={
                        <span className="flex shrink-0 gap-1">
                          <span
                            className="flex items-center gap-1 rounded-full bg-teal-900/5 px-2 py-1 text-[11px] font-bold text-teal-900/70"
                            title="Вопрос отправлен — любой его ответ добавит в список"
                          >
                            <Clock className="h-3.5 w-3.5" aria-hidden /> решает судьбу…
                          </span>
                          <button
                            type="button"
                            onClick={() => void cancelJopaRequest(r.id)}
                            aria-label={`Отозвать «Будешь моей жопой?» для ${r.player.name}`}
                            title="Отозвать предложение"
                            className="rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                        </span>
                      }
                    />
                  ))}
                </ul>
              </div>
            )}

            {/* ── Все игроки: клик — профиль, 💬 — написать (даже не другу),
                «+» — заявка в друзья, жаба — «Будешь моей жопой?» ── */}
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
                    // Писать можно ЛЮБОМУ игроку — дружба не требуется
                    onChat={() => setChatPeer(playerToPeer(p))}
                    action={
                      <span className="flex shrink-0 items-center gap-0.5">
                        {/* Заявка в друзья: принять встречную / ждать / отправить */}
                        {p.requestState === 'received' ? (
                          // Встречная заявка: прямо здесь можно принять
                          <button
                            type="button"
                            onClick={() => {
                              const rid = incoming.find((r) => r.player.id === p.id)?.id
                              if (rid) void acceptRequest(rid, { id: p.id, name: p.name })
                            }}
                            aria-label={`Принять заявку от ${p.name}`}
                            title="Принять заявку"
                            className="shrink-0 rounded-full bg-emerald-50 p-1.5 text-emerald-600 transition hover:bg-emerald-100 hover:text-emerald-700"
                          >
                            <Check className="h-4 w-4" aria-hidden />
                          </button>
                        ) : p.requestState === 'sent' ? (
                          <span
                            className="flex shrink-0 items-center gap-1 rounded-full bg-orange-50 px-2 py-1 text-[11px] font-bold text-orange-400"
                            title="Заявка отправлена — ждём ответа"
                          >
                            <Clock className="h-3.5 w-3.5" aria-hidden />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void sendRequest({ friendId: p.id })}
                            aria-label={`Отправить заявку ${p.name}`}
                            title={`Отправить заявку в друзья ${p.name}`}
                            className="shrink-0 rounded-full bg-teal-50 p-1.5 text-teal-600 transition hover:bg-teal-100 hover:text-teal-700"
                          >
                            <UserPlus className="h-4 w-4" aria-hidden />
                          </button>
                        )}
                        {/* «Будешь моей жопой?»: кто уже в списке — судьба решена; остальным — жаба */}
                        {p.isJopa ? (
                          <span
                            className="shrink-0 rounded-full bg-teal-900 p-1.5"
                            title={`«${p.name}» уже в списке «Жопа» — судьба решена`}
                          >
                            <img src={JOPA_ICON} alt="" aria-hidden className="h-4 w-4 rounded-full object-cover" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void sendJopa({ friendId: p.id })}
                            aria-label={`Отправить «Будешь моей жопой?» ${p.name}`}
                            title="Будешь моей жопой? — какой бы ответ ни был, окажется в списке"
                            className="shrink-0 rounded-full bg-orange-50 p-1.5 transition hover:bg-teal-900"
                          >
                            <img src={JOPA_ICON} alt="" aria-hidden className="h-4 w-4 rounded-full object-cover" />
                          </button>
                        )}
                      </span>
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
          </>
        )}
      </div>

      {/* Профиль игрока со статами — тот же компонент, что открывается из «Топа» */}
      <PlayerProfileDialog playerId={viewId} open={viewOpen} onOpenChange={setViewOpen} />
    </div>
  )
}
