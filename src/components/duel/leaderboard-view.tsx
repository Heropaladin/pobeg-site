'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type FriendDto } from '@/lib/api'
import { applyServerStats, usePlayer, type PromoState } from '@/lib/player'
import { isImageAvatar } from '@/lib/shop'
import { LP_MAX, PROMO_FAIL_LP, promoWinsNeeded } from '@/lib/ranked'
import { useMounted } from '@/lib/use-mounted'
import { AvatarView } from './player-avatar'
import { RankBadge, RankProgress } from './rank-badge'
import { PlayerProfileDialog } from './buns-section'
import { useToast } from '@/hooks/use-toast'
import { Crown, Flame, Loader2, RefreshCw, Trophy, UserPlus, Users, X, Zap } from 'lucide-react'

type Mode = 'ranked' | 'rating' | 'xp' | 'bips' | 'bipsBest' | 'units' | 'words'

interface Row {
  rank: number
  id: string
  name: string
  avatar: string
  xp: number
  totalXp: number
  rating: number
  wins: number
  duels: number
  streak: number
  bestStreak: number
  rankLeague: number
  rankDiv: number
  lp: number
  mmr: number
  promo: PromoState | null
  studyStreak: number
  bestStudyStreak: number
  bips: number
  unitsCompleted: number
  wordsLearned: number
  bunsCount: number
}

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'ranked', label: 'Ранг', hint: 'лиги и дивизионы: 100 LP → промо-серия' },
  { id: 'rating', label: 'Рейтинг', hint: 'очки за победы в дуэлях' },
  { id: 'xp', label: 'Опыт', hint: 'всего накоплено XP' },
  { id: 'bips', label: 'Бипки', hint: 'бипки сейчас: за юнит каждый день без пропуска · пропуск обнуляет серию' },
  { id: 'bipsBest', label: 'Рекорд', hint: 'бипки-рекорд: стрик сорвался, а лучшая серия осталась' },
  { id: 'units', label: 'Юниты', hint: 'сколько юнитов пройдено полностью' },
  { id: 'words', label: 'Слова', hint: 'сколько слов выучено в пройденных юнитах' },
]

// ─── Друзья (Task 2-b) ─────────────────────────────────────────────────────

// Иконка активности по ключу (frog/study/duel/broccoli/quiz — совпадает с useActivity)
const ACTIVITY_ICONS: Record<string, string> = {
  frog: '🐸',
  study: '📚',
  duel: '⚔️',
  broccoli: '🥦',
  quiz: '🧠',
}

