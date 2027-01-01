'use client'

// ─── Панель god-режима ────────────────────────────────────────────────────────
// Прописать игроку любые XP / бипки / стрик учёбы. Показывается в своём профиле
// и в чужих профилях, пока god-режим включён в «Настройках». В чужом профиле
// дополнительно: метка «тестовый профиль» (попадает под кнопку уборки) и кнопка
// удаления профиля с подтверждением.
// Свои аватарки: загрузка картинки с редактором позиционирования (кружок),
// надевание на свой или ЧУЖОЙ профиль (в чужом — через god-метод на сервере,
// чтобы аватар не перетёрся при следующем синке того игрока) и публикация
// картинок в магазин с ценой в XP.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { api } from '@/lib/api'
import { usePlayer, type ServerStats } from '@/lib/player'
import { isImageAvatar, notifyShopAvatarsChanged, type CustomShopAvatar } from '@/lib/shop'
import type { FrogStateDto } from '@/lib/frog'
import { useToast } from '@/hooks/use-toast'
import { AvatarView } from './player-avatar'
import { AvatarCropDialog } from './avatar-crop-dialog'
import { Textarea } from '@/components/ui/textarea'
import { Coins, FlaskConical, Hourglass, ImageUp, Loader2, MessageSquareText, Pencil, Send, ShoppingBag, Sparkles, Trash2, Unlock, Lock, Upload, X, Zap } from 'lucide-react'

export interface GodInitial {
  xp: number
  totalXp: number
  bips: number // бипки (текущая серия). Стрик учёбы отдельной графой больше нет:
  // сервер сам держит стрик равным бипкам — два счётчика не разъезжаются
}

function toInt(v: string): number {
  const n = Math.floor(Number(v) || 0)
  return Number.isFinite(n) ? Math.max(0, n) : 0
}

