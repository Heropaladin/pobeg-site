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
import { Check, ChevronDown, Coins, FlaskConical, Hourglass, ImageUp, Loader2, MessageSquareText, Pencil, Send, ShoppingBag, Sparkles, Trash2, Unlock, Lock, Upload, X } from 'lucide-react'

export interface GodInitial {
  xp: number
  totalXp: number
  bips: number // бипки (текущая серия). Стрик учёбы отдельной графой больше нет:
  // сервер сам держит стрик равным бипкам — два счётчика не разъезжаются
  lastBips?: number // бипки до последней потери («last») — показываем и правим как остальные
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
  // Инлайн-переименование: чип с карандашом открывает поле ввода
  const [renaming, setRenaming] = useState(false)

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
    <div className="mt-2 border-t border-purple-200 pt-2">
      {/* Компактно: статус одной строкой + ряд чипов действий вместо четырёх
          больших карточек с длинными пояснениями (панель должна занимать мало места) */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-black text-purple-900">
        <span>🐸 Побег от Оли</span>
        <span className="font-semibold text-purple-700/80">
          день {state.dayNumber} · норма {state.dailyNorm} · съедено {state.fedToday} · всего {state.totalWords}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] ${state.alive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-500'}`}>
          {state.alive ? 'жива' : 'погибла'}
        </span>
      </div>

      {/* Ряд действий: воскресить / +1 час / лимит / переименовать — все как компактные чипы */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {/* Мгновенное воскрешение погибшей лягушки — без обряда и без задержек */}
        {!state.alive && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void act('resurrect')}
            title="Вернуть лягушку к жизни прямо сейчас — без обряда: забег продолжится с оставшихся слов"
            className="h-7 rounded-full bg-emerald-600 px-2.5 text-[11px] font-black text-white hover:bg-emerald-700"
          >
            <Sparkles className="mr-1 h-3 w-3" /> Воскресить
          </Button>
        )}

