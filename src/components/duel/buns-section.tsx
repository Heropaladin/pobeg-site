'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { Progress } from '@/components/ui/progress'
import { api } from '@/lib/api'
import { BUN_STREAK_AT, bunTitle, levelFromXp, usePlayer, type BunDto, type PublicProfile } from '@/lib/player'
import { isImageAvatar } from '@/lib/shop'
import { leagueInfo } from '@/lib/types'
import { AvatarView } from './player-avatar'
import { useMounted } from '@/lib/use-mounted'
import { useToast } from '@/hooks/use-toast'
import { Crown, Flame, Gift, Loader2, Pencil, Zap } from 'lucide-react'

// ─── Карточка одной булочки ───────────────────────────────────────────────────

function BunCard({ bun, editable, onChanged }: { bun: BunDto; editable: boolean; onChanged?: (bun: BunDto) => void }) {
  const received = bun.giftState === 'RECEIVED'
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(bun.giftText)
  const [state, setState] = useState<'WISH' | 'RECEIVED'>(bun.giftState)
  const [saving, setSaving] = useState(false)
  const { toast } = useToast()

  const openDialog = () => {
    setText(bun.giftText)
    setState(bun.giftState)
    setOpen(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      const res = await api.updateBun({
        playerId: usePlayer.getState().profile.id,
        bunId: bun.id,
        giftText: text.trim(),
        giftState: state,
      })
      onChanged?.(res.bun)
      setOpen(false)
      toast({ title: res.bun.giftText ? 'Подарок сохранён' : 'Подарок очищен', description: bunTitle(res.bun.index) })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`flex items-center gap-3 rounded-2xl border-2 p-3 ${received ? 'border-teal-200 bg-teal-50/50' : 'border-orange-100 bg-white'}`}>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-orange-50 text-3xl" aria-hidden>
        🥐
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-black text-gray-900">{bunTitle(bun.index)}</span>
          {bun.giftText ? (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${received ? 'bg-teal-100 text-teal-700' : 'bg-orange-100 text-orange-600'}`}>
              {received ? '✓ подарок получен' : '🎁 подарок выбран'}
            </span>
          ) : (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-400">ждёт обмена</span>
          )}
        </div>
        {bun.giftText ? (
          <div className="mt-0.5 truncate text-xs font-semibold text-gray-600" title={bun.giftText}>
            {received ? 'Получил: ' : 'Хочу: '}
            {bun.giftText}
          </div>
        ) : (
          <div className="mt-0.5 text-xs text-gray-400">Обменяйте на подарок — впишите, чего хотите</div>
        )}
      </div>
      {editable && (
        <Button onClick={openDialog} variant={bun.giftText ? 'outline' : 'default'} className="shrink-0 rounded-full font-black">
          {bun.giftText ? <Pencil className="mr-1 h-4 w-4" /> : <Gift className="mr-1 h-4 w-4" />}
          {bun.giftText ? 'Изменить' : 'Обменять'}
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="text-2xl" aria-hidden>🥐</span>
              {bunTitle(bun.index)} · обмен на подарок
            </DialogTitle>
            <DialogDescription>Впишите, какой подарок вы хотите получить за эту булочку — или что уже получили.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={300}
              placeholder="Например: телефон, наушники, поход в булочную Галлины…"
              className="rounded-2xl border-orange-100"
              aria-label="Подарок за булочку"
            />
            <RadioGroup value={state} onValueChange={(v) => setState(v as 'WISH' | 'RECEIVED')} className="flex gap-4">
              <div className="flex flex-1 items-center gap-2 rounded-2xl border-2 border-orange-100 p-3">
                <RadioGroupItem value="WISH" id={`wish-${bun.id}`} />
                <Label htmlFor={`wish-${bun.id}`} className="cursor-pointer text-sm font-bold">
                  Хочу получить
                </Label>
              </div>
              <div className="flex flex-1 items-center gap-2 rounded-2xl border-2 border-orange-100 p-3">
                <RadioGroupItem value="RECEIVED" id={`got-${bun.id}`} />
                <Label htmlFor={`got-${bun.id}`} className="cursor-pointer text-sm font-bold">
                  Уже получил
                </Label>
              </div>
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} className="rounded-full">
              Отмена
            </Button>
            <Button onClick={() => void save()} disabled={saving} className="rounded-full bg-teal-500 font-black hover:bg-teal-600">
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Gift className="mr-1 h-4 w-4" />} Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ─── Секция булочек (в своём профиле и в чужом) ───────────────────────────────

export function BunsSection({ buns, editable = false, onChanged }: { buns: BunDto[]; editable?: boolean; onChanged?: (bun: BunDto) => void }) {
  if (buns.length === 0) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm font-semibold text-gray-500">
        Булочек пока нет. Учите юнит каждый день: 30 бипок подряд — и Галлина подарит булочку 🥐
      </div>
    )
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {buns.map((b) => (
        <BunCard key={b.id} bun={b} editable={editable} onChanged={onChanged} />
      ))}
    </div>
  )
}

// ─── Диалог профиля другого игрока (открывается из ладдера) ───────────────────

function ProfileStat({ emoji, label, value }: { emoji: string; label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-orange-100 bg-white p-3 text-center">
      <div className="text-xl" aria-hidden>
        {emoji}
      </div>
      <div className="mt-0.5 text-lg font-black text-gray-900">{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</div>
    </div>
  )
}

export function PlayerProfileDialog({ playerId, open, onOpenChange }: { playerId: string | null; open: boolean; onOpenChange: (v: boolean) => void }) {
  const mounted = useMounted()
  const myId = usePlayer((s) => s.profile.id)
  // Результат привязан к id игрока: при смене playerId старые данные перестают показываться,
  // пока придут новые (без прямых setState внутри эффекта)
  const [result, setResult] = useState<{ id: string; data?: { profile: PublicProfile; buns: BunDto[] }; error?: string } | null>(null)

  useEffect(() => {
    if (!open || !playerId || !mounted) return
    let cancelled = false
    api
      .getPlayerProfile(playerId)
      .then((d) => {
        if (!cancelled) setResult({ id: playerId, data: d })
      })
      .catch((e: unknown) => {
        if (!cancelled) setResult({ id: playerId, error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' })
      })
    return () => {
      cancelled = true
    }
  }, [open, playerId, mounted])

  const fresh = result && result.id === playerId ? result : null
  const p = fresh?.data?.profile ?? null
  const error = fresh?.error ?? ''
  const level = p ? levelFromXp(p.totalXp).level : 0
  const league = p ? leagueInfo(p.league) : null
  const isMe = playerId === myId

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto rounded-3xl">
        {!fresh && !error && (
          <div className="grid place-items-center py-10 text-teal-500">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}
        {error && <p className="py-6 text-center text-sm font-bold text-red-500">{error}</p>}
        {p && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span
                className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-orange-100 text-4xl ring-4 ring-orange-200"
                aria-hidden
              >
                <AvatarView avatar={p.avatar} fill={isImageAvatar(p.avatar)} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="truncate text-xl font-black text-gray-900">{p.name}</h2>
                  {isMe && <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-700">это вы</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold">
                  {league && (
                    <span className={`rounded-full px-2.5 py-0.5 ${league.badge}`}>
                      {league.icon} {league.name}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-teal-700">
                    <Crown className="h-3 w-3" /> Уровень {level} · {p.totalXp} XP
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <ProfileStat emoji="⚔️" label="дуэлей" value={p.duels} />
              <ProfileStat emoji="🏆" label="побед" value={p.wins} />
              <ProfileStat emoji="⏱" label="спринт" value={p.bestSpeedrun} />
              <ProfileStat emoji="⚡" label="бипок" value={p.bips} />
              <ProfileStat emoji="📅" label="стрик учёбы" value={p.studyStreak} />
              <ProfileStat emoji="🥐" label="булочек" value={p.bunsCount} />
            </div>

            {p.studyStreak > 0 && (
              <div className="rounded-2xl bg-orange-50/70 p-3">
                <div className="flex items-center justify-between text-xs font-black text-orange-600">
                  <span className="inline-flex items-center gap-1">
                    <Flame className="h-3.5 w-3.5" /> До булочки Галлины: {BUN_STREAK_AT - (p.studyStreak % BUN_STREAK_AT)}{' '}
                    {pluralDays(BUN_STREAK_AT - (p.studyStreak % BUN_STREAK_AT))}
                  </span>
                  <span>
                    {p.studyStreak}/{BUN_STREAK_AT}
                  </span>
                </div>
                <Progress value={((p.studyStreak % BUN_STREAK_AT) / BUN_STREAK_AT) * 100} className="mt-2 h-2 bg-orange-100 [&>div]:bg-orange-400" />
              </div>
            )}

            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-gray-900">
                <span aria-hidden>🥐</span> Булочки Галлины ({fresh?.data?.buns.length ?? 0})
              </h3>
              <BunsSection buns={fresh?.data?.buns ?? []} />
            </div>

            <p className="text-center text-[11px] font-semibold text-gray-400">
              Последняя активность:{' '}
              {new Date(p.lastSeen).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>
        )}
        {fresh?.data && (
          <DialogFooter className="sm:justify-center">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-full font-black">
              <Zap className="mr-1 h-4 w-4" /> Закрыть
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

function pluralDays(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'день'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'дня'
  return 'дней'
}

// Хук: загрузка своих булочек (для вкладки «Профиль»)
export function useMyBuns(enabled: boolean) {
  const mounted = useMounted()
  const profileId = usePlayer((s) => s.profile.id)
  const [buns, setBuns] = useState<BunDto[] | null>(null)

  useEffect(() => {
    if (!mounted || !enabled || !profileId) return
    api
      .getBuns(profileId)
      .then((res) => setBuns(res.buns))
      .catch(() => setBuns([]))
  }, [mounted, enabled, profileId])

  return { buns, setBuns }
}