// ─── God-правки «Побега от Оли» у ЧУЖОГО профиля ─────────────────────────────
// Переименовать лягушку другому игроку и снять/вернуть дневной лимит:
// при разблокировке выполненные дни засчитываются сразу — игрок вводит первые
// 10 слов, потом следующие 11, 12 и т.д. без ожидания полуночи.
function FrogGodSection({ playerId, displayName }: { playerId: string; displayName: string }) {
  const { toast } = useToast()
  const [state, setState] = useState<FrogStateDto | null | 'loading' | 'error'>('loading')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api
      .godFrogState(playerId)
      .then((res) => {
        setState(res.state)
        if (res.state) setName(res.state.frogName)
      })
      .catch(() => setState('error'))
  }, [playerId])

  useEffect(() => {
    load()
  }, [load])

  const act = async (action: 'rename' | 'unlock' | 'lock' | 'extend' | 'cancel_extend' | 'resurrect', frogName?: string) => {
    setBusy(true)
    try {
      const res = await api.godFrogAction({ targetPlayerId: playerId, action, frogName })
      setState(res.state)
      if (res.state) setName(res.state.frogName)
      toast({
        title: '🧪 God-режим: Побег',
        description:
          action === 'rename'
            ? `Лягушка «${displayName}» теперь называется «${res.state.frogName}».`
            : action === 'unlock'
              ? `Дневной лимит снят: «${displayName}» может проходить день за днём без ожидания полуночи — выполненные дни засчитываются сразу.`
              : action === 'lock'
                ? `Дневной лимит «${displayName}» возвращён — дальше по одному дню в сутки.`
                : action === 'extend'
                  ? `Отсрочка выдана: сегодня у «${displayName}» есть время до 01:00, чтобы закрыть рацион. Завтра отсрочка уже не действует — полночь снова в 00:00.`
                  : action === 'cancel_extend'
                    ? 'Отсрочка отменена — судный день снова в обычную полночь.'
                    : `Лягушка «${res.state.frogName}» мгновенно воскрешена: забег продолжается с оставшихся слов.`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось применить god-действие',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  if (state === 'loading') {
    return (
      <div className="mt-3 flex items-center gap-2 border-t border-purple-200 pt-3 text-[11px] font-semibold text-purple-700/80">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Проверяем лягушку «Побега»…
      </div>
    )
  }
  if (state === 'error') {
    return (
      <div className="mt-3 border-t border-purple-200 pt-3 text-[11px] font-semibold text-purple-700/80">
        Не удалось загрузить лягушку «Побега» — попробуй позже.
      </div>
    )
  }
  if (!state) {
    return (
      <div className="mt-3 border-t border-purple-200 pt-3">
        <div className="text-sm font-black text-purple-900">🐸 Побег от Оли</div>
        <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
          У «{displayName}» ещё нет лягушки — правки появятся, когда игрок заведёт её в «Побеге».
        </p>
      </div>
    )
  }

  return (
    <div className="mt-3 border-t border-purple-200 pt-3">
      <div className="text-sm font-black text-purple-900">🐸 Побег от Оли</div>
      <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
        День {state.dayNumber} · норма {state.dailyNorm} слов (съедено сегодня {state.fedToday}) · всего слов за забег {state.totalWords}.{' '}
        {state.alive ? 'Лягушка жива.' : 'Забег завершён (погибла) — можно воскресить мгновенно или начать заново.'}
      </p>

      {/* Одноразовая отсрочка +1 час: судный день сегодня в 01:00 вместо 00:00.
          Завтра автоматически снова 00:00 (extendMinutes сбрасывается при ролловере) */}
      {state.alive && (
        <div className="mt-2 rounded-2xl bg-white px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 pr-2">
              <div className="text-xs font-black text-gray-900">Отсрочка +1 час</div>
              <div className="text-[11px] font-semibold text-gray-400">
                {state.extendMinutes > 0
                  ? 'Активна: сегодня у игрока время до 01:00. Одноразово — завтра снова до 00:00.'
                  : 'Одноразово даёт игроку время до 01:00 закрыть рацион. Завтра полночь снова в 00:00.'}
              </div>
            </div>
            {state.extendMinutes > 0 ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void act('cancel_extend')}
                className="h-8 shrink-0 rounded-full border border-amber-300 bg-white px-2.5 text-[11px] font-black text-amber-700 hover:bg-amber-50"
              >
                <X className="mr-1 h-3 w-3" /> Отменить отсрочку
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void act('extend')}
                className="h-8 shrink-0 rounded-full bg-amber-500 px-2.5 text-[11px] font-black text-white hover:bg-amber-600"
              >
                <Hourglass className="mr-1 h-3 w-3" /> Дать час (до 01:00)
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Мгновенное воскрешение погибшей лягушки — без обряда и без задержек */}
      {!state.alive && (
        <div className="mt-2 rounded-2xl bg-white px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 pr-2">
              <div className="text-xs font-black text-gray-900">Мгновенное воскрешение</div>
              <div className="text-[11px] font-semibold text-gray-400">
                Вернуть лягушку к жизни прямо сейчас — без обряда: забег продолжится с оставшихся слов.
              </div>
            </div>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void act('resurrect')}
              className="h-8 shrink-0 rounded-full bg-emerald-600 px-2.5 text-[11px] font-black text-white hover:bg-emerald-700"
            >
              <Sparkles className="mr-1 h-3 w-3" /> Воскресить
            </Button>
          </div>
        </div>
      )}

      {/* Разблокировка дневного лимита */}
      <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl bg-white px-3 py-2.5">
        <div className="min-w-0 pr-2">
          <div className="text-xs font-black text-gray-900">Дневной лимит снят</div>
          <div className="text-[11px] font-semibold text-gray-400">
            {state.godUnlocked
              ? 'Выполненные дни засчитываются сразу: 10 слов, потом 11, 12 и т.д.'
              : 'Обычный режим: один день в сутки, норма дня 10+N слов'}
          </div>
        </div>
        <Button
          size="sm"
          disabled={busy || !state.alive}
          onClick={() => void act(state.godUnlocked ? 'lock' : 'unlock')}
          className={
            state.godUnlocked
              ? 'h-8 shrink-0 rounded-full border border-purple-200 bg-white px-2.5 text-[11px] font-black text-purple-600 hover:bg-purple-50'
              : 'h-8 shrink-0 rounded-full bg-purple-600 px-2.5 text-[11px] font-black text-white hover:bg-purple-700'
          }
        >
          {state.godUnlocked ? (
            <>
              <Lock className="mr-1 h-3 w-3" /> Вернуть лимит
            </>
          ) : (
            <>
              <Unlock className="mr-1 h-3 w-3" /> Разблокировать
            </>
          )}
        </Button>
      </div>

      {/* Переименование лягушки */}
      <div className="mt-2 rounded-2xl bg-white px-3 py-2.5">
        <div className="text-xs font-black text-gray-900">Имя лягушки</div>
        <div className="mt-1.5 flex items-center gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            placeholder={state.frogName || 'Лягушка'}
            className="h-9 rounded-xl bg-white text-xs"
            aria-label="Имя лягушки игрока"
          />
          <Button
            size="sm"
            disabled={busy || !name.trim() || name.trim() === state.frogName}
            onClick={() => void act('rename', name.trim())}
            className="h-9 shrink-0 rounded-xl bg-purple-600 px-3 text-[11px] font-black text-white hover:bg-purple-700"
          >
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Pencil className="mr-1 h-3 w-3" />} Переименовать
          </Button>
        </div>
      </div>
    </div>
  )
}

