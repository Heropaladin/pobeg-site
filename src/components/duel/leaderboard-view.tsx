'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { applyServerStats, usePlayer } from '@/lib/player'
import { isImageAvatar } from '@/lib/shop'
import { leagueInfo } from '@/lib/types'
import { useMounted } from '@/lib/use-mounted'
import { AvatarView } from './player-avatar'
import { PlayerProfileDialog } from './buns-section'
import { Crown, Flame, Loader2, RefreshCw } from 'lucide-react'

type Mode = 'rating' | 'weekly' | 'xp'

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
  weeklyPoints: number
  league: number
  studyStreak: number
  bips: number
  bunsCount: number
}

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'rating', label: 'Рейтинг', hint: 'очки за победы в дуэлях' },
  { id: 'weekly', label: 'Неделя', hint: '150+ очков — переход в следующую лигу' },
  { id: 'xp', label: 'Опыт', hint: 'всего накоплено XP' },
]

// Вкладка «Топ»: таблица лидеров с лигами, сериями побед и недельным зачётом
export function LeaderboardView() {
  const mounted = useMounted()
  const profile = usePlayer((s) => s.profile)
  const [mode, setMode] = useState<Mode>('rating')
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

  // Тихая синхронизация своего профиля (для бейджа лиги)
  useEffect(() => {
    if (!mounted || !profile.id) return
    api
      .playerState({ id: profile.id, name: profile.name, avatar: profile.avatar })
      .then((res) => applyServerStats(res.stats))
      .catch(() => undefined)
  }, [mounted, profile.id, profile.name, profile.avatar])

  const myLeague = leagueInfo(profile.league)
  const valueOf = (r: Row) => (mode === 'weekly' ? r.weeklyPoints : mode === 'xp' ? r.totalXp : r.rating)
  const myRow = rows?.find((r) => r.id === profile.id)

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">🏆 Таблица лидеров</h1>
        <p className="text-sm text-gray-500">Соревнуйтесь с друзьями и поднимайтесь в лигах</p>
      </div>

      {/* Моя лига и прогресс недели */}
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
              <span className={`rounded-full px-2.5 py-0.5 ${myLeague.badge}`}>
                {myLeague.icon} {myLeague.name}
              </span>
              <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-teal-700">Рейтинг: {profile.rating}</span>
              {profile.streak > 0 && (
                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-600">🔥 {profile.streak}</span>
              )}
            </div>
          </div>
          <div className="shrink-0 text-center">
            <div className="text-xl font-black text-orange-500">{profile.weeklyPoints}</div>
            <div className="text-[10px] font-bold uppercase text-gray-400">очк./нед.</div>
          </div>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
          <div
            className="h-full rounded-full bg-teal-400 transition-all"
            style={{ width: `${Math.min(100, (profile.weeklyPoints / 150) * 100)}%` }}
          />
        </div>
        <p className="mt-1 text-[11px] font-semibold text-gray-400">
          {profile.weeklyPoints >= 150
            ? 'По итогам недели вы перейдёте в следующую лигу!'
            : `До перехода в следующую лигу: ${150 - profile.weeklyPoints} очков за неделю`}
        </p>
      </div>

      {/* Переключатель режима */}
      <div className="mb-3 flex gap-2">
        {MODES.map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            className={`h-10 flex-1 rounded-2xl border-2 text-sm font-black transition ${
              mode === m.id ? 'border-teal-500 bg-teal-500 text-white' : 'border-orange-100 bg-white text-gray-600 hover:border-teal-300'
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
              const league = leagueInfo(r.league)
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
                        <span className={`rounded-full px-1.5 py-0.5 ${league.badge}`}>
                          {league.icon} {league.name.replace(' лига', '')}
                        </span>
                        {r.streak > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-orange-500">
                            <Flame className="h-3 w-3" /> {r.streak}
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
                      <div className="text-lg font-black text-orange-500">{valueOf(r)}</div>
                      <div className="text-[10px] font-bold uppercase text-gray-400">
                        {mode === 'weekly' ? 'за неделю' : mode === 'xp' ? 'XP' : 'рейтинг'}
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
        <p className="mt-2 text-center text-xs text-gray-400">Вы вне топ-50 — играйте дуэли, чтобы подняться!</p>
      )}

      {/* Просмотр профиля другого игрока */}
      <PlayerProfileDialog playerId={viewId} open={viewOpen} onOpenChange={setViewOpen} />

      <div className="mt-3 text-center">
        <Button variant="outline" onClick={() => void load(mode)} disabled={loading} className="rounded-full font-bold">
          <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Обновить
        </Button>
      </div>

      <div className="mt-4 rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
        <b>Как это работает.</b> Победа в дуэли: +20 рейтинга и +20 очков недели, поражение: −10 рейтинга и +10 очков
        недели. Наберите 150 очков за неделю — перейдёте в следующую лигу: Бронзовая → Серебряная → Золотая → Магическая.
        Серия побед (🔥) обнуляется при первом поражении.
      </div>
    </div>
  )
}