// «был(а) N назад» по ISO-штампу lastSeen: клиент считает сам, сервер гоняет только дату
function lastSeenText(iso: string): string {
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

// Карточка «Друзья» во вкладке «Топ»: кто онлайн и чем занят.
// Полл раз в 30 секунд; добавление по логину, удаление — крестиком справа.
function FriendsCard({ playerId }: { playerId: string }) {
  const { toast } = useToast()
  const [friends, setFriends] = useState<FriendDto[] | null>(null)
  const [login, setLogin] = useState('')
  const [adding, setAdding] = useState(false)

  const loadFriends = useCallback(() => {
    api
      .friends(playerId)
      .then((res) => setFriends(res.friends))
      .catch(() => {
        // Сеть моргнула: при первой загрузке показываем пустой список, иначе тихо ждём полла
        setFriends((cur) => cur ?? [])
      })
  }, [playerId])

  useEffect(() => {
    if (!playerId) return
    loadFriends()
    const timer = window.setInterval(loadFriends, 30_000)
    return () => window.clearInterval(timer)
  }, [playerId, loadFriends])

  const addFriend = async () => {
    const username = login.trim()
    if (!username || adding) return
    setAdding(true)
    try {
      const res = await api.addFriend(playerId, username)
      setFriends((cur) => {
        const list = cur ? cur.filter((f) => f.id !== res.friend.id) : []
        return [res.friend, ...list]
      })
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

  const removeFriend = async (f: FriendDto) => {
    try {
      await api.removeFriend(playerId, f.id)
      setFriends((cur) => (cur ? cur.filter((x) => x.id !== f.id) : cur))
      toast({ title: 'Друг удалён', description: `${f.name} убран из списка` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось удалить друга',
        variant: 'destructive',
      })
    }
  }

  const onlineCount = friends?.filter((f) => f.online).length ?? 0

  return (
    <div className="mb-4 rounded-3xl border border-orange-100 bg-white p-4 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-black text-gray-900">
          <Users className="h-4.5 w-4.5 text-teal-500" aria-hidden />
          Друзья
          {friends && friends.length > 0 && (
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-700">{friends.length}</span>
          )}
        </h2>
        {onlineCount > 0 && (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" aria-hidden />
            {onlineCount} онлайн
          </span>
        )}
      </div>

      {/* Добавление по логину: Enter тоже работает */}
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

      {friends === null ? (
        <div className="grid place-items-center py-5 text-teal-500">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : friends.length === 0 ? (
        <p className="py-3 text-center text-sm font-semibold text-gray-400">
          Пока нет друзей. Добавьте по логину — увидите, кто онлайн и чем занят
        </p>
      ) : (
        <ul className="nice-scroll max-h-96 space-y-1.5 overflow-y-auto pr-1">
          {friends.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-2xl border border-orange-50 bg-white px-3 py-2 transition hover:bg-orange-50/50">
              <span className="relative shrink-0">
                <span className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-orange-50 text-2xl" aria-hidden>
                  <AvatarView avatar={f.avatar} fill={isImageAvatar(f.avatar)} />
                </span>
                {f.online && (
                  <span
                    className="absolute -bottom-0.5 -right-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-emerald-500"
                    title="онлайн"
                  />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-black text-gray-900">{f.name}</div>
                <div className="mt-0.5 text-[11px] font-bold">
                  {f.online ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
                      онлайн
                    </span>
                  ) : (
                    <span className="text-gray-400">{lastSeenText(f.lastSeen)}</span>
                  )}
                </div>
                {f.activityFresh && f.activityLabel && (
                  <div className="mt-1">
                    <span
                      className="inline-flex max-w-full items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-600"
                      title={f.activityLabel}
                    >
                      <span aria-hidden>{ACTIVITY_ICONS[f.activityKey] ?? '✨'}</span>
                      <span className="truncate">{f.activityLabel}</span>
                    </span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void removeFriend(f)}
                aria-label={`Удалить из друзей ${f.name}`}
                title={`Удалить ${f.name} из друзей`}
                className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Вкладка «Топ»: дуальные (ранг, рейтинг, опыт) и учебные (бипки, рекорд, юниты, слова) лидерборды
export function LeaderboardView() {
  const mounted = useMounted()
  const profile = usePlayer((s) => s.profile)
  const [mode, setMode] = useState<Mode>('ranked')
  // Актуальный режим для слушателей событий (Task 2-b): не добавляем mode в их
  // зависимости, чтобы тихий синк/событие не дёргали лишнюю перезагрузку при смене режима
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [viewId, setViewId] = useState<string | null>(null)
  const [viewOpen, setViewOpen] = useState(false)

  const openProfile = useCallback((id: string) => {
    setViewId(id)
    setViewOpen(true)
  }, [])

  const load = useCallback(async (m: Mode) => {
    setLoading(true)
    setError('')
    try {
      const res = await api.leaderboard(m)
      setRows(res.players)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить таблицу лидеров')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!mounted) return
    void load(mode)
  }, [mode, mounted, load])

  // Task 2-b: профиль игрока обновился на сервере (кнопка «Сохранить» в профиле,
  // смена аватара) — сразу перечитываем строки топа, чтобы новые имя/аватар
  // появились без ожидания следующего синка. load не меняет профиль — цикла нет.
  useEffect(() => {
    if (!mounted) return
    const onProfileUpdated = () => void load(modeRef.current)
    window.addEventListener('galina:profile-updated', onProfileUpdated)
    return () => window.removeEventListener('galina:profile-updated', onProfileUpdated)
  }, [mounted, load])

  // Тихая синхронизация своего профиля (для бейджа ранга и шкалы LP).
  // Task 2-b: синк мог ДОЛЕТЕТЬ до сервера с новым именем/аватаром (пуш из профиля
  // был неудачным) — после него тоже перечитываем строки топа. load стабилен и
  // не меняет profile.name/avatar, поэтому бесконечного цикла не будет.
  useEffect(() => {
    if (!mounted || !profile.id) return
    api
      .playerState({ id: profile.id, name: profile.name, avatar: profile.avatar })
      .then((res) => {
        applyServerStats(res.stats)
        void load(modeRef.current)
      })
      .catch(() => undefined)
  }, [mounted, profile.id, profile.name, profile.avatar, load])

  const valueOf = (r: Row) =>
    mode === 'xp'
      ? r.totalXp
      : mode === 'rating'
        ? r.rating
        : mode === 'bips'
          ? r.studyStreak
          : mode === 'bipsBest'
            ? r.bestStudyStreak
            : mode === 'units'
              ? r.unitsCompleted
              : mode === 'words'
                ? r.wordsLearned
                : r.lp
  const valueLabel =
    mode === 'ranked'
      ? 'LP'
      : mode === 'xp'
        ? 'XP'
        : mode === 'rating'
          ? 'рейтинг'
          : mode === 'bips'
            ? 'сейчас'
            : mode === 'bipsBest'
              ? 'рекорд'
              : mode === 'units'
                ? 'юнитов'
                : 'слов'
  const isDuelMode = mode === 'ranked' || mode === 'rating' || mode === 'xp'
  const myRow = rows?.find((r) => r.id === profile.id)

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">🏆 Таблица лидеров</h1>
        <p className="text-sm text-gray-500">Ранг, рейтинг, опыт, бипки, юниты и слова — 7 способов сравнить прогресс</p>
      </div>

      {/* Task 2-b: Друзья — кто онлайн, чем занят; добавление по логину */}
      {profile.id && <FriendsCard playerId={profile.id} />}

      {/* Мой ранг и прогресс LP */}
      <div className="mb-4 rounded-3xl border border-orange-100 bg-white p-4 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
        <div className="flex items-center gap-3">
          <span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-orange-50 text-3xl" aria-hidden>
            <AvatarView avatar={profile.avatar} fill={isImageAvatar(profile.avatar)} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-black text-gray-900">
              {profile.name} <span className="text-xs font-bold text-orange-400">(вы)</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold">
              <RankBadge league={profile.rankLeague} division={profile.rankDiv} promo={profile.promo} />
              <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-teal-700">Рейтинг: {profile.rating}</span>
              {profile.streak > 0 && (
                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-600">🔥 {profile.streak}</span>
              )}
              {mode === 'bips' && (
                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-600" title="Бипки сейчас">
                  ⚡ {profile.studyStreak}
                </span>
              )}
              {mode === 'bipsBest' && (
                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-600" title="Рекорд бипок">
                  🏆 {profile.bestStudyStreak}
                </span>
              )}
              {mode === 'units' && (
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-teal-700" title="Пройдено юнитов">
                  📗 {profile.unitsCompleted}
                </span>
              )}
              {mode === 'words' && (
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-teal-700" title="Выучено слов">
                  🔤 {profile.wordsLearned}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="mt-3">
          <RankProgress
            league={profile.rankLeague}
            division={profile.rankDiv}
            lp={profile.lp}
            promo={profile.promo}
            demotionShield={profile.demotionShield}
            compact
          />
        </div>
      </div>

      {/* Переключатель режима: 3 дуальных + 4 учебных показателя */}
      <div className="mb-2 grid grid-cols-3 gap-2">
        {MODES.slice(0, 3).map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={`h-10 rounded-2xl border-2 text-sm font-black transition ${
              mode === m.id ? 'border-teal-500 bg-teal-500 text-white' : 'border-orange-100 bg-white text-gray-600 hover:border-teal-300'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-4 gap-2">
        {MODES.slice(3).map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={`h-10 rounded-2xl border-2 text-xs font-black transition sm:text-sm ${
              mode === m.id ? 'border-orange-400 bg-orange-400 text-white' : 'border-orange-100 bg-white text-gray-600 hover:border-orange-300'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="mb-3 text-center text-[11px] font-semibold text-gray-400">{MODES.find((m) => m.id === mode)?.hint}</p>
      <p className="mb-3 text-center text-[11px] font-semibold text-teal-600">Нажмите на игрока — откроется его профиль</p>

      {error && <p className="mb-3 text-center text-sm font-bold text-red-500">{error}</p>}

      <div className="overflow-hidden rounded-3xl border border-orange-100 bg-white shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
        {loading && !rows && (
          <div className="grid place-items-center py-10 text-teal-500">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}
        {rows && rows.length === 0 && <p className="py-10 text-center text-sm font-bold text-gray-400">Пока никто не играл</p>}
        {rows && rows.length > 0 && (
          <ul className="divide-y divide-orange-50">
            {rows.map((r) => {
              const isMe = r.id === profile.id
              const medal = r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : null
              return (
                <li
                  key={r.id}
                  className={isMe ? 'bg-teal-50/70' : ''}
                  aria-current={isMe ? 'true' : undefined}
                >
                  <button
                    type="button"
                    onClick={() => openProfile(r.id)}
                    aria-label={`Открыть профиль игрока ${r.name}`}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-orange-50/70"
                  >
                    <span className="w-8 shrink-0 text-center text-sm font-black text-gray-400" aria-label={`Место ${r.rank}`}>
                      {medal ?? r.rank}
                    </span>
                    <span
                      className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-orange-50 text-2xl"
                      aria-hidden
                    >
                      <AvatarView avatar={r.avatar} fill={isImageAvatar(r.avatar)} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-black text-gray-900">
                          {r.name}
                          {isMe && <span className="ml-1 text-[10px] font-bold text-teal-500">(вы)</span>}
                        </span>
                        <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        <RankBadge league={r.rankLeague} division={r.rankDiv} promo={r.promo} />
                        {isDuelMode && r.streak > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-orange-500">
                            <Flame className="h-3 w-3" /> {r.streak}
                          </span>
                        )}
                        {mode === 'bips' && r.bestStudyStreak > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-orange-500" title="Рекорд бипок">
                            <Trophy className="h-3 w-3" /> {r.bestStudyStreak}
                          </span>
                        )}
                        {mode === 'bipsBest' && r.studyStreak > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-orange-500" title="Бипки сейчас">
                            <Zap className="h-3 w-3" /> {r.studyStreak}
                          </span>
                        )}
                        {mode === 'units' && r.wordsLearned > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-1.5 py-0.5 text-teal-700" title="Выучено слов">
                            🔤 {r.wordsLearned}
                          </span>
                        )}
                        {mode === 'words' && r.unitsCompleted > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-1.5 py-0.5 text-teal-700" title="Пройдено юнитов">
                            📗 {r.unitsCompleted}
                          </span>
                        )}
                        {r.bunsCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 px-1.5 py-0.5 text-orange-600" title="Булочки Галлины">
                            🥐 {r.bunsCount}
                          </span>
                        )}
                        <span className="text-gray-400">
                          {r.wins}/{r.duels} побед
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-lg font-black text-orange-500">
                        {mode === 'ranked' && r.promo ? (
                          <span className="text-purple-500">
                            {r.promo.wins}-{r.promo.losses}
                          </span>
                        ) : (
                          valueOf(r)
                        )}
                      </div>
                      <div className="text-[10px] font-bold uppercase text-gray-400">
                        {mode === 'ranked' ? (r.promo ? `промо Bo${r.promo.bestOf}` : 'LP') : valueLabel}
                      </div>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {myRow && myRow.rank > (rows?.length ?? 0) && (
        <p className="mt-2 text-center text-xs text-gray-400">Вы вне топ-50 — прогрессируйте, чтобы подняться!</p>
      )}

      {/* Просмотр профиля другого игрока */}
      <PlayerProfileDialog playerId={viewId} open={viewOpen} onOpenChange={setViewOpen} />

      <div className="mt-3 text-center">
        <Button variant="outline" onClick={() => void load(mode)} disabled={loading} className="rounded-full font-bold">
          <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Обновить
        </Button>
      </div>

      <div className="mt-4 rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
        <b>Как работает ранговый ладдер.</b> Каждая лига (🥉 Бронзовая → 🥈 Серебряная → 🥇 Золотая → 🔮 Магическая) делится
        на дивизионы IV → III → II → I. Внутри ранга копятся LP: победа обычно +2…4 LP, поражение −1…4 LP — чем сильнее
        соперник, тем щедрее награда. {LP_MAX} LP запускают промо-серию: повышение дивизиона — Bo3 (2 победы), переход в
        новую лигу — Bo5 (3 победы). Провал серии возвращает на {PROMO_FAIL_LP} LP, поражение на 0 LP без 🛡-щита понижает ранг.
        Повторные дуэли с одними и тем же соперниками не штрафуются.
      </div>
      <p className="mt-2 text-center text-[11px] font-semibold text-gray-400">
        Промо-серия считается по любым рейтинговым дуэлям: {promoWinsNeeded(3)} победы для Bo3, {promoWinsNeeded(5)} для Bo5.
      </p>
    </div>
  )
}
