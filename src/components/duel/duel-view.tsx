'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { QuizSetupFields } from './quiz-setup-fields'
import { DuelMatch } from './duel-match'
import { api, distributionToPayload } from '@/lib/api'
import { DuelClient, type DuelResults, type LobbyState, type OpponentProgress } from '@/lib/duel-client'
import { usePlayer } from '@/lib/player'
import { sfx } from '@/lib/sound'
import { TOPIC_ICONS, TOPIC_LABELS, type CourseWithUnits, type QuestionTopic } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { Copy, Loader2, LogOut, Swords, UserPlus, Users } from 'lucide-react'

type Stage = 'menu' | 'lobby' | 'match' | 'results'

interface DuelViewProps {
  onBusyChange: (busy: boolean) => void
}

export function DuelView({ onBusyChange }: DuelViewProps) {
  const profile = usePlayer((s) => s.profile)
  const settings = usePlayer((s) => s.settings)
  const registerDuel = usePlayer((s) => s.registerDuel)
  const { toast } = useToast()

  const clientRef = useRef<DuelClient | null>(null)
  const mySlotRef = useRef<1 | 2>(1)
  const registeredResultsRef = useRef<string | null>(null)
  const soundRef = useRef(settings.sound)
  soundRef.current = settings.sound

  const [stage, setStage] = useState<Stage>('menu')
  const [connected, setConnected] = useState(false)
  const [courses, setCourses] = useState<CourseWithUnits[] | null>(null)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)

  // Настройки новой дуэли
  const [courseId, setCourseId] = useState('')
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [total, setTotal] = useState(settings.duelQuestions)
  const [time, setTime] = useState(settings.duelTime)
  const [dist, setDist] = useState<Partial<Record<QuestionTopic, number>>>({})

  const [lobby, setLobby] = useState<LobbyState | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [matchQuestions, setMatchQuestions] = useState<{ q: import('@/lib/duel-client').DuelQuestion; startedAt: number } | null>(null)
  const [oppProgress, setOppProgress] = useState<OpponentProgress>({ index: 0, score: 0, correctCount: 0, finished: false })
  const [results, setResults] = useState<DuelResults | null>(null)

  useEffect(() => {
    onBusyChange(stage === 'lobby' || stage === 'match')
  }, [stage, onBusyChange])

  useEffect(() => {
    let alive = true
    api
      .getCourses()
      .then((res) => {
        if (alive) setCourses(res.courses)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  // Инициализация socket-клиента и подписки
  useEffect(() => {
    const client = new DuelClient()
    clientRef.current = client
    client.connect(
      () => setConnected(true),
      () => setConnected(false),
    )

    const onLobby = (data: unknown) => {
      const d = data as { room: LobbyState }
      setLobby(d.room)
      setCountdown(null)
      setStage((s) => (s === 'menu' ? 'lobby' : s))
    }
    const onCountdown = (data: unknown) => {
      const d = data as { seconds: number }
      setCountdown(d.seconds)
      if (soundRef.current) sfx.countdown()
    }
    const onStart = (data: unknown) => {
      const d = data as { questions: import('@/lib/duel-client').DuelQuestion[]; startedAt: number }
      setCountdown(null)
      setOppProgress({ index: 0, score: 0, correctCount: 0, finished: false })
      setMatchQuestions({ q: d.questions, startedAt: d.startedAt })
      setStage('match')
      if (soundRef.current) sfx.start()
    }
    const onOppProgress = (data: unknown) => {
      setOppProgress(data as OpponentProgress)
    }
    const onOppFinished = (data: unknown) => {
      const d = data as OpponentProgress
      setOppProgress((p) => ({ ...p, ...d, finished: true }))
    }
    const onResults = (data: unknown) => {
      const d = data as DuelResults
      setResults(d)
      setMatchQuestions(null)
      setCountdown(null)
      setStage('results')
      if (soundRef.current) sfx.finish()
    }
    const onOppLeft = (data: unknown) => {
      const d = data as { reason: string }
      toast({ title: d.reason || 'Соперник покинул дуэль' })
    }

    client.on('duel:lobby', onLobby)
    client.on('duel:countdown', onCountdown)
    client.on('duel:start', onStart)
    client.on('duel:opponentProgress', onOppProgress)
    client.on('duel:opponentFinished', onOppFinished)
    client.on('duel:results', onResults)
    client.on('duel:opponentLeft', onOppLeft)

    return () => {
      client.off('duel:lobby', onLobby)
      client.off('duel:countdown', onCountdown)
      client.off('duel:start', onStart)
      client.off('duel:opponentProgress', onOppProgress)
      client.off('duel:opponentFinished', onOppFinished)
      client.off('duel:results', onResults)
      client.off('duel:opponentLeft', onOppLeft)
      client.disconnect()
    }
  }, [])

  // Регистрируем результат дуэли в профиле (один раз)
  useEffect(() => {
    if (!results) return
    const key = `${results.players.map((p) => p.playerId).join('-')}-${results.winnerSlot}`
    if (registeredResultsRef.current === key) return
    registeredResultsRef.current = key
    const mySlot = mySlotRef.current
    const won = results.winnerSlot === (mySlot === 1 ? 'p1' : 'p2')
    registerDuel(won)
  }, [results])

  const player = { id: profile.id, name: profile.name, avatar: profile.avatar }

  const handleCreate = async () => {
    if (!unitIds.length) {
      toast({ title: 'Выберите хотя бы один юнит' })
      return
    }
    setActionBusy(true)
    try {
      const course = courses?.find((c) => c.id === courseId)
      const selectedUnits = (course?.units ?? []).filter((u) => unitIds.includes(u.id))
      const { code } = await clientRef.current!.create(
        {
          courseId,
          unitIds,
          totalQuestions: total,
          timePerQuestion: time,
          distribution: distributionToPayload(dist),
        },
        player,
      )
      mySlotRef.current = 1
      setLobby({
        code,
        status: 'WAITING',
        settings: {
          courseName: course?.name ?? 'Курс',
          courseEmoji: course?.emoji ?? '🌍',
          unitTitles: selectedUnits.map((u) => u.title),
          totalQuestions: total,
          timePerQuestion: time,
        },
        players: [{ slot: 1, name: profile.name, avatar: profile.avatar }],
      })
      setCountdown(null)
      setMatchQuestions(null)
      setResults(null)
      setStage('lobby')
      setWizardOpen(false)
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось создать дуэль', variant: 'destructive' })
    } finally {
      setActionBusy(false)
    }
  }

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase()
    if (code.length < 3) {
      setJoinError('Введите код дуэли')
      return
    }
    setActionBusy(true)
    setJoinError('')
    try {
      await clientRef.current!.join(code, player)
      mySlotRef.current = 2
      setLobby((prev) =>
        prev && prev.code === code
          ? prev
          : {
              code,
              status: 'WAITING',
              settings: { courseName: '…', courseEmoji: '🌍', unitTitles: [], totalQuestions: 0, timePerQuestion: settings.duelTime },
              players: [{ slot: 2, name: profile.name, avatar: profile.avatar }],
            },
      )
      setStage('lobby')
    } catch (e) {
      setJoinError(e instanceof Error ? e.message : 'Не удалось присоединиться')
    } finally {
      setActionBusy(false)
    }
  }

  const leaveRoom = useCallback(() => {
    if (lobby) clientRef.current?.leave(lobby.code, profile.id)
    setLobby(null)
    setMatchQuestions(null)
    setResults(null)
    setCountdown(null)
    setStage('menu')
  }, [lobby, profile.id])

  const backToMenu = useCallback(() => {
    setLobby(null)
    setMatchQuestions(null)
    setResults(null)
    setCountdown(null)
    setStage('menu')
  }, [])

  const course = courses?.find((c) => c.id === courseId)

  // ═══ МАТЧ ═══
  if (stage === 'match' && lobby && matchQuestions) {
    const opponentPlayer = lobby.players.find((p) => p.slot !== mySlotRef.current) ?? { name: 'Соперник', avatar: '🎯' }
    return (
      <DuelMatch
        questions={matchQuestions.q}
        settings={lobby.settings}
        startedAt={matchQuestions.startedAt}
        me={{ name: profile.name, avatar: profile.avatar }}
        opponent={{ name: opponentPlayer.name, avatar: opponentPlayer.avatar }}
        oppProgress={oppProgress}
        soundOn={settings.sound}
        speechRate={settings.speechRate}
        onAnswer={(idx, answer) => clientRef.current!.answer(lobby.code, profile.id, idx, answer)}
        onTimeout={(idx) => clientRef.current!.timeout(lobby.code, profile.id, idx)}
        onLeave={leaveRoom}
      />
    )
  }

  // ═══ РЕЗУЛЬТАТЫ ═══
  if (stage === 'results' && results) {
    return <ResultsScreen results={results} mySlot={mySlotRef.current} onExit={backToMenu} />
  }

  // ═══ ЛОББИ ═══
  if (stage === 'lobby' && lobby) {
    const opponent = lobby.players.find((p) => p.slot !== mySlotRef.current)
    return (
      <div className="mx-auto max-w-md px-4 pb-6">
        <div className="rounded-3xl border border-orange-100 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <h1 className="text-lg font-black uppercase tracking-wide text-gray-500">Код дуэли</h1>
          <div className="mt-2 select-all text-5xl font-black tracking-[0.35em] text-teal-600">{lobby.code}</div>
          <Button
            variant="outline"
            onClick={() => {
              void navigator.clipboard?.writeText(lobby.code)
              toast({ title: 'Код скопирован' })
            }}
            className="mt-3 rounded-full font-bold"
          >
            <Copy className="mr-1 h-4 w-4" /> Копировать код
          </Button>

          {lobby.settings.totalQuestions > 0 && (
            <p className="mt-3 text-xs font-bold text-gray-400">
              {lobby.settings.courseEmoji} {lobby.settings.courseName} · {lobby.settings.totalQuestions} вопросов ·{' '}
              {lobby.settings.timePerQuestion}с на вопрос
              {lobby.settings.unitTitles.length ? ` · ${lobby.settings.unitTitles.length} юн.` : ''}
            </p>
          )}

          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-center gap-3">
              <span className="text-3xl" aria-hidden>
                {lobby.players.find((p) => p.slot === mySlotRef.current)?.avatar ?? profile.avatar}
              </span>
              <div className="text-left">
                <div className="font-black text-gray-900">
                  {lobby.players.find((p) => p.slot === mySlotRef.current)?.name ?? profile.name}{' '}
                  <span className="text-xs font-bold text-orange-400">(вы)</span>
                </div>
                <div className="text-xs text-gray-400">готов</div>
              </div>
            </div>

            <div className="h-px bg-orange-100" />

            {opponent ? (
              <div className="flex items-center justify-center gap-3">
                <span className="text-3xl" aria-hidden>
                  {opponent.avatar}
                </span>
                <div className="text-left">
                  <div className="font-black text-gray-900">{opponent.name}</div>
                  <div className="text-xs text-teal-500">подключился!</div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-3 text-gray-400">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span className="font-bold">Ожидание соперника…</span>
              </div>
            )}
          </div>

          <p className="mt-4 rounded-2xl bg-orange-50 p-3 text-xs font-semibold text-gray-500">
            Отправьте код другу. Как только он введёт код — дуэль начнётся автоматически с обратным отсчётом. Вопросы у обоих
            игроков одинаковые!
          </p>

          <Button onClick={leaveRoom} variant="ghost" className="mt-3 rounded-full font-bold text-gray-400">
            <LogOut className="mr-1 h-4 w-4" /> Отменить дуэль
          </Button>
        </div>

        {/* Обратный отсчёт */}
        {countdown !== null && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 backdrop-blur-sm">
            <div className="grid h-32 w-32 animate-ping place-items-center rounded-full bg-teal-500 text-6xl font-black text-white shadow-2xl">
              {countdown}
            </div>
          </div>
        )}
      </div>
    )
  }

  // ═══ МЕНЮ / МАСТЕР ═══
  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">⚔️ Дуэли</h1>
        <p className="text-sm text-gray-500">Одинаковые вопросы, живой счёт, победа за быстрейшего</p>
        <p className={`mt-1 text-xs font-bold ${connected ? 'text-teal-500' : 'text-orange-400'}`}>
          {connected ? '● сервер дуэлей на связи' : '○ подключение к серверу дуэлей…'}
        </p>
      </div>

      {!wizardOpen ? (
        <div className="space-y-3">
          <button
            onClick={() => setWizardOpen(true)}
            className="w-full rounded-3xl border-2 border-teal-100 bg-white p-6 text-left shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)] transition hover:-translate-y-0.5 hover:border-teal-300"
          >
            <div className="flex items-center gap-4">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-teal-500 text-white shadow-lg">
                <Swords className="h-7 w-7" />
              </span>
              <div>
                <div className="text-lg font-black text-gray-900">Создать дуэль</div>
                <div className="text-sm text-gray-500">Выберите курс, юниты и темы — получите код для друга</div>
              </div>
            </div>
          </button>

          <div className="rounded-3xl border-2 border-orange-100 bg-white p-6 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
            <div className="mb-3 flex items-center gap-4">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-orange-500 text-white shadow-lg">
                <UserPlus className="h-7 w-7" />
              </span>
              <div>
                <div className="text-lg font-black text-gray-900">Присоединиться к дуэли</div>
                <div className="text-sm text-gray-500">Введите код из 4 символов</div>
              </div>
            </div>
            <div className="flex gap-2">
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 4))}
                placeholder="A1B2"
                className="h-12 flex-1 rounded-2xl border-2 border-orange-100 text-center text-2xl font-black uppercase tracking-[0.3em]"
                onKeyDown={(e) => e.key === 'Enter' && void handleJoin()}
              />
              <Button
                onClick={() => void handleJoin()}
                disabled={actionBusy || joinCode.trim().length < 4}
                className="h-12 rounded-2xl bg-orange-500 px-6 font-black hover:bg-orange-600"
              >
                {actionBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'В бой!'}
              </Button>
            </div>
            {joinError && <p className="mt-2 text-sm font-bold text-red-500">{joinError}</p>}
          </div>

          <div className="rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
            <div className="mb-1 flex items-center gap-1 font-black">
              <Users className="h-4 w-4" /> Как это работает
            </div>
            Создатель дуэли выбирает юниты и раскладку по темам (например, 5 лексики + 5 грамматики + 5 аудирования).
            Сервер генерирует <b>одинаковый</b> набор вопросов для обоих игроков. Каждый отвечает в своём темпе, прогресс и
            счёт соперника видны в реальном времени. 100 очков за верный ответ + бонус за скорость.
          </div>
        </div>
      ) : (
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)] sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-black text-gray-900">Новая дуэль</h2>
            <Button variant="ghost" onClick={() => setWizardOpen(false)} className="rounded-full text-gray-400">
              Отмена
            </Button>
          </div>
          <QuizSetupFields
            courses={courses}
            courseId={courseId}
            onCourseChange={(id) => {
              setCourseId(id)
              setUnitIds([])
            }}
            unitIds={unitIds}
            onToggleUnit={(id) => setUnitIds((prev) => (prev.includes(id) ? prev.filter((u) => u !== id) : [...prev, id]))}
            onSelectAllUnits={(ids) => setUnitIds(ids)}
            total={total}
            onTotalChange={setTotal}
            totalOptions={[5, 10, 15, 20, 30]}
            totalLabel="Сколько вопросов в дуэли"
            distribution={dist}
            onDistributionChange={setDist}
          />

          <div className="mt-5 space-y-1.5">
            <Label className="font-bold text-gray-700">Время на вопрос</Label>
            <div className="flex flex-wrap gap-2">
              {[10, 15, 20, 30].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setTime(n)
                    usePlayer.getState().updateSettings({ duelTime: n })
                  }}
                  className={`h-11 min-w-16 rounded-full border-2 px-4 font-black transition ${
                    time === n
                      ? 'border-teal-500 bg-teal-500 text-white'
                      : 'border-orange-100 bg-white text-gray-700 hover:border-teal-300'
                  }`}
                >
                  {n}с
                </button>
              ))}
            </div>
          </div>

          <Button
            onClick={() => void handleCreate()}
            disabled={actionBusy || !unitIds.length || !connected}
            className="mt-5 h-14 w-full rounded-2xl bg-orange-500 text-lg font-black shadow-lg shadow-orange-200 hover:bg-orange-600 disabled:opacity-50"
          >
            {actionBusy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Swords className="mr-2 h-5 w-5" />}
            {actionBusy ? 'Готовим вопросы…' : 'Создать дуэль и получить код'}
          </Button>
          {course && (
            <p className="mt-2 text-center text-xs text-gray-400">
              Дуэль по курсу {course.emoji} {course.name}. Соперник присоединится по коду.
            </p>
          )}
        </div>
      )}

      {/* Обратный отсчёт поверх всего */}
      {countdown !== null && stage !== 'menu' && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 backdrop-blur-sm">
          <div className="grid h-32 w-32 place-items-center rounded-full bg-teal-500 text-6xl font-black text-white shadow-2xl">
            {countdown}
          </div>
        </div>
      )}
    </div>
  )
}

