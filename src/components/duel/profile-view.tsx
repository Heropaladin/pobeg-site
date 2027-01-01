'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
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
import { api, type LanguageStatsDto } from '@/lib/api'
import { logoutAccount, useAuthState } from '@/lib/account'
import { useGodMode, isGodAccount } from '@/lib/god-mode'
import { AVATARS, BUN_SLOTS, BUN_STREAK_AT, applyServerStats, daysToNextBun, levelFromXp, pluralRu, rivalsSummary, usePlayer, type UnitsProgress } from '@/lib/player'
import type { RivalryRivalDto, RivalrySummary } from '@/lib/server/rivalry'
import { FRAME_STYLES, FX_STYLES, SHOP_ITEMS, isImageAvatar, type CustomShopAvatar, type ShopItem, type ShopItemType } from '@/lib/shop'
import { langLabel } from '@/lib/langs'
import { frogLocalDayKey, frogStageOf } from '@/lib/frog'
import type { FrogSummary } from '@/lib/frog'
import { frogIconColor, frogLangByCode } from '@/lib/frog-lang'
import { TOPIC_ICONS, TOPIC_LABELS, type QuestionTopic } from '@/lib/types'
import { useMounted } from '@/lib/use-mounted'
import { AvatarView, CatRing } from './player-avatar'
import { RankBadge, RankProgress } from './rank-badge'
import { BunsSection, RivalryBunsSection, useMyBuns } from './buns-section'
import { GodEditPanel } from './god-panel'
import { StudyHistorySection, StudyStatsSection } from './study-history-stats'
import { useToast } from '@/hooks/use-toast'
import { Award, BadgeCheck, BookOpen, ChevronDown, ChevronUp, Clock, CloudCog, GraduationCap, History, Loader2, LogIn, LogOut, Save, ShoppingBag, Swords, Trophy, Undo2, UserPlus } from 'lucide-react'

const SHOP_TABS: { id: ShopItemType; label: string }[] = [
  { id: 'avatar', label: 'Аватары' },
  { id: 'frame', label: 'Рамки' },
  { id: 'fx', label: 'Анимации' },
  { id: 'pack', label: 'Эмодзи' },
]

// Подсказка под вкладками: что делает каждый тип предметов и где его видно
const SHOP_TAB_HINTS: Record<ShopItemType, string> = {
  avatar:
    'Аватар виден в профиле, в дуэлях и в таблице лидеров. Базовые эмодзи бесплатны, премиум-аватары и коллекционные картинки покупаются за XP.',
  frame:
    'Рамка надевается на аватар — её видно тебе и сопернику в дуэли. Одновременно надета только одна, любую можно снять и надеть обратно.',
  fx: 'Победная анимация: когда выигрываешь дуэль, на экране итогов сверху падают эмодзи. При ничьей и поражении анимации не будет. Жми «показать превью», чтобы увидеть, как это выглядит.',
  pack: 'Дополнительные эмодзи-реакции: ими можно отвечать сопернику прямо во время дуэли.',
}

