'use client'

// ─── Панель god-режима ────────────────────────────────────────────────────────
// Прописать игроку любые XP / бипки / стрик учёбы. Показывается в своём профиле
// и в чужих профилях, пока god-режим включён (кнопка «🐞» → GOD MODE).
// В чужом профиле дополнительно: метка «тестовый профиль» (попадает под кнопку
// уборки) и кнопка удаления профиля с подтверждением.
// Свои аватарки: загрузка картинки с редактором позиционирования (кружок),
// надевание на свой или ЧУЖОЙ профиль (в чужом — через god-метод на сервере,
// чтобы аватар не перетёрся при следующем синке того игрока) и публикация
// картинок в магазин с ценой в XP.
//
// Компоновка (запрос учителя: «панель — расфасовать по вкладкам, капсулы вверху,
// кнопка активации god-режима рядом»):
//   • вверху — КОМПАКТНЫЙ тумблер GOD MODE (концепт-арт) + капсулы-чипы
//     «💰 XP · 🏆 всего · ⚡ бипки»: клик по чипу превращает его в поле ввода;
//     рядом кнопка «Вернуть бипки» — восстановить серию до последней потери
//     (сколько бипок было до потери, сервер хранит сам — поле lastBips);
//   • ниже — вкладки: 💬 Сообщение · 🖼 Аватарки · 🐸 Побег · ⚠️ Опасное (в чужом).
// Графа «last» (чип) убрана: вместо ручного числа — готовая кнопка возврата.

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
import type { FrogSummary } from '@/lib/frog'
import { frogLangByCode } from '@/lib/frog-lang'
import { useGodMode } from '@/lib/god-mode'
import { useToast } from '@/hooks/use-toast'
import { AvatarView } from './player-avatar'
import { AvatarCropDialog } from './avatar-crop-dialog'
import { GodModeToggleRow } from './god-mode-toggle'
import { Textarea } from '@/components/ui/textarea'
import { Check, Coins, FlaskConical, ImageUp, Loader2, Lock, MessageSquareText, Pencil, Send, ShoppingBag, Sparkles, Trash2, Undo2, Unlock, Upload, X } from 'lucide-react'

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