function ResultsScreen({ results, mySlot, onExit }: { results: DuelResults; mySlot: 1 | 2; onExit: () => void }) {
  const me = results.players.find((p) => p.slot === mySlot)
  const opp = results.players.find((p) => p.slot !== mySlot)
  const tie = results.winnerSlot === 'tie'
  const won = results.winnerSlot === (mySlot === 1 ? 'p1' : 'p2')

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="rounded-3xl border border-orange-100 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        <div className="text-6xl" aria-hidden>
          {tie ? '🤝' : won ? '🏆' : '😓'}
        </div>
        <h1 className={`mt-2 text-3xl font-black ${tie ? 'text-gray-700' : won ? 'text-teal-600' : 'text-orange-500'}`}>
          {tie ? 'Ничья!' : won ? 'Победа!' : 'Поражение'}
        </h1>
        {results.forfeit && <p className="mt-1 text-sm font-bold text-gray-400">Соперник покинул дуэль</p>}

        <div className="mt-4 flex items-center justify-center gap-6">
          <div className="text-center">
            <div className="text-3xl" aria-hidden>
              {me?.avatar}
            </div>
            <div className="mt-1 text-2xl font-black text-orange-500">{me?.score ?? 0}</div>
            <div className="text-xs font-bold text-gray-400">
              {me?.name} · {me?.correctCount ?? 0}/{results.settings.totalQuestions}
            </div>
          </div>
          <div className="text-xl font-black text-gray-300">vs</div>
          <div className="text-center">
            <div className="text-3xl" aria-hidden>
              {opp?.avatar}
            </div>
            <div className="mt-1 text-2xl font-black text-teal-500">{opp?.score ?? 0}</div>
            <div className="text-xs font-bold text-gray-400">
              {opp?.name} · {opp?.correctCount ?? 0}/{results.settings.totalQuestions}
            </div>
          </div>
        </div>

        <div className="mt-5 text-left">
          <h3 className="mb-2 text-sm font-black uppercase tracking-wide text-gray-500">Ход дуэли</h3>
          <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
            {results.summary.map((row) => {
              const mine = mySlot === 1 ? row.p1 : row.p2
              const theirs = mySlot === 1 ? row.p2 : row.p1
              const topic = row.topic as QuestionTopic
              return (
                <div key={row.index} className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-sm">
                  <span className="shrink-0" aria-hidden>
                    {TOPIC_ICONS[topic] ?? '❓'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-gray-700" title={row.prompt}>
                    {row.prompt}
                  </span>
                  <span className="shrink-0 text-xs font-bold text-gray-400">{TOPIC_LABELS[topic] ?? row.topic}</span>
                  <span className={`shrink-0 font-black ${mine?.correct ? 'text-teal-500' : 'text-red-400'}`}>
                    {mine?.correct ? '✓' : '✗'}
                  </span>
                  <span className={`shrink-0 font-black ${theirs?.correct ? 'text-teal-500' : 'text-red-400'}`}>
                    {theirs?.correct ? '✓' : '✗'}
                  </span>
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-gray-400">✓ — верно. Первый значок — вы, второй — соперник.</p>
        </div>

        <Button onClick={onExit} className="mt-5 h-12 w-full max-w-xs rounded-full bg-teal-500 font-black hover:bg-teal-600">
          В меню дуэлей
        </Button>
      </div>
    </div>
  )
}