export function ProfileView({ onOpenAuth }: { onOpenAuth?: (mode: 'create' | 'login') => void }) {
  const mounted = useMounted()
  const profile = usePlayer((s) => s.profile)
  const history = usePlayer((s) => s.history)
  const updateProfile = usePlayer((s) => s.updateProfile)
  const resetProgress = usePlayer((s) => s.resetProgress)
  const clearHistory = usePlayer((s) => s.clearHistory)
  // Аккаунт: реактивное состояние (обновляется после входа/выхода из любого экрана)
  const auth = useAuthState((s) => s.auth)
  // God-режим: панель правки XP/бипок видна только при включённом переключателе,
  // и только у аккаунта Li (у остальных переключателя нет, сервер отвечает 403)
  const god = useGodMode((s) => s.enabled)
  const godActive = god && isGodAccount(auth?.username)
  const [name, setName] = useState(profile.name)
  const [shopTab, setShopTab] = useState<ShopItemType>('avatar')
  const [buying, setBuying] = useState<string | null>(null)
  const [returning, setReturning] = useState<string | null>(null)
  const [fxPreview, setFxPreview] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  // Кастомные аватарки, опубликованные в магазине из god-режима (появляются во вкладке «Аватары»)
  const [customShop, setCustomShop] = useState<CustomShopAvatar[]>([])
  const [savingName, setSavingName] = useState(false)
  const { toast } = useToast()
  const { buns, setBuns } = useMyBuns(mounted)

  // ─── Task 2-b: тихий пуш патча профиля на сервер ─────────────────────────────
  // Имя/аватар меняются локально мгновенно; сервер узнаёт об этом тихим
  // playerState-пушем (без await, ошибки глотаем — автосинк подхватит позже).
  // Пуш дебаунсится: пользователь может постучать по нескольким аватарам подряд.
  // Успешный пуш дёргает событие galina:profile-updated — топ (leaderboard-view)
  // слушает его и сразу перечитывает строки ладдера.
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pushProfilePatch = useCallback((patch?: { name?: string; avatar?: string }) => {
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current)
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null
      const p = usePlayer.getState().profile
      void api
        .playerState({ id: p.id, name: patch?.name ?? p.name, avatar: patch?.avatar ?? p.avatar })
        .then((res) => {
          applyServerStats(res.stats)
          // Топ обновится сразу: leaderboard-view слушает это событие
          window.dispatchEvent(new Event('galina:profile-updated'))
        })
        .catch(() => undefined)
    }, 700)
  }, [])

  // При размонтировании гасим отложенный пуш — колбэк не стреляет в мёртвый компонент
  useEffect(() => {
    return () => {
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current)
    }
  }, [])

  // Сохранение имени (кнопка «Сохранить»): локально сохраняем всегда, затем
  // ожидаем пула на сервер — после успеха топ обновляется мгновенно (Task 2-b)
  const saveProfile = async () => {
    const newName = name.trim() || 'Игрок'
    // Локально имя сохраняем ДО сервера: даже при сбое сети остаёмся с новым именем
    updateProfile({ name: newName })
    if (savingName) return
    setSavingName(true)
    try {
      const p = usePlayer.getState().profile
      const res = await api.playerState({ id: p.id, name: newName, avatar: p.avatar })
      applyServerStats(res.stats)
      // Топ обновится сразу: leaderboard-view слушает это событие (Task 2-b)
      window.dispatchEvent(new Event('galina:profile-updated'))
      toast({ title: 'Профиль сохранён', description: 'Имя и аватар уже видны в таблице лидеров' })
    } catch {
      toast({
        title: 'Профиль сохранён локально',
        description: 'Сервер недоступен — изменения догрузятся при следующей синхронизации',
        variant: 'destructive',
      })
    } finally {
      setSavingName(false)
    }
  }

  const handleLogout = () => {
    logoutAccount()
    toast({
      title: 'Вы вышли из аккаунта',
      description: 'Прогресс остался на сервере — войдите снова по имени и паролю.',
    })
  }
  // Соперничество в дуэлях: дневные счёты с соперниками, желанные бипки, булочки-желания
  const [rivalry, setRivalry] = useState<RivalrySummary | null>(null)
  // Прогресс по курсам: сколько юнитов пройдено в каждом (графы учебного прогресса)
  const [unitsProgress, setUnitsProgress] = useState<UnitsProgress | null>(null)
  // Языковая статистика: уровни языка (сданные экзамены) + слова по уровням SRS
  // (сводка «слов уровня 1 — 10, слов уровня 2 — 5 …», для профиля)
  const [langStats, setLangStats] = useState<LanguageStatsDto | null>(null)
  const profileId = profile.id
  useEffect(() => {
    let alive = true
    api
      .getLanguageStats(profileId)
      .then((res) => {
        if (alive) setLangStats(res)
      })
      .catch(() => {
        if (alive) setLangStats({ levels: [], languages: [] })
      })
    return () => {
      alive = false
    }
  }, [profileId])

  useEffect(() => {
    if (!mounted) return
    let alive = true
    api
      .getRivalry(profileId)
      .then((res) => {
        if (alive) setRivalry(res)
      })
      .catch(() => {
        if (alive) setRivalry({ rivals: [], rivalryBuns: [] })
      })
    return () => {
      alive = false
    }
  }, [mounted, profileId])

  useEffect(() => {
    if (!mounted) return
    let alive = true
    api
      .getPlayerUnitsProgress(profileId)
      .then((res) => {
        if (alive) setUnitsProgress(res)
      })
      .catch(() => {
        if (alive) setUnitsProgress({ total: 0, courses: [] })
      })
    return () => {
      alive = false
    }
  }, [mounted, profileId])

  useEffect(() => {
    if (!mounted) return
    let alive = true
    const loadCustomShop = () => {
      api
        .listShopAvatars()
        .then((res) => {
          if (alive) setCustomShop(res.items)
        })
        .catch(() => undefined)
    }
    api
      .playerState({ id: profile.id, name: profile.name, avatar: profile.avatar })
      .then((res) => applyServerStats(res.stats))
      .catch(() => undefined)
    loadCustomShop()
    // God-панель могла опубликовать/убрать товар, покупка могла добавиться в инвентарь —
    // перечитываем каталог без перезагрузки
    window.addEventListener('shop-avatars-changed', loadCustomShop)
    return () => {
      alive = false
      window.removeEventListener('shop-avatars-changed', loadCustomShop)
    }

  }, [mounted])

  // Весь каталог: кастомные аватарки (свежие первыми) + статичные товары
  const allShopItems: ShopItem[] = [
    ...customShop.map((s) => ({
      id: `custom-${s.id}`,
      type: 'avatar' as const,
      name: s.name,
      price: s.price,
      desc: 'Кастомный аватар-картинка для профиля и дуэлей — можно менять в любой момент',
      data: s.url,
      preview: s.url,
    })),
    ...SHOP_ITEMS,
  ]

  const buy = useCallback(
    async (itemId: string, cost: number) => {
      setBuying(itemId)
      try {
        const res = await api.spendXp({
          playerId: usePlayer.getState().profile.id,
          name: usePlayer.getState().profile.name,
          avatar: usePlayer.getState().profile.avatar,
          itemId,
          cost,
        })
        applyServerStats(res.stats)
        // Авто-экипировка купленного
        const item = allShopItems.find((i) => i.id === itemId)
        if (item?.type === 'frame') updateProfile({ frame: itemId })
        if (item?.type === 'fx') updateProfile({ victoryFx: itemId })
        if (item?.type === 'avatar') {
          updateProfile({ avatar: item.data })
          // Task 2-b: новый аватар сразу на сервер — топ увидит его без ожидания синка
          pushProfilePatch({ avatar: item.data })
        }
        // Покупка — сразу в бэкап аватарок (инвентарь мог обновиться прямо перед деплоем)
        if (item?.type === 'avatar' && itemId.startsWith('custom-')) {
          window.dispatchEvent(new Event('shop-avatars-changed'))
        }
        toast({ title: 'Покупка совершена!', description: `${item?.name} — теперь доступно` })
      } catch (e) {
        toast({
          title: e instanceof Error ? e.message : 'Не удалось купить',
          variant: 'destructive',
        })
      } finally {
        setBuying(null)
      }
    },
    [updateProfile, toast, allShopItems, pushProfilePatch],
  )

  // God-режим: вернуть предмет в магазин — он уходит из инвентаря (без возврата XP),
  // и его можно купить снова «по-честному». Надетые рамки/анимации снимаются,
  // аватар сбрасывается на базового, если вернули именно его.
  const returnItem = useCallback(
    async (itemId: string, itemName: string) => {
      setReturning(itemId)
      try {
        const res = await api.godEdit({ playerId: usePlayer.getState().profile.id, removeItem: itemId })
        applyServerStats(res.stats)
        const item = allShopItems.find((i) => i.id === itemId)
        if (item?.type === 'frame' && usePlayer.getState().profile.frame === itemId) updateProfile({ frame: '' })
        if (item?.type === 'fx' && usePlayer.getState().profile.victoryFx === itemId) updateProfile({ victoryFx: '' })
        if (item?.type === 'avatar' && usePlayer.getState().profile.avatar === item.data) {
          const fallback = AVATARS[0]
          const p = usePlayer.getState().profile
          updateProfile({ avatar: fallback })
          // Аватар хранится и на сервере — синхронизируем сброс сразу, не дожидаясь автосинка
          try {
            const sync = await api.playerState({ id: p.id, name: p.name, avatar: fallback })
            applyServerStats(sync.stats)
            // Task 2-b: топ обновится сразу (leaderboard слушает это событие)
            window.dispatchEvent(new Event('galina:profile-updated'))
          } catch {
            // автосинк подхватит позже
          }
        }
        toast({
          title: 'Предмет вернулся в магазин',
          description: `«${itemName}» больше не в инвентаре — можно купить честно.`,
        })
      } catch (e) {
        toast({
          title: e instanceof Error ? e.message : 'Не удалось вернуть предмет',
          variant: 'destructive',
        })
      } finally {
        setReturning(null)
      }
    },
    [updateProfile, toast, allShopItems],
  )

  // Живое превью победной анимации прямо в карточке магазина (3 секунды)
  const previewFx = (itemId: string) => {
    setFxPreview(itemId)
    window.setTimeout(() => {
      setFxPreview((cur) => (cur === itemId ? null : cur))
    }, 3200)
  }

  const { level, progress, inLevel, need } = levelFromXp(profile.totalXp)
  const soloAccuracy = profile.soloTotal > 0 ? Math.round((profile.soloCorrect / profile.soloTotal) * 100) : null
  const shopItems = allShopItems.filter((i) => i.type === shopTab)
  const ownedSet = new Set(profile.ownedItems)
  const rivals = rivalsSummary(history)

  const premiumAvatars = shopItems.filter((i) => i.type === 'avatar')
  const allAvatars = [...AVATARS, ...premiumAvatars.filter((i) => ownedSet.has(i.id)).map((i) => i.data)]

  // Категории профиля: простыня из дюжины блоков разбита на разделы —
  // аватарки/имя отдельно от прогресса юнитов, дуэли отдельно от магазина.
  // «История» и «Статистика» — новые вкладки (какие юниты когда проходил и
  // сколько занимался). Доступ — только у СВОЕГО профиля (запрос учителя):
  // чужая история/статистика не открывается никому, кроме god-аккаунта
  const [profileSection, setProfileSection] = useState<'overview' | 'progress' | 'history' | 'statistics' | 'duels' | 'shop'>('overview')
  // Индикатор «бипка за сегодня получена?»: сравниваем последний учебный день с локальным днём
  const bipToday = profile.lastStudyDay === frogLocalDayKey(Date.now(), new Date().getTimezoneOffset())

  // ── Набор граф статистики: нули скрыты, состав правится вручную ──
  // Запрос учителя: «очень много ненужных значков, где всё по нулям».
  // Правило: графа с ненулевым значением показывается, если её НЕ выключили;
  // нулевую — только если включили руками. Выбор хранится в localStorage.
  const STAT_ITEMS_BASE = [
    { id: 'duels', label: 'Дуэлей', emoji: '⚔️', value: profile.duelsPlayed },
    { id: 'wins', label: 'Побед', emoji: '🏆', value: profile.duelsWon },
    { id: 'bestSpeedrun', label: 'Спринт-рекорд', emoji: '⏱', value: profile.bestSpeedrun },
    { id: 'soloAccuracy', label: 'Точность соло', emoji: '🎯', value: soloAccuracy ?? 0, display: soloAccuracy === null ? '—' : `${soloAccuracy}%` },
    { id: 'bips', label: 'Бипки', emoji: '⚡', value: profile.bips },
    { id: 'bestStudyStreak', label: 'Рекорд бипок', emoji: '🏅', value: profile.bestStudyStreak },
    { id: 'unitsCompleted', label: 'Юнитов пройдено', emoji: '📗', value: profile.unitsCompleted },
    { id: 'wordsLearned', label: 'Слов выучено', emoji: '🔤', value: profile.wordsLearned },
  ]
  const [statsShown, setStatsShown] = useState<string[]>([])
  const [statsHidden, setStatsHidden] = useState<string[]>([])
  const [statsEditing, setStatsEditing] = useState(false)
  useEffect(() => {
    try {
      const raw = localStorage.getItem('galina:profile-stats-prefs-v1')
      if (raw) {
        const parsed = JSON.parse(raw) as { shown?: string[]; hidden?: string[] }
        setStatsShown(Array.isArray(parsed.shown) ? parsed.shown : [])
        setStatsHidden(Array.isArray(parsed.hidden) ? parsed.hidden : [])
      }
    } catch {
      // нет сохранённых предпочтений — правило нулей
    }
  }, [])
  const saveStatsPrefs = (shown: string[], hidden: string[]) => {
    setStatsShown(shown)
    setStatsHidden(hidden)
    try {
      localStorage.setItem('galina:profile-stats-prefs-v1', JSON.stringify({ shown, hidden }))
    } catch {
      // localStorage недоступен — выбор живёт до перезагрузки
    }
  }
  const toggleStatItem = (id: string) => {
    const item = STAT_ITEMS_BASE.find((s) => s.id === id)
    const visible = statsVisibleIds.includes(id)
    if (visible) {
      // выключить: нулевую просто снять с «включённых», ненулевую — в «скрытые»
      saveStatsPrefs(
        statsShown.filter((x) => x !== id),
        item && item.value > 0 ? [...statsHidden.filter((x) => x !== id), id] : statsHidden.filter((x) => x !== id),
      )
    } else {
      // включить: убираем из скрытых и добавляем в явные
      saveStatsPrefs([...new Set([...statsShown, id])], statsHidden.filter((x) => x !== id))
    }
  }
  const statsVisibleIds = STAT_ITEMS_BASE.filter((s) => (s.value > 0 ? !statsHidden.includes(s.id) : statsShown.includes(s.id))).map((s) => s.id)
  const visibleStatItems = STAT_ITEMS_BASE.filter((s) => statsVisibleIds.includes(s.id))

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">👤 Профиль</h1>
      </div>

      {/* ── Категории профиля: 2 ряда по 3 — на телефоне всё вмещается ── */}
      <div className="mb-3 grid grid-cols-3 gap-1.5" role="tablist" aria-label="Категории профиля">
        {(
          [
            { key: 'overview', label: 'Обзор', icon: '👤' },
            { key: 'progress', label: 'Прогресс', icon: '📊' },
            { key: 'history', label: 'История', icon: '📅' },
            { key: 'statistics', label: 'Статистика', icon: '📈' },
            { key: 'duels', label: 'Дуэли', icon: '⚔️' },
            { key: 'shop', label: 'Магазин', icon: '🛍️' },
          ] as const
        ).map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={profileSection === s.key}
            onClick={() => setProfileSection(s.key)}
            className={`flex flex-col items-center rounded-2xl px-1 py-2 text-[11px] font-black transition ${
              profileSection === s.key ? 'bg-teal-500 text-white shadow-sm' : 'bg-white text-gray-400 hover:bg-gray-50'
            }`}
          >
            <span aria-hidden className="text-base leading-none">{s.icon}</span>
            {s.label}
          </button>
        ))}
      </div>

      {profileSection === 'overview' && (
        <>
      {/* Аккаунт: регистрация/вход/выход всегда под рукой */}
      <div className="mb-3 rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
        {auth ? (
          <div className="flex flex-wrap items-center gap-3">
            <BadgeCheck className="h-8 w-8 shrink-0 text-teal-600" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-black text-gray-900">Аккаунт: {auth.username}</div>
              <div className="text-xs font-semibold text-gray-400">
                Прогресс хранится на сервере и доступен с любого устройства
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="h-10 rounded-full font-bold text-gray-500"
            >
              <LogOut className="mr-1 h-4 w-4" /> Выйти
            </Button>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-2">
              <CloudCog className="h-5 w-5 text-orange-500" />
              <div className="font-black text-gray-900">Гостевой профиль</div>
            </div>
            <div className="mt-1 text-xs font-semibold text-gray-400">
              Прогресс живёт только на этом устройстве. Создайте аккаунт, чтобы XP, бипки и булочки хранились на
              сервере и были доступны с любого телефона или компьютера.
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                onClick={() => onOpenAuth?.('create')}
                className="h-10 rounded-2xl bg-teal-600 font-black text-white hover:bg-teal-700"
              >
                <UserPlus className="mr-1 h-4 w-4" /> Регистрация
              </Button>
              <Button onClick={() => onOpenAuth?.('login')} variant="outline" className="h-10 rounded-2xl font-bold">
                <LogIn className="mr-1 h-4 w-4" /> Войти
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Аватар, лига, уровень */}
      <div className="mb-3 rounded-3xl border border-orange-100 bg-white p-5 text-center shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
        {/* Рамка «Кошки»: котики ходят по кругу вокруг аватара */}
        {profile.frame === 'frame-cats' ? (
          <div className="relative mx-auto grid h-24 w-24 place-items-center text-6xl" aria-hidden>
            <span className="absolute inset-0 grid place-items-center overflow-hidden rounded-full bg-orange-50 ring-4 ring-orange-200">
              <AvatarView avatar={profile.avatar} fill={isImageAvatar(profile.avatar)} />
            </span>
            <span className="absolute -inset-[20%] z-10">
              <CatRing />
            </span>
          </div>
        ) : (
          <div
            className={`relative mx-auto grid h-24 w-24 place-items-center overflow-hidden rounded-full text-6xl ${FRAME_STYLES[profile.frame]?.className ?? 'bg-orange-100 ring-4 ring-orange-200'}`}
            aria-hidden
          >
            <AvatarView avatar={profile.avatar} fill={isImageAvatar(profile.avatar)} />
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs font-black">
          <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1 text-teal-600">
            <Trophy className="h-3.5 w-3.5" /> Уровень {level} · {profile.totalXp} XP
          </span>
          <RankBadge league={profile.rankLeague} division={profile.rankDiv} promo={profile.promo} size="lg" />
          {profile.streak > 0 && (
            <span className="rounded-full bg-orange-100 px-3 py-1 text-orange-600">🔥 серия: {profile.streak}</span>
          )}
          <span className="rounded-full bg-orange-50 px-3 py-1 text-orange-600">
            💰 кошелёк: {profile.xp} XP
          </span>
        </div>
        <div className="mx-auto mt-3 max-w-xs">
          <RankProgress
            league={profile.rankLeague}
            division={profile.rankDiv}
            lp={profile.lp}
            promo={profile.promo}
            demotionShield={profile.demotionShield}
            compact
          />
        </div>
        <div className="mx-auto mt-2 max-w-xs">
          <Progress value={progress * 100} className="h-2.5 bg-orange-100 [&>div]:bg-teal-500" />
          <div className="mt-1 text-[11px] font-bold text-gray-400">до уровня {level + 1}: {need - inLevel} XP</div>
        </div>

        <div className="mt-4 grid grid-cols-8 gap-1">
          {allAvatars.map((a) => (
            <button
              key={a}
              onClick={() => {
                updateProfile({ avatar: a })
                // Task 2-b: аватар сразу на сервер — в топе сменится без ожидания синка
                pushProfilePatch({ avatar: a })
              }}
              aria-label="Выбрать аватар"
              aria-pressed={profile.avatar === a}
              className={`relative grid h-10 place-items-center overflow-hidden rounded-xl text-2xl transition ${
                profile.avatar === a ? 'bg-teal-100 ring-2 ring-teal-400' : 'hover:bg-orange-50'
              }`}
            >
              <AvatarView avatar={a} fill={isImageAvatar(a)} />
            </button>
          ))}
        </div>

        <div className="mx-auto mt-4 flex max-w-sm items-end gap-2">
          <div className="flex-1 space-y-1.5 text-left">
            <Label className="font-bold text-gray-700">Имя игрока</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} className="h-11 rounded-2xl" />
          </div>
          <Button
            onClick={() => void saveProfile()}
            disabled={savingName}
            className="h-11 rounded-2xl bg-teal-500 font-black hover:bg-teal-600 disabled:opacity-60"
          >
            {savingName ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Сохранить
          </Button>
        </div>
      </div>

      {/* God-режим: правка своих XP/бипок/стриков (только при включённом god-режиме) */}
      {godActive && (
        <div className="mb-3">
          <GodEditPanel
            playerId={profile.id}
            displayName={profile.name}
            initial={{
              xp: profile.xp,
              totalXp: profile.totalXp,
              bips: profile.bips,
              lastBips: profile.lastBips,
            }}
            onStatsApplied={(stats) => applyServerStats(stats)}
          />
        </div>
      )}
        </>
      )}

      {profileSection === 'progress' && (
        <>
      {/* Статистика: нули скрыты автоматически, состав граф правится карандашом */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-gray-500">Графы с нулями скрыты — включить их можно кнопкой «Изменить набор».</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setStatsEditing((v) => !v)}
          className="h-8 shrink-0 rounded-full px-3 text-xs font-black"
          aria-expanded={statsEditing}
        >
          Изменить набор
        </Button>
      </div>
      {statsEditing && (
        <div className="mt-2 rounded-2xl border border-dashed border-teal-300 bg-teal-50/40 p-3">
          <p className="mb-2 text-[11px] font-bold text-gray-500">Выберите, какие графы показывать (остальные будут скрыты):</p>
          <div className="flex flex-wrap gap-1.5">
            {STAT_ITEMS_BASE.map((s) => {
              const on = statsVisibleIds.includes(s.id)
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleStatItem(s.id)}
                  aria-pressed={on}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-black transition ${
                    on ? 'bg-teal-500 text-white shadow-sm' : 'bg-white text-gray-400 ring-1 ring-gray-200 hover:text-gray-600'
                  }`}
                >
                  {s.emoji} {s.label} {on ? '✓' : ''}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {visibleStatItems.length === 0 ? (
          <div className="col-span-2 rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-xs font-semibold text-gray-500 sm:col-span-4">
            Все графы скрыты — включите нужные кнопкой «Изменить набор».
          </div>
        ) : (
          visibleStatItems.map((s) => (
            <StatCard key={s.id} label={s.label} value={'display' in s && s.display ? s.display : s.value} emoji={s.emoji} />
          ))
        )}
      </div>

      {/* Индикатор «бипка за сегодня получена?» — рядом со сводкой, две ежедневные
          обязанности (бипка + рацион лягушки в «Побеге») видно одним взглядом */}
      <div className="mt-3 flex justify-center">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-black ${
            bipToday ? 'bg-amber-400/90 text-slate-900' : 'bg-gray-100 text-gray-400'
          }`}
          title={bipToday ? 'Бипка за сегодня получена (юнит пройден)' : 'Бипка за сегодня ещё не получена — пройдите юнит'}
        >
          ⚡ Бипка за сегодня: {bipToday ? 'получена' : 'ещё нет'}
        </span>
      </div>

      {/* Языковые уровни (сданные экзамены) + сводка слов по уровням мастерства:
          не просто «слов выучено», а «слов уровня 1 — 10, уровня 2 — 5 …» */}
      <section className="mt-5" aria-label="Языковые уровни и слова">
        <h2 className="mb-2 flex items-center gap-1.5 text-lg font-black text-gray-900">
          <GraduationCap className="h-5 w-5 text-teal-500" /> Языковые уровни
        </h2>
        {langStats === null ? (
          <div className="rounded-2xl border border-teal-100 bg-white p-4 text-center text-sm font-bold text-gray-400">Загрузка…</div>
        ) : (
          <div className="space-y-2">
            {langStats.levels.length === 0 && langStats.languages.every((l) => l.counts.total === 0) && (
              <div className="rounded-2xl border border-dashed border-teal-200 bg-teal-50/30 p-4 text-center text-sm text-gray-500">
                Уровней пока нет: сдайте первый экзамен во вкладке «Обучение → Экзамены».
              </div>
            )}
            {langStats.levels.map((l) => (
              <div key={l.language} className="flex items-center justify-between rounded-2xl bg-violet-50 px-4 py-3 text-sm font-black text-violet-800">
                <span className="flex items-center gap-1.5">
                  <Award className="h-4 w-4" aria-hidden /> {langLabel(l.language)}
                </span>
                <span className="rounded-full bg-violet-600 px-3 py-1 text-white">уровень: {l.label}</span>
              </div>
            ))}
            {langStats.languages
              .filter((l) => l.counts.total > 0)
              .map((l) => (
                <div key={l.language} className="rounded-2xl border border-orange-100 bg-white px-4 py-3">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-bold text-gray-800">🔤 {langLabel(l.language)} — слова по уровням</span>
                    <span className="shrink-0 font-black text-teal-600">{l.counts.total}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 text-sky-600">уровень 1 — {l.counts[1]}</span>
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-600">уровень 2 — {l.counts[2]}</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-600">уровень 3 — {l.counts[3]}</span>
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-600">уровень 4 — {l.counts[4]}</span>
                    <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-600">уровень 5 — {l.counts[5]}</span>
                    {l.counts.review > 0 && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-violet-600">повторение — {l.counts.review}</span>}
                  </div>
                </div>
              ))}
          </div>
        )}
      </section>

      {/* Прогресс по лягушкам («Побег от Оли»): у игрока НЕСКОЛЬКО лягушек —
          по одной на язык (эмодзи/цвет иконки + флаг языка) */}
      {profile.frogs && profile.frogs.length > 0 && <FrogProfileCards frogs={profile.frogs} />}

      {/* Юниты по курсам: всего изучено + разбивка по каждому курсу (новый курс появится сразу) */}
      <section className="mt-5" aria-label="Юниты по курсам">
        <h2 className="mb-2 flex items-center gap-1.5 text-lg font-black text-gray-900">
          <BookOpen className="h-5 w-5 text-teal-500" /> Юниты по курсам
        </h2>
        <p className="mb-2 text-xs font-semibold text-gray-500">
          Сколько юнитов пройдено в каждом курсе. Создадите новый курс — графа появится здесь же.
        </p>
        {unitsProgress === null ? (
          <div className="rounded-2xl border border-teal-100 bg-white p-4 text-center text-sm font-bold text-gray-400">
            Загрузка…
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-2xl bg-teal-50 px-4 py-3 text-sm font-black text-teal-800">
              <span>📗 Юнитов всего изучено</span>
              <span className="text-base">{unitsProgress.total}</span>
            </div>
            {/* Только НАЧАТЫЕ курсы: курсы с нулём пройденных юнитов не показываем
                (запрос: «видит, какие курсы он изучает, не добавляет туда курсы
                с нулём пройдённых юнитов») */}
            {unitsProgress.courses.filter((c) => c.done > 0).map((c) => (
              <div key={c.courseId} className="rounded-2xl border border-orange-100 bg-white px-4 py-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-bold text-gray-800">
                    <span aria-hidden>{c.emoji}</span> {c.name}
                  </span>
                  <span className="shrink-0 font-black text-teal-600">
                    {c.done} из {c.total} {pluralRu(c.total, ['юнита', 'юнитов', 'юнитов'])}
                  </span>
                </div>
                <Progress value={c.total > 0 ? (c.done / c.total) * 100 : 0} className="mt-2 h-2 bg-orange-100 [&>div]:bg-teal-500" aria-label={`Прогресс курса ${c.name}`} />
              </div>
            ))}
            {unitsProgress.courses.filter((c) => c.done > 0).length === 0 && (
              <div className="rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
                Пока нет начатых курсов: пройдите первый юнит — курс появится здесь.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Склад булочек Галлины: 4 именные булочки, заполняются цветом от стрика бипок */}
      <section className="mt-5" aria-label="Склад булочек Галлины">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-lg font-black text-gray-900">
            <span aria-hidden>🥐</span> Склад булочек Галлины{' '}
            <span className="text-sm font-bold text-gray-400">({buns?.filter((b) => b.unlocked).length ?? 0}/{BUN_SLOTS})</span>
          </h2>
          {profile.bips > 0 && (
            <span className="rounded-full bg-orange-100 px-3 py-1 text-sm font-black text-orange-600">
              ⚡ бипки: {profile.bips} · до булочки: {daysToNextBun(profile.studyStreak, profile.bunsEarned)}
            </span>
          )}
        </div>
        <p className="mb-2 text-xs font-semibold text-gray-500">
          Проходите юнит каждый день: за каждый день без пропусков — одна бипка ⚡ (пропустите день — бипки сбросятся).
          Каждые {BUN_STREAK_AT} бипок подряд на склад попадает новая булочка: Пышка-упружка, Сердечная, Подтянутая плюшка,
          Персик в глазури. Пока булочка серая — она ещё не открыта, а по мере серии картинка заполняется цветом. Награду
          (подарок) можно выбрать сразу для любой булочки — и менять выбор, когда захотите.
        </p>
        {buns === null ? (
          <div className="rounded-2xl border border-orange-100 bg-white p-4 text-center text-sm font-bold text-gray-400">Загрузка…</div>
        ) : (
          <BunsSection
            buns={buns}
            editable
            studyStreak={profile.studyStreak}
            onChanged={(bun) => setBuns((prev) => (prev ?? []).map((b) => (b.id === bun.id ? bun : b)))}
          />
        )}
      </section>
        </>
      )}

      {/* ═══ ИСТОРИЯ: какие юниты проходил, по дням (поиск по дню) ═══
          Приватность (запрос учителя): история видна только самому игроку —
          в чужих профилях этого раздела нет */}
      {profileSection === 'history' && (
        <div className="mt-1">
          <h2 className="mb-2.5 flex items-center gap-1.5 text-lg font-black text-gray-900">
            <span aria-hidden>📅</span> История занятий
          </h2>
          <StudyHistorySection playerId={profile.id} />
          <p className="mt-3 text-center text-[11px] font-semibold text-gray-400">
            История приватная: её видите только вы (и преподаватель в панели правки).
          </p>
        </div>
      )}

      {/* ═══ СТАТИСТИКА: время, уникальные юниты, повторы, ошибки, процент ═══ */}
      {profileSection === 'statistics' && (
        <div className="mt-1">
          <h2 className="mb-2.5 flex items-center gap-1.5 text-lg font-black text-gray-900">
            <span aria-hidden>📈</span> Статистика занятий
          </h2>
          <StudyStatsSection playerId={profile.id} />
          <p className="mt-3 text-center text-[11px] font-semibold text-gray-400">
            Время копится автоматически, пока вы занимаетесь (уроки, тренажёры, «Побег»). Статистика приватная.
          </p>
        </div>
      )}

      {profileSection === 'duels' && (
        <>
      {/* Соперничество в дуэлях: дневные победы, желанные бипки, булочка за 7-дневный цикл */}
      <section className="mt-5" aria-label="Соперничество в дуэлях">
        <h2 className="mb-2 flex items-center gap-1.5 text-lg font-black text-gray-900">
          <Swords className="h-5 w-5 text-purple-500" /> Соперничество в дуэлях
        </h2>
        <p className="mb-2 text-xs font-semibold text-gray-500">
          Кто за день одержит больше побед в дуэлях с конкретным соперником — получает желанную бипку ⚡. Через 7 дней
          с первой дуэли у кого больше желанных бипок — забирает булочку Галлины и загадывает желание. Нажмите на
          булочку, чтобы вписать желание.
        </p>
        {rivalry === null ? (
          <div className="rounded-2xl border border-purple-100 bg-white p-4 text-center text-sm font-bold text-gray-400">Загрузка…</div>
        ) : (
          <>
            {rivalry.rivals.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-purple-200 bg-purple-50/40 p-4 text-center text-xs font-semibold text-gray-500">
                Пока нет соперников. Проведите дуэль — и здесь появится дневной счёт побед и гонка за булочку Галлины.
              </div>
            ) : (
              <div className="space-y-2">
                {rivalry.rivals.map((r) => (
                  <RivalCard key={r.playerId} r={r} />
                ))}
              </div>
            )}

            {rivalry.rivalryBuns.length > 0 && (
              <div className="mt-3">
                <h3 className="mb-2 text-sm font-black text-gray-900">
                  🥐 Булочки за соперничество ({rivalry.rivalryBuns.length})
                </h3>
                <RivalryBunsSection
                  buns={rivalry.rivalryBuns}
                  editable
                  onChanged={(bun) =>
                    setRivalry((prev) =>
                      prev
                        ? {
                            ...prev,
                            rivalryBuns: prev.rivalryBuns.map((b) => (b.id === bun.id ? bun : b)),
                          }
                        : prev,
                    )
                  }
                />
              </div>
            )}
          </>
        )}
      </section>
        </>
      )}

      {profileSection === 'shop' && (
        <>
      {/* Магазин */}
      <section className="mt-5" aria-label="Магазин">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-lg font-black text-gray-900">
            <ShoppingBag className="h-5 w-5 text-orange-500" /> Магазин
          </h2>
          <span className="rounded-full bg-orange-100 px-3 py-1 text-sm font-black text-orange-600">
            💰 {profile.xp} XP
          </span>
        </div>
        <div className="mb-3 flex gap-1.5">
          {SHOP_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setShopTab(t.id)}
              className={`h-9 flex-1 rounded-xl text-xs font-black transition ${
                shopTab === t.id ? 'bg-orange-500 text-white' : 'bg-white text-gray-500 hover:bg-orange-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="mb-3 rounded-2xl bg-orange-50 px-3 py-2 text-[11px] font-semibold leading-snug text-gray-500" role="note">
          {SHOP_TAB_HINTS[shopTab]}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {shopItems.map((item) => {
            const owned = ownedSet.has(item.id)
            const equipped =
              (item.type === 'frame' && profile.frame === item.id) ||
              (item.type === 'fx' && profile.victoryFx === item.id) ||
              (item.type === 'avatar' && profile.avatar === item.data)
            const fxDef = item.type === 'fx' ? FX_STYLES[item.data] : null
            const showFxPreview = !!fxDef && fxPreview === item.id && fxDef.emojiRain.length > 0
            return (
              <div
                key={item.id}
                className={`relative flex items-center gap-3 overflow-hidden rounded-2xl border-2 p-3 ${
                  owned ? 'border-teal-200 bg-teal-50/50' : 'border-orange-100 bg-white'
                }`}
              >
                {/* Живое превью анимации: эмодзи падают прямо в карточке магазина */}
                {showFxPreview && fxDef && (
                  <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-2xl" aria-hidden>
                    {fxDef.emojiRain.concat(fxDef.emojiRain).map((e, i) => (
                      <span
                        key={i}
                        className="fx-piece absolute text-2xl"
                        style={{
                          left: `${(i * 37) % 96}%`,
                          animationDuration: `${1.6 + (i % 5) * 0.35}s`,
                          animationDelay: `${(i % 7) * 0.18}s`,
                        }}
                      >
                        {e}
                      </span>
                    ))}
                  </div>
                )}
                <span
                  className={`relative grid h-12 w-12 shrink-0 place-items-center rounded-xl text-3xl ${
                    item.type === 'frame' && item.data === 'frame-cats'
                      ? 'overflow-visible bg-orange-50'
                      : `overflow-hidden ${item.type === 'frame' && owned ? FRAME_STYLES[item.data]?.className ?? '' : 'bg-orange-50'}`
                  }`}
                  aria-hidden
                >
                  {item.type === 'frame' && item.data === 'frame-cats' ? (
                    // Живая мини-превьюшка: котики уже бегают по кругу прямо в карточке магазина
                    <>
                      <span className="absolute inset-1 rounded-full bg-white ring-2 ring-orange-200" />
                      <span className="absolute -inset-[6%] z-10">
                        <CatRing />
                      </span>
                    </>
                  ) : (
                    <AvatarView avatar={item.preview} fill={isImageAvatar(item.preview)} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-black text-gray-900">{item.name}</div>
                  <div className="text-[11px] leading-snug text-gray-500">{item.desc}</div>
                  {item.type === 'fx' && (
                    <button
                      type="button"
                      onClick={() => previewFx(item.id)}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-black text-teal-600 hover:underline"
                    >
                      👁 {showFxPreview ? 'играет…' : 'показать превью'}
                    </button>
                  )}
                </div>
                {owned ? (
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {item.type === 'frame' || item.type === 'fx' ? (
                      <Button
                        size="sm"
                        variant={equipped ? 'secondary' : 'outline'}
                        onClick={() =>
                          item.type === 'frame'
                            ? updateProfile({ frame: equipped ? '' : item.id })
                            : updateProfile({ victoryFx: equipped ? '' : item.id })
                        }
                        className="w-full rounded-full font-black"
                      >
                        {equipped ? 'Снять' : 'Надеть'}
                      </Button>
                    ) : item.type === 'avatar' ? (
                      <Button
                        size="sm"
                        variant={equipped ? 'secondary' : 'outline'}
                        onClick={() => {
                          updateProfile({ avatar: item.data })
                          // Task 2-b: аватар сразу на сервер — топ увидит без ожидания синка
                          pushProfilePatch({ avatar: item.data })
                        }}
                        className="w-full rounded-full font-black"
                      >
                        {equipped ? '✓ надет' : 'Надеть'}
                      </Button>
                    ) : (
                      <span className="text-xs font-black text-teal-500">✓ есть</span>
                    )}
                    {godActive && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={returning === item.id}
                        onClick={() => void returnItem(item.id, item.name)}
                        aria-label={`Вернуть «${item.name}» в магазин`}
                        title="God-режим: убрать из инвентаря (без возврата XP), чтобы купить честно"
                        className="w-full rounded-full border-red-200 px-2 font-black text-red-500 hover:bg-red-50"
                      >
                        {returning === item.id ? (
                          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Undo2 className="mr-1 h-3.5 w-3.5" />
                        )}
                        Вернуть
                      </Button>
                    )}
                  </div>
                ) : (
                  <Button
                    size="sm"
                    disabled={buying === item.id || profile.xp < item.price}
                    onClick={() => void buy(item.id, item.price)}
                    className="shrink-0 rounded-full bg-orange-500 font-black hover:bg-orange-600 disabled:opacity-40"
                  >
                    {item.price} XP
                  </Button>
                )}
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] font-semibold leading-snug text-gray-400">
          XP копится за верные ответы (+10 соло, +5 спринт) и дуэли (+100 за победу). Рамку видно сопернику в дуэли,
          победная анимация играет на экране итогов только при победе, эмодзи-набор добавляет реакции в матче. Купленное
          можно снять и надеть обратно в любой момент. В god-режиме у купленного появляется кнопка «Вернуть»: предмет
          уходит из инвентаря без возврата XP, и его можно купить снова.
        </p>
      </section>
        </>
      )}

      {profileSection === 'duels' && (
        <>
      {/* Соперники: личные победы/поражения с каждым */}
      {rivals.length > 0 && (
        <section className="mt-6" aria-label="Соперники">
          <h2 className="mb-2 flex items-center gap-1.5 text-lg font-black text-gray-900">
            <Swords className="h-5 w-5 text-orange-500" /> Соперники
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {rivals.slice(0, 12).map((r) => (
              <div key={r.key} className="flex items-center gap-3 rounded-2xl border border-orange-100 bg-white p-3">
                <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-orange-50 text-2xl" aria-hidden>
                  <AvatarView avatar={r.opponentAvatar} fill={isImageAvatar(r.opponentAvatar)} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-black text-gray-900">{r.opponentName}</div>
                  <div className="text-[11px] font-bold text-gray-400">
                    {r.wins + r.losses + r.ties}{' '}
                    {pluralRu(r.wins + r.losses + r.ties, ['дуэль', 'дуэли', 'дуэлей'])}
                  </div>
                </div>
                <div className="shrink-0 text-right text-sm font-black">
                  <span className="text-teal-500">{r.wins}</span>
                  <span className="mx-0.5 text-gray-300">:</span>
                  <span className="text-orange-500">{r.losses}</span>
                  {r.ties > 0 && <span className="ml-1 text-[11px] font-bold text-gray-400">= {r.ties}</span>}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] font-semibold text-gray-400">
            Победы : поражения с каждым игроком (= ничьи). Счёт виден и сразу после дуэли в экране итогов.
          </p>
        </section>
      )}

      {/* История матчей */}
      <section className="mt-6" aria-label="История матчей">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-lg font-black text-gray-900">
            <History className="h-5 w-5 text-teal-500" /> История дуэлей
          </h2>
          {history.length > 0 && (
            <Button variant="ghost" size="sm" onClick={clearHistory} className="rounded-full text-xs font-bold text-gray-400">
              Очистить
            </Button>
          )}
        </div>
        {history.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-orange-200 bg-white/60 p-6 text-center text-sm font-semibold text-gray-400">
            Пока нет сыгранных дуэлей. Создайте вызов во вкладке «Дуэли»!
          </div>
        ) : (
          <div className="space-y-2">
            {history.map((h) => {
              const isOpen = expanded === h.id
              return (
                <div key={h.id} className="overflow-hidden rounded-2xl border border-orange-100 bg-white">
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : h.id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-orange-50/50"
                  >
                    <span className="text-2xl" aria-hidden>
                      {h.tie ? '🤝' : h.won ? '🏆' : '😓'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-black text-gray-900">
                        {h.won ? 'Победа' : h.tie ? 'Ничья' : 'Поражение'} против{' '}
                        <AvatarView
                          avatar={h.opponentAvatar}
                          className={
                            isImageAvatar(h.opponentAvatar)
                              ? 'inline-block h-6 w-6 shrink-0 rounded-full align-middle'
                              : undefined
                          }
                        />{' '}
                        {h.opponentName}
                        {h.forfeit && <span className="ml-1 text-[11px] font-bold text-gray-400">(соперник вышел)</span>}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] font-bold text-gray-400">
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="h-3 w-3" /> {Math.floor(h.durationSec / 60)}:{String(h.durationSec % 60).padStart(2, '0')}
                        </span>
                        <span>{h.totalQuestions} вопр.</span>
                        {h.wager > 0 && <span className="text-orange-500">ставка {h.wager} XP</span>}
                        <span>{new Date(h.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-lg font-black">
                        <span className={h.won ? 'text-teal-500' : 'text-orange-500'}>{h.myScore}</span>
                        <span className="mx-1 text-xs text-gray-300">:</span>
                        <span className="text-teal-500">{h.oppScore}</span>
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-gray-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="border-t border-orange-50 bg-gray-50/60 px-4 py-3">
                      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {h.summary.map((row) => (
                          <div key={row.index} className="rounded-xl bg-white px-3 py-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span aria-hidden>{TOPIC_ICONS[row.topic as QuestionTopic] ?? '❓'}</span>
                              <span className="min-w-0 flex-1 truncate font-semibold text-gray-700">{row.prompt}</span>
                              <span className="shrink-0 text-[10px] font-bold text-gray-400">
                                {TOPIC_LABELS[row.topic as QuestionTopic] ?? row.topic}
                              </span>
                            </div>
                            <div className="mt-1 grid grid-cols-2 gap-1.5">
                              <div
                                className={`truncate rounded-lg px-2 py-1 font-bold ${row.my.correct ? 'bg-teal-50 text-teal-700' : 'bg-red-50 text-red-500'}`}
                                title={row.my.answer || 'нет ответа'}
                              >
                                {row.my.correct ? '✓' : '✗'} {row.my.answer || '—'}
                              </div>
                              <div
                                className={`truncate rounded-lg px-2 py-1 text-right font-bold ${row.opp.correct ? 'bg-teal-50 text-teal-700' : 'bg-red-50 text-red-500'}`}
                                title={row.opp.answer || 'нет ответа'}
                              >
                                {row.opp.correct ? '✓' : '✗'} {row.opp.answer || '—'}
                              </div>
                            </div>
                            {!row.my.correct && (
                              <div className="mt-1 text-[11px] text-gray-500">
                                правильный ответ: <b className="text-teal-600">{row.correctAnswer}</b>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="mt-5 rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
        XP-кошелёк и рейтинг хранятся на сервере — ставьте XP на дуэли и покупайте предметы. История дуэлей и список
        ошибок хранятся локально в этом браузере.
      </div>

      <div className="mt-4 text-center">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" className="rounded-full text-xs font-bold text-gray-300 hover:text-red-500">
              Сбросить статистику
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Сбросить прогресс?</AlertDialogTitle>
              <AlertDialogDescription>
                Локальная статистика, история дуэлей и список ошибок обнулятся. Имя, аватар и покупки останутся.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction onClick={resetProgress} className="bg-red-500 hover:bg-red-600">
                Сбросить
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
        </>
      )}
    </div>
  )
}

function StatCard({ label, value, emoji }: { label: string; value: number | string; emoji: string }) {
  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 text-center shadow-sm">
      <div className="text-2xl" aria-hidden>
        {emoji}
      </div>
      <div className="mt-1 text-2xl font-black text-gray-900">{value}</div>
      <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{label}</div>
    </div>
  )
}

// Карточки прогресса лягушек («Побег от Оли»): у игрока несколько лягушек —
// по одной на язык: как зовут, сколько слов скормлено, стадия эволюции и статус.
// Иконка лягушки — её эмодзи на выбранном цвете + флаг языка (кастомизация из игры).
function FrogProfileCards({ frogs }: { frogs: FrogSummary[] }) {
  return (
    <>
      {frogs.map((frog) => {
        const { stage } = frogStageOf(frog.totalWords)
        return (
          <section
            key={frog.frogId}
            className="mt-5 rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50/80 to-white p-4 shadow-sm"
            aria-label={`Прогресс лягушки ${frog.frogName}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 text-lg font-black text-gray-900">
                {/* Иконка лягушки: цветной кружок + эмодзи + флаг языка */}
                <span
                  className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full border border-emerald-200 text-lg"
                  style={{ backgroundColor: frogIconColor(frog.color) }}
                  aria-hidden
                >
                  {frog.emoji}
                  <span className="absolute -bottom-1 -right-1 grid h-4.5 w-4.5 place-items-center rounded-full border border-white bg-white text-[9px] shadow-sm">
                    {frogLangByCode(frog.lang).flag}
                  </span>
                </span>
                <span className="min-w-0 truncate">{frog.frogName}</span>
                <span className="shrink-0 text-xs font-bold text-gray-400">{frogLangByCode(frog.lang).name}</span>
              </h3>
              <span
                className={
                  frog.alive
                    ? 'rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-700'
                    : 'rounded-full bg-gray-200 px-3 py-1 text-xs font-black text-gray-500'
                }
              >
                {frog.alive ? 'в пути' : 'забег завершён'}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-2xl bg-white px-3 py-2 text-center shadow-sm">
                <div className="text-lg font-black text-emerald-700">{frog.totalWords}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">скормлено слов</div>
              </div>
              <div className="rounded-2xl bg-white px-3 py-2 text-center shadow-sm">
                <div className="text-lg font-black text-emerald-700">{frog.bestTotalWords}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">рекорд забега</div>
              </div>
              <div className="rounded-2xl bg-white px-3 py-2 text-center shadow-sm">
                <div className="text-lg font-black text-emerald-700">{frog.escapes}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">побегов</div>
              </div>
              <div className="rounded-2xl bg-white px-3 py-2 text-center shadow-sm">
                <div className="text-lg font-black text-emerald-700">день {frog.dayNumber}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{stage.title}</div>
              </div>
            </div>
          </section>
        )
      })}
      <p className="mt-2 text-[11px] font-semibold text-gray-400">
        Слова скармливаются во вкладке «Побег от Оли»: каждое слово — +2 XP и шаг к побегу. У каждой лягушки свой язык.
      </p>
    </>
  )
}

// Карточка соперника: дневной счёт, гонка желанных бипок за 7-дневный цикл, булочки
function RivalCard({ r }: { r: RivalryRivalDto }) {
  const iLead = r.myCycleBeeps > r.rivalCycleBeeps
  const rivalLeads = r.rivalCycleBeeps > r.myCycleBeeps
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-purple-100 bg-white p-3">
      <span
        className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-orange-100 text-2xl ring-2 ring-orange-200"
        aria-hidden
      >
        <AvatarView avatar={r.avatar} fill={isImageAvatar(r.avatar)} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-black text-gray-900">{r.name}</div>
        <div className="text-[11px] font-bold text-gray-500">
          Сегодня:{' '}
          <span className="text-teal-600">{r.todayWins} поб.</span>
          {' · '}
          <span className="text-rose-500">{r.todayLosses} пор.</span>
        </div>
        <div className="text-[11px] font-bold text-gray-500">
          ⚡ за цикл: {r.myCycleBeeps}–{r.rivalCycleBeeps} · до булочки {r.cycleDaysLeft} дн. · 🥐 {r.myBuns}–{r.rivalBuns}
        </div>
      </div>
      {iLead && (
        <span className="shrink-0 rounded-full bg-teal-100 px-2.5 py-1 text-[10px] font-black text-teal-700">
          вы впереди
        </span>
      )}
      {rivalLeads && (
        <span className="shrink-0 rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-black text-rose-600">
          соперник впереди
        </span>
      )}
    </div>
  )
}