        {/* Одноразовая отсрочка +1 час: судный день сегодня в 01:00 вместо 00:00.
            Завтра автоматически снова 00:00 (extendMinutes сбрасывается при ролловере) */}
        {state.alive &&
          (state.extendMinutes > 0 ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void act('cancel_extend')}
              title="Отменить отсрочку: судный день снова в 00:00"
              className="h-7 rounded-full border border-amber-300 bg-white px-2.5 text-[11px] font-black text-amber-700 hover:bg-amber-50"
            >
              <X className="mr-1 h-3 w-3" /> Отмена отсрочки
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void act('extend')}
              title="Одноразово даёт игроку время до 01:00 закрыть рацион. Завтра полночь снова в 00:00"
              className="h-7 rounded-full bg-amber-500 px-2.5 text-[11px] font-black text-white hover:bg-amber-600"
            >
              <Hourglass className="mr-1 h-3 w-3" /> +1 час
            </Button>
          ))}

        {/* Разблокировка дневного лимита */}
        <Button
          size="sm"
          disabled={busy || !state.alive}
          onClick={() => void act(state.godUnlocked ? 'lock' : 'unlock')}
          title={
            state.godUnlocked
              ? 'Вернуть обычный режим: один день в сутки'
              : 'Снять дневной лимит: игрок может проходить день за днём без ожидания полуночи'
          }
          className={
            state.godUnlocked
              ? 'h-7 rounded-full border border-purple-200 bg-white px-2.5 text-[11px] font-black text-purple-600 hover:bg-purple-50'
              : 'h-7 rounded-full bg-purple-600 px-2.5 text-[11px] font-black text-white hover:bg-purple-700'
          }
        >
          {state.godUnlocked ? (
            <>
              <Lock className="mr-1 h-3 w-3" /> Вернуть лимит
            </>
          ) : (
            <>
              <Unlock className="mr-1 h-3 w-3" /> Снять лимит
            </>
          )}
        </Button>

        {/* Переименование: чип с карандашом открывает инлайн-поле ввода */}
        {renaming ? (
          <span className="flex items-center gap-1 rounded-full bg-white px-2 py-1 shadow-sm ring-1 ring-purple-300">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder={state.frogName || 'Лягушка'}
              className="h-6 w-32 rounded-lg border border-purple-200 px-1.5 text-xs"
              aria-label="Имя лягушки игрока"
            />
            <button
              type="button"
              disabled={busy || !name.trim() || name.trim() === state.frogName}
              onClick={() => {
                void act('rename', name.trim())
                setRenaming(false)
              }}
              aria-label="Переименовать лягушку"
              className="grid h-6 w-6 place-items-center rounded-full bg-teal-500 text-white transition hover:bg-teal-600 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setRenaming(false)}
              aria-label="Отменить переименование"
              className="grid h-6 w-6 place-items-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ) : (
          <Button
            size="sm"
            disabled={busy || !state.alive}
            onClick={() => {
              setName(state.frogName)
              setRenaming(true)
            }}
            title={`Переименовать «${state.frogName}»`}
            className="h-7 rounded-full border border-purple-200 bg-white px-2.5 text-[11px] font-black text-purple-600 hover:bg-purple-50"
          >
            <Pencil className="mr-1 h-3 w-3" /> {state.frogName}
          </Button>
        )}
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
  // ── Компактная панель: значения чипами, правка ПО КЛИКУ ──
  // Раньше это была простыня: 3 больших инпута + кнопка «Применить» + открытое
  // системное сообщение + открытые аватарки + лягушка. Теперь: строка чипов
  // (💰 XP · 🏆 всего · ⚡ бипки · 🕓 last) — клик по чипу превращает его в поле
  // ввода с ✓/✗ и отправляет ТОЛЬКО это поле. Разделы сложены, чтобы панель
  // занимала минимум места (запрос учителя).
  const [values, setValues] = useState({
    xp: initial.xp,
    totalXp: initial.totalXp,
    bips: initial.bips,
    lastBips: initial.lastBips ?? 0,
  })
  // Какой чип открыт для правки (одновременно только один)
  const [editingField, setEditingField] = useState<'xp' | 'totalXp' | 'bips' | 'lastBips' | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [testFlag, setTestFlag] = useState(isTest)
  // Системное сообщение игроку: одноразовый диалог при его следующем входе
  const [sysMsg, setSysMsg] = useState('')
  const [sysMsgBusy, setSysMsgBusy] = useState(false)
  // Сложенные разделы (по умолчанию всё закрыто — панель компактная)
  const [openSections, setOpenSections] = useState<{ msg: boolean; avatars: boolean }>({ msg: false, avatars: false })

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
  // синхронизируем значения, но не трогаем чип, который пользователь сейчас правит
  useEffect(() => {
    setValues((prev) => ({
      ...prev,
      xp: initial.xp,
      totalXp: initial.totalXp,
      bips: initial.bips,
      lastBips: initial.lastBips ?? 0,
    }))
  }, [initial.xp, initial.totalXp, initial.bips, initial.lastBips])

  // Применить ОДНО поле по клику на чип (без общей кнопки «Применить»)
  const applyField = async (field: 'xp' | 'totalXp' | 'bips' | 'lastBips') => {
    const value = toInt(editingValue)
    setBusy(true)
    try {
      const res = await api.godEdit({ playerId, [field]: value })
      onStatsApplied?.(res.stats)
      setValues((prev) => ({ ...prev, [field]: value }))
      setEditingField(null)
      toast({
        title: '🧪 God-режим: применено',
        description: `«${displayName}»: ${field === 'xp' ? `кошелёк ${value} XP` : field === 'totalXp' ? `всего ${value} XP` : field === 'bips' ? `бипки: ${value}` : `last: ${value}`}.`,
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

      {/* ── Чипы значений: клик по чипу → поле ввода → ✓ применяет (только это поле).
          Всё в одну компактную ленту — опыт, валюта, бипки и «last» в одном ряду ── */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {(
          [
            { field: 'xp' as const, emoji: '💰', label: 'XP', value: values.xp, suffix: 'XP', title: 'XP-кошелёк (валюта: ставки, покупки)' },
            { field: 'totalXp' as const, emoji: '🏆', label: 'всего', value: values.totalXp, suffix: 'XP', title: 'Всего XP за всё время (уровень)' },
            { field: 'bips' as const, emoji: '⚡', label: 'бипки', value: values.bips, suffix: '', title: 'Бипки — текущая серия учёбы' },
            { field: 'lastBips' as const, emoji: '🕓', label: 'last', value: values.lastBips, suffix: '', title: 'Бипки до последней потери серии' },
          ]
        ).map((chip) =>
          editingField === chip.field ? (
            <span key={chip.field} className="flex items-center gap-1 rounded-full bg-white px-2 py-1 shadow-sm ring-1 ring-purple-300">
              <span className="text-sm" aria-hidden>
                {chip.emoji}
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                autoFocus
                value={editingValue}
                onChange={(e) => setEditingValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void applyField(chip.field)
                  if (e.key === 'Escape') setEditingField(null)
                }}
                className="h-7 w-20 rounded-lg border border-purple-200 px-1.5 text-xs font-black text-gray-800 focus:outline-none"
                aria-label={chip.title}
              />
              <button
                type="button"
                onClick={() => void applyField(chip.field)}
                disabled={busy}
                aria-label="Применить значение"
                className="grid h-6 w-6 place-items-center rounded-full bg-teal-500 text-white transition hover:bg-teal-600 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setEditingField(null)}
                aria-label="Отменить правку"
                className="grid h-6 w-6 place-items-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ) : (
            <button
              key={chip.field}
              type="button"
              onClick={() => {
                setEditingField(chip.field)
                setEditingValue(String(chip.value))
              }}
              title={`${chip.title} — нажмите, чтобы ввести значение`}
              className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1.5 text-xs font-black text-gray-800 shadow-sm ring-1 ring-purple-200 transition hover:ring-purple-400"
            >
              <span aria-hidden>{chip.emoji}</span>
              <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{chip.label}</span>
              <span className="text-sm">
                {chip.value}
                {chip.suffix && <span className="ml-0.5 text-[10px] font-bold text-gray-400">{chip.suffix}</span>}
              </span>
              <Pencil className="h-3 w-3 text-gray-300" aria-hidden />
            </button>
          ),
        )}
      </div>
      <p className="mt-1.5 text-[10px] font-semibold text-purple-700/80">
        Нажмите на графу, чтобы вписать значение. Бипки — серия учёбы (пропуск дня сбрасывает; булочки считаются по ним).
        «last» — сколько бипок было до последней потери.
      </p>

      {/* Системное сообщение: одноразовый диалог при следующем входе игрока.
          Текст пишется в DbMeta на сервере — увидит именно этот профиль.
          Секция сложена, чтобы панель занимала мало места */}
      <div className="mt-3 border-t border-purple-200 pt-2">
        <button
          type="button"
          onClick={() => setOpenSections((s) => ({ ...s, msg: !s.msg }))}
          aria-expanded={openSections.msg}
          className="flex w-full items-center justify-between gap-2 py-1.5 text-left"
        >
          <span className="flex items-center gap-1.5 text-sm font-black text-purple-900">
            <MessageSquareText className="h-4 w-4 text-purple-600" aria-hidden /> 💬 Системное сообщение
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-purple-500 transition ${openSections.msg ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {openSections.msg && (
          <div className="pt-1.5">
            <p className="text-[11px] font-semibold text-purple-700/80">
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
              className="mt-2 h-9 w-full rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
            >
              {sysMsgBusy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
              Отправить «{displayName}» на следующий вход
            </Button>
          </div>
        )}
      </div>

      {/* Свои аватарки: редактор кружка + надевание на свой/чужой профиль (god-режим).
          Секция сложена — открывается по клику (панель компактная) */}
      <div className="mt-3 border-t border-purple-200 pt-2">
        <button
          type="button"
          onClick={() => setOpenSections((s) => ({ ...s, avatars: !s.avatars }))}
          aria-expanded={openSections.avatars}
          className="flex w-full items-center justify-between gap-2 py-1.5 text-left"
        >
          <span className="flex items-center gap-1.5 text-sm font-black text-purple-900">
            <ImageUp className="h-4 w-4 text-purple-600" aria-hidden /> 🖼️ Свои аватарки
            {customAvatars.length > 0 && <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-gray-400">{customAvatars.length}</span>}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-purple-500 transition ${openSections.avatars ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {openSections.avatars && (
        <div>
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
        )}
      </div>

      {/* Побег от Оли: переименование лягушки и разблокировка дневного лимита.
          Показываем и в СВОЁМ профиле (раньше секция была только у чужих профилей,
          и god-игрок не мог снять дневной лимит с самого себя) */}
      <div className="mt-3 border-t border-purple-200 pt-2">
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
