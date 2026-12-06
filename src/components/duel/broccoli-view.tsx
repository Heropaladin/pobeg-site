'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BroccoliMatch } from './broccoli-match'
import { BroccoliListManager } from './broccoli-lists'
import { BroccoliClient, type BroccoliCreateSettings, type BroccoliLobby } from '@/lib/broccoli-client'
import { api } from '@/lib/api'
import { levelFromXp, usePlayer } from '@/lib/player'
import { useActivity } from '@/lib/use-activity' // Task 2-b: активность для списка друзей
import type { BroccoliListSummary, CourseWithUnits } from '@/lib/types'
import { Carrot, Check, Copy, Link2, Loader2, LogOut, Play, Plus, Settings2, Users } from 'lucide-react'
import { Label } from '@/components/ui/label'

// ─── броуГалли (экс-«БРОкколи диета от Галлины»): кооп-мини-игра на 2 игрока ─

type Stage = 'menu' | 'lobby' | 'match'

interface BroccoliViewProps {
  onBusyChange: (busy: boolean) => void
}

// Пресеты сложности: сервер клампит те же диапазоны — см. DIFFICULTY_PRESETS
// в mini-services/broccoli-service/index.ts (значения должны совпадать).
// totalWaves у всех пресетов одинаковый — число волн задаётся отдельно.
const DIFFICULTY_PRESETS: Record<'easy' | 'medium' | 'hard', BroccoliCreateSettings> = {
  easy: { difficulty: 'easy', wordsPerWave: 4, lanes: 2, baseTravelSec: 22, speedupPercent: 8, totalWaves: 10 },
  medium: { difficulty: 'medium', wordsPerWave: 6, lanes: 4, baseTravelSec: 15, speedupPercent: 10, totalWaves: 10 },
  hard: { difficulty: 'hard', wordsPerWave: 9, lanes: 6, baseTravelSec: 11, speedupPercent: 14, totalWaves: 10 },
}

const DIFFICULTY_LABELS: { id: BroccoliCreateSettings['difficulty']; label: string; icon: string }[] = [
  { id: 'easy', label: 'Лёгкий', icon: '🌱' },
  { id: 'medium', label: 'Средний', icon: '⚔️' },
  { id: 'hard', label: 'Тяжёлый', icon: '🔥' },
  { id: 'custom', label: 'Свой', icon: '🛠️' },
]

