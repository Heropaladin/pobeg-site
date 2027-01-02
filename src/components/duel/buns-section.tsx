'use client'

import { useEffect, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { Progress } from '@/components/ui/progress'
import { api } from '@/lib/api'
import { useGodMode, isGodAccount } from '@/lib/god-mode'
import { useAuthState } from '@/lib/account'
import {
  BUN_SLOTS,
  BUN_STREAK_AT,
  bunKind,
  bunSlotProgress,
  daysToNextBun,
  levelFromXp,
  usePlayer,
  type BunDto,
  type PublicProfile,
} from '@/lib/player'
import { isImageAvatar } from '@/lib/shop'
import { frogLocalDayKey, frogStageOf } from '@/lib/frog'
import { frogIconColor, frogLangByCode } from '@/lib/frog-lang'
import { AvatarView } from './player-avatar'
import { RankBadge } from './rank-badge'
import { GodEditPanel } from './god-panel'
import { ProfileChips, type ProfileChipItem } from './profile-chips'
import { StudyHistorySection, StudyStatsSection } from './study-history-stats'
import { useMounted } from '@/lib/use-mounted'
import { useToast } from '@/hooks/use-toast'
import { BookOpen, Check, Crown, Eye, Flame, Gift, Loader2, Lock, Pencil, Zap } from 'lucide-react'

// ─── Склад булочек Галлины ─────────────────────────────────────────────────────
// 4 именные булочки (Пышка-упружка, Сердечная, Подтянутая плюшка, Персик в глазури).
// Пока стрик не дошёл до порога слота — булочка серая. По мере роста стрика картинка
// текущей булочки заполняется цветом слева направо, как шкала прогресса.
// Награду (подарок) можно выбрать сразу — даже для ещё серой булочки.

function fillPercent(bun: BunDto, studyStreak: number, currentIdx: number | null): number {
  if (bun.unlocked) return 100
  if (bun.index !== currentIdx) return 0
  // Прогресс текущей булочки: бипки сверх порога предыдущих слотов. Не «стрик % 30» —
  // при стрике ровно 30 (булочка разблокируется, но слот ещё не помечен) мод давал 0/30
  const inSlot = Math.max(0, Math.min(BUN_STREAK_AT, studyStreak - (bun.index - 1) * BUN_STREAK_AT))
  return (inSlot / BUN_STREAK_AT) * 100
}

// Диалог только для просмотра (чужой профиль): текст желания целиком, без редактирования.
// Обрезанная строка — не единственный вариант: клик по булочке/надписи открывает полный текст.
function WishViewDialog({
  open,
  onOpenChange,
  img,
  title,
  text,
  received,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  img: string
  title: string
  text: string
  received: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <img src={img} alt="" className="h-8 w-8 shrink-0 object-contain" aria-hidden />
            {title} · желание
          </DialogTitle>
          <DialogDescription>Полный текст желания игрока за эту булочку.</DialogDescription>
        </DialogHeader>
        <div
          className={`whitespace-pre-wrap break-words rounded-2xl border-2 p-3 text-sm font-bold leading-relaxed ${
            received ? 'border-teal-100 bg-teal-50 text-teal-700' : 'border-orange-100 bg-orange-50 text-orange-600'
          }`}
        >
          {received ? 'Получил: ' : 'Хочу: '}
          {text}
        </div>
        <DialogFooter>
          <Button
            onClick={() => onOpenChange(false)}
            className="rounded-full bg-teal-500 font-black hover:bg-teal-600"
          >
            <Zap className="mr-1 h-4 w-4" /> Закрыть
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BunSlotCard({
  slot,
  bun,
  fill,
  isCurrent,
  editable,
  onChanged,
}: {
  slot: number
  bun: BunDto | undefined
  fill: number
  isCurrent: boolean
  editable: boolean
  onChanged?: (bun: BunDto) => void
}) {
  const kind = bunKind(slot)
  const unlocked = bun?.unlocked ?? false
  const received = bun?.giftState === 'RECEIVED'
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(bun?.giftText ?? '')
  const [state, setState] = useState<'WISH' | 'RECEIVED'>(bun?.giftState ?? 'WISH')
  const [saving, setSaving] = useState(false)
  // Просмотр чужого желания (read-only) — в чужом профиле текст виден целиком
  const [wishOpen, setWishOpen] = useState(false)
  const wishViewable = !editable && !!bun?.giftText
  const { toast } = useToast()

  const openDialog = () => {
    setText(bun?.giftText ?? '')
    setState(bun?.giftState ?? 'WISH')
    setOpen(true)
  }

  const openWishView = () => setWishOpen(true)
  const wishViewKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setWishOpen(true)
    }
  }

  const save = async () => {
    if (!bun) return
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
      toast({
        title: res.bun.giftText ? 'Награда сохранена' : 'Награда очищена',
        description: `${kind.emoji} ${kind.name}`,
      })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const status = unlocked ? (
    <span className="inline-flex items-center gap-1 font-black text-teal-600">
      <Check className="h-3.5 w-3.5" /> получена
    </span>
  ) : isCurrent ? (
    <span className="inline-flex items-center gap-1 font-black text-orange-500">
      <Flame className="h-3.5 w-3.5" /> {Math.round((fill / 100) * BUN_STREAK_AT)}/{BUN_STREAK_AT} бипок
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 font-bold text-gray-400">
      <Lock className="h-3.5 w-3.5" /> с {slot * BUN_STREAK_AT} бипок
    </span>
  )

  return (
    <div
      className={`rounded-3xl border-2 p-3 text-center transition ${
        unlocked
          ? 'border-orange-300 bg-gradient-to-b from-orange-50 to-white shadow-[0_6px_20px_-8px_rgba(234,88,12,0.35)]'
          : isCurrent
            ? 'border-orange-200 bg-white'
            : 'border-gray-200 bg-gray-50/70'
      }`}
    >
      {/* Картинка булочки: серая заготовка + цветной слой, заполняющийся как шкала прогресса.
          В чужом профиле клик по булочке открывает полное желание */}
      <div
        {...(wishViewable
          ? {
              role: 'button',
              tabIndex: 0,
              'aria-label': `Посмотреть желание за ${kind.name} полностью`,
              onClick: openWishView,
              onKeyDown: wishViewKeyDown,
            }
          : { 'aria-hidden': true })}
        className={`relative mx-auto h-24 w-24 select-none sm:h-28 sm:w-28 ${wishViewable ? 'cursor-pointer' : ''}`}
      >
        <img
          src={kind.img}
          alt=""
          draggable={false}
          className={`absolute inset-0 h-full w-full object-contain ${
            unlocked ? 'opacity-0' : isCurrent ? 'opacity-70 grayscale' : 'opacity-30 grayscale'
          }`}
        />
        <img
          src={kind.img}
          alt=""
          draggable={false}
          className={`absolute inset-0 h-full w-full object-contain ${unlocked ? 'drop-shadow-[0_4px_10px_rgba(234,88,12,0.25)]' : ''}`}
          style={{ clipPath: `inset(0 ${100 - fill}% 0 0)` }}
        />
        {unlocked && (
          <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-teal-500 text-white shadow">
            <Check className="h-4 w-4" />
          </span>
        )}
        {!unlocked && fill === 0 && (
          <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-gray-300 text-white shadow">
            <Lock className="h-3.5 w-3.5" />
          </span>
        )}
        <span className="absolute -left-1 -top-1 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-gray-400 shadow-sm ring-1 ring-gray-200">
          {slot}
        </span>
      </div>

      <div className="mt-1.5 text-sm font-black leading-tight text-gray-900">
        {kind.emoji} {kind.name}
      </div>
      <div className="mt-0.5 text-[11px]">{status}</div>

      {/* Награда: выбирается сразу, даже пока булочка ещё серая */}
      {editable && bun ? (
        <div className="mt-2">
          {bun.giftText ? (
            <button
              type="button"
              onClick={openDialog}
              className="w-full rounded-2xl border border-orange-100 bg-orange-50/60 px-2 py-1.5 text-left transition hover:bg-orange-100/70"
              aria-label={`Изменить награду за ${kind.name}`}
            >
              <span className="block truncate text-[11px] font-bold text-gray-700">
                <span className={received ? 'text-teal-600' : 'text-orange-500'}>{received ? 'Получил: ' : 'Хочу: '}</span>
                {bun.giftText}
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-[10px] font-black text-teal-600">
                <Pencil className="h-3 w-3" /> изменить награду
              </span>
            </button>
          ) : (
            <Button
              onClick={openDialog}
              size="sm"
              className="h-8 w-full rounded-full bg-teal-500 text-xs font-black hover:bg-teal-600"
              aria-label={`Выбрать награду за ${kind.name}`}
            >
              <Gift className="mr-1 h-3.5 w-3.5" /> Выбрать награду
            </Button>
          )}
        </div>
      ) : bun?.giftText ? (
        <button
          type="button"
          onClick={openWishView}
          className="mt-2 w-full rounded-2xl bg-orange-50/70 px-2 py-1.5 text-left transition hover:bg-orange-100/70"
          aria-label="Посмотреть желание полностью"
        >
          <span className="line-clamp-3 whitespace-pre-wrap break-words text-[11px] font-bold text-gray-600">
            <span className={received ? 'text-teal-600' : 'text-orange-500'}>{received ? 'Получил: ' : 'Хочу: '}</span>
            {bun.giftText}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-[10px] font-black text-teal-600">
            <Eye className="h-3 w-3" /> посмотреть полностью
          </span>
        </button>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <img src={kind.img} alt="" className="h-8 w-8 object-contain" aria-hidden />
              {kind.name} · награда
            </DialogTitle>
            <DialogDescription>
              Впишите, какой подарок вы хотите получить за эту булочку, или что уже получили. Выбор можно изменить в любой
              момент — даже пока булочка ещё серая.
            </DialogDescription>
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
                <RadioGroupItem value="WISH" id={`wish-${bun?.id ?? slot}`} />
                <Label htmlFor={`wish-${bun?.id ?? slot}`} className="cursor-pointer text-sm font-bold">
                  Хочу получить
                </Label>
              </div>
              <div className="flex flex-1 items-center gap-2 rounded-2xl border-2 border-orange-100 p-3">
                <RadioGroupItem value="RECEIVED" id={`got-${bun?.id ?? slot}`} />
                <Label htmlFor={`got-${bun?.id ?? slot}`} className="cursor-pointer text-sm font-bold">
                  Уже получил
                </Label>
              </div>
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} className="rounded-full">
              Отмена
            </Button>
            <Button onClick={() => void save()} disabled={saving || !bun} className="rounded-full bg-teal-500 font-black hover:bg-teal-600">
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Gift className="mr-1 h-4 w-4" />} Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Чужой профиль: полное желание в диалоге только для чтения */}
      {wishViewable && bun && (
        <WishViewDialog
          open={wishOpen}
          onOpenChange={setWishOpen}
          img={kind.img}
          title={kind.name}
          text={bun.giftText}
          received={received}
        />
      )}
    </div>
  )
}

// ─── Секция склада (в своём профиле и в чужом) ────────────────────────────────

export function BunsSection({
  buns,
  editable = false,
  onChanged,
  studyStreak = 0,
}: {
  buns: BunDto[]
  editable?: boolean
  onChanged?: (bun: BunDto) => void
  studyStreak?: number
}) {
  const byIndex = new Map(buns.map((b) => [b.index, b]))
  // Текущая булочка — первая не разблокированная: именно она заполняется цветом
  const currentIdx = buns.find((b) => !b.unlocked)?.index ?? null
  const slots = Array.from({ length: BUN_SLOTS }, (_, i) => i + 1)

  return (
    <div className="grid grid-cols-2 gap-3">
      {slots.map((slot) => {
        const bun = byIndex.get(slot)
        return (
          <BunSlotCard
            key={slot}
            slot={slot}
            bun={bun}
            fill={bun ? fillPercent(bun, studyStreak, currentIdx) : 0}
            isCurrent={bun !== undefined && !bun.unlocked && bun.index === currentIdx}
            editable={editable}
            onChanged={onChanged}
          />
        )
      })}
    </div>
  )
}

// ─── Булочки за соперничество в дуэлях (7-дневные циклы) ──────────────────────
// Выигранная булочка Галлины: клик открывает диалог — напишите желание, что получить
// в обмен на булочку, или отметьте «уже получил».

function RivalryBunCard({
  bun,
  editable,
  onChanged,
}: {
  bun: BunDto
  editable: boolean
  onChanged?: (bun: BunDto) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(bun.giftText)
  const [state, setState] = useState<'WISH' | 'RECEIVED'>(bun.giftState)
  const [saving, setSaving] = useState(false)
  // Просмотр чужого желания (read-only)
  const [wishOpen, setWishOpen] = useState(false)
  const { toast } = useToast()

  const openDialog = () => {
    setText(bun.giftText)
    setState(bun.giftState)
    setOpen(true)
  }

  const openWishView = () => setWishOpen(true)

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
      toast({
        title: res.bun.giftText ? 'Желание сохранено' : 'Желание очищено',
        description: '⚔️ Булочка соперничества',
      })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const received = bun.giftState === 'RECEIVED'

  return (
    <div className="rounded-3xl border-2 border-purple-200 bg-gradient-to-b from-purple-50 to-white p-3 text-center shadow-[0_6px_20px_-8px_rgba(124,58,237,0.35)]">
      {/* Клик по булочке — написать/изменить желание (в чужом профиле — посмотреть целиком) */}
      <button
        type="button"
        onClick={!editable && bun.giftText ? openWishView : openDialog}
        disabled={!editable && !bun.giftText}
        className="group relative mx-auto block h-24 w-24 select-none sm:h-28 sm:w-28"
        aria-label={editable ? 'Написать желание на булочку' : bun.giftText ? 'Посмотреть желание полностью' : undefined}
      >
        <img
          src="/buns/bun-1.png"
          alt=""
          draggable={false}
          className="h-full w-full object-contain drop-shadow-[0_4px_10px_rgba(124,58,237,0.3)] transition group-hover:scale-105"
        />
        <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-purple-500 text-[11px] font-black text-white shadow" aria-hidden>
          ⚔
        </span>
      </button>

      <div className="mt-1.5 text-sm font-black leading-tight text-gray-900">⚔️ Булочка соперничества</div>
      <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-black text-teal-600">
        <Check className="h-3.5 w-3.5" /> выиграна в дуэльном цикле
      </div>

      <div className="mt-2">
        {editable ? (
          <button
            type="button"
            onClick={openDialog}
            className="w-full rounded-2xl border border-purple-100 bg-purple-50/60 px-2 py-1.5 text-left transition hover:bg-purple-100/70"
            aria-label="Изменить желание"
          >
            {bun.giftText ? (
              <>
                <span className="block truncate text-[11px] font-bold text-gray-700">
                  <span className={received ? 'text-teal-600' : 'text-purple-600'}>{received ? 'Получил: ' : 'Хочу: '}</span>
                  {bun.giftText}
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-[10px] font-black text-teal-600">
                  <Pencil className="h-3 w-3" /> изменить желание
                </span>
              </>
            ) : (
              <span className="flex items-center justify-center gap-1 py-0.5 text-xs font-black text-purple-600">
                <Pencil className="h-3.5 w-3.5" /> Написать желание
              </span>
            )}
          </button>
        ) : bun.giftText ? (
          <button
            type="button"
            onClick={openWishView}
            className="mt-2 w-full rounded-2xl bg-purple-50/70 px-2 py-1.5 text-left transition hover:bg-purple-100/70"
            aria-label="Посмотреть желание полностью"
          >
            <span className="line-clamp-3 whitespace-pre-wrap break-words text-[11px] font-bold text-gray-600">
              <span className={received ? 'text-teal-600' : 'text-purple-600'}>{received ? 'Получил: ' : 'Хочу: '}</span>
              {bun.giftText}
            </span>
            <span className="mt-0.5 flex items-center gap-1 text-[10px] font-black text-purple-600">
              <Eye className="h-3 w-3" /> посмотреть полностью
            </span>
          </button>
        ) : null}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              ⚔️ Булочка соперничества · желание
            </DialogTitle>
            <DialogDescription>
              Булочка выиграна у соперника за 7-дневный цикл дуэлей. Напишите, что вы хотите получить в обмен на неё,
              или отметьте, что уже получили.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={300}
              placeholder="Например: поездка в булочную Галлины, новый словарик…"
              className="rounded-2xl border-purple-100"
              aria-label="Желание за булочку соперничества"
            />
            <RadioGroup value={state} onValueChange={(v) => setState(v as 'WISH' | 'RECEIVED')} className="flex gap-4">
              <div className="flex flex-1 items-center gap-2 rounded-2xl border-2 border-purple-100 p-3">
                <RadioGroupItem value="WISH" id={`rwish-${bun.id}`} />
                <Label htmlFor={`rwish-${bun.id}`} className="cursor-pointer text-sm font-bold">
                  Хочу получить
                </Label>
              </div>
              <div className="flex flex-1 items-center gap-2 rounded-2xl border-2 border-purple-100 p-3">
                <RadioGroupItem value="RECEIVED" id={`rgot-${bun.id}`} />
                <Label htmlFor={`rgot-${bun.id}`} className="cursor-pointer text-sm font-bold">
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

      {/* Чужой профиль: полное желание в диалоге только для чтения */}
      {!editable && bun.giftText && (
        <WishViewDialog
          open={wishOpen}
          onOpenChange={setWishOpen}
          img="/buns/bun-1.png"
          title="Булочка соперничества"
          text={bun.giftText}
          received={received}
        />
      )}
    </div>
  )
}

// Секция булочек за соперничество (в своём профиле и в чужом)
export function RivalryBunsSection({
  buns,
  editable = false,
  onChanged,
}: {
  buns: BunDto[]
  editable?: boolean
  onChanged?: (bun: BunDto) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {buns.map((bun) => (
        <RivalryBunCard key={bun.id} bun={bun} editable={editable} onChanged={onChanged} />
      ))}
    </div>
  )
}

// ─── Диалог профиля другого игрока (открывается из ладдера) ───────────────────

export function PlayerProfileDialog({ playerId, open, onOpenChange }: { playerId: string | null; open: boolean; onOpenChange: (v: boolean) => void }) {
  const mounted = useMounted()
  const myId = usePlayer((s) => s.profile.id)
  // God-режим: панель правки чужого профиля (XP/бипки, метка «тестовый», удаление) —
  // только у аккаунта Li: у остальных игроков кнопки нет и сервер отвечает 403
  const god = useGodMode((s) => s.enabled)
  const auth = useAuthState((s) => s.auth)
  const godActive = god && isGodAccount(auth?.username)
  // Результат привязан к id игрока: при смене playerId старые данные перестают показываться,
  // пока придут новые (без прямых setState внутри эффекта)
  const [result, setResult] = useState<{ id: string; data?: { profile: PublicProfile; buns: BunDto[] }; error?: string } | null>(null)
  // Курсы игрока (как в своём профиле): сколько юнитов пройдено в каждом.
  // Показываем только НАЧАТЫЕ курсы (done > 0) — нулевые графы не занимают место
  const [courses, setCourses] = useState<{ courseId: string; name: string; emoji: string; done: number; total: number }[] | null>(null)
  // ── Вкладки чужого профиля: Обзор / Статистика / История / Булочки ──
  // Статистика и История — приватные разделы: у god они отдельными вкладками,
  // у обычных игроков этих вкладок нет вовсе (запрос учителя о приватности)
  const [dlgTab, setDlgTab] = useState<'overview' | 'stats' | 'history' | 'buns'>('overview')
  // Смена игрока возвращает на «Обзор» (правка состояния во время рендера —
  // рекомендованный React способ вместо setState внутри эффекта)
  const [dlgTabFor, setDlgTabFor] = useState<string | null>(null)
  if (dlgTabFor !== (playerId ?? null)) {
    setDlgTabFor(playerId ?? null)
    setDlgTab('overview')
  }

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
    // Курсы: какие языки/курсы изучает игрок (как в своём профиле, но без нулевых)
    api
      .getPlayerUnitsProgress(playerId)
      .then((res) => {
        if (!cancelled) setCourses(res.courses)
      })
      .catch(() => {
        if (!cancelled) setCourses([])
      })
    return () => {
      cancelled = true
    }
  }, [open, playerId, mounted])

  const fresh = result && result.id === playerId ? result : null
  const p = fresh?.data?.profile ?? null
  const error = fresh?.error ?? ''
  const level = p ? levelFromXp(p.totalXp).level : 0
  const isMe = playerId === myId

  // После god-правки перечитываем профиль — панель и статистика обновятся сразу
  const refreshProfile = (pid: string) => {
    api
      .getPlayerProfile(pid)
      .then((d) => setResult({ id: pid, data: d }))
      .catch(() => undefined)
  }

  // Капсулы статистики чужого профиля (god может править их состав)
  // Индикатор «бипка за сегодня» у ЧУЖОГО профиля — компактный «⚡1/0»
  // (запрос учителя: «снова не добавил индикатор бипки сегодня при просмотре
  // чужого профиля, и измени это громоздкое название на "⚡0/1"»)
  const otherBipToday = p ? p.lastStudyDay === frogLocalDayKey(Date.now(), new Date().getTimezoneOffset()) : false
  const otherChipItems: ProfileChipItem[] = p
    ? [
        { id: 'bipToday', label: 'бипка за сегодня', emoji: '⚡', value: 1, display: otherBipToday ? '1' : '0', tone: otherBipToday ? 'amber' : 'gray' },
        { id: 'duels', label: 'Дуэлей', emoji: '⚔️', value: p.duels },
        { id: 'wins', label: 'Побед', emoji: '🏆', value: p.wins },
        { id: 'bips', label: 'Бипок', emoji: '⚡', value: p.bips },
        { id: 'bestStudyStreak', label: 'Рекорд бипок', emoji: '🏅', value: p.bestStudyStreak },
        { id: 'bunsCount', label: 'Булочек', emoji: '🥐', value: p.bunsCount },
        { id: 'unitsCompleted', label: 'Юнитов', emoji: '📗', value: p.unitsCompleted },
        { id: 'wordsLearned', label: 'Слов', emoji: '🔤', value: p.wordsLearned },
        { id: 'bestSpeedrun', label: 'Спринт', emoji: '⏱', value: p.bestSpeedrun },
      ]
    : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl sm:max-w-2xl">
        {/* Доступность: сам диалог показывает имя внутри контента — даём скрытый заголовок для скринридеров */}
        <DialogTitle className="sr-only">Профиль игрока</DialogTitle>
        <DialogDescription className="sr-only">Статистика игрока и склад булочек Галлины</DialogDescription>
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
                className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-orange-100 text-4xl ring-4 ring-orange-200"
                aria-hidden
              >
                <AvatarView avatar={p.avatar} fill={isImageAvatar(p.avatar)} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="truncate text-xl font-black text-gray-900">{p.name}</h2>
                  {isMe && <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-700">это вы</span>}
                  {p.isTest && <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-black text-purple-700">🧪 тест</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold">
                  {p && (
                    <RankBadge league={p.rankLeague} division={p.rankDiv} promo={p.promo} />
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-teal-700">
                    <Crown className="h-3 w-3" /> Уровень {level} · {p.totalXp} XP
                  </span>
                </div>
              </div>
            </div>

            {/* Вкладки чужого профиля: статистика, история и булочки расфасованы
                по отдельным вкладкам, чтобы не занимали весь экран одним пластом */}
            <div className="flex gap-1 rounded-2xl bg-[#FAF6EC] p-1" role="tablist" aria-label="Разделы профиля">
              {(
                [
                  { id: 'overview', label: '👤 Обзор', show: true },
                  { id: 'stats', label: '📈 Статистика', show: godActive },
                  { id: 'history', label: '📅 История', show: godActive },
                  { id: 'buns', label: '🥐 Булочки', show: true },
                ] as const
              )
                .filter((t) => t.show)
                .map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={dlgTab === t.id}
                    onClick={() => setDlgTab(t.id)}
                    className={`flex-1 rounded-xl px-2 py-1.5 text-xs font-black transition ${
                      dlgTab === t.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
            </div>

            {/* ═══ Вкладка «Обзор»: капсулы + курсы + лягушки + до булочки ═══ */}
            {dlgTab === 'overview' && (
              <div className="space-y-4">
                {/* Капсулы статистики: god может править состав (убрать/вернуть чипсы) */}
                <ProfileChips items={otherChipItems} playerId={p.id} editable={godActive && !isMe} />

                {/* Курсы игрока: какие языки/курсы изучает (как в своём профиле).
                    Только начатые курсы — нулевые не занимают место */}
                {courses !== null && courses.filter((c) => c.done > 0).length > 0 && (
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-gray-900">
                      <BookOpen className="h-4 w-4 text-teal-500" /> Изучаемые курсы
                    </h3>
                    <div className="space-y-2">
                      {courses
                        .filter((c) => c.done > 0)
                        .map((c) => (
                          <div key={c.courseId} className="rounded-2xl border border-orange-100 bg-white px-3.5 py-2.5">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <span className="min-w-0 truncate font-bold text-gray-800">
                                <span aria-hidden>{c.emoji}</span> {c.name}
                              </span>
                              <span className="shrink-0 font-black text-teal-600">
                                {c.done} из {c.total}
                              </span>
                            </div>
                            <Progress value={(c.total > 0 ? (c.done / c.total) * 100 : 0)} className="mt-1.5 h-1.5 bg-orange-100 [&>div]:bg-teal-500" aria-label={`Прогресс курса ${c.name}`} />
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* Прогресс по лягушкам: НЕСКОЛЬКО лягушек — по одной на язык
                    (эмодзи на цвете иконки + флаг языка + стадия) */}
                {(p.frogs ?? []).length > 0 && (
                  <div className="space-y-2">
                    {(p.frogs ?? []).map((frog) => (
                      <div key={frog.frogId} className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3">
                        <div className="flex items-center justify-between gap-2 text-xs font-black text-emerald-700">
                          <span className="flex min-w-0 items-center gap-1">
                            <span
                              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm"
                              style={{ backgroundColor: frogIconColor(frog.color) }}
                              aria-hidden
                            >
                              {frog.emoji}
                            </span>
                            <span className="min-w-0 truncate">{frog.frogName}</span>
                            <span aria-hidden>{frogLangByCode(frog.lang).flag}</span>
                            <span className="font-semibold text-gray-400">· {frogStageOf(frog.totalWords).stage.title}</span>
                          </span>
                          <span className="shrink-0">скормлено слов: {frog.totalWords}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {p.studyStreak > 0 && (
                  <div className="rounded-2xl bg-orange-50/70 p-3">
                    <div className="flex items-center justify-between text-xs font-black text-orange-600">
                      <span className="inline-flex items-center gap-1">
                        <Flame className="h-3.5 w-3.5" /> До следующей булочки:{' '}
                        {daysToNextBun(p.studyStreak, p.bunsEarned)} {pluralDays(daysToNextBun(p.studyStreak, p.bunsEarned))}
                      </span>
                      <span>
                        {bunSlotProgress(p.studyStreak, p.bunsEarned)}/{BUN_STREAK_AT}
                      </span>
                    </div>
                    <Progress value={(bunSlotProgress(p.studyStreak, p.bunsEarned) / BUN_STREAK_AT) * 100} className="mt-2 h-2 bg-orange-100 [&>div]:bg-orange-400" />
                  </div>
                )}
              </div>
            )}

            {/* ═══ Вкладка «Статистика» (god): время, юниты, ошибки, процент ═══ */}
            {dlgTab === 'stats' && godActive && (
              <div>
                <StudyStatsSection playerId={p.id} />
              </div>
            )}

            {/* ═══ Вкладка «История» (god): какие юниты проходил, по дням ═══ */}
            {dlgTab === 'history' && godActive && (
              <div>
                <StudyHistorySection playerId={p.id} />
              </div>
            )}

            {/* ═══ Вкладка «Булочки»: склад Галлины отдельной вкладкой ═══ */}
            {dlgTab === 'buns' && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-gray-900">
                  <span aria-hidden>🥐</span> Склад булочек Галлины ({p.bunsCount})
                </h3>
                <BunsSection buns={fresh?.data?.buns ?? []} studyStreak={p.studyStreak} />
              </div>
            )}

            {/* God-режим: правка чужого профиля — XP, бипки, метка «тестовый», удаление */}
            {godActive && !isMe && (
              <GodEditPanel
                playerId={p.id}
                displayName={p.name}
                initial={{
                  xp: p.xp,
                  totalXp: p.totalXp,
                  bips: p.bips,
                }}
                lostBips={p.lastBips ?? 0}
                frogs={p.frogs ?? []}
                showDanger
                isTest={p.isTest}
                onStatsApplied={() => refreshProfile(p.id)}
                onFrogsChanged={() => refreshProfile(p.id)}
                onDeleted={() => onOpenChange(false)}
              />
            )}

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