// ─── God-правки «Побега от Оли»: ВСЕ лягушки игрока ──────────────────────────
// Раньше панель видела только ПЕРВУЮ лягушку — воскресить/переименовать можно
// было лишь её. Теперь список ВСЕХ лягушек (по одной на язык): у каждой свои
// кнопки «Воскресить» и «Снять/вернуть лимит», имя правится по клику —
// вписал и нажал Enter, отдельная кнопка «Сохранить» не нужна.
function FrogGodRows({
  playerId,
  frogs,
  onChanged,
}: {
  playerId: string
  frogs: FrogSummary[]
  /** Лягушки изменились (воскрешение/лимит/имя) — профиль перечитывает сводку */
  onChanged?: () => void
}) {
  const { toast } = useToast()
  // Локальное зеркало сводки: после god-действия обновляем сразу
  const [rows, setRows] = useState<FrogSummary[]>(frogs)
  useEffect(() => setRows(frogs), [frogs])
  // Инлайн-переименование: у какой лягушки открыто поле имени
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const act = async (
    frog: FrogSummary,
    action: 'rename' | 'unlock' | 'lock' | 'resurrect',
    frogName?: string,
  ) => {
    setBusyId(frog.frogId)
    try {
      const res = await api.godFrogAction({ targetPlayerId: playerId, action, frogId: frog.frogId, frogName })
      const s = res.state
      setRows((prev) =>
        prev.map((f) =>
          f.frogId === frog.frogId
            ? {
                ...f,
                frogName: s?.frogName ?? f.frogName,
                alive: s?.alive ?? f.alive,
                godUnlocked: s?.godUnlocked ?? f.godUnlocked,
                dayNumber: s?.dayNumber ?? f.dayNumber,
                totalWords: s?.totalWords ?? f.totalWords,
              }
            : f,
        ),
      )
      toast({
        title: '🧪 God-режим: Побег',
        description:
          action === 'rename'
            ? `Лягушка «${frog.frogName}» теперь называется «${s?.frogName ?? frogName}».`
            : action === 'unlock'
              ? `Дневной лимит «${s?.frogName ?? frog.frogName}» снят — дни засчитываются подряд без ожидания полуночи.`
              : action === 'lock'
                ? `Дневной лимит «${s?.frogName ?? frog.frogName}» возвращён — дальше по одному дню в сутки.`
                : `Лягушка «${s?.frogName ?? frog.frogName}» мгновенно воскрешена: забег продолжается с оставшихся слов.`,
      })
      onChanged?.()
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось применить god-действие',
        variant: 'destructive',
      })
    } finally {
      setBusyId(null)
    }
  }

  if (rows.length === 0) {
    return (
      <p className="text-[11px] font-semibold text-purple-700/80">
        У игрока ещё нет лягушек — правки появятся, когда он заведёт забег во вкладке «Побег».
      </p>
    )
  }

  return (
    <div className="space-y-2">
      {rows.map((frog) => (
        <div key={frog.frogId} className="rounded-2xl border border-purple-200 bg-white/80 p-2.5">
          {/* Строка имени: иконка + имя (клик — правка, Enter применяет) + флаг языка + статус */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-emerald-200 text-base"
              style={{ backgroundColor: frog.color || '#DCFCE7' }}
              aria-hidden
            >
              {frog.emoji}
              <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full border border-white bg-white text-[9px] shadow-sm">
                {frogLangByCode(frog.lang).flag}
              </span>
            </span>
            {renamingId === frog.frogId ? (
              <input
                value={nameDraft}
                autoFocus
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && nameDraft.trim()) {
                    void act(frog, 'rename', nameDraft.trim())
                    setRenamingId(null)
                  }
                  if (e.key === 'Escape') setRenamingId(null)
                }}
                maxLength={60}
                aria-label="Новое имя лягушки"
                className="h-7 w-40 rounded-lg border border-purple-300 px-2 text-xs font-black text-gray-800 focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setRenamingId(frog.frogId)
                  setNameDraft(frog.frogName)
                }}
                title="Нажмите на имя, чтобы переименовать (Enter — применить)"
                className="flex min-w-0 items-center gap-1 rounded-lg px-1 py-0.5 text-sm font-black text-gray-900 transition hover:bg-purple-50"
              >
                <span className="min-w-0 max-w-44 truncate">{frog.frogName}</span>
                <Pencil className="h-3 w-3 shrink-0 text-gray-300" aria-hidden />
              </button>
            )}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${frog.alive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-500'}`}>
              {frog.alive ? 'жива' : 'погибла'}
            </span>
            <span className="text-[11px] font-semibold text-gray-400">
              день {frog.dayNumber} · всего {frog.totalWords} · рекорд {frog.bestTotalWords}
            </span>
          </div>

          {/* Действия лягушки: воскресить (если погибла) и снять/вернуть лимит */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {!frog.alive && (
              <Button
                size="sm"
                disabled={busyId === frog.frogId}
                onClick={() => void act(frog, 'resurrect')}
                title="Вернуть лягушку к жизни прямо сейчас — без обряда: забег продолжится с оставшихся слов"
                className="h-7 rounded-full bg-emerald-600 px-2.5 text-[11px] font-black text-white hover:bg-emerald-700"
              >
                <Sparkles className="mr-1 h-3 w-3" /> Воскресить
              </Button>
            )}
            <Button
              size="sm"
              disabled={busyId === frog.frogId || !frog.alive}
              onClick={() => void act(frog, frog.godUnlocked ? 'lock' : 'unlock')}
              title={
                frog.godUnlocked
                  ? 'Вернуть обычный режим: один день в сутки'
                  : 'Снять дневной лимит: игрок может проходить день за днём без ожидания полуночи'
              }
              className={
                frog.godUnlocked
                  ? 'h-7 rounded-full border border-purple-200 bg-white px-2.5 text-[11px] font-black text-purple-600 hover:bg-purple-50'
                  : 'h-7 rounded-full bg-purple-600 px-2.5 text-[11px] font-black text-white hover:bg-purple-700'
              }
            >
              {frog.godUnlocked ? (
                <>
                  <Lock className="mr-1 h-3 w-3" /> Вернуть лимит
                </>
              ) : (
                <>
                  <Unlock className="mr-1 h-3 w-3" /> Снять лимит
                </>
              )}
            </Button>
            {busyId === frog.frogId && <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-500" aria-hidden />}
          </div>
        </div>
      ))}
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
  lostBips = 0,
  frogs = [],
  onStatsApplied,
  onFrogsChanged,
  onDeleted,
}: {
  playerId: string
  displayName: string
  initial: GodInitial
  // В чужом профиле: переключатель «тестовый» + удаление профиля
  showDanger?: boolean
  isTest?: boolean
  /** Сколько бипок было до последней потери (PublicProfile.lastBips) — для кнопки возврата */
  lostBips?: number
  /** Все лягушки игрока (PublicProfile.frogs) — секция «Побег» правит любую */
  frogs?: FrogSummary[]
  onStatsApplied?: (stats: ServerStats) => void
  /** Сводка лягушек изменилась — родитель перечитывает профиль */
  onFrogsChanged?: () => void
  onDeleted?: () => void
}) {
  const { toast } = useToast()
  // ── Компактная панель: значения чипами, правка ПО КЛИКУ ──
  // Строка чипов (💰 XP · 🏆 всего · ⚡ бипки) — клик по чипу превращает его в
  // поле ввода с ✓/✗ и отправляет ТОЛЬКО это поле. Остальное расфасовано по
  // вкладкам-баджикам: 💬 Сообщение · 🖼 Аватарки · 🐸 Побег · ⚠️ Опасное.
  const [values, setValues] = useState({
    xp: initial.xp,
    totalXp: initial.totalXp,
    bips: initial.bips,
  })
  // Какой чип открыт для правки (одновременно только один)
  const [editingField, setEditingField] = useState<'xp' | 'totalXp' | 'bips' | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [busy, setBusy] = useState(false)
  // Возврат утраченных бипок: сколько было до потери + защита от двойного клика
  const [lostBipsLeft, setLostBipsLeft] = useState(Math.max(0, Math.floor(lostBips)))
  const [restoring, setRestoring] = useState(false)
  const [testFlag, setTestFlag] = useState(isTest)
  // Системное сообщение игроку: одноразовый диалог при его следующем входе
  const [sysMsg, setSysMsg] = useState('')
  const [sysMsgBusy, setSysMsgBusy] = useState(false)
  // Вкладки-баджики панели (по умолчанию — «Сообщение»)
  const [tab, setTab] = useState<'msg' | 'avatars' | 'frog' | 'danger'>('msg')

  // Чужой профиль? Тогда аватар меняем НА СЕРВЕРЕ у этого игрока (god-метод),
  // а не в своём локальном профиле — это и был баг «меняется только у меня».
  const isSelf = usePlayer((s) => s.profile.id) === playerId
  // Тумблер GOD MODE в шапке: быстрое выключение панели на месте
  const setGod = useGodMode((s) => s.setEnabled)
  const godEnabled = useGodMode((s) => s.enabled)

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
    }))
    setLostBipsLeft((prev) => Math.max(prev, Math.max(0, Math.floor(lostBips))))
  }, [initial.xp, initial.totalXp, initial.bips, lostBips])

  // Применить ОДНО поле по клику на чип (без общей кнопки «Применить»)
  const applyField = async (field: 'xp' | 'totalXp' | 'bips') => {
    const value = toInt(editingValue)
    setBusy(true)
    try {
      const res = await api.godEdit({ playerId, [field]: value })
      onStatsApplied?.(res.stats)
      setValues((prev) => ({ ...prev, [field]: value }))
      setEditingField(null)
      toast({
        title: '🧪 God-режим: применено',
        description: `«${displayName}»: ${field === 'xp' ? `кошелёк ${value} XP` : field === 'totalXp' ? `всего ${value} XP` : `бипки: ${value}`}.`,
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

  // Возврат утраченных бипок: серия восстанавливается тем значением,
  // которое было до последней потери (сервер хранит его сам — lastBips)
  const restoreLostBips = async () => {
    if (restoring || lostBipsLeft <= 0) return
    setRestoring(true)
    try {
      const res = await api.godEdit({ playerId, bips: lostBipsLeft })
      onStatsApplied?.(res.stats)
      setValues((prev) => ({ ...prev, bips: lostBipsLeft }))
      setLostBipsLeft(0)
      toast({
        title: '🧪 Бипки восстановлены',
        description: `«${displayName}»: серия вернулась к ${lostBipsLeft} — столько было до потери.`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось вернуть бипки',
        variant: 'destructive',
      })
    } finally {
      setRestoring(false)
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

  const chipList: { field: 'xp' | 'totalXp' | 'bips'; emoji: string; label: string; value: number; suffix: string; title: string }[] = [
    { field: 'xp', emoji: '💰', label: 'XP', value: values.xp, suffix: 'XP', title: 'XP-кошелёк (валюта: ставки, покупки)' },
    { field: 'totalXp', emoji: '🏆', label: 'всего', value: values.totalXp, suffix: 'XP', title: 'Всего XP за всё время (уровень)' },
    { field: 'bips', emoji: '⚡', label: 'бипки', value: values.bips, suffix: '', title: 'Бипки — текущая серия учёбы' },
  ]

  const TABS: { id: 'msg' | 'avatars' | 'frog' | 'danger'; label: string }[] = [
    { id: 'msg', label: '💬 Сообщение' },
    { id: 'avatars', label: '🖼 Аватарки' },
    { id: 'frog', label: '🐸 Побег' },
    ...(showDanger ? [{ id: 'danger' as const, label: '⚠️ Опасное' }] : []),
  ]

  return (
    <div className="rounded-3xl border-2 border-dashed border-purple-300 bg-purple-50/60 p-4">
      {/* Шапка: тумблер GOD MODE (концепт-арт) — быстрое включение/выключение на месте */}
      <GodModeToggleRow enabled={godEnabled} compact onToggle={() => setGod(!godEnabled)} />

      {/* ── Капсулы значений: клик по чипу → поле ввода → ✓ применяет (только это поле).
          Рядом — кнопка возврата бипок, утраченных при потере серии ── */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {chipList.map((chip) =>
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

        {/* Возврат утраченных бипок: серия до последней потери. Прежняя графа «last»
            (ручной чип) убрана — теперь это готовая кнопка */}
        {lostBipsLeft > 0 && (
          <Button
            size="sm"
            disabled={restoring || lostBipsLeft === values.bips}
            onClick={() => void restoreLostBips()}
            title={`Вернуть бипки до потери: было ${lostBipsLeft} — серия обнулилась, теперь можно вернуть одной кнопкой`}
            className="h-8 rounded-full bg-amber-500 px-3 text-[11px] font-black text-white hover:bg-amber-600 disabled:opacity-40"
          >
            {restoring ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Undo2 className="mr-1 h-3.5 w-3.5" />}
            Вернуть бипки (было {lostBipsLeft})
          </Button>
        )}
      </div>
      <p className="mt-1.5 text-[10px] font-semibold text-purple-700/80">
        Нажмите на графу, чтобы вписать значение. Бипки — серия учёбы (пропуск дня сбрасывает; булочки считаются по ним).
        «Вернуть бипки» восстанавливает серию, которая была до последней потери.
      </p>

      {/* ── Вкладки-баджики: сообщение / аватарки / побег / опасное ── */}
      <div className="mt-3 flex flex-wrap gap-1 rounded-2xl bg-white/70 p-1" role="tablist" aria-label="Разделы god-панели">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-black transition ${
              tab === t.id ? 'bg-purple-600 text-white shadow-sm' : 'text-purple-700/80 hover:bg-purple-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ═══ Вкладка «💬 Сообщение» ═══ */}
      {tab === 'msg' && (
        <div className="pt-3">
          <div className="flex items-center gap-1.5 text-sm font-black text-purple-900">
            <MessageSquareText className="h-4 w-4 text-purple-600" aria-hidden /> Системное сообщение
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
            className="mt-2 h-9 w-full rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
          >
            {sysMsgBusy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
            Отправить «{displayName}» на следующий вход
          </Button>
        </div>
      )}

      {/* ═══ Вкладка «🖼 Аватарки» ═══ */}
      {tab === 'avatars' && (
        <div className="pt-3">
          <p className="text-[11px] font-semibold text-purple-700/80">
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

      {/* ═══ Вкладка «🐸 Побег»: ВСЕ лягушки — воскресить / лимит / имя (Enter) ═══ */}
      {tab === 'frog' && (
        <div className="pt-3">
          <p className="mb-2 text-[11px] font-semibold text-purple-700/80">
            Имя лягушки правится прямо здесь: клик по имени — вписали новое — Enter применяет. «Снять лимит» разрешает
            проходить дни подряд без ожидания полуночи, «Воскресить» мгновенно возвращает погибшую лягушку.
          </p>
          <FrogGodRows playerId={playerId} frogs={frogs} onChanged={onFrogsChanged} />
        </div>
      )}

      {/* ═══ Вкладка «⚠️ Опасное» (только чужой профиль): тестовый + удаление ═══ */}
      {tab === 'danger' && showDanger && (
        <div className="pt-3">
          <div className="flex items-center justify-between rounded-2xl bg-white px-3 py-2.5">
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
        </div>
      )}

      {/* Редактор позиционирования аватарки в кружке */}
      <AvatarCropDialog file={cropFile} onOpenChange={(v) => !v && setCropFile(null)} onConfirm={onCropConfirm} />
    </div>
  )
}