// Кламп числового поля ввода (пустое/мусорное значение → безопасный дефолт)
function clampField(v: string, min: number, max: number, fallback: number): number {
  const n = Math.floor(Number(v))
  return v !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/**
 * Числовое поле настроек со СВОБОДНЫМ вводом.
 * Раньше onChange сразу клампил значение — при наборе «10» поле мгновенно
 * подставляло минимум («1» → «3»), а очистка мгновенно возвращала дефолт —
 * «не дает изменить настройки волн, сам подставляет какие-то значения».
 * Теперь печатаем что угодно (черновик строки), а кламп происходит только
 * при blur/Enter — пользователь видит, что вводит.
 */
function CfgNumberField({
  label,
  value,
  min,
  max,
  fallback,
  ariaLabel,
  onCommit,
}: {
  label: string
  value: number
  min: number
  max: number
  fallback: number
  ariaLabel: string
  onCommit: (n: number) => void
}) {
  // null — показываем проп value; строка — живой черновик ввода
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? String(value)
  const commit = () => {
    if (draft === null) return
    onCommit(clampField(draft, min, max, fallback))
    setDraft(null)
  }
  return (
    <div className="space-y-1">
      <Label className="text-[11px] font-bold text-gray-500">{label}</Label>
      <Input
        type="number"
        min={min}
        max={max}
        inputMode="numeric"
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        className="h-10 rounded-2xl bg-white"
        aria-label={ariaLabel}
      />
    </div>
  )
}

// Короткая сводка настроек комнаты для лобби и подсказок
function settingsSummary(s: BroccoliLobby['settings']): string {
  const label =
    s.difficulty === 'easy'
      ? '🌱 Лёгкий'
      : s.difficulty === 'hard'
        ? '🔥 Тяжёлый'
        : s.difficulty === 'custom'
          ? '🛠️ Свой'
          : '⚔️ Средний'
  const parts = [label, `волн: ${s.totalWaves}`, `дорожек: ${s.lanes ?? 4}`]
  if (s.wordsPerWave) parts.push(`слов в волне: ${s.wordsPerWave}`)
  if (s.baseTravelMs) parts.push(`слово едет ~${Math.round(s.baseTravelMs / 1000)} с`)
  if (typeof s.speedupPercent === 'number') parts.push(`+${s.speedupPercent}% за волну`)
  return parts.join(' · ')
}

const RULES = [
  { icon: '🥐', text: 'По конвеерам к лягушке едет выпечка с иностранными словами' },
  { icon: '⌨️', text: 'Введите перевод слова — булочка превращается в броуГалли' },
  { icon: '🐸', text: 'Доехала булочка? Лягуха съедает её и получает 1000 ккал' },
  { icon: '🚨', text: '30 000 ккал — ожирение и проигрыш. Переживите все волны!' },
]

export function BroccoliView({ onBusyChange }: BroccoliViewProps) {
  const profile = usePlayer((s) => s.profile)
  // Task 2-b: пока открыта броуГалли, друзья видят активность «сидит на диете от Галлины»
  useActivity('broccoli', 'сидит на диете от Галлины')
  const settings = usePlayer((s) => s.settings)

  const clientRef = useRef<BroccoliClient | null>(null)
  const codeRef = useRef('')
  const stageRef = useRef<Stage>('menu')
  const pendingJoinRef = useRef('')

  const [stage, setStage] = useState<Stage>('menu')
  const [connected, setConnected] = useState(false)
  const [courses, setCourses] = useState<CourseWithUnits[] | null>(null)
  const [courseId, setCourseId] = useState('')
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lobby, setLobby] = useState<BroccoliLobby | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  // Источник слов: юниты курса или собственные списки (запоминаем последний выбор)
  const [sourceMode, setSourceMode] = useState<'units' | 'lists'>(() => {
    if (typeof window === 'undefined') return 'units'
    return window.localStorage.getItem('broccoliSource') === 'lists' ? 'lists' : 'units'
  })
  const [lists, setLists] = useState<BroccoliListSummary[] | null>(null)
  // Можно выбрать несколько своих списков сразу — слова смешаются в общий пул
  const [listIds, setListIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return []
    try {
      const raw = window.localStorage.getItem('broccoliListIds')
      const parsed = raw ? JSON.parse(raw) : null
      if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string')
    } catch {
      // повреждённый JSON — начнём с пустого выбора
    }
    const legacy = window.localStorage.getItem('broccoliListId')
    return legacy ? [legacy] : []
  })
  const [managerOpen, setManagerOpen] = useState(false)
  const [managerEditId, setManagerEditId] = useState<string | null>(null)
  // Сложность броуГалли: 3 пресета + «свой» режим с тонкой подстройкой.
  // Значения живут в localStorage — не приходится задавать заново перед каждой игрой.
  const [gameCfg, setGameCfg] = useState<BroccoliCreateSettings>(() => {
    if (typeof window === 'undefined') return DIFFICULTY_PRESETS.medium
    try {
      const raw = window.localStorage.getItem('broccoliGameCfg-v1')
      if (raw) {
        const p = JSON.parse(raw) as Partial<BroccoliCreateSettings>
        const diff = p.difficulty
        return {
          difficulty:
            diff === 'easy' || diff === 'hard' || diff === 'custom' ? diff : 'medium',
          wordsPerWave: clampField(String(p.wordsPerWave ?? ''), 3, 20, 6),
          lanes: p.lanes === 2 || p.lanes === 6 ? p.lanes : 4,
          baseTravelSec: clampField(String(p.baseTravelSec ?? ''), 5, 90, 15),
          speedupPercent: clampField(String(p.speedupPercent ?? ''), 0, 40, 10),
          totalWaves: clampField(String(p.totalWaves ?? ''), 3, 30, 10),
        }
      }
    } catch {
      // повреждённый JSON — начнём со среднего пресета
    }
    return DIFFICULTY_PRESETS.medium
  })

  stageRef.current = stage

  // Лечение устаревшего выбора: после восстановления списков/пересида id могут
  // меняться — оставляем только живые id
  const healSelectedLists = useCallback((loaded: BroccoliListSummary[]) => {
    setListIds((prev) => {
      const alive = prev.filter((id) => loaded.some((l) => l.id === id))
      return alive.length === prev.length ? prev : alive
    })
  }, [])

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = new BroccoliClient()
    }
    // Всегда убеждаемся, что соединение живо: после падения сервиса сокет
    // пересоздаётся автоматически (connect идемпотентен для живого сокета)
    clientRef.current.connect(
      () => setConnected(true),
      () => setConnected(false),
    )
    return clientRef.current
  }, [])

  useEffect(() => {
    onBusyChange(stage === 'lobby' || stage === 'match')
  }, [stage, onBusyChange])

  // Курсы для выбора юнитов
  useEffect(() => {
    let alive = true
    api
      .getCourses()
      .then((res) => {
        if (!alive) return
        setCourses(res.courses)
        const first = res.courses[0]
        if (first) setCourseId((prev) => prev || first.id)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  // Списки слов грузим с сервера при старте мини-игры: серверная база —
  // единственная правда (никаких localStorage-восстановлений «поверх» сервера)
  useEffect(() => {
    let alive = true
    api
      .getBroccoliLists()
      .then((res) => {
        if (!alive) return
        setLists(res.lists)
        healSelectedLists(res.lists)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  // Свои списки слов: грузим при первом переключении на вкладку «Мои списки»
  useEffect(() => {
    if (sourceMode !== 'lists' || lists !== null) return
    let alive = true
    api
      .getBroccoliLists()
      .then((res) => {
        if (alive) {
          setLists(res.lists)
          healSelectedLists(res.lists)
        }
      })
      .catch(() => {
        if (alive) setLists([])
      })
    return () => {
      alive = false
    }
  }, [sourceMode, lists])

  // Каждый раз при открытии менеджера подтягиваем свежий список списков
  useEffect(() => {
    if (!managerOpen) return
    let alive = true
    api
      .getBroccoliLists()
      .then((res) => {
        if (alive) setLists(res.lists)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [managerOpen])

  // Запоминаем выбранный источник слов между сессиями
  useEffect(() => {
    try {
      window.localStorage.setItem('broccoliSource', sourceMode)
      if (listIds.length > 0) {
        window.localStorage.setItem('broccoliListIds', JSON.stringify(listIds))
      } else {
        window.localStorage.removeItem('broccoliListIds')
      }
      window.localStorage.removeItem('broccoliListId')
      window.localStorage.removeItem('broccoliListName')
    } catch {
      // localStorage недоступен — не критично
    }
  }, [sourceMode, listIds])

  // Настройки сложности тоже сохраняем между сессиями
  useEffect(() => {
    try {
      window.localStorage.setItem('broccoliGameCfg-v1', JSON.stringify(gameCfg))
    } catch {
      // localStorage недоступен — не критично
    }
  }, [gameCfg])

  // Socket-события лобби
  useEffect(() => {
    const client = getClient()
    const onLobby = (payload: unknown) => {
      const data = payload as { room?: BroccoliLobby }
      if (!data?.room) return
      setLobby(data.room)
      // Присоединение к уже идущей игре
      if (data.room.status === 'ACTIVE' && stageRef.current !== 'match') {
        setStage('match')
      }
    }
    const onCountdown = (payload: unknown) => {
      const c = payload as { seconds?: number }
      setCountdown(c?.seconds ?? null)
    }
    const onStart = () => {
      setCountdown(null)
      setStage('match')
    }
    const onConnect = () => {
      setConnected(true)
      // Вход по ссылке ?broccoli=КОД
      const pending = pendingJoinRef.current
      if (pending && stageRef.current === 'menu') {
        pendingJoinRef.current = ''
        void doJoin(pending)
        return
      }
      // Переподключение после сетевого «блипа»: если мы в комнате или матче —
      // заново входим в комнату, иначе сервер вычтет игрока по grace-таймеру
      if (codeRef.current && stageRef.current !== 'menu') {
        const p = usePlayer.getState().profile
        void getClient()
          .join(codeRef.current, {
            id: p.id,
            name: p.name,
            avatar: p.avatar,
            frame: p.frame,
            level: levelFromXp(p.totalXp).level,
          })
          .catch(() => undefined)
      }
    }
    client.on('broccoli:lobby', onLobby)
    client.on('broccoli:countdown', onCountdown)
    client.on('broccoli:start', onStart)
    client.on('connect', onConnect)
    return () => {
      client.off('broccoli:lobby', onLobby)
      client.off('broccoli:countdown', onCountdown)
      client.off('broccoli:start', onStart)
      client.off('connect', onConnect)
    }
     
  }, [getClient])

  // Приглашение по ссылке: /?broccoli=КОД
  useEffect(() => {
    if (typeof window === 'undefined') return
    const code = new URLSearchParams(window.location.search).get('broccoli')
    if (!code) return
    const clean = code.trim().toUpperCase().slice(0, 4)
    pendingJoinRef.current = clean
    setJoinCode(clean)
    window.history.replaceState({}, '', window.location.pathname)
  }, [])

  // Возврат в матч после обновления страницы: пока игрок в комнате/матче — код
  // живёт в URL (?broccoli=КОД). После refresh вкладка броуГалли открывается из
  // URL и игрок автоматически входит в комнату (в том числе в идущую игру).
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (stage !== 'menu' && codeRef.current) {
      url.searchParams.set('broccoli', codeRef.current)
    } else {
      url.searchParams.delete('broccoli')
    }
    window.history.replaceState({}, '', url.pathname + url.search)
  }, [stage])

  useEffect(() => {
    return () => {
      // Выходим из комнаты и рвём соединение при размонтировании вкладки
      if (codeRef.current) {
        clientRef.current?.leave(codeRef.current, profile.id)
      }
      clientRef.current?.disconnect()
      clientRef.current = null
    }
     
  }, [])

  const selectedCourse = useMemo(
    () => courses?.find((c) => c.id === courseId) ?? null,
    [courses, courseId],
  )

  const selectedWords = useMemo(() => {
    if (!selectedCourse) return 0
    return selectedCourse.units
      .filter((u) => unitIds.includes(u.id))
      .reduce((acc, u) => acc + u.wordsCount, 0)
  }, [selectedCourse, unitIds])

  const selectedLists = useMemo(
    () => (lists ?? []).filter((l) => listIds.includes(l.id)),
    [lists, listIds],
  )
  const selectedListWords = useMemo(
    () => selectedLists.reduce((acc, l) => acc + l.wordsCount, 0),
    [selectedLists],
  )

  function toggleList(id: string) {
    setListIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  // ── Настройки сложности ──────────────────────────────────────────────────

  function applyPreset(id: BroccoliCreateSettings['difficulty']) {
    if (id === 'custom') {
      setGameCfg((c) => ({ ...c, difficulty: 'custom' }))
      return
    }
    setGameCfg({ ...DIFFICULTY_PRESETS[id] })
  }

  function patchCfg(patch: Partial<BroccoliCreateSettings>) {
    // Ручная правка поля переводит режим в «свой» — пользователь хочет свой баланс
    setGameCfg((c) => ({ ...c, difficulty: 'custom', ...patch }))
  }

  // ── Действия ──────────────────────────────────────────────────────────────

  async function doJoin(rawCode: string) {
    const code = rawCode.trim().toUpperCase()
    if (code.length < 3) {
      setError('Введите код комнаты')
      return
    }
    setError('')
    setBusy(true)
    try {
      const client = getClient()
      // Rejoin в уже идущую игру (refresh страницы, возврат по ссылке): сервер
      // отдаёт status='ACTIVE' и сразу шлёт состояние арены — идём прямо в матч,
      // иначе после refresh игрок застревал бы в «лобби без лобби» (меню).
      const joined = await client.join(code, {
        id: profile.id,
        name: profile.name,
        avatar: profile.avatar,
        frame: profile.frame,
        level: levelFromXp(profile.totalXp).level,
      })
      codeRef.current = code
      if (joined.status === 'ACTIVE') {
        setStage('match')
      } else if (joined.status === 'FINISHED') {
        // Матч уже завершён (вернулись по ссылке/после refresh) — итог смотреть нечем,
        // честно сообщаем и остаёмся в меню
        codeRef.current = ''
        setError('Эта игра уже завершена — создайте новую комнату')
        setStage('menu')
      } else {
        setStage('lobby')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти в комнату')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreate() {
    if (sourceMode === 'lists') {
      if (listIds.length === 0) {
        setError('Выберите хотя бы один список слов')
        return
      }
      if (selectedListWords < 5) {
        setError('В выбранных списках должно быть суммарно минимум 5 слов')
        return
      }
    } else if (unitIds.length === 0) {
      setError('Выберите хотя бы один юнит со словами')
      return
    }
    setError('')
    setBusy(true)
    try {
      const client = getClient()
      const source = sourceMode === 'lists' && listIds.length > 0 ? { listIds } : { unitIds }
      const { code } = await client.create(
        source,
        {
          id: profile.id,
          name: profile.name,
          avatar: profile.avatar,
          frame: profile.frame,
          level: levelFromXp(profile.totalXp).level,
        },
        gameCfg,
      )
      codeRef.current = code
      setStage('lobby')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату')
    } finally {
      setBusy(false)
    }
  }

  function handleListSaved(saved: BroccoliListSummary) {
    setLists((prev) => {
      const rest = (prev ?? []).filter((l) => l.id !== saved.id)
      return [saved, ...rest]
    })
    // Новый/обновлённый список сразу выбираем для игры (мультивыбор списков)
    setSourceMode('lists')
    setListIds((prev) => (prev.includes(saved.id) ? prev : [...prev, saved.id]))
    setManagerEditId(null)
    setManagerOpen(false)
  }

  function handleListDeleted(id: string) {
    setLists((prev) => (prev ? prev.filter((l) => l.id !== id) : prev))
    setListIds((prev) => prev.filter((x) => x !== id))
  }

  async function handleStart() {
    if (!lobby) return
    setError('')
    try {
      await getClient().start(lobby.code, profile.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось начать игру')
    }
  }

  function handleLeave() {
    if (codeRef.current) {
      getClient().leave(codeRef.current, profile.id)
      codeRef.current = ''
    }
    setLobby(null)
    setCountdown(null)
    setStage('menu')
  }

  async function handleRestart() {
    // Новая комната с теми же юнитами
    handleLeave()
    await handleCreate()
  }

  function copyCode() {
    if (!lobby) return
    void navigator.clipboard.writeText(lobby.code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  function copyInviteLink() {
    if (!lobby || typeof window === 'undefined') return
    const link = `${window.location.origin}/?broccoli=${lobby.code}`
    void navigator.clipboard.writeText(link).then(() => {
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 1500)
    })
  }

  // ── Рендер ────────────────────────────────────────────────────────────────

  if (stage === 'match') {
    return (
      <div className="pt-1">
        <div className="mb-1.5 flex items-start justify-center gap-2 sm:gap-3">
          <div className="text-center">
            <h1 className="text-lg font-black text-gray-800 sm:text-xl">
              <span className="text-emerald-600">🥦</span> броуГалли диета от Галлины
            </h1>
            {lobby && (
              <p className="text-xs font-semibold text-gray-400">
                Комната {lobby.code} · {lobby.settings.courseEmoji} {lobby.settings.courseName}
              </p>
            )}
          </div>
          <Button
            onClick={handleLeave}
            variant="outline"
            size="sm"
            className="h-8 shrink-0 border-rose-200 px-2.5 text-xs font-bold text-rose-500 hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-3.5 w-3.5" /> Выйти
          </Button>
        </div>
        <BroccoliMatch
          client={getClient()}
          code={codeRef.current}
          myPlayerId={profile.id}
          myName={profile.name}
          myAvatar={profile.avatar}
          myFrame={profile.frame}
          soundOn={settings.sound}
          onExit={handleLeave}
          onRestart={() => void handleRestart()}
        />
      </div>
    )
  }

  if (stage === 'lobby' && lobby) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pt-2">
        <div className="rounded-3xl border border-orange-100 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-center gap-2">
            <span className="text-3xl">🥦</span>
            <h1 className="text-xl font-black text-gray-800">Комната игры</h1>
          </div>

          {/* Код комнаты */}
          <div className="mt-4 rounded-2xl bg-orange-50 p-4 text-center">
            <p className="text-xs font-bold uppercase tracking-wide text-gray-400">
              Код комнаты — передайте другу
            </p>
            <p className="mt-1 text-4xl font-black tracking-[0.3em] text-orange-500">{lobby.code}</p>
            <div className="mt-3 flex justify-center gap-2">
              <Button onClick={copyCode} variant="outline" size="sm" className="h-9">
                {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Скопировано' : 'Код'}
              </Button>
              <Button onClick={copyInviteLink} variant="outline" size="sm" className="h-9">
                {linkCopied ? <Check className="h-4 w-4 text-emerald-500" /> : <Link2 className="h-4 w-4" />}
                {linkCopied ? 'Ссылка скопирована' : 'Ссылка-приглашение'}
              </Button>
            </div>
          </div>

          {/* Игроки */}
          <div className="mt-4">
            <p className="flex items-center gap-1.5 text-sm font-bold text-gray-500">
              <Users className="h-4 w-4" /> Игроки ({lobby.players.length}/2)
            </p>
            <div className="mt-2 space-y-2">
              {lobby.players.map((p) => (
                <div
                  key={p.playerId}
                  className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2.5"
                >
                  <span className="text-2xl">{p.avatar}</span>
                  <span className="flex-1 truncate text-sm font-bold text-gray-700">
                    {p.name}
                    {p.playerId === profile.id && (
                      <span className="ml-1.5 text-xs font-semibold text-teal-600">(вы)</span>
                    )}
                  </span>
                  <span className="text-xs font-semibold text-gray-400">Слот {p.slot}</span>
                </div>
              ))}
              {lobby.players.length < 2 && (
                <div className="rounded-xl border border-dashed border-orange-200 px-3 py-2.5 text-center text-xs font-semibold text-gray-400">
                  Ждём второго игрока… код: {lobby.code}
                </div>
              )}
            </div>
          </div>

          {/* Юниты */}
          <div className="mt-3 rounded-xl bg-gray-50 px-3 py-2.5 text-xs font-semibold text-gray-500">
            {lobby.settings.courseEmoji} {lobby.settings.courseName} · {lobby.settings.unitTitles.join(', ')}
            <br />
            Волн: {lobby.settings.totalWaves} · {settingsSummary(lobby.settings)} · лимит лягухи: 30 000 ккал
          </div>

          {error && <p className="mt-3 text-center text-sm font-semibold text-rose-500">{error}</p>}

          <Button
            onClick={() => void handleStart()}
            disabled={busy || !connected}
            className="mt-4 h-12 w-full bg-teal-600 text-base font-bold hover:bg-teal-700"
          >
            {!connected ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Подключение…
              </>
            ) : (
              <>
                <Play className="h-5 w-5" /> Начать игру
              </>
            )}
          </Button>
          <p className="mt-2 text-center text-[11px] text-gray-400">
            Можно начать даже одному — друг присоединится по коду прямо во время игры
          </p>

          <Button onClick={handleLeave} variant="ghost" className="mt-2 h-10 w-full text-gray-400">
            <LogOut className="h-4 w-4" /> Выйти из комнаты
          </Button>
        </div>

        {/* Отсчёт поверх лобби */}
        {countdown !== null && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-white/80 backdrop-blur-sm">
            <span
              key={countdown}
              className="text-8xl font-black text-teal-600"
              style={{ animation: 'count-zoom 0.9s ease-out' }}
            >
              {countdown}
            </span>
          </div>
        )}
      </div>
    )
  }

  // ── Меню ──────────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto w-full max-w-md px-4 pt-2">
      {/* Заголовок с лягушкой */}
      <div className="rounded-3xl border border-orange-100 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          { }
          <img
            src="/broccoli/frog.png"
            alt="Лягуха Галлины"
            className="h-14 w-14 rounded-full border-2 border-[#D9B98A] bg-white object-cover"
          />
          <div>
            <h1 className="text-xl font-black leading-tight text-gray-800">
              <span className="text-emerald-600">броу</span>Галли диета{' '}
              <span className="text-orange-500">от Галлины</span>
            </h1>
            <p className="text-xs font-semibold text-gray-400">Кооперативная мини-игра · 2 игрока</p>
          </div>
        </div>

        <ul className="mt-4 space-y-1.5">
          {RULES.map((rule, i) => (
            <li key={i} className="flex items-start gap-2 text-xs font-semibold text-gray-600">
              <span className="text-sm">{rule.icon}</span>
              <span className="flex-1">{rule.text}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Источник слов: юниты курса или свои списки */}
      <div className="mt-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        {/* Переключатель источника слов */}
        <div className="flex gap-1 rounded-2xl bg-gray-100 p-1" role="tablist" aria-label="Источник слов для игры">
          <button
            role="tab"
            aria-selected={sourceMode === 'units'}
            onClick={() => setSourceMode('units')}
            className={`min-h-[40px] flex-1 rounded-xl px-3 py-1.5 text-sm font-bold transition ${
              sourceMode === 'units' ? 'bg-white text-teal-700 shadow' : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            📚 Из юнитов
          </button>
          <button
            role="tab"
            aria-selected={sourceMode === 'lists'}
            onClick={() => setSourceMode('lists')}
            className={`min-h-[40px] flex-1 rounded-xl px-3 py-1.5 text-sm font-bold transition ${
              sourceMode === 'lists' ? 'bg-white text-emerald-700 shadow' : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            🥦 Мои списки
          </button>
        </div>

        {sourceMode === 'units' && (
        <>
        <p className="mt-4 text-sm font-bold text-gray-700">1. Выберите курс</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(courses ?? []).map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setCourseId(c.id)
                setUnitIds([])
              }}
              className={`rounded-xl border px-3 py-1.5 text-sm font-bold transition ${
                courseId === c.id
                  ? 'border-teal-500 bg-teal-50 text-teal-700'
                  : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300'
              }`}
            >
              {c.emoji} {c.name}
            </button>
          ))}
          {!courses && (
            <span className="flex items-center gap-2 text-sm font-semibold text-gray-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Загружаем курсы…
            </span>
          )}
        </div>

        {selectedCourse && (
          <>
            <p className="mt-4 text-sm font-bold text-gray-700">2. Выберите юниты со словами</p>
            <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {selectedCourse.units.map((u) => {
                const checked = unitIds.includes(u.id)
                const disabled = u.wordsCount === 0
                return (
                  <button
                    key={u.id}
                    disabled={disabled}
                    onClick={() =>
                      setUnitIds((prev) =>
                        checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                      )
                    }
                    className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                      checked
                        ? 'border-teal-500 bg-teal-50'
                        : disabled
                          ? 'cursor-not-allowed border-gray-100 opacity-50'
                          : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <span
                      className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${
                        checked ? 'border-teal-500 bg-teal-500 text-white' : 'border-gray-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span className="flex-1 truncate text-sm font-semibold text-gray-700">
                      {u.title}
                    </span>
                    <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-black text-orange-600">
                      {u.wordsCount} слов
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="mt-3 flex items-center justify-between text-xs font-bold">
              <span className={selectedWords >= 5 ? 'text-emerald-600' : 'text-rose-500'}>
                Слов выбрано: {selectedWords} {selectedWords < 5 && '(нужно минимум 5)'}
              </span>
              <span className="text-gray-400">{unitIds.length} юнит(ов)</span>
            </div>
          </>
        )}
        </>
        )}

        {sourceMode === 'lists' && (
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-gray-700">Свои списки слов</p>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs font-bold text-teal-600 hover:bg-teal-50"
                onClick={() => {
                  setManagerEditId(null)
                  setManagerOpen(true)
                }}
              >
                <Settings2 className="h-3.5 w-3.5" /> Управление
              </Button>
            </div>

            <div className="nice-scroll mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {(lists ?? []).map((l) => {
                const checked = listIds.includes(l.id)
                return (
                  <button
                    key={l.id}
                    onClick={() => toggleList(l.id)}
                    aria-pressed={checked}
                    className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                      checked ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <span
                      className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${
                        checked ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span className="text-lg">{l.emoji}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-700">{l.name}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                        l.wordsCount < 5 ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {l.wordsCount} слов
                    </span>
                  </button>
                )
              })}
              {lists === null && (
                <span className="flex items-center gap-2 px-1 py-2 text-sm font-semibold text-gray-400">
                  <Loader2 className="h-4 w-4 animate-spin" /> Загружаем списки…
                </span>
              )}
              {lists !== null && lists.length === 0 && (
                <div className="rounded-xl border border-dashed border-orange-200 px-3 py-5 text-center">
                  <p className="text-xs font-semibold text-gray-400">
                    Нет своих списков. Создайте список слов или фразовых глаголов!
                  </p>
                  <Button
                    onClick={() => {
                      setManagerEditId('new')
                      setManagerOpen(true)
                    }}
                    size="sm"
                    className="mt-2 h-9 bg-teal-600 font-bold hover:bg-teal-700"
                  >
                    <Plus className="h-4 w-4" /> Создать список
                  </Button>
                </div>
              )}
            </div>

            {selectedLists.length > 0 && (
              <p
                className={`mt-2 text-xs font-bold ${
                  selectedListWords >= 5 ? 'text-emerald-600' : 'text-rose-500'
                }`}
              >
                Выбрано списков: {selectedLists.length} · слов суммарно: {selectedListWords}
                {selectedListWords < 5 && ' — нужно минимум 5'}
              </p>
            )}
            <p className="mt-1.5 text-[11px] leading-snug text-gray-400">
              Можно выбрать несколько списков — слова смешаются в общий пул. Свои слова вместо фраз из юнита или вместе с ними
            </p>
          </div>
        )}

        {/* Режим сложности: 3 пресета + «свой» с тонкой подстройкой */}
        <div className="mt-4 rounded-2xl border border-orange-100 bg-orange-50/60 p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-gray-700">Сложность</p>
            {gameCfg.difficulty === 'custom' && (
              <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-black text-purple-700">
                свой режим
              </span>
            )}
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {DIFFICULTY_LABELS.map((d) => (
              <button
                key={d.id}
                onClick={() => applyPreset(d.id)}
                aria-pressed={gameCfg.difficulty === d.id}
                className={`rounded-xl border px-1 py-2 text-xs font-bold transition ${
                  gameCfg.difficulty === d.id
                    ? 'border-teal-500 bg-white text-teal-700 shadow-sm'
                    : 'border-transparent bg-white/70 text-gray-400 hover:text-gray-600'
                }`}
              >
                <span className="mr-0.5">{d.icon}</span>
                {d.label}
              </button>
            ))}
          </div>

          {/* Свободный ввод: кламп только при blur/Enter — печатать можно что угодно */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <CfgNumberField
              label="Слов в волне (3–20)"
              value={gameCfg.wordsPerWave}
              min={3}
              max={20}
              fallback={6}
              ariaLabel="Количество слов в волне"
              onCommit={(n) => patchCfg({ wordsPerWave: n })}
            />
            <CfgNumberField
              label="Волн всего (3–30)"
              value={gameCfg.totalWaves}
              min={3}
              max={30}
              fallback={10}
              ariaLabel="Общее количество волн в игре"
              onCommit={(n) => patchCfg({ totalWaves: n })}
            />
            <CfgNumberField
              label="Время до центра, с (5–90)"
              value={gameCfg.baseTravelSec}
              min={5}
              max={90}
              fallback={15}
              ariaLabel="Время, за которое слово первой волны доезжает до центра, секунд"
              onCommit={(n) => patchCfg({ baseTravelSec: n })}
            />
            <CfgNumberField
              label="Ускорение волн, % (0–40)"
              value={gameCfg.speedupPercent}
              min={0}
              max={40}
              fallback={10}
              ariaLabel="На сколько процентов каждая следующая волна быстрее"
              onCommit={(n) => patchCfg({ speedupPercent: n })}
            />
            <div className="col-span-2 space-y-1">
              <Label className="text-[11px] font-bold text-gray-500">Дорожек (конвееров)</Label>
              <div className="flex gap-1.5">
                {[2, 4, 6].map((n) => (
                  <button
                    key={n}
                    onClick={() => patchCfg({ lanes: n })}
                    aria-pressed={gameCfg.lanes === n}
                    className={`h-10 flex-1 rounded-2xl border text-sm font-black transition ${
                      gameCfg.lanes === n
                        ? 'border-teal-500 bg-white text-teal-700 shadow-sm'
                        : 'border-gray-200 bg-white/70 text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="mt-2 text-[11px] leading-snug text-gray-500">
            Время до центра — за сколько секунд булочка первой волны доехала бы до лягухи;
            каждая следующая волна быстрее на «Ускорение»%. Пресеты подставят готовые значения,
            «Свой» — задайте свой баланс.
          </p>
        </div>

        {error && <p className="mt-3 text-center text-sm font-semibold text-rose-500">{error}</p>}

        <Button
          onClick={() => void handleCreate()}
          disabled={
            busy ||
            (sourceMode === 'units'
              ? unitIds.length === 0 || selectedWords < 5
              : listIds.length === 0 || selectedListWords < 5)
          }
          className="mt-3 h-12 w-full bg-teal-600 text-base font-bold hover:bg-teal-700"
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <>
              <Carrot className="h-5 w-5" /> Создать комнату
            </>
          )}
        </Button>
      </div>

      {/* Вход по коду */}
      <div className="mt-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <p className="text-sm font-bold text-gray-700">Присоединиться к другу</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void doJoin(joinCode)
          }}
          className="mt-2 flex gap-2"
        >
          <Input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="КОД"
            aria-label="Код комнаты"
            className="h-12 flex-1 text-center text-xl font-black tracking-[0.25em]"
          />
          <Button
            type="submit"
            disabled={busy || joinCode.length < 3}
            className="h-12 bg-orange-500 px-5 font-bold hover:bg-orange-600"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Войти'}
          </Button>
        </form>
      </div>

      {/* Управление своими списками слов */}
      <BroccoliListManager
        open={managerOpen}
        onOpenChange={(o) => {
          setManagerOpen(o)
          if (!o) setManagerEditId(null)
        }}
        lists={lists}
        editingId={managerEditId}
        onEdit={setManagerEditId}
        onSaved={handleListSaved}
        onDeleted={handleListDeleted}
      />
    </div>
  )
}
