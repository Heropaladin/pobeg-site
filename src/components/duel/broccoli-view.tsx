'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BroccoliMatch } from './broccoli-match'
import { BroccoliClient, type BroccoliLobby } from '@/lib/broccoli-client'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import type { CourseWithUnits } from '@/lib/types'
import { Carrot, Check, Copy, Link2, Loader2, LogOut, Play, Users } from 'lucide-react'

// ─── БРОкколи диета от Галлины: кооп-мини-игра на 2 игрока ──────────────────

type Stage = 'menu' | 'lobby' | 'match'

interface BroccoliViewProps {
  onBusyChange: (busy: boolean) => void
}

const RULES = [
  { icon: '🥐', text: 'По конвеерам к лягушке едет выпечка с иностранными словами' },
  { icon: '⌨️', text: 'Введите перевод слова — булочка превращается в БРОкколи' },
  { icon: '🐸', text: 'Доехала булочка? Лягуха съедает её и получает 1000 ккал' },
  { icon: '🚨', text: '30 000 ккал — ожирение и проигрыш. Переживите все волны!' },
]

export function BroccoliView({ onBusyChange }: BroccoliViewProps) {
  const profile = usePlayer((s) => s.profile)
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

  stageRef.current = stage

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = new BroccoliClient()
      clientRef.current.connect(
        () => setConnected(true),
        () => setConnected(false),
      )
    }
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
      await client.join(code, { id: profile.id, name: profile.name, avatar: profile.avatar })
      codeRef.current = code
      setStage('lobby')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти в комнату')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreate() {
    if (unitIds.length === 0) {
      setError('Выберите хотя бы один юнит со словами')
      return
    }
    setError('')
    setBusy(true)
    try {
      const client = getClient()
      const { code } = await client.create(unitIds, {
        id: profile.id,
        name: profile.name,
        avatar: profile.avatar,
      })
      codeRef.current = code
      setStage('lobby')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату')
    } finally {
      setBusy(false)
    }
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
              <span className="text-emerald-600">🥦</span> БРОкколи диета от Галлины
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
            Волн: {lobby.settings.totalWaves} · Лимит лягухи: 30 000 ккал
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
              <span className="text-emerald-600">БРО</span>кколи диета{' '}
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

      {/* Выбор юнитов */}
      <div className="mt-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <p className="text-sm font-bold text-gray-700">1. Выберите курс</p>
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

        {error && <p className="mt-3 text-center text-sm font-semibold text-rose-500">{error}</p>}

        <Button
          onClick={() => void handleCreate()}
          disabled={busy || unitIds.length === 0 || selectedWords < 5}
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
    </div>
  )
}
