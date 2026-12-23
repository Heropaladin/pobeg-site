'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authenticate, getStoredAuth, startFreshProfile } from '@/lib/account'
import { usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { Loader2, LogIn, MonitorUp, RotateCcw, ShieldCheck, UserPlus } from 'lucide-react'
import { GameLogo } from './game-logo'

type AuthMode = 'create' | 'login'

interface AuthScreenProps {
  /** gate — полноэкранный экран при первом запуске; dialog — модальное окно из Профиля */
  variant: 'gate' | 'dialog'
  open?: boolean
  onOpenChange?: (open: boolean) => void
  initialMode?: AuthMode
  /** gate: «Играть без аккаунта» */
  onSkip?: () => void
}

// Экран входа/регистрации: единая форма для приветственного гейта и диалога.
// Регистрация закрепляет аккаунт за текущим профилем устройства (mode 'link'),
// вход переключает устройство на серверный профиль аккаунта (mode 'login').
export function AuthScreen({ variant, open = false, onOpenChange, initialMode = 'create', onSkip }: AuthScreenProps) {
  const { toast } = useToast()
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Ошибка «профиль уже привязан к аккаунту …»: показываем аварийный выход —
  // «Начать с чистого профиля» (устройство отвязывается от серверной строки,
  // старый аккаунт остаётся на сервере, и можно завести новый).
  const [boundBlocked, setBoundBlocked] = useState(false)
  const [cleanBusy, setCleanBusy] = useState(false)
  // Приложение открыто ВНУТРИ встроенного окна предпросмотра (iframe)? У такого
  // окна СВОЁ отдельное хранилище браузера: вход в отдельной вкладке сюда не
  // переносится, и наоборот. Без подсказки игрок думает, что «пароль не
  // подходит», хотя на самом деле это два разных хранилища у одного сайта.
  const [inPreviewFrame, setInPreviewFrame] = useState(false)
  useEffect(() => {
    try {
      setInPreviewFrame(window.self !== window.top)
    } catch {
      setInPreviewFrame(true) // доступ к window.top запрещён — значит точно фрейм
    }
  }, [])

  // При каждом открытии диалога подставляем желаемый режим (Регистрация / Войти)
  useEffect(() => {
    if (open) {
      setMode(initialMode)
      setError('')
    }
  }, [open, initialMode])

  const switchMode = (next: AuthMode) => {
    setMode(next)
    setError('')
    setBoundBlocked(false)
  }

  // Чистый профиль: новый пустой playerId на этом устройстве + выход из аккаунта.
  // Перезагружаем страницу — это самый надёжный способ пересобрать все сторы
  // и бэкапы вокруг нового профиля.
  const runFreshProfile = () => {
    setCleanBusy(true)
    try {
      startFreshProfile()
    } catch {
      // localStorage недоступен — всё равно перезагрузимся
    }
    window.setTimeout(() => window.location.reload(), 400)
  }

  const submit = async () => {
    setBusy(true)
    setError('')
    setBoundBlocked(false)
    const beforeId = usePlayer.getState().profile.id
    try {
      const res = await authenticate({ username, password, mode: mode === 'create' ? 'link' : 'login' })
      const switched = res.playerId !== beforeId
      // Хранилище недоступно (окно предпросмотра блокирует его)? Вход работает,
      // но пара имя+пароль не сохранена на диск: честно предупреждаем,
      // что после перезагрузки окна придётся войти ещё раз.
      const persisted = Boolean(getStoredAuth())
      toast({
        title: res.created ? 'Аккаунт создан!' : 'Вы вошли в аккаунт',
        description: persisted
          ? switched
            ? `Профиль «${res.username}» загружен: XP, бипки, булочки и ранг снова с вами.`
            : `Профиль «${res.username}» закреплён за устройством — прогресс хранится на сервере и доступен с любого устройства.`
          : `Вы вошли как «${res.username}», но это окно блокирует сохранение входа — после перезагрузки войдите заново (данные профиля на сервере не пострадают).`,
      })
      setUsername('')
      setPassword('')
      if (variant === 'dialog') onOpenChange?.(false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Не удалось выполнить вход'
      // «Профиль уже привязан к аккаунту «…»» при РЕГИСТРАЦИИ: это не тупик, а
      // рабочая ситуация — устройство сейчас играет под чужим серверным профилем.
      // Раньше показывали ошибку и ждали, пока человек догадается нажать
      // «Начать с чистого профиля», а потом заново вводить имя и пароль. Теперь
      // делаем это сами за один клик: отвязываем устройство (старый аккаунт
      // остаётся на сервере — вход по имени и паролю) и сразу создаём аккаунт
      // с введёнными данными на новом чистом профиле.
      if (msg.includes('привязан') && mode === 'create') {
        setBoundBlocked(true)
        const previousUsername = /«([^»]+)»/.exec(msg)?.[1] ?? ''
        try {
          startFreshProfile()
          const res = await authenticate({ username, password, mode: 'link' })
          toast({
            title: `Аккаунт «${res.username}» создан на чистом профиле`,
            description: previousUsername
              ? `Предыдущий аккаунт «${previousUsername}» остался на сервере — войти в него можно по имени и паролю через «Войти».`
              : 'Прогресс нового профиля хранится на сервере и доступен с любого устройства.',
          })
          setUsername('')
          setPassword('')
          setBoundBlocked(false)
          if (variant === 'dialog') onOpenChange?.(false)
        } catch (e2) {
          const msg2 = e2 instanceof Error ? e2.message : 'Не удалось создать аккаунт'
          setError(msg2)
          if (msg2.includes('привязан')) setBoundBlocked(true)
        }
        return
      }
      setError(msg)
      if (msg.includes('привязан')) setBoundBlocked(true)
    } finally {
      setBusy(false)
    }
  }

  const form = (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-orange-50 p-1">
        <button
          type="button"
          onClick={() => switchMode('create')}
          className={`h-9 rounded-xl text-sm font-black transition ${
            mode === 'create' ? 'bg-white text-teal-700 shadow' : 'text-gray-500'
          }`}
        >
          Создать аккаунт
        </button>
        <button
          type="button"
          onClick={() => switchMode('login')}
          className={`h-9 rounded-xl text-sm font-black transition ${
            mode === 'login' ? 'bg-white text-teal-700 shadow' : 'text-gray-500'
          }`}
        >
          Войти
        </button>
      </div>
      <div className="space-y-1">
        <Label htmlFor="auth-username" className="text-xs font-bold text-gray-500">
          Имя игрока (логин)
        </Label>
        <Input
          id="auth-username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="например, Пекарь Вася"
          maxLength={20}
          autoComplete="username"
          className="h-11 rounded-2xl"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="auth-password" className="text-xs font-bold text-gray-500">
          Пароль
        </Label>
        <Input
          id="auth-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="минимум 4 символа"
          maxLength={64}
          autoComplete="current-password"
          className="h-11 rounded-2xl"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && username.trim().length >= 2 && password.length >= 4 && !busy) void submit()
          }}
        />
      </div>
      {error && <div className="text-xs font-bold text-red-500">{error}</div>}
      {inPreviewFrame && (
        <div className="flex items-start gap-1.5 rounded-xl bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-700">
          <MonitorUp className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Это окно предпросмотра: у него своё отдельное хранилище, вход из отдельной вкладки сюда не переносится.
            Введите имя и пароль прямо здесь — или откройте приложение в новой вкладке (кнопка над окном предпросмотра).
          </span>
        </div>
      )}
      {boundBlocked && (
        <Button
          variant="outline"
          onClick={runFreshProfile}
          disabled={cleanBusy}
          className="h-11 w-full rounded-2xl border-orange-300 bg-orange-50 font-black text-orange-600 hover:bg-orange-100"
        >
          {cleanBusy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-1 h-4 w-4" />}
          Начать с чистого профиля
        </Button>
      )}
      <Button
        onClick={() => void submit()}
        disabled={busy || username.trim().length < 2 || password.length < 4}
        className="h-11 w-full rounded-2xl bg-teal-600 font-black text-white hover:bg-teal-700"
      >
        {busy ? (
          <Loader2 className="mr-1 h-4 w-4 animate-spin" />
        ) : mode === 'create' ? (
          <UserPlus className="mr-1 h-4 w-4" />
        ) : (
          <LogIn className="mr-1 h-4 w-4" />
        )}
        {mode === 'create' ? 'Создать аккаунт' : 'Войти в аккаунт'}
      </Button>
      <div className="flex items-start gap-1.5 text-xs font-semibold text-gray-400">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {mode === 'create'
          ? 'Аккаунт закрепляется за текущим профилем этого устройства: весь заработанный прогресс сохраняется. Запишите имя и пароль — они понадобятся на другом телефоне или компьютере.'
          : 'Прогресс этого устройства заменится на сохранённый прогресс аккаунта (XP, бипки, булочки, ранг). История дуэлей остаётся на устройстве.'}
      </div>
    </div>
  )

  if (variant === 'gate') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Вход или регистрация"
        className="shell-overlay-bg fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gradient-to-b from-[#FFF8EA] via-[#FFF3E2] to-[#E7F6F1] px-4 py-8 sm:items-center"
      >
        <div className="w-full max-w-md">
          <div className="text-center">
            <GameLogo size={72} className="mx-auto mb-3 rounded-3xl shadow-lg" />
            <h1 className="text-2xl font-black text-gray-900">Битва за булочки Галлины</h1>
            <p className="mx-auto mt-1.5 max-w-sm text-sm font-semibold text-gray-500">
              Создайте аккаунт, чтобы XP, бипки, булочки и ранг хранились на сервере и были доступны с любого
              устройства.
            </p>
          </div>
          <div className="mt-5 rounded-3xl border border-teal-200 bg-white p-4 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
            {form}
          </div>
          <Button
            variant="ghost"
            onClick={onSkip}
            className="mt-3 h-11 w-full rounded-2xl font-bold text-gray-400 hover:text-gray-600"
          >
            Играть без аккаунта
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GameLogo size={28} className="rounded-xl" /> Аккаунт игрока
          </DialogTitle>
          <DialogDescription>
            Создайте аккаунт или войдите — прогресс будет храниться на сервере и станет доступен с любого устройства.
          </DialogDescription>
        </DialogHeader>
        {form}
      </DialogContent>
    </Dialog>
  )
}
