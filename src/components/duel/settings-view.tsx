'use client'

import { useRef, useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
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
import { api } from '@/lib/api'
import { speak } from '@/lib/speech'
import { usePlayer } from '@/lib/player'
import { useGodMode, isGodAccount } from '@/lib/god-mode'
import { authenticate, logoutAccount, saveAuth, startFreshProfile, useAuthState } from '@/lib/account'
import { useToast } from '@/hooks/use-toast'
import { BadgeCheck, CloudCog, Download, FlaskConical, KeyRound, Loader2, LogOut, LogIn, RotateCcw, ShieldCheck, Trash2, Upload, UserPlus, Volume2 } from 'lucide-react'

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

export function SettingsView() {
  const profile = usePlayer((s) => s.profile)
  const settings = usePlayer((s) => s.settings)
  const updateSettings = usePlayer((s) => s.updateSettings)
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
  // ── God-режим + уборка тестовых профилей ──
  // Доступен ТОЛЬКО аккаунту Li: у остальных игроков карточка не отображается,
  // а сервер отклоняет god-запросы без его учётных данных (403).
  const god = useGodMode((s) => s.enabled)
  const setGod = useGodMode((s) => s.setEnabled)
  const isGodOwner = isGodAccount(auth?.username)
  const [testInfo, setTestInfo] = useState<{ testCount: number; testPlayers: TestPlayerInfo[] } | null>(null)
  const [deletingTests, setDeletingTests] = useState(false)

  const loadTestInfo = () => {
    api
      .getGodInfo()
      .then(setTestInfo)
      .catch(() => setTestInfo(null))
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
        description: `Курсов: +${res.stats.courses}, юнитов: +${res.stats.units}, слов: +${res.stats.words}, вопросов: +${res.stats.questions}`,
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

        {/* Звук */}
        <div className="flex items-center justify-between rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div>
            <div className="font-black text-gray-900">Звуковые эффекты</div>
            <div className="text-xs text-gray-400">Сигналы «верно/неверно» и фанфары</div>
          </div>
          <Switch checked={settings.sound} onCheckedChange={(v) => updateSettings({ sound: v })} />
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

        {/* God-режим и уборка тестовых профилей — только для аккаунта Li */}
        {isGodOwner && (
        <div className="rounded-3xl border-2 border-dashed border-purple-300 bg-purple-50/50 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-black text-purple-900">
                <FlaskConical className="h-4 w-4" aria-hidden /> God-режим
              </div>
              <div className="mt-0.5 text-xs text-gray-400">
                Правка XP и бипок себе и другим игрокам — для тестирования
              </div>
            </div>
            <Switch checked={god} onCheckedChange={setGod} aria-label="Включить god-режим" />
          </div>
          {god && (
            <div className="mt-2 rounded-2xl bg-white px-3 py-2 text-xs font-semibold text-purple-700">
              Включён: панель правки появилась во вкладке «Профиль» и в чужих профилях из «Топа».
            </div>
          )}

          {/* Кнопка удаления тестовых профилей — работает независимо от god-режима */}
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
