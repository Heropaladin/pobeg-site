'use client'

import { useRef, useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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
import { api, type StorageInfo } from '@/lib/api'
import { speak } from '@/lib/speech'
import { DEFAULT_NAV_BUTTONS, usePlayer, type NavButtonId, type NavButtonSetting } from '@/lib/player'
import { isGodAccount } from '@/lib/god-mode'
import { effectiveThemeOf, nightHoursLabel, type ThemeMode } from '@/lib/theme'
import { saveThemePrefs, uploadThemeImage, useThemePrefs, type ThemePrefs } from '@/lib/theme-prefs'
import { applyServerStats } from '@/lib/player'
import { BookOpen, ImagePlus, Moon, Palette, Sun } from 'lucide-react'
import { authenticate, logoutAccount, saveAuth, startFreshProfile, useAuthState } from '@/lib/account'
import { useToast } from '@/hooks/use-toast'
import type { Tab } from './bottom-nav'
import { BadgeCheck, CloudCog, Download, FlaskConical, HardDrive, KeyRound, Loader2, LogOut, LogIn, Pencil, RotateCcw, ShieldCheck, SlidersHorizontal, Trash2, Upload, UserPlus, Volume2 } from 'lucide-react'

// Тестовый профиль из GET /api/player/god
interface TestPlayerInfo {
  id: string
  name: string
  username: string | null
  avatar: string
  xp: number
  bips: number
  studyStreak: number
  lastSeen: string
}

export interface SettingsViewProps {
  // Клик по строке «Панели задач» сразу открывает раздел (кроме «знакомы?» — она открывает панель)
  onNavigate?: (tab: Tab) => void
  onOpenFriends?: () => void
}

// Порядок строк в карточке «Панель задач» (как на самой панели)
const NAV_ROW_ORDER: NavButtonId[] = ['duels', 'broccoli', 'frog', 'solo', 'study', 'galinki', 'homework', 'top', 'profile', 'friends']

// Быстрые значки для кнопок панели (можно вписать и любой свой эмодзи)
const NAV_EMOJI_CHOICES = ['⚔️', '🥕', '🐇', '⚡', '🎓', '🏆', '👤', '🐸', '🥦', '🎮', '📖', '✨', '🔥', '🧠', '🌍', '⚙️']

export function SettingsView({ onNavigate, onOpenFriends }: SettingsViewProps) {
  const profile = usePlayer((s) => s.profile)
  const settings = usePlayer((s) => s.settings)
  const updateSettings = usePlayer((s) => s.updateSettings)
  // ── Тема: режим из настроек + фактическая тема сейчас (для подписи в карточке) ──
  const themeMode = settings.themeMode
  const setThemeMode = (m: ThemeMode) => updateSettings({ themeMode: m })
  const effectiveNow = effectiveThemeOf(themeMode)
  // ── Панель задач: какие кнопки показывать, их имена и значки ──
  const navButtons = settings.navButtons
  const [editingNav, setEditingNav] = useState(false)
  const setNavButton = (id: NavButtonId, patch: Partial<NavButtonSetting>) => {
    const cur = navButtons[id] ?? DEFAULT_NAV_BUTTONS[id]
    updateSettings({ navButtons: { ...navButtons, [id]: { ...cur, ...patch } } })
  }
  // Какую кнопку редактировали последней — туда подставляет значок палитра эмодзи
  const [lastNavId, setLastNavId] = useState<NavButtonId>('friends')
  // ── Диагностика хранилища: куда сервер пишет данные прямо сейчас ──
  const [storage, setStorage] = useState<StorageInfo | null>(null)
  useEffect(() => {
    api
      .storageInfo()
      .then(setStorage)
      .catch(() => setStorage(null))
  }, [])
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  // ── Аккаунт: реактивное состояние на всю карту ──
  const auth = useAuthState((s) => s.auth)
  const [accountMode, setAccountMode] = useState<'create' | 'login'>('create')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const [accountError, setAccountError] = useState('')
  // ── Смена пароля: нужно подтвердить старый ──
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changeBusy, setChangeBusy] = useState(false)
  const [changeError, setChangeError] = useState('')
  // «Начать с чистого профиля»: устройство отвязывается от серверной строки
  // (профиль остаётся на сервере, вход по имени и паролю) и получает новый
  // пустой профиль — иначе сервер не даёт создать новый аккаунт на профиле,
  // уже привязанном к другому логину.
  const [freshBusy, setFreshBusy] = useState(false)

  const runFreshProfile = () => {
    setFreshBusy(true)
    try {
      startFreshProfile()
    } catch {
      // localStorage недоступен — всё равно перезагрузимся
    }
    window.setTimeout(() => window.location.reload(), 400)
  }
  // ── Уборка тестовых профилей (god-аккаунт Li) ──
  // Сам переключатель god-режима переехал из «Настроек» в меню кнопки баг-репорта
  // (кнопка «🐞» → «GOD MODE»). Здесь осталась только уборка тестовых профилей.
  const isGodOwner = isGodAccount(auth?.username)
  const [testInfo, setTestInfo] = useState<{ testCount: number; testPlayers: TestPlayerInfo[] } | null>(null)
  const [godAuthStale, setGodAuthStale] = useState(false) // сохранённый пароль Li сервер отклонил (403)
  const [deletingTests, setDeletingTests] = useState(false)

  const loadTestInfo = () => {
    api
      .getGodInfo()
      .then((info) => {
        setTestInfo(info)
        setGodAuthStale(false) // вход подходит — god-запросы пройдут
      })
      .catch((e: unknown) => {
        setTestInfo(null)
        // 403 «God-режим доступен только аккаунту Li» = сохранённый пароль не подошёл:
        // предупреждаем, что перед god-правками нужно перезайти в аккаунт
        setGodAuthStale(e instanceof Error && e.message.includes('доступен только аккаунту'))
      })
  }

  useEffect(() => {
    loadTestInfo()
  }, [])

  const deleteTestProfiles = async () => {
    setDeletingTests(true)
    try {
      const res = await api.godDeleteTestProfiles()
      toast({ title: 'Тестовые профили удалены', description: `Удалено записей: ${res.deleted}.` })
      loadTestInfo()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить тестовые профили', variant: 'destructive' })
    } finally {
      setDeletingTests(false)
    }
  }

  const exportData = async () => {
    try {
      const data = await api.exportData()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `idioma-duels-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast({ title: 'Файл выгружен' })
    } catch {
      toast({ title: 'Не удалось выгрузить данные', variant: 'destructive' })
    }
  }

  const importData = async (file: File) => {
    setImporting(true)
    try {
      const text = await file.text()
      const payload = JSON.parse(text)
      const res = await api.importData(payload)
      toast({
        title: 'Импорт завершён',
        description: `Курсов: +${res.stats.courses}, юнитов: +${res.stats.units}${res.stats.steps ? `, шагов: ${res.stats.steps}` : ''}, слов: +${res.stats.words}, вопросов: +${res.stats.questions}`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось импортировать файл',
        variant: 'destructive',
      })
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  // Создать аккаунт для текущего профиля устройства / войти в существующий.
  // Общая логика (сохранение пары в localStorage, переключение на серверный
  // профиль и подтягивание прогресса) — в authenticate() из lib/account.ts.
  const submitAccount = async (mode: 'login' | 'link') => {
    setAccountBusy(true)
    setAccountError('')
    try {
      const res = await authenticate({ username, password, mode })
      setUsername('')
      setPassword('')
      if (res.playerId !== profile.id) {
        // вошли в аккаунт, живущий под другим playerId — переключаемся на него
        toast({
          title: mode === 'login' ? 'Вы вошли в аккаунт' : 'Аккаунт привязан',
          description: `Загружен прогресс профиля «${res.username}»: XP, бипки, булочки, юниты и ранг.`,
        })
      } else {
        toast({
          title: res.created ? 'Аккаунт создан' : 'Вы вошли в аккаунт',
          description: res.created
            ? `Профиль «${res.username}» теперь доступен с любого устройства: входи по имени и паролю.`
            : `Профиль «${res.username}» — прогресс, бипки, булочки и юниты снова с вами.`,
        })
      }
    } catch (e) {
      setAccountError(e instanceof Error ? e.message : 'Не удалось выполнить вход')
    } finally {
      setAccountBusy(false)
    }
  }

  const handleLogout = () => {
    logoutAccount()
    setAccountMode('create')
    toast({
      title: 'Вышли из аккаунта на этом устройстве',
      description: 'Профиль и весь прогресс остались на сервере — войдите снова по имени и паролю.',
    })
  }

  // Смена пароля аккаунта: подтверждаем старый, ставим новый. После успеха
  // обновляем сохранённую пару логин+пароль — иначе тихий автологин сломается.
  const submitPasswordChange = async () => {
    if (!auth) return
    if (newPassword !== confirmPassword) {
      setChangeError('Новые пароли не совпадают')
      return
    }
    setChangeBusy(true)
    setChangeError('')
    try {
      await api.changePassword({ username: auth.username, oldPassword, newPassword })
      saveAuth({ username: auth.username, password: newPassword })
      useAuthState.getState().setAuth({ username: auth.username, password: newPassword })
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast({
        title: 'Пароль изменён',
        description: `Теперь в аккаунт «${auth.username}» входят по новому паролю — на всех устройствах.`,
      })
    } catch (e) {
      setChangeError(e instanceof Error ? e.message : 'Не удалось сменить пароль')
    } finally {
      setChangeBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">⚙️ Настройки</h1>
      </div>

      <div className="space-y-4">
        {/* ── Панель задач: галочки + клик-переход + редактирование имён и значков ── */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-teal-600" aria-hidden />
              <div>
                <div className="font-black text-gray-900">Панель задач внизу</div>
                <div className="text-xs text-gray-400">Галочка — кнопка на панели; нажми на строку — раздел сразу откроется</div>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditingNav((v) => !v)}
              aria-pressed={editingNav}
              className="shrink-0 rounded-full font-bold"
            >
              {editingNav ? <Pencil className="mr-1 h-3.5 w-3.5 text-teal-600" /> : <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden />}
              {editingNav ? 'Готово' : 'Редактировать'}
            </Button>
          </div>

          <ul className="mt-3 space-y-1">
            {NAV_ROW_ORDER.map((id) => {
              const btn = navButtons[id] ?? DEFAULT_NAV_BUTTONS[id]
              const openRow = () => {
                if (editingNav) return
                if (id === 'friends') onOpenFriends?.()
                else onNavigate?.(id)
              }
              return (
                <li key={id} className="flex items-center gap-2 rounded-2xl px-2 py-1.5 transition hover:bg-orange-50/60">
                  {editingNav ? (
                    <>
                      <Input
                        value={btn.icon}
                        onChange={(e) => setNavButton(id, { icon: e.target.value })}
                        onFocus={() => setLastNavId(id)}
                        maxLength={4}
                        aria-label={`Значок кнопки ${btn.label}`}
                        className="h-9 w-14 shrink-0 rounded-xl text-center text-lg"
                      />
                      <Input
                        value={btn.label}
                        onChange={(e) => setNavButton(id, { label: e.target.value })}
                        maxLength={16}
                        aria-label={`Название кнопки ${DEFAULT_NAV_BUTTONS[id].label}`}
                        className="h-9 min-w-0 flex-1 rounded-xl"
                      />
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={openRow}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      aria-label={`Открыть ${btn.label}`}
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-orange-50 text-lg" aria-hidden>
                        {btn.icon}
                      </span>
                      <span className="min-w-0 truncate text-sm font-bold text-gray-800">{btn.label}</span>
                    </button>
                  )}
                  <Checkbox
                    checked={btn.visible}
                    onCheckedChange={(v) => setNavButton(id, { visible: v === true })}
                    aria-label={`Показывать «${btn.label}» на панели задач`}
                    className="shrink-0"
                  />
                </li>
              )
            })}
          </ul>

          {editingNav && (
            <div className="mt-3 rounded-2xl bg-orange-50/70 p-3">
              <div className="text-xs font-bold text-gray-600">
                Быстрые значки для «{(navButtons[lastNavId] ?? DEFAULT_NAV_BUTTONS[lastNavId]).label}»:
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {NAV_EMOJI_CHOICES.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setNavButton(lastNavId, { icon: e })}
                    className="grid h-9 w-9 place-items-center rounded-xl bg-white text-lg shadow-sm transition hover:scale-110"
                    title={`Поставить ${e} кнопке «${(navButtons[lastNavId] ?? DEFAULT_NAV_BUTTONS[lastNavId]).label}»`}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] font-semibold text-gray-400">
                Нажми на поле значка любой кнопки выше, затем выбери эмодзи здесь — или впиши любой свой. Изменения
                сохраняются сами и сразу видны на панели внизу.
              </p>
            </div>
          )}
        </div>

        {/* ── Словарь курса (god): глобальные слова + MP3 в одном месте ── */}
        {isGodAccount(auth?.username) && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('galina:open-dictionary'))}
            className="flex w-full items-center gap-3 rounded-3xl border border-teal-100 bg-white p-4 text-left shadow-sm transition hover:border-teal-300 hover:shadow"
            aria-label="Открыть словарь курса"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-teal-50">
              <BookOpen className="h-5 w-5 text-teal-600" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-black text-gray-900">Словарь курса</span>
              <span className="block text-xs text-gray-400">
                Все слова в одном месте: MP3 загружается один раз и переиспользуется в любом уроке
              </span>
            </span>
            <span className="shrink-0 text-teal-500" aria-hidden>
              →
            </span>
          </button>
        )}

        {/* Аккаунт: один профиль на всех устройствах */}
        <div className="rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <CloudCog className="h-5 w-5 text-teal-600" />
            <div className="font-black text-gray-900">Аккаунт игрока</div>
          </div>
          {auth ? (
            <div className="mt-3">
              <div className="flex items-center gap-2 rounded-2xl bg-teal-50 px-3 py-2.5">
                <BadgeCheck className="h-5 w-5 shrink-0 text-teal-600" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-black text-teal-800">{auth.username}</div>
                  <div className="text-xs font-semibold text-teal-700/80">
                    Прогресс, бипки и булочки хранятся на сервере и доступны с любого устройства —
                    войдите по имени и паролю.
                  </div>
                </div>
              </div>
              <Button
                onClick={handleLogout}
                variant="outline"
                className="mt-3 h-11 w-full rounded-2xl font-bold text-gray-500"
              >
                <LogOut className="mr-1 h-4 w-4" /> Выйти на этом устройстве
              </Button>

              {/* Смена пароля: подтверждаем старый пароль */}
              <div className="mt-3 rounded-2xl border border-orange-100 bg-orange-50/50 p-3">
                <div className="flex items-center gap-1.5 text-sm font-black text-gray-900">
                  <KeyRound className="h-4 w-4 text-orange-500" /> Сменить пароль
                </div>
                <div className="mt-2.5 space-y-2.5">
                  <Input
                    type="password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder="Старый пароль"
                    maxLength={64}
                    autoComplete="current-password"
                    className="h-11 rounded-2xl bg-white"
                  />
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Новый пароль (минимум 4 символа)"
                    maxLength={64}
                    autoComplete="new-password"
                    className="h-11 rounded-2xl bg-white"
                  />
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Повторите новый пароль"
                    maxLength={64}
                    autoComplete="new-password"
                    className="h-11 rounded-2xl bg-white"
                  />
                  {changeError && <div className="text-xs font-bold text-red-500">{changeError}</div>}
                  <Button
                    onClick={() => void submitPasswordChange()}
                    disabled={changeBusy || oldPassword.length < 4 || newPassword.length < 4}
                    className="h-11 w-full rounded-2xl bg-orange-500 font-black text-white hover:bg-orange-600"
                  >
                    {changeBusy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <KeyRound className="mr-1 h-4 w-4" />}
                    Сменить пароль
                  </Button>
                  <div className="flex items-start gap-1.5 text-xs font-semibold text-gray-400">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Без старого пароля сменить нельзя. После смены войдите с новым паролем и на других устройствах.
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-3">
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-orange-50 p-1">
                <button
                  type="button"
                  onClick={() => setAccountMode('create')}
                  className={`h-9 rounded-xl text-sm font-black transition ${
                    accountMode === 'create' ? 'bg-white text-teal-700 shadow' : 'text-gray-500'
                  }`}
                >
                  Создать аккаунт
                </button>
                <button
                  type="button"
                  onClick={() => setAccountMode('login')}
                  className={`h-9 rounded-xl text-sm font-black transition ${
                    accountMode === 'login' ? 'bg-white text-teal-700 shadow' : 'text-gray-500'
                  }`}
                >
                  Войти с устройства
                </button>
              </div>
              <div className="mt-3 space-y-2.5">
                <div className="space-y-1">
                  <Label className="text-xs font-bold text-gray-500">Имя игрока (логин)</Label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="например, Пекарь Вася"
                    maxLength={20}
                    autoComplete="username"
                    className="h-11 rounded-2xl"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold text-gray-500">Пароль</Label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="минимум 4 символа"
                    maxLength={64}
                    autoComplete="current-password"
                    className="h-11 rounded-2xl"
                  />
                </div>
                {accountError && <div className="text-xs font-bold text-red-500">{accountError}</div>}
                <Button
                  onClick={() => void submitAccount(accountMode === 'create' ? 'link' : 'login')}
                  disabled={accountBusy || username.trim().length < 2 || password.length < 4}
                  className="h-11 w-full rounded-2xl bg-teal-600 font-black text-white hover:bg-teal-700"
                >
                  {accountBusy ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  ) : accountMode === 'create' ? (
                    <UserPlus className="mr-1 h-4 w-4" />
                  ) : (
                    <LogIn className="mr-1 h-4 w-4" />
                  )}
                  {accountMode === 'create' ? 'Создать аккаунт' : 'Войти в аккаунт'}
                </Button>
                <div className="flex items-start gap-1.5 text-xs font-semibold text-gray-400">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {accountMode === 'create'
                    ? 'Аккаунт закрепляется за текущим профилем этого устройства: весь заработанный прогресс сохраняется. Запишите имя и пароль — они понадобятся на другом телефоне или компьютере.'
                    : 'Прогресс этого устройства заменится на сохранённый прогресс аккаунта (XP, бипки, булочки, ранг). История дуэлей остаётся на устройстве.'}
                </div>
                {accountMode === 'create' && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        disabled={freshBusy}
                        className="h-9 w-full rounded-2xl text-xs font-bold text-gray-400 hover:bg-orange-50 hover:text-orange-600"
                      >
                        {freshBusy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1 h-3.5 w-3.5" />}
                        Профиль привязан к другому аккаунту? Начать с чистого
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="max-w-md rounded-3xl">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Начать с чистого профиля?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Устройство отвяжется от серверного профиля и получит новый пустой: XP, бипки, булочки и пройденные
                          юниты на этом устройстве обнулятся. Старый профиль и его аккаунт останутся на сервере — войти в них
                          можно по имени и паролю. После перезагрузки сможете создать новый аккаунт с любым именем.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="rounded-2xl font-bold">Отмена</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={runFreshProfile}
                          className="rounded-2xl bg-orange-500 font-black text-white hover:bg-orange-600"
                        >
                          Начать заново
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── Тема оформления: авто «ночь-день» по часам игрока или выбор вручную ── */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-black text-gray-900">
                <Moon className="h-4 w-4 text-indigo-400" aria-hidden /> Тема оформления
              </div>
              <div className="mt-0.5 text-xs text-gray-400">
                {themeMode === 'auto'
                  ? `Меняется сама: днём светлая, ночью тёмная (${nightHoursLabel()} по вашим часам)`
                  : 'Включите авто — и приложение само переключится на ночную тему вечером, а утром вернёт дневную'}
              </div>
            </div>
            <Switch
              checked={themeMode === 'auto'}
              onCheckedChange={(v) => setThemeMode(v === true ? 'auto' : effectiveThemeOf(themeMode))}
              aria-label="Автоматическое переключение ночной и дневной темы"
            />
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs font-bold text-gray-500">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${effectiveNow === 'dark' ? 'bg-indigo-400' : 'bg-amber-400'}`}
              aria-hidden
            />
            Сейчас действует: {effectiveNow === 'dark' ? 'ночная' : 'дневная'} тема
            {themeMode === 'auto' ? ' (авто)' : ''}
          </div>
          <div className={`mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-orange-50 p-1 ${themeMode === 'auto' ? 'opacity-50' : ''}`}>
            <button
              type="button"
              disabled={themeMode === 'auto'}
              onClick={() => setThemeMode('light')}
              aria-pressed={themeMode === 'light'}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-black transition ${
                themeMode === 'light' ? 'bg-white text-teal-700 shadow' : 'text-gray-500'
              }`}
            >
              <Sun className="h-4 w-4" aria-hidden /> Светлая
            </button>
            <button
              type="button"
              disabled={themeMode === 'auto'}
              onClick={() => setThemeMode('dark')}
              aria-pressed={themeMode === 'dark'}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-black transition ${
                themeMode === 'dark' ? 'bg-white text-teal-700 shadow' : 'text-gray-500'
              }`}
            >
              <Moon className="h-4 w-4" aria-hidden /> Тёмная
            </button>
          </div>
        </div>

        {/* ── Кастомизация оформления: свои картинки кнопок и «Побега» ──
            Запрос учителя: «сделай меню кастомизации тем для кнопки гад мода,
            побега — можно менять ольгу, лягушку, фон; показываешь требования
            по размеру и формату картинки, и он сам добавляет; но гад мод
            очевидно будет только у меня» */}
        <ThemeCustomizationCard isGod={isGodOwner || isGodAccount(auth?.username)} />

        {/* ── Имя игрока (перенесено из профиля): один раз ввёл и играешь ── */}
        <PlayerNameCard />

        {/* Звук */}
        <div className="flex items-center justify-between rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div>
            <div className="font-black text-gray-900">Звуковые эффекты</div>
            <div className="text-xs text-gray-400">Сигналы «верно/неверно» и фанфары</div>
          </div>
          <Switch checked={settings.sound} onCheckedChange={(v) => updateSettings({ sound: v })} />
        </div>

        {/* Уведомления о сообщениях */}
        <div className="flex items-center justify-between rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div>
            <div className="font-black text-gray-900">🔔 Звук уведомлений</div>
            <div className="text-xs text-gray-400">Мягкий «динь-дон» о новом сообщении или заявке в друзья</div>
          </div>
          <Switch checked={settings.msgSound} onCheckedChange={(v) => updateSettings({ msgSound: v })} />
        </div>

        {/* Уведомления о домашних заданиях — отдельная мелодия, не путается с сообщениями */}
        <div className="flex items-center justify-between rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div>
            <div className="font-black text-gray-900">📒 Звук домашних заданий</div>
            <div className="text-xs text-gray-400">Бодрый «пим-пим-пииим»: работа пришла на проверку / вернулась с ревью (при входе и в онлайне)</div>
          </div>
          <Switch checked={settings.homeworkSound} onCheckedChange={(v) => updateSettings({ homeworkSound: v })} />
        </div>

        {/* Озвучка */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-black text-gray-900">Скорость озвучки</div>
              <div className="text-xs text-gray-400">Синтез речи браузера для аудирования</div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => speak('¡Hola! ¿Cómo estás? Bien, gracias.', 'es-ES', settings.speechRate)}
              className="rounded-full font-bold"
            >
              <Volume2 className="mr-1 h-4 w-4" /> Проверить
            </Button>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Slider
              value={[settings.speechRate]}
              min={0.5}
              max={1.2}
              step={0.05}
              onValueChange={([v]) => updateSettings({ speechRate: v })}
              className="flex-1"
            />
            <span className="w-12 text-center text-sm font-black text-teal-600">{settings.speechRate.toFixed(2)}x</span>
          </div>
        </div>

        {/* Значения по умолчанию */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="font-black text-gray-900">Значения по умолчанию для дуэлей</div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-gray-500">Вопросов в дуэли</Label>
              <Select value={String(settings.duelQuestions)} onValueChange={(v) => updateSettings({ duelQuestions: Number(v) })}>
                <SelectTrigger className="h-11 rounded-2xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[5, 10, 15, 20, 30].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-gray-500">Время на вопрос</Label>
              <Select value={String(settings.duelTime)} onValueChange={(v) => updateSettings({ duelTime: Number(v) })}>
                <SelectTrigger className="h-11 rounded-2xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 15, 20, 30].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} секунд
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Данные */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="font-black text-gray-900">Данные курсов</div>
          <div className="mt-1 text-xs text-gray-400">
            Добавляйте юниты из учебника во вкладке «Обучение → Редактор». Здесь можно перенести весь контент на другое
            устройство или поделиться им с другом.
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button onClick={() => void exportData()} variant="outline" className="h-11 flex-1 rounded-2xl font-bold">
              <Download className="mr-1 h-4 w-4" /> Экспорт (JSON)
            </Button>
            <Button
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              variant="outline"
              className="h-11 flex-1 rounded-2xl font-bold"
            >
              {importing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />} Импорт
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importData(f)
              }}
            />
          </div>
        </div>

        {/* ── Уборка тестовых профилей (god-аккаунт Li) ──
            Сам переключатель god-режима теперь в меню кнопки «🐞» (GOD MODE),
            а список репортов — там же в меню. Здесь осталась только уборка */}
        {isGodOwner && (
        <div className="rounded-3xl border-2 border-dashed border-purple-300 bg-purple-50/50 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 font-black text-purple-900">
            <FlaskConical className="h-4 w-4" aria-hidden /> Обслуживание god-режима
          </div>
          <div className="mt-0.5 text-xs text-gray-400">
            God-режим включается кнопкой «🐞» (меню → GOD MODE)
          </div>
          {godAuthStale && (
            <div className="mt-2 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-600">
              ⚠️ Сохранённый пароль Li не подошёл — god-правки отклоняются. Выйдите из аккаунта и войдите заново
              (раздел «Аккаунт» ниже), затем перезагрузите страницу.
            </div>
          )}

          {/* Кнопка удаления тестовых профилей */}
          <div className="mt-3 border-t border-purple-200 pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-black text-gray-900">
                  🧪 Тестовые профили: {testInfo ? testInfo.testCount : '…'}
                </div>
                {testInfo && testInfo.testCount > 0 && (
                  <div className="mt-1 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                    {testInfo.testPlayers.map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex max-w-full items-center gap-1 rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800"
                      >
                        <span aria-hidden>{t.avatar}</span>
                        <span className="truncate">{t.name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    disabled={deletingTests || !testInfo || testInfo.testCount === 0}
                    className="h-11 shrink-0 rounded-2xl border-red-200 font-black text-red-600 hover:bg-red-50"
                  >
                    {deletingTests ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1 h-4 w-4" />}
                    Удалить тестовые
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="rounded-3xl">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Удалить все тестовые профили?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {testInfo && testInfo.testCount > 0
                        ? `Будут удалены: ${testInfo.testPlayers.map((t) => t.name).join(', ')}. XP, бипки, булочки и желания этих профилей исчезнут вместе с ними. Отменить нельзя.`
                        : 'Тестовых профилей сейчас нет.'}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => void deleteTestProfiles()}
                      className="rounded-full bg-red-600 font-black text-white hover:bg-red-700"
                    >
                      <Trash2 className="mr-1 h-4 w-4" /> Удалить ({testInfo?.testCount ?? 0})
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
            <p className="mt-2 text-[11px] font-semibold text-gray-400">
              Помечайте профиль тестовым в god-панели чужого профиля — он попадёт в этот список.
            </p>
          </div>
        </div>
        )}

        {/* ── Где хранятся данные: честная метка среды + god-диагностика ── */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <HardDrive className="h-5 w-5 text-teal-600" aria-hidden />
            <div className="font-black text-gray-900">Где хранятся данные</div>
            {storage && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-black ${
                  storage.env === 'prod' ? 'bg-teal-50 text-teal-700' : 'bg-orange-100 text-orange-700'
                }`}
                title={storage.serverTime}
              >
                {storage.env === 'prod' ? 'Сервер (общая база)' : 'Предпросмотр · песочница'}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs font-semibold text-gray-400">
            {storage?.env === 'prod'
              ? 'Эта вкладка подключена к общему серверу: прогресс, друзья и аватарки здесь общие для всех игроков.'
              : 'Предпросмотр — песочница со своей собственной базой: её данные не синхронизируются с общим сервером и для других игроков не видны. Новые функции можно пробовать здесь, а играть — в обычной вкладке с сервером.'}
          </p>
          {storage?.god && storage.activeDb && (
            <div className="mt-3 rounded-2xl bg-purple-50/70 p-3 text-[11px] font-semibold text-purple-900">
              <div className="font-black">God-диагностика хранилища</div>
              <div className="mt-1 break-all">
                База: <code className="break-all rounded bg-white/70 px-1">{storage.activeDb}</code>
              </div>
              <div className="mt-1">
                Каталог: {storage.dirWritable ? '✅ записываем' : '❌ НЕ записываем — данные уйдут при перезапуске!'} ·
                Игроков в базе: {storage.playerCount}
              </div>
              {storage.mirrors && storage.mirrors.length > 0 && (
                <ul className="mt-1.5 space-y-0.5">
                  {storage.mirrors.map((m) => (
                    <li key={m.dir} className="break-all">
                      Зеркало <code className="rounded bg-white/70 px-0.5">{m.dir}</code>:{' '}
                      {m.exists ? '📄 есть' : '— нет'} · {m.writable ? '✍️ можно писать' : '🔒 только чтение'}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* О приложении */}
        <div className="rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
          <div className="mb-1 font-black">Битва за булочки Галлины · v1.1</div>
          Языковая дуэль в булочной Галлины: изучайте урок (слова + грамматика), затем практикуйтесь соло или сражайтесь
          с другом за булочки — с одинаковыми вопросами в реальном времени. Аудирование — через синтез речи браузера
          или свои аудиофайлы, дуэли — в реальном времени. Комнаты дуэлей живут в памяти сервера.
        </div>
      </div>
    </div>
  )
}

// ═══ Кастомизация оформления: свои картинки для кнопок и «Побега» ═════════════
// Каждый пункт — требование по размеру/формату + кнопка «Загрузить» + сброс.
// GOD MODE — только у владельца (Li), остальная кастомизация — у всех игроков.

type ThemeFieldKey = keyof ThemePrefs

const THEME_ROWS: {
  key: ThemeFieldKey
  label: string
  hint: string
  godOnly?: boolean
  previewCls: string
}[] = [
  {
    key: 'godOn',
    label: 'Кнопка GOD MODE — включена',
    hint: 'Светящийся вид. Формат: PNG/JPG/WebP, до 5 МБ; рекомендуемый размер — 320×96 (широкая плашка)',
    godOnly: true,
    previewCls: 'h-12 w-24',
  },
  {
    key: 'godOff',
    label: 'Кнопка GOD MODE — выключена',
    hint: 'Тусклый вид. Формат: PNG/JPG/WebP, до 5 МБ; рекомендуемый размер — 320×96 (широкая плашка)',
    godOnly: true,
    previewCls: 'h-12 w-24',
  },
  {
    key: 'pobegBtn',
    label: 'Кнопка «Побег» на панели задач',
    hint: 'Квадратная картинка 96×96 (PNG с прозрачным фоном лучше всего), до 5 МБ',
    previewCls: 'h-12 w-12',
  },
  {
    key: 'olga',
    label: 'Ольга в «Побеге»',
    hint: 'Вертикальная картинка 256×512 (персонаж подглядывает из-за панели), до 5 МБ',
    previewCls: 'h-14 w-10',
  },
  {
    key: 'frog',
    label: 'Лягушка в «Побеге»',
    hint: 'Картинка 160×160 с прозрачным фоном (сидит на кувшинке в центре сцены), до 5 МБ',
    previewCls: 'h-12 w-12',
  },
  {
    key: 'bg',
    label: 'Фон «Побега»',
    hint: 'Широкая картинка 1440×810 (болото), до 5 МБ — заполнит всю сцену',
    previewCls: 'h-12 w-24',
  },
]

function ThemeCustomizationCard({ isGod }: { isGod: boolean }) {
  const prefs = useThemePrefs()
  const { toast } = useToast()
  const [busy, setBusy] = useState<ThemeFieldKey | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const activeField = useRef<ThemeFieldKey | null>(null)

  const pick = (key: ThemeFieldKey) => {
    activeField.current = key
    fileRef.current?.click()
  }

  const onFile = async (f: File | undefined) => {
    const key = activeField.current
    if (!f || !key) return
    setBusy(key)
    try {
      const url = await uploadThemeImage(f)
      await saveThemePrefs({ [key]: url } as Partial<ThemePrefs>)
      toast({ title: 'Картинка применена', description: 'Новая тема уже видна — загляните на кнопку или в «Побег».' })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить картинку', variant: 'destructive' })
    } finally {
      setBusy(null)
      activeField.current = null
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const reset = async (key: ThemeFieldKey) => {
    setBusy(key)
    try {
      await saveThemePrefs({ [key]: '' } as Partial<ThemePrefs>)
      toast({ title: 'Сброшено', description: 'Вернулся встроенный вид.' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <Palette className="h-5 w-5 text-violet-500" aria-hidden />
        <div className="font-black text-gray-900">Кастомизация оформления</div>
      </div>
      <div className="mt-0.5 text-xs text-gray-400">
        Свои картинки: кнопка «Год мода», кнопка «Побега», Ольга, лягушка и фон игры. Тема хранится на сервере —
        видна на всех устройствах.
      </div>

      {/* Скрытый file input: один на все пункты, активный пункт в ref */}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />

      {THEME_ROWS.filter((row) => !row.godOnly || isGod).map((row) => {
        const value = prefs[row.key]
        return (
          <div key={row.key} className="mt-3 flex items-center gap-3 rounded-2xl bg-orange-50/50 p-3">
            <span
              className={`grid shrink-0 place-items-center overflow-hidden rounded-xl border border-orange-100 bg-white ${row.previewCls}`}
              aria-hidden
            >
              {value ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={value} alt="" className="h-full w-full object-contain" />
              ) : (
                <span className="text-[10px] font-bold text-gray-300">нет</span>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-black text-gray-900">{row.label}</div>
              <div className="text-[11px] leading-snug text-gray-400">{row.hint}</div>
            </div>
            <span className="flex shrink-0 flex-col gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={() => pick(row.key)}
                disabled={busy !== null}
                className="h-8 rounded-full px-3 text-xs font-black"
              >
                {busy === row.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                Загрузить
              </Button>
              {value && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void reset(row.key)}
                  disabled={busy !== null}
                  className="h-7 rounded-full px-3 text-[11px] font-bold text-gray-400"
                >
                  Сбросить
                </Button>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ═══ Имя игрока (перенесено из профиля в «Настройки») ═════════════════════════
// «Один раз вводит имя и это поле пропадает, перенеси его в настройки лучше».
// Сохранение: локально + тихий пуш на сервер (топ подхватывает событием).
function PlayerNameCard() {
  const profile = usePlayer((s) => s.profile)
  const updateProfile = usePlayer((s) => s.updateProfile)
  const [name, setName] = useState(profile.name)
  const [saving, setSaving] = useState(false)
  const { toast } = useToast()

  // Профиль мог измениться на другом экране — подтягиваем
  useEffect(() => {
    setName(profile.name)
  }, [profile.name])

  const save = async () => {
    const newName = name.trim() || 'Игрок'
    if (newName === profile.name) return
    setSaving(true)
    // Локально имя сохраняем ДО сервера: даже при сбое сети остаёмся с новым именем
    updateProfile({ name: newName })
    try {
      const p = usePlayer.getState().profile
      const res = await api.playerState({ id: p.id, name: newName, avatar: p.avatar })
      applyServerStats(res.stats)
      // Топ обновится сразу: leaderboard-view слушает это событие
      window.dispatchEvent(new Event('galina:profile-updated'))
      toast({ title: 'Имя сохранено', description: `Теперь вы «${newName}» — имя уже в таблице лидеров.` })
    } catch {
      toast({
        title: 'Имя сохранено локально',
        description: 'Сервер недоступен — изменения догрузятся при следующей синхронизации',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
      <div className="font-black text-gray-900">Имя игрока</div>
      <div className="mt-0.5 text-xs text-gray-400">Как вас видят в топе и дуэлях. Ввели один раз — в профиле поле больше не мозолит глаза.</div>
      <div className="mt-3 flex items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <Label className="text-xs font-bold text-gray-500">Имя</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} className="h-11 rounded-2xl" />
        </div>
        <Button onClick={() => void save()} disabled={saving || (name.trim() || 'Игрок') === profile.name} className="h-11 rounded-2xl bg-teal-500 font-black hover:bg-teal-600 disabled:opacity-60">
          {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Pencil className="mr-1 h-4 w-4" />} Сохранить
        </Button>
      </div>
    </div>
  )
}