// Имя для товара магазина из пути картинки: custom-<время>-<имя>.png → «<имя>»
function nameFromUrl(url: string): string {
  const base = url.split('/').pop() ?? ''
  const noExt = base.replace(/\.(png|jpe?g|webp|gif)$/i, '')
  const parts = noExt.split('-')
  return (parts.length > 2 ? parts.slice(2).join(' ') : noExt) || 'Кастомный аватар'
}

export function GodEditPanel({
  playerId,
  displayName,
  initial,
  showDanger = false,
  isTest = false,
  onStatsApplied,
  onDeleted,
}: {
  playerId: string
  displayName: string
  initial: GodInitial
  // В чужом профиле: переключатель «тестовый» + удаление профиля
  showDanger?: boolean
  isTest?: boolean
  onStatsApplied?: (stats: ServerStats) => void
  onDeleted?: () => void
}) {
  const { toast } = useToast()
  const [xp, setXp] = useState(String(initial.xp))
  const [totalXp, setTotalXp] = useState(String(initial.totalXp))
  const [bips, setBips] = useState(String(initial.bips))
  const [busy, setBusy] = useState(false)
  const [testFlag, setTestFlag] = useState(isTest)
  // Системное сообщение игроку: одноразовый диалог при его следующем входе
  const [sysMsg, setSysMsg] = useState('')
  const [sysMsgBusy, setSysMsgBusy] = useState(false)

  // Чужой профиль? Тогда аватар меняем НА СЕРВЕРЕ у этого игрока (god-метод),
  // а не в своём локальном профиле — это и был баг «меняется только у меня».
  const isSelf = usePlayer((s) => s.profile.id) === playerId

  // Свои аватарки: загрузка картинки (с редактором кружка) и надевание на профиль
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [lastAvatar, setLastAvatar] = useState<{ url: string; width?: number; height?: number } | null>(null)
  const [customAvatars, setCustomAvatars] = useState<{ url: string; size: number; mtime: string }[]>([])
  const [shopAvatars, setShopAvatars] = useState<CustomShopAvatar[]>([])
  const shopByUrl = useMemo(() => new Map(shopAvatars.map((s) => [s.url, s])), [shopAvatars])
  // Форма публикации в магазин: для новой аватарки или правки цены/имени
  const [publishForm, setPublishForm] = useState<{ url: string; shopId?: string; name: string; price: string } | null>(null)
  const [publishBusy, setPublishBusy] = useState(false)

  // Списки: ранее загруженные аватарки и уже опубликованные в магазине
  useEffect(() => {
    api
      .listCustomAvatars()
      .then((res) => setCustomAvatars(res.avatars))
      .catch(() => undefined)
    api
      .listShopAvatars()
      .then((res) => setShopAvatars(res.items))
      .catch(() => undefined)
  }, [])

  // Надеть аватар: свой профиль — локально + синк на сервер; чужой — god-метод на сервере
  const wearAvatar = async (url: string, uploaded?: { url: string; size: number; width?: number; height?: number }) => {
    if (isSelf) {
      usePlayer.getState().updateProfile({ avatar: url })
      try {
        const p = usePlayer.getState().profile
        const sync = await api.playerState({ id: p.id, name: p.name, avatar: url })
        onStatsApplied?.(sync.stats)
        // Task 2-b: топ обновится сразу (leaderboard-view слушает это событие)
        window.dispatchEvent(new Event('galina:profile-updated'))
      } catch {
        // автосинк подхватит позже
      }
      toast({
        title: uploaded ? '🧪 God-режим: аватарка установлена' : 'Аватар надет',
        description: `Картинка теперь на «${displayName}».`,
      })
    } else {
      try {
        const res = await api.godEdit({ playerId, avatar: url })
        onStatsApplied?.(res.stats)
        toast({
          title: '🧪 God-режим: аватарка установлена',
          description: `Картинка сохранена на сервере для «${displayName}» — увидит при следующем заходе.`,
        })
      } catch (e) {
        toast({
          title: e instanceof Error ? e.message : 'Не удалось надеть аватарку',
          variant: 'destructive',
        })
      }
    }
  }

  // Выбрали файл в скрытом инпуте: GIF загружаем сразу (редактор сломал бы анимацию),
  // остальное — открываем редактор позиционирования в кружке
  const onAvatarFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // чтобы повторный выбор того же файла снова сработал
    if (!file) return
    if (file.type === 'image/gif') {
      void uploadAvatarFile(file)
    } else {
      setCropFile(file)
    }
  }

  // Загрузка файла/обрезанного блоба на сервер и надевание на профиль
  const uploadAvatarFile = async (payload: File | Blob, width?: number, height?: number) => {
    setAvatarBusy(true)
    try {
      const file =
        payload instanceof File ? payload : new File([payload], `avatar-${Date.now()}.png`, { type: 'image/png' })
      const res = await api.uploadAvatar(file)
      setLastAvatar({ ...res, width: width ?? res.width, height: height ?? res.height })
      // свежая аватарка — в начало списка загруженных
      setCustomAvatars((prev) => [{ url: res.url, size: res.size, mtime: new Date().toISOString() }, ...prev])
      await wearAvatar(res.url, res)
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Не удалось загрузить аватарку',
        variant: 'destructive',
      })
    } finally {
      setAvatarBusy(false)
    }
  }

  // Редактор закрылся кнопкой «Готово»: отдаёт готовый квадрат 512×512
  const onCropConfirm = (result: { blob: Blob; width: number; height: number }) => {
    setCropFile(null)
    void uploadAvatarFile(result.blob, result.width, result.height)
  }

  // Удалить свою аватарку из галереи (и с диска)
  const removeAvatar = async (url: string) => {
    try {
      await api.deleteCustomAvatar(url)
      setCustomAvatars((prev) => prev.filter((a) => a.url !== url))
      if (lastAvatar?.url === url) setLastAvatar(null)
      // если аватарка была в магазине — убираем и оттуда (файла больше нет)
      const pub = shopByUrl.get(url)
      if (pub) {
        await api.unpublishShopAvatar(pub.id)
        setShopAvatars((prev) => prev.filter((s) => s.url !== url))
      }
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Не удалось удалить аватарку',
        variant: 'destructive',
      })
    }
  }

  // ── Магазин: публикация/цена/убрать ──
  const openPublishForm = (url: string) => {
    const pub = shopByUrl.get(url)
    setPublishForm({
      url,
      shopId: pub?.id,
      name: pub?.name ?? nameFromUrl(url),
      price: String(pub?.price ?? 500),
    })
  }

  const submitPublishForm = async () => {
    if (!publishForm) return
    setPublishBusy(true)
    try {
      const price = Math.max(1, toInt(publishForm.price) || 500)
      const name = publishForm.name.trim().slice(0, 40) || 'Кастомный аватар'
      const res = publishForm.shopId
        ? await api.updateShopAvatar(publishForm.shopId, { name, price })
        : await api.publishShopAvatar({ url: publishForm.url, name, price })
      setShopAvatars((prev) => [res.item, ...prev.filter((s) => s.id !== res.item.id)])
      setPublishForm(null)
      notifyShopAvatarsChanged()
      toast({
        title: publishForm.shopId ? 'Товар обновлён' : '🛒 Аватарка в магазине',
        description: `«${res.item.name}» — ${res.item.price} XP. Игроки могут её купить на вкладке «Аватары».`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось опубликовать аватарку',
        variant: 'destructive',
      })
    } finally {
      setPublishBusy(false)
    }
  }

  const unpublish = async (item: CustomShopAvatar) => {
    try {
      await api.unpublishShopAvatar(item.id)
      setShopAvatars((prev) => prev.filter((s) => s.id !== item.id))
      notifyShopAvatarsChanged()
      toast({ title: 'Убрано из магазина', description: `«${item.name}» больше не продаётся (купившие сохранят аватар).` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось убрать из магазина',
        variant: 'destructive',
      })
    }
  }

  // Данные профиля обновились (после применения или перезагрузки диалога) —
  // синхронизируем поля, но не трогаем те, что пользователь только что правит
  useEffect(() => {
    setXp(String(initial.xp))
    setTotalXp(String(initial.totalXp))
    setBips(String(initial.bips))
  }, [initial.xp, initial.totalXp, initial.bips])

  const apply = async () => {
    setBusy(true)
    try {
      const res = await api.godEdit({
        playerId,
        xp: toInt(xp),
        totalXp: toInt(totalXp),
        bips: toInt(bips),
      })
      onStatsApplied?.(res.stats)
      toast({
        title: '🧪 God-режим: применено',
        description: `«${displayName}»: кошелёк ${toInt(xp)} XP, всего ${toInt(totalXp)} XP, бипки: ${toInt(bips)}.`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось применить god-правку',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  // Отправить одноразовое системное сообщение: игрок увидит диалогом при
  // следующем входе; кнопка «Понятно» подтвердит показ — повторно не всплывёт
  const sendSysMessage = async () => {
    const text = sysMsg.trim()
    if (!text) return
    setSysMsgBusy(true)
    try {
      await api.godEdit({ playerId, sysMessage: text })
      setSysMsg('')
      toast({
        title: '🧪 God-режим: сообщение отправлено',
        description: `«${displayName}» увидит его при следующем входе (одноразовое).`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось отправить сообщение',
        variant: 'destructive',
      })
    } finally {
      setSysMsgBusy(false)
    }
  }

  const toggleTest = async (v: boolean) => {
    setTestFlag(v)
    try {
      await api.godEdit({ playerId, isTest: v })
      toast({
        title: v ? 'Помечен как тестовый' : 'Снята метка тестового',
        description: `«${displayName}» ${v ? 'теперь удаляется кнопкой «Удалить тестовые»' : 'больше не тестовый профиль'}.`,
      })
    } catch (e) {
      setTestFlag(!v)
      toast({
        title: e instanceof Error ? e.message : 'Не удалось изменить метку',
        variant: 'destructive',
      })
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      const res = await api.godDeletePlayer(playerId)
      toast({ title: 'Профиль удалён', description: `«${displayName}» — удалено записей: ${res.deleted}.` })
      onDeleted?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить профиль', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-3xl border-2 border-dashed border-purple-300 bg-purple-50/60 p-4">
      <div className="flex items-center gap-2">
        <FlaskConical className="h-4 w-4 text-purple-600" aria-hidden />
        <div className="text-sm font-black text-purple-900">🧪 God-режим — правка профиля</div>
      </div>
      <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
        Пропишите любые значения и нажмите «Применить»: они сохранятся на сервере. Бипки — текущая серия учёбы:
        при пропуске дня они сбрасываются, а булочки на складе разблокируются по ним автоматически.
      </p>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">💰 XP-кошелёк</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={xp}
            onChange={(e) => setXp(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="XP-кошелёк"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">🏆 Всего XP (уровень)</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={totalXp}
            onChange={(e) => setTotalXp(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="Всего XP"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">⚡ Бипки</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={bips}
            onChange={(e) => setBips(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="Бипки"
          />
        </div>
      </div>

      <Button
        onClick={() => void apply()}
        disabled={busy}
        className="mt-3 h-11 w-full rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
      >
        {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Zap className="mr-1 h-4 w-4" />}
        Применить к «{displayName}»
      </Button>

      {/* Системное сообщение: одноразовый диалог при следующем входе игрока.
          Текст пишется в DbMeta на сервере — увидит именно этот профиль. */}
      <div className="mt-3 border-t border-purple-200 pt-3">
        <div className="flex items-center gap-2">
          <MessageSquareText className="h-4 w-4 text-purple-600" aria-hidden />
          <div className="text-sm font-black text-purple-900">💬 Системное сообщение</div>
        </div>
        <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
          Одноразовый диалог при СЛЕДУЮЩЕМ входе этого игрока: текст высветится поверх приложения,
          кнопка «Понятно» подтвердит показ — повторно сообщение не появится.
        </p>
        <Textarea
          value={sysMsg}
          onChange={(e) => setSysMsg(e.target.value)}
          placeholder="Например: Это у тебя что под носом? Так это же твои бипки, не теряй их больше, с новым годом 🙂"
          className="mt-2 min-h-[72px] rounded-2xl bg-white text-sm"
          aria-label="Текст системного сообщения"
          maxLength={500}
        />
        <Button
          onClick={() => void sendSysMessage()}
          disabled={sysMsgBusy || !sysMsg.trim()}
          className="mt-2 h-10 w-full rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
        >
          {sysMsgBusy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
          Отправить «{displayName}» на следующий вход
        </Button>
      </div>

      {/* Свои аватарки: редактор кружка + надевание на свой/чужой профиль (god-режим) */}
      <div className="mt-3 border-t border-purple-200 pt-3">
        <div className="flex items-center gap-2">
          <ImageUp className="h-4 w-4 text-purple-600" aria-hidden />
          <div className="text-sm font-black text-purple-900">🖼️ Свои аватарки</div>
        </div>
        <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
          Условия: PNG, JPG, WebP или GIF; рекомендованный размер — квадрат от 512×512 px (допустимо от 128×128,
          максимум 2048×2048); файл до 10 МБ — большую картинка прилож сама сожмёт до 512×512. После выбора откроется
          редактор: двигай и масштабируй картинку в кружке, чтобы всё важное влезло.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={onAvatarFile}
          aria-label="Выбрать картинку аватарки"
        />

        <Button
          onClick={() => fileInputRef.current?.click()}
          disabled={avatarBusy}
          className="mt-2 h-11 w-full rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
        >
          {avatarBusy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />}
          Выбрать картинку и надеть
        </Button>

        {lastAvatar && (
          <div className="mt-2 flex items-center gap-2.5">
            <span className="relative grid h-16 w-16 place-items-center overflow-hidden rounded-full border-2 border-purple-300 bg-white">
              <AvatarView avatar={lastAvatar.url} fill={isImageAvatar(lastAvatar.url)} />
            </span>
            <div className="text-[11px] font-semibold text-purple-700/80">
              Последняя загруженная
              {lastAvatar.width && lastAvatar.height ? ` (${lastAvatar.width}×${lastAvatar.height}px)` : ''} — уже
              надета на «{displayName}»
            </div>
          </div>
        )}

        {customAvatars.length > 0 && (
          <div className="mt-2">
            <div className="text-[11px] font-bold text-purple-900/70">Загруженные ({customAvatars.length})</div>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {customAvatars.map((a) => (
                <div key={a.url} className="relative">
                  <button
                    type="button"
                    onClick={() => void wearAvatar(a.url)}
                    className="relative block h-12 w-12 overflow-hidden rounded-full transition hover:ring-2 hover:ring-purple-400"
                    title="Надеть эту аватарку"
                    aria-label="Надеть эту аватарку"
                  >
                    <AvatarView avatar={a.url} fill />
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeAvatar(a.url)}
                    className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border border-red-200 bg-white text-red-500 shadow-sm transition hover:bg-red-50"
                    title="Удалить аватарку"
                    aria-label="Удалить аватарку"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Магазин: публикация своих аватарок с ценой в XP */}
        {customAvatars.length > 0 && (
          <div className="mt-3 rounded-2xl border border-purple-200 bg-white/70 p-2.5">
            <div className="flex items-center gap-1.5">
              <ShoppingBag className="h-4 w-4 text-purple-600" aria-hidden />
              <div className="text-xs font-black text-purple-900">Продать в магазине за XP</div>
            </div>
            <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
              Публикуй любую загруженную картинку как товар: игроки купят её на вкладке «Аватары» за указанную цену.
            </p>
            <div className="mt-2 space-y-1.5">
              {customAvatars.map((a) => {
                const pub = shopByUrl.get(a.url)
                return (
                  <div key={a.url} className="flex items-center gap-2 rounded-xl border border-purple-100 bg-white px-2 py-1.5">
                    <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border bg-white">
                      <AvatarView avatar={a.url} fill />
                    </span>
                    <div className="min-w-0 flex-1">
                      {pub ? (
                        <div className="truncate text-[11px] font-black text-teal-700">
                          «{pub.name}» · {pub.price} XP · в магазине
                        </div>
                      ) : (
                        <div className="truncate text-[11px] font-semibold text-gray-400">не продаётся</div>
                      )}
                    </div>
                    {pub ? (
                      <div className="flex shrink-0 gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openPublishForm(a.url)}
                          className="h-7 rounded-full px-2 text-[11px] font-black"
                          aria-label="Изменить цену"
                        >
                          <Pencil className="mr-0.5 h-3 w-3" /> Цена
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void unpublish(pub)}
                          className="h-7 rounded-full border-red-200 px-2 text-[11px] font-black text-red-500 hover:bg-red-50"
                          aria-label="Убрать из магазина"
                        >
                          Убрать
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => openPublishForm(a.url)}
                        className="h-7 shrink-0 rounded-full bg-purple-600 px-2 text-[11px] font-black text-white hover:bg-purple-700"
                      >
                        <Coins className="mr-0.5 h-3 w-3" /> В магазин
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>

            {publishForm && (
              <div className="mt-2 rounded-xl border border-purple-300 bg-purple-50 p-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-black text-purple-900">
                    {publishForm.shopId ? 'Правка товара' : 'Новый товар магазина'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPublishForm(null)}
                    className="grid h-6 w-6 place-items-center rounded-full text-gray-400 hover:bg-purple-100 hover:text-gray-600"
                    aria-label="Отменить публикацию"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-[1fr_88px] gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold text-gray-500">Название</Label>
                    <Input
                      value={publishForm.name}
                      onChange={(e) => setPublishForm({ ...publishForm, name: e.target.value })}
                      maxLength={40}
                      className="h-9 rounded-xl bg-white text-xs"
                      aria-label="Название товара"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold text-gray-500">Цена, XP</Label>
                    <Input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={publishForm.price}
                      onChange={(e) => setPublishForm({ ...publishForm, price: e.target.value })}
                      className="h-9 rounded-xl bg-white text-xs"
                      aria-label="Цена в XP"
                    />
                  </div>
                </div>
                <Button
                  onClick={() => void submitPublishForm()}
                  disabled={publishBusy}
                  className="mt-2 h-9 w-full rounded-xl bg-purple-600 text-xs font-black text-white hover:bg-purple-700"
                >
                  {publishBusy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ShoppingBag className="mr-1 h-3.5 w-3.5" />}
                  {publishForm.shopId ? 'Сохранить' : 'Опубликовать'}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Побег от Оли: переименование лягушки и разблокировка дневного лимита.
          Показываем и в СВОЁМ профиле (раньше секция была только у чужих профилей,
          и god-игрок не мог снять дневной лимит с самого себя) */}
      <div className="mt-3 border-t border-purple-200 pt-3">
        <FrogGodSection playerId={playerId} displayName={displayName} />

        {showDanger && (
          <>
            <div className="mt-3 flex items-center justify-between rounded-2xl bg-white px-3 py-2.5">
              <div className="min-w-0 pr-2">
                <div className="text-xs font-black text-gray-900">Тестовый профиль</div>
                <div className="text-[11px] font-semibold text-gray-400">
                  Такие профили удаляются одной кнопкой в настройках
                </div>
              </div>
              <Switch checked={testFlag} onCheckedChange={(v) => void toggleTest(v)} aria-label="Тестовый профиль" />
            </div>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  disabled={busy}
                  className="mt-2 h-11 w-full rounded-2xl border-red-200 font-black text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="mr-1 h-4 w-4" /> Удалить профиль «{displayName}»
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="rounded-3xl">
                <AlertDialogHeader>
                  <AlertDialogTitle>Удалить профиль «{displayName}»?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Будут удалены XP, бипки, булочки с желаниями и дуэльная статистика этого профиля. Отменить нельзя.
                    Настоящие игроки останутся в списке.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => void remove()}
                    className="rounded-full bg-red-600 font-black text-white hover:bg-red-700"
                  >
                    <Trash2 className="mr-1 h-4 w-4" /> Удалить
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </div>

      {/* Редактор позиционирования аватарки в кружке */}
      <AvatarCropDialog file={cropFile} onOpenChange={(v) => !v && setCropFile(null)} onConfirm={onCropConfirm} />
    </div>
  )
}
