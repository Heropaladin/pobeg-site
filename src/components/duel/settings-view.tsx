'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/api'
import { speak } from '@/lib/speech'
import { usePlayer } from '@/lib/player'
import { applyServerStats } from '@/lib/player'
import { clearAuth, getStoredAuth, saveAuth } from '@/lib/account'
import { useToast } from '@/hooks/use-toast'
import { BadgeCheck, CloudCog, Download, Loader2, LogOut, LogIn, ShieldCheck, Upload, UserPlus, Volume2 } from 'lucide-react'

export function SettingsView() {
  const profile = usePlayer((s) => s.profile)
  const updateProfile = usePlayer((s) => s.updateProfile)
  const settings = usePlayer((s) => s.settings)
  const updateSettings = usePlayer((s) => s.updateSettings)
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  // ── Аккаунт: одно состояние на всю карту ──
  const [auth, setAuth] = useState(() => getStoredAuth())
  const [accountMode, setAccountMode] = useState<'create' | 'login'>('create')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const [accountError, setAccountError] = useState('')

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
  // После входа с нового устройства локальный профиль переключается на серверный
  // playerId — и весь прогресс (XP, бипки, булочки, ранг) продолжается в нём.
  const submitAccount = async (mode: 'login' | 'link') => {
    setAccountBusy(true)
    setAccountError('')
    try {
      const res = await api.authAccount({
        username,
        password,
        mode,
        playerId: profile.id,
        name: profile.name,
        avatar: profile.avatar,
      })
      saveAuth({ username: res.username, password })
      setAuth({ username: res.username, password })
      setUsername('')
      setPassword('')
      if (res.playerId !== profile.id) {
        // вошли в аккаунт, живущий под другим playerId — переключаемся на него
        updateProfile({ id: res.playerId, name: res.name, avatar: res.avatar })
        try {
          const server = await api.playerState({ id: res.playerId, name: res.name, avatar: res.avatar })
          applyServerStats(server.stats)
          updateProfile({ name: server.stats.name || res.name, avatar: server.stats.avatar || res.avatar })
        } catch {
          // статистика подтянется при следующем открытии профиля
        }
        toast({
          title: mode === 'login' ? 'Вы вошли в аккаунт' : 'Аккаунт привязан',
          description: `Загружен прогресс профиля «${res.username}»: XP, бипки, булочки и ранг.`,
        })
      } else {
        toast({
          title: res.created ? 'Аккаунт создан' : 'Вы вошли в аккаунт',
          description: res.created
            ? `Профиль «${res.username}» теперь доступен с любого устройства: входи по имени и паролю.`
            : `Профиль «${res.username}» — прогресс, бипки и булочки снова с вами.`,
        })
      }
    } catch (e) {
      setAccountError(e instanceof Error ? e.message : 'Не удалось выполнить вход')
    } finally {
      setAccountBusy(false)
    }
  }

  const logoutAccount = () => {
    clearAuth()
    setAuth(null)
    setAccountMode('create')
    toast({
      title: 'Вышли из аккаунта на этом устройстве',
      description: 'Профиль и весь прогресс остались на сервере — войдите снова по имени и паролю.',
    })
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
                onClick={logoutAccount}
                variant="outline"
                className="mt-3 h-11 w-full rounded-2xl font-bold text-gray-500"
              >
                <LogOut className="mr-1 h-4 w-4" /> Выйти на этом устройстве
              </Button>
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
