'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { QuizSetupFields } from './quiz-setup-fields'
import { DuelMatch } from './duel-match'
import { GameLogo } from './game-logo'
import { PlayerAvatar, AvatarView } from './player-avatar'
import { api, distributionToPayload } from '@/lib/api'
import { DuelClient, type DuelResults, type LobbyState, type OpponentProgress } from '@/lib/duel-client'
import { headToHead, pluralRu, usePlayer } from '@/lib/player'
import { refreshServerStatsRetried } from '@/lib/xp-sync'
import { sfx } from '@/lib/sound'
import { emotesForPlayer, FX_STYLES, isImageAvatar, WAGER_OPTIONS } from '@/lib/shop'
import { TOPIC_ICONS, TOPIC_LABELS, type CourseWithUnits, type QuestionTopic } from '@/lib/types'
import { promoWinsNeeded, rankChangeMessage, rankIndexOf, rankShortName, type RankedState } from '@/lib/ranked'
import { formatAnswer } from '@/lib/utils'
import { useActivity } from '@/lib/use-activity' // Task 2-b: активность для списка друзей
import { RankBadge, RankProgress } from './rank-badge'
import { useToast } from '@/hooks/use-toast'
import { useMounted } from '@/lib/use-mounted'
import type { RivalryRivalDto } from '@/lib/server/rivalry'
import { Check, Copy, Link2, Loader2, LogOut, RefreshCw, Save, Swords, UserPlus, Users } from 'lucide-react'

type Stage = 'menu' | 'lobby' | 'match' | 'results'

interface DuelViewProps {
  onBusyChange: (busy: boolean) => void
}

interface IncomingEmote {
  emoji: string
  from: string
  at: number
}

// Баннер соперничества в лобби: дневной счёт побед/поражений с этим соперником,
// желанные бипки за текущий 7-дневный цикл и сколько дней осталось до раздачи булочки.
// Для первой дуэли с этим игроком — вводная строка (цикл начнётся с этой дуэли).
function RivalryLobbyBanner({ opponentId, opponentName }: { opponentId: string; opponentName: string }) {
  const mounted = useMounted()
  const profileId = usePlayer((s) => s.profile.id)
  // setState только внутри асинхронных колбэков — без синхронных вызовов в эффекте
  const [banner, setBanner] = useState<{ loaded: boolean; rival: RivalryRivalDto | null }>({
    loaded: false,
    rival: null,
  })

  useEffect(() => {
    if (!mounted) return
    let alive = true
    api
      .getRivalry(profileId)
      .then((res) => {
        if (!alive) return
        setBanner({
          loaded: true,
          rival: res.rivals.find((r) => r.playerId === opponentId) ?? null,
        })
      })
      .catch(() => {
        if (alive) setBanner({ loaded: true, rival: null })
      })
    return () => {
      alive = false
    }
  }, [mounted, profileId, opponentId])

  const rival = banner.rival
  if (!banner.loaded) return null

  // Первая дуэль с этим игроком: истории ещё нет — покажем правила гонки
  if (!rival) {
    return (
      <div className="mt-3 rounded-2xl border border-purple-100 bg-purple-50/60 px-3 py-2.5 text-left">
        <div className="text-xs font-black text-purple-900">
          ⚔️ Первая дуэль с {opponentName} — начнётся 7-дневный цикл за булочку Галлины
        </div>
        <p className="mt-1 text-[10px] font-semibold leading-snug text-purple-500">
          Каждый день: кто одержит больше побед — получает желанную бипку ⚡. Итог цикла: у кого больше бипок — булочка и
          желание.
        </p>
      </div>
    )
  }

  const iLead = rival.myCycleBeeps > rival.rivalCycleBeeps
  const rivalLeads = rival.rivalCycleBeeps > rival.myCycleBeeps
  return (
    <div className="mt-3 rounded-2xl border border-purple-100 bg-purple-50/60 px-3 py-2.5 text-left">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-black text-purple-900">
        <span>
          ⚔️ Сегодня против {rival.name}:{' '}
          <span className="text-teal-600">{rival.todayWins} поб.</span>{' '}
          <span className="text-rose-500">· {rival.todayLosses} пор.</span>
        </span>
        <span>
          ⚡ бипки за цикл: {rival.myCycleBeeps}–{rival.rivalCycleBeeps}
          {iLead && <span className="text-teal-600"> (вы впереди)</span>}
          {rivalLeads && <span className="text-rose-500"> (соперник впереди)</span>}
        </span>
        <span>🥐 до булочки: {rival.cycleDaysLeft} дн. · выиграно {rival.myBuns}–{rival.rivalBuns}</span>
      </div>
      <p className="mt-1 text-[10px] font-semibold leading-snug text-purple-500">
        Лидер дня получает желанную бипку; через 7 дней с первой дуэли больше бипок — булочка Галлины с желанием
      </p>
    </div>
  )
}

export function DuelView({ onBusyChange }: DuelViewProps) {
  const profile = usePlayer((s) => s.profile)
  // Task 2-b: пока открыта вкладка дуэлей, друзья видят активность «играет дуэль»
  useActivity('duel', 'играет дуэль')
  const settings = usePlayer((s) => s.settings)
  const updateSettings = usePlayer((s) => s.updateSettings)
  const registerDuel = usePlayer((s) => s.registerDuel)
  const addHistory = usePlayer((s) => s.addHistory)
  const addMistakes = usePlayer((s) => s.addMistakes)
  const updateProfile = usePlayer((s) => s.updateProfile)
  const { toast } = useToast()

  const clientRef = useRef<DuelClient | null>(null)
  const mySlotRef = useRef<1 | 2>(1)
  const registeredResultsRef = useRef<string | null>(null)
  const lobbyCodeRef = useRef<string>('')
  const soundRef = useRef(settings.sound)
  soundRef.current = settings.sound

  const [stage, setStage] = useState<Stage>('menu')
  const [connected, setConnected] = useState(false)
  const [courses, setCourses] = useState<CourseWithUnits[] | null>(null)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [nick, setNick] = useState(profile.name)
  const [incomingEmote, setIncomingEmote] = useState<IncomingEmote | null>(null)

  // Настройки новой дуэли — восстанавливаем последний выбор (не вводить заново)
  const savedSetup = settings.duelSetup
  const [courseId, setCourseId] = useState(savedSetup.courseId)
  const [unitIds, setUnitIds] = useState<string[]>(savedSetup.unitIds)
  const [total, setTotal] = useState(savedSetup.total || settings.duelQuestions)
  const [time, setTime] = useState(savedSetup.time || settings.duelTime)
  const [dist, setDist] = useState<Partial<Record<QuestionTopic, number>>>(savedSetup.dist ?? {})
  const [wager, setWager] = useState(savedSetup.wager ?? 0)
  const pendingJoinRef = useRef<string>('')

  const [lobby, setLobby] = useState<LobbyState | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [matchQuestions, setMatchQuestions] = useState<{ q: import('@/lib/duel-client').DuelQuestion[]; startedAt: number } | null>(null)
  const [oppProgress, setOppProgress] = useState<OpponentProgress>({ index: 0, score: 0, correctCount: 0, finished: false })
  const [results, setResults] = useState<DuelResults | null>(null)
  const [rematchBusy, setRematchBusy] = useState(false)
  const [lobbyNick, setLobbyNick] = useState('')
  // Снимок ранга до начисления LP за дуэль (для «+N LP» на экране итогов)
  const [rankedBefore, setRankedBefore] = useState<RankedState | null>(null)

  // Всего вопросов в выбранных юнитах — для кнопки «Все N» (взять всё одним кликом)
  const maxAvailable = useMemo(() => {
    const course = courses?.find((c) => c.id === courseId)
    if (!course || !unitIds.length) return 0
    return course.units
      .filter((u) => unitIds.includes(u.id))
      .reduce((acc, u) => acc + u.questionsCount, 0)
  }, [courses, courseId, unitIds])

  useEffect(() => {
    onBusyChange(stage === 'lobby' || stage === 'match')
  }, [stage, onBusyChange])

  // Синхронизация кошелька с сервером при открытии вкладки дуэлей.
  // Ретраи раз в секунду + честная плашка «нет связи»: молча проглатывать
  // сбой нельзя — игрок должен видеть, что кошелёк ещё не подтверждён.
  useEffect(() => {
    if (!profile.id) return // профиль ещё гидратируется из localStorage
    void refreshServerStatsRetried(8).catch(() => {
      toast({ title: 'Нет связи с сервером', description: 'Кошелёк обновится автоматически, как только связь появится.' })
    })
     
  }, [])

  // Приглашение по ссылке: /?duel=КОД — сразу открываем подключение к дуэли
  useEffect(() => {
    if (typeof window === 'undefined') return
    const code = new URLSearchParams(window.location.search).get('duel')
    if (!code) return
    pendingJoinRef.current = code.trim().toUpperCase().slice(0, 4)
    setJoinCode(pendingJoinRef.current)
    window.history.replaceState({}, '', window.location.pathname)
  }, [])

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

  // Курсы загрузились: проверяем сохранённые настройки на актуальность
  // (курс могли удалить, в юнитах могли закончиться вопросы)
  useEffect(() => {
    if (!courses) return
    const saved = usePlayer.getState().settings.duelSetup
    if (!saved.courseId) return // ничего не сохранено — выберет сам
    const course = courses.find((c) => c.id === saved.courseId)
    if (!course) {
      if (courses.length > 0) {
        setCourseId(courses[0].id)
        setUnitIds([])
      }
      return
    }
    const valid = new Set(course.units.filter((u) => u.questionsCount > 0).map((u) => u.id))
    const kept = saved.unitIds.filter((id) => valid.has(id))
    if (kept.length !== saved.unitIds.length) setUnitIds(kept)
    // Итоговое количество не должно превышать доступное в выбранных юнитах
    const keptAvail = course.units
      .filter((u) => kept.includes(u.id))
      .reduce((acc, u) => acc + u.questionsCount, 0)
    if (keptAvail > 0) setTotal((t) => Math.min(t, keptAvail))
  }, [courses])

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
      // Свой слот определяем по playerId — работает и для реванша, где слоты сохраняются
      const myId = usePlayer.getState().profile.id
      const mine = d.room.players.find((p) => p.playerId === myId)
      if (mine) mySlotRef.current = mine.slot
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
    const onOppEmote = (data: unknown) => {
      const d = data as { emoji: string; from: string }
      setIncomingEmote({ emoji: d.emoji, from: d.from, at: Date.now() })
    }
    // Соперник предложил реванш — автоматически попадаем в лобби новой дуэли
    const onRematchWaiting = (data: unknown) => {
      const d = data as { code: string; from: string }
      const state = usePlayer.getState()
      const me = { id: state.profile.id, name: state.profile.name, avatar: state.profile.avatar }
      toast({ title: `${d.from} предлагает реванш!`, description: 'Подключаемся к новой дуэли…' })
      clientRef.current!
        .join(d.code, me)
        .then(() => {
          registeredResultsRef.current = null
          setResults(null)
          setMatchQuestions(null)
          setCountdown(null)
          setStage('lobby')
        })
        .catch((e) => {
          toast({
            title: e instanceof Error ? e.message : 'Не удалось присоединиться к реваншу',
            variant: 'destructive',
          })
        })
    }

    client.on('duel:lobby', onLobby)
    client.on('duel:countdown', onCountdown)
    client.on('duel:start', onStart)
    client.on('duel:opponentProgress', onOppProgress)
    client.on('duel:opponentFinished', onOppFinished)
    client.on('duel:results', onResults)
    client.on('duel:opponentLeft', onOppLeft)
    client.on('duel:opponentEmote', onOppEmote)
    client.on('duel:rematchWaiting', onRematchWaiting)

    // Автоподключение по ссылке-приглашению + возврат в комнату после обрыва связи
    const maybeAutoJoin = () => {
      const code = pendingJoinRef.current
      const state = usePlayer.getState()
      const me = { id: state.profile.id, name: state.profile.name, avatar: state.profile.avatar }
      if (code) {
        client
          .join(code, me)
          .then(() => {
            pendingJoinRef.current = ''
            mySlotRef.current = 2
            setLobby((prev) =>
              prev && prev.code === code
                ? prev
                : {
                    code,
                    status: 'WAITING',
                    settings: { courseName: '…', courseEmoji: '🌍', unitTitles: [], totalQuestions: 0, timePerQuestion: state.settings.duelTime },
                    players: [{ slot: 2, playerId: me.id, name: me.name, avatar: me.avatar, ready: false }],
                  },
            )
            setStage('lobby')
          })
          .catch((e) => {
            const msg = e instanceof Error ? e.message : 'Не удалось присоединиться по ссылке'
            // Мягкие ошибки (обрыв сети) — оставляем код и повторим при следующем реконнекте.
            // Жёсткие (комната исчезла/ставка не по карману) — прекращаем попытки.
            if (/не найдена|уже началась|уже два игрока|недостаточно|ставка/i.test(msg)) {
              pendingJoinRef.current = ''
              toast({ title: msg, variant: 'destructive' })
            }
          })
        return
      }
      // Реконнект (обрыв websocket): возвращаемся в текущую комнату дуэли
      const currentCode = lobbyCodeRef.current
      if (currentCode) {
        void client.join(currentCode, me).catch(() => undefined)
      }
    }

    client.on('connect', () => {
      maybeAutoJoin()
    })
    // Если сокет уже успел подключиться до регистрации обработчика — запускаем сразу
    if (client.connected) {
      maybeAutoJoin()
    }

    return () => {
      client.off('duel:lobby', onLobby)
      client.off('duel:countdown', onCountdown)
      client.off('duel:start', onStart)
      client.off('duel:opponentProgress', onOppProgress)
      client.off('duel:opponentFinished', onOppFinished)
      client.off('duel:results', onResults)
      client.off('duel:opponentLeft', onOppLeft)
      client.off('duel:opponentEmote', onOppEmote)
      client.off('duel:rematchWaiting', onRematchWaiting)
      client.disconnect()
    }
  }, [])

  // Регистрируем результат дуэли в профиле (один раз): история, ошибки, синхронизация кошелька
  useEffect(() => {
    if (!results) return
    const key = `${results.players.map((p) => p.playerId).join('-')}-${results.winnerSlot}`
    if (registeredResultsRef.current === key) return
    registeredResultsRef.current = key
    const mySlot = mySlotRef.current
    const won = results.winnerSlot === (mySlot === 1 ? 'p1' : 'p2')
    const tie = results.winnerSlot === 'tie'
    registerDuel(won)

    // История матчей
    const opponent = results.players.find((p) => p.slot !== mySlot)
    const me = results.players.find((p) => p.slot === mySlot)
    const durationSec =
      results.settings.startedAt && results.settings.finishedAt
        ? Math.max(0, Math.round((results.settings.finishedAt - results.settings.startedAt) / 1000))
        : 0
    addHistory({
      id: key,
      at: Date.now(),
      opponentId: opponent?.playerId ?? '',
      opponentName: opponent?.name ?? 'Соперник',
      opponentAvatar: opponent?.avatar ?? '🎯',
      myScore: me?.score ?? 0,
      oppScore: opponent?.score ?? 0,
      won,
      tie,
      forfeit: Boolean(results.forfeit),
      wager: results.settings.wager ?? 0,
      durationSec,
      totalQuestions: results.summary.length,
      summary: results.summary.map((row) => ({
        index: row.index,
        prompt: row.prompt,
        topic: row.topic,
        correctAnswer: row.correctAnswer,
        my: (mySlot === 1 ? row.p1 : row.p2) ?? { answer: '', correct: false },
        opp: (mySlot === 1 ? row.p2 : row.p1) ?? { answer: '', correct: false },
      })),
    })

    // Синхронизация кошелька/ранга с сервером (дуэль-сервис уже отправил отчёт).
    // Снимок рангового состояния ДО синхронизации — по нему считаем «+N LP» на экране итогов.
    setRankedBefore({
      league: profile.rankLeague,
      division: profile.rankDiv,
      lp: profile.lp,
      mmr: profile.mmr,
      winStreak: profile.streak,
      demotionShieldGames: profile.demotionShield,
      promo: profile.promo ? { ...profile.promo } : null,
    })
    // Ретраи внутри: раз в секунду, пока сервер не подтвердит состояние —
    // статус виден на плашке синхронизации, а не глотается молча.
    const sync = () => {
      const prev = usePlayer.getState().profile
      const beforeState: RankedState = {
        league: prev.rankLeague,
        division: prev.rankDiv,
        lp: prev.lp,
        mmr: prev.mmr,
        winStreak: prev.streak,
        demotionShieldGames: prev.demotionShield,
        promo: prev.promo ? { ...prev.promo } : null,
      }
      void refreshServerStatsRetried(20)
        .then((stats) => {
          const afterState: RankedState = {
            league: stats.rankLeague,
            division: stats.rankDiv,
            lp: stats.lp,
            mmr: stats.mmr,
            winStreak: stats.streak,
            demotionShieldGames: stats.demotionShield,
            promo: stats.promo ? { ...stats.promo } : null,
          }
          const change = rankChangeMessage(beforeState, afterState)
          if (change) toast({ title: change.title, description: change.description })
        })
        .catch(() => {
          // Итог дуэли уже посчитан на сервере и не потеряется: кошелёк догонит
          // фоновый синк. Сообщаем честно — подтверждения пока нет.
          toast({ title: 'Нет связи с сервером', description: 'Итог дуэли сохранён на сервере — кошелёк обновится автоматически.' })
        })
    }
    // Отложенный первый запрос: дуэль-сервис успевает записать результат в базу
    const t1 = window.setTimeout(sync, 800)
    return () => {
      window.clearTimeout(t1)
    }
  }, [results])

  // Текущий код комнаты для автореконнекта
  useEffect(() => {
    lobbyCodeRef.current = lobby?.code ?? ''
  }, [lobby])

  // При входе в лобби подставляем текущий ник в поле редактирования
  useEffect(() => {
    if (lobby) setLobbyNick(profile.name)
  }, [lobby?.code, profile.name])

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
      // Если задана раскладка по темам — итоговое количество вопросов равно сумме раскладки
      // (иначе, например, 10+10+10+10 обрезалось бы до общего лимита 20)
      const distSum = Object.values(dist).reduce((acc, v) => acc + (Number(v) || 0), 0)
      const effectiveTotal = distSum > 0 ? Math.min(200, distSum) : Math.min(total, Math.max(1, maxAvailable || total))
      const { code } = await clientRef.current!.create(
        {
          courseId,
          unitIds,
          totalQuestions: effectiveTotal,
          timePerQuestion: time,
          distribution: distributionToPayload(dist),
          wager,
        },
        player,
      )
      mySlotRef.current = 1
      // Запоминаем настройки — в следующий раз форма заполнится сама
      updateSettings({
        duelSetup: {
          courseId,
          unitIds: [...unitIds],
          total: effectiveTotal,
          time,
          dist: { ...dist },
          wager,
        },
      })
      setLobby({
        code,
        status: 'WAITING',
        settings: {
          courseName: course?.name ?? 'Курс',
          courseEmoji: course?.emoji ?? '🌍',
          unitTitles: selectedUnits.map((u) => u.title),
          totalQuestions: effectiveTotal,
          timePerQuestion: time,
          wager,
        },
        players: [{ slot: 1, playerId: profile.id, name: profile.name, avatar: profile.avatar, ready: false }],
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
              players: [{ slot: 2, playerId: profile.id, name: profile.name, avatar: profile.avatar, ready: false }],
            },
      )
      setStage('lobby')
    } catch (e) {
      setJoinError(e instanceof Error ? e.message : 'Не удалось присоединиться')
    } finally {
      setActionBusy(false)
    }
  }

  // Ответы: фиксируем ошибки для режима «Работа над ошибками»
  const handleAnswer = useCallback(
    async (idx: number, answer: string) => {
      const q = matchQuestions?.q[idx]
      const ack = await clientRef.current!.answer(lobby!.code, profile.id, idx, answer)
      if (q && !ack.correct) {
        addMistakes([
          { qid: q.id, prompt: q.prompt, correct: ack.correctAnswer, your: answer, topic: q.topic, at: Date.now() },
        ])
      }
      return ack
    },
    [matchQuestions, lobby, profile.id, addMistakes],
  )

  const handleTimeout = useCallback(
    async (idx: number) => {
      const q = matchQuestions?.q[idx]
      const ack = await clientRef.current!.timeout(lobby!.code, profile.id, idx)
      if (q) {
        addMistakes([
          { qid: q.id, prompt: q.prompt, correct: ack.correctAnswer, your: '', topic: q.topic, at: Date.now() },
        ])
      }
      return ack
    },
    [matchQuestions, lobby, profile.id, addMistakes],
  )

  const sendEmote = useCallback(
    (emoji: string) => {
      if (lobby) void clientRef.current!.emote(lobby.code, profile.id, emoji).catch(() => undefined)
    },
    [lobby, profile.id],
  )

  // «Готов» в лобби: когда оба нажмут — сервер запустит отсчёт
  const handleReady = useCallback(
    (ready: boolean) => {
      if (!lobby) return
      void clientRef.current!
        .ready(lobby.code, profile.id, ready)
        .catch((e) => {
          toast({ title: e instanceof Error ? e.message : 'Не удалось подтвердить готовность', variant: 'destructive' })
        })
    },
    [lobby, profile.id, toast],
  )

  // Смена ника прямо в лобби — соперник увидит обновление мгновенно
  const handleLobbyNickSave = useCallback(() => {
    const name = lobbyNick.trim()
    if (!lobby || !name) return
    updateProfile({ name })
    void clientRef.current!.updateSelf(lobby.code, profile.id, { name }).catch(() => undefined)
    toast({ title: 'Ник обновлён — соперник уже видит его' })
  }, [lobby, lobbyNick, profile.id, updateProfile, toast])

  // Реванш: новая дуэль с тем же соперником и теми же настройками
  const handleRematch = useCallback(async () => {
    if (!results || rematchBusy) return
    setRematchBusy(true)
    try {
      const { code } = await clientRef.current!.rematch(lobby?.code ?? '', profile.id)
      registeredResultsRef.current = null
      setResults(null)
      setMatchQuestions(null)
      setCountdown(null)
      setLobby((prev) =>
        prev && prev.code === code
          ? prev
          : {
              code,
              status: 'WAITING',
              settings: {
                courseName: results.settings.courseName,
                courseEmoji: results.settings.courseEmoji,
                unitTitles: results.settings.unitTitles,
                totalQuestions: results.settings.totalQuestions,
                timePerQuestion: results.settings.timePerQuestion,
                wager: results.settings.wager,
              },
              players: [{ slot: mySlotRef.current, playerId: profile.id, name: profile.name, avatar: profile.avatar, ready: false }],
            },
      )
      setStage('lobby')
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось создать реванш', variant: 'destructive' })
    } finally {
      setRematchBusy(false)
    }
  }, [results, rematchBusy, lobby, profile, toast])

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
        me={{ name: profile.name, avatar: profile.avatar, frame: profile.frame }}
        opponent={{ name: opponentPlayer.name, avatar: opponentPlayer.avatar }}
        oppProgress={oppProgress}
        soundOn={settings.sound}
        speechRate={settings.speechRate}
        emotes={emotesForPlayer(profile.ownedItems)}
        incomingEmote={incomingEmote}
        onSendEmote={sendEmote}
        onAnswer={handleAnswer}
        onTimeout={handleTimeout}
        onLeave={leaveRoom}
      />
    )
  }

  // ═══ РЕЗУЛЬТАТЫ ═══
  if (stage === 'results' && results) {
    return (
      <ResultsScreen
        results={results}
        mySlot={mySlotRef.current}
        rankedBefore={rankedBefore}
        onExit={backToMenu}
        onRematch={() => void handleRematch()}
        rematchBusy={rematchBusy}
      />
    )
  }
  // ═══ ЛОББИ ═══
  if (stage === 'lobby' && lobby) {
    const myPlayer =
      lobby.players.find((p) => p.playerId === profile.id) ??
      lobby.players.find((p) => p.slot === mySlotRef.current)
    const opponent = lobby.players.find((p) => p.playerId !== profile.id && p.slot !== myPlayer?.slot)
    const iAmReady = myPlayer?.ready ?? false
    const oppReady = opponent?.ready ?? false
    const starting = countdown !== null
    const nickDirty = lobbyNick.trim() !== '' && lobbyNick.trim() !== (myPlayer?.name ?? profile.name)

    return (
      <div className="mx-auto max-w-md px-4 pb-6">
        <div className="rounded-3xl border border-orange-100 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <GameLogo size={72} className="mx-auto mb-3 rounded-2xl shadow-md" />
          <h1 className="text-lg font-black uppercase tracking-wide text-gray-500">Код дуэли</h1>
          <div className="mt-2 select-all text-5xl font-black tracking-[0.35em] text-teal-600">{lobby.code}</div>
          <div className="mt-3 flex flex-col gap-2">
            <Button
              variant="outline"
              onClick={() => {
                const url = `${window.location.origin}/?duel=${lobby.code}`
                void navigator.clipboard?.writeText(url)
                toast({ title: 'Ссылка-приглашение скопирована', description: 'Отправьте её другу — дуэль откроется сразу' })
              }}
              className="w-full rounded-full font-bold"
            >
              <Link2 className="mr-1 h-4 w-4" /> Скопировать ссылку-приглашение
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(lobby.code)
                toast({ title: 'Код скопирован' })
              }}
              className="rounded-full text-xs font-bold text-gray-400"
            >
              <Copy className="mr-1 h-3.5 w-3.5" /> скопировать только код
            </Button>
          </div>

          {(lobby.settings.wager ?? 0) > 0 && (
            <p className="mt-3 rounded-2xl bg-orange-100 px-3 py-2 text-sm font-black text-orange-700">
              🎲 Ставка: {lobby.settings.wager} XP · победитель забирает {(lobby.settings.wager ?? 0) * 2} XP
            </p>
          )}

          {lobby.settings.totalQuestions > 0 && (
            <p className="mt-3 text-xs font-bold text-gray-400">
              {lobby.settings.courseEmoji} {lobby.settings.courseName} · {lobby.settings.totalQuestions} вопросов ·{' '}
              {lobby.settings.timePerQuestion}с на вопрос
              {lobby.settings.unitTitles.length ? ` · ${lobby.settings.unitTitles.length} юн.` : ''}
            </p>
          )}

          {/* Игроки и готовность */}
          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-center gap-3">
              <PlayerAvatar
                avatar={myPlayer?.avatar ?? profile.avatar}
                frame={profile.frame}
                size="h-12 w-12 text-3xl"
              />
              <div className="min-w-0 flex-1 text-left">
                <div className="truncate font-black text-gray-900">
                  {myPlayer?.name ?? profile.name} <span className="text-xs font-bold text-orange-400">(вы)</span>
                </div>
                <div className={`text-xs font-bold ${iAmReady ? 'text-teal-500' : 'text-gray-400'}`}>
                  {iAmReady ? '✓ готов' : 'ещё не готов'}
                </div>
              </div>
            </div>

            <div className="h-px bg-orange-100" />

            {opponent ? (
              <div className="flex items-center justify-center gap-3">
                <PlayerAvatar avatar={opponent.avatar} size="h-12 w-12 text-3xl" />
                <div className="min-w-0 flex-1 text-left">
                  <div className="truncate font-black text-gray-900">{opponent.name}</div>
                  <div className={`text-xs font-bold ${oppReady ? 'text-teal-500' : 'text-gray-400'}`}>
                    {oppReady ? '✓ готов' : 'ещё не готов'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-3 text-gray-400">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span className="font-bold">Ожидание соперника…</span>
              </div>
            )}
          </div>

          {/* Соперничество: дневной счёт побед с этим соперником + гонка за булочку */}
          {opponent && <RivalryLobbyBanner opponentId={opponent.playerId} opponentName={opponent.name} />}

          {/* Смена ника прямо в лобби — успеете до начала дуэли */}
          {!starting && (
            <div className="mt-4 flex gap-2">
              <Input
                value={lobbyNick}
                onChange={(e) => setLobbyNick(e.target.value)}
                maxLength={24}
                placeholder="Ваш ник в дуэли"
                aria-label="Ваш ник в дуэли"
                className="h-11 flex-1 rounded-2xl"
              />
              <Button
                onClick={handleLobbyNickSave}
                disabled={!nickDirty}
                className="h-11 shrink-0 rounded-2xl bg-teal-500 font-black hover:bg-teal-600 disabled:opacity-40"
              >
                <Save className="mr-1 h-4 w-4" /> ОК
              </Button>
            </div>
          )}

          {/* Кнопка готовности */}
          {!opponent ? (
            <p className="mt-4 rounded-2xl bg-orange-50 p-3 text-xs font-semibold text-gray-500">
              Отправьте другу код или ссылку. Дуэль начнётся, когда соперник зайдёт и <b>оба нажмут «Готов»</b> —
              никто не застанет вас врасплох.
            </p>
          ) : starting ? (
            <p className="mt-4 rounded-2xl bg-teal-50 p-3 text-sm font-black text-teal-600">
              Оба готовы! Начинаем…
            </p>
          ) : iAmReady ? (
            <Button
              onClick={() => handleReady(false)}
              variant="outline"
              className="mt-4 min-h-14 w-full rounded-2xl border-2 border-teal-200 px-4 py-2 font-black text-teal-600"
            >
              <Check className="mr-2 h-5 w-5 shrink-0" />
              <span className="min-w-0 whitespace-normal leading-tight">Вы готовы — ждём соперника…</span>
            </Button>
          ) : (
            <Button
              onClick={() => handleReady(true)}
              className="mt-4 min-h-14 w-full rounded-2xl bg-teal-500 px-4 py-2 text-lg font-black shadow-lg shadow-teal-100 hover:bg-teal-600"
            >
              <Check className="mr-2 h-5 w-5 shrink-0" />
              <span className="min-w-0 whitespace-normal leading-tight">
                {oppReady ? 'Соперник готов — начинаем!' : 'Я готов!'}
              </span>
            </Button>
          )}

          {!starting && opponent && (
            <p className="mt-3 text-[11px] font-semibold text-gray-400">
              Дуэль начнётся с отсчётом, когда оба игрока нажмут «Готов». Вопросы у обоих одинаковые.
            </p>
          )}

          <Button onClick={leaveRoom} variant="ghost" className="mt-1 rounded-full font-bold text-gray-400">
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

      {/* Быстрое редактирование ника — соперник увидит его в лобби и результатах */}
      <div className="mb-3 rounded-3xl border border-teal-100 bg-white p-4 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
        <div className="flex items-center gap-3">
          <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-orange-100 text-3xl" aria-hidden>
            <AvatarView avatar={profile.avatar} fill={isImageAvatar(profile.avatar)} />
          </span>
          <div className="min-w-0 flex-1">
            <Label htmlFor="duel-nick" className="font-bold text-gray-700">
              Ваш ник
            </Label>
            <Input
              id="duel-nick"
              value={nick}
              onChange={(e) => setNick(e.target.value)}
              maxLength={24}
              placeholder="Игрок"
              className="h-11 rounded-2xl"
            />
          </div>
          <Button
            onClick={() => {
              updateProfile({ name: nick.trim() || 'Игрок' })
              toast({ title: 'Ник сохранён' })
            }}
            disabled={nick.trim() === profile.name || !nick.trim()}
            className="h-11 shrink-0 rounded-2xl bg-teal-500 font-black hover:bg-teal-600 disabled:opacity-40"
          >
            <Save className="mr-1 h-4 w-4" /> Сохранить
          </Button>
        </div>
        <p className="mt-2 text-[11px] font-semibold text-gray-400">
          Этот ник увидит соперник в лобби, во время дуэли и в результатах. Сменить аватар можно во вкладке «Профиль».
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
            onToggleUnit={(id) => {
              const next = unitIds.includes(id) ? unitIds.filter((u) => u !== id) : [...unitIds, id]
              setUnitIds(next)
              // Клампим итог: нельзя выбрать больше вопросов, чем есть в выбранных юнитах
              const avail = (courses?.find((c) => c.id === courseId)?.units ?? [])
                .filter((u) => next.includes(u.id))
                .reduce((acc, u) => acc + u.questionsCount, 0)
              if (avail > 0) setTotal((t) => Math.min(t, avail))
            }}
            onSelectAllUnits={(ids) => {
              setUnitIds(ids)
              const avail = (courses?.find((c) => c.id === courseId)?.units ?? [])
                .filter((u) => ids.includes(u.id))
                .reduce((acc, u) => acc + u.questionsCount, 0)
              if (avail > 0) setTotal((t) => Math.min(t, avail))
            }}
            total={total}
            onTotalChange={setTotal}
            totalOptions={[5, 10, 15, 20, 30]}
            totalLabel="Сколько вопросов в дуэли"
            distribution={dist}
            onDistributionChange={setDist}
            maxAvailable={maxAvailable}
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

          <div className="mt-5 space-y-1.5">
            <Label className="font-bold text-gray-700">
              Ставка на XP <span className="text-xs font-semibold text-gray-400">(кошелёк: {profile.xp} XP)</span>
            </Label>
            <div className="flex flex-wrap gap-2">
              {WAGER_OPTIONS.map((n) => {
                const affordable = profile.xp >= n
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={!affordable}
                    onClick={() => setWager(n)}
                    title={affordable ? `Ставка ${n} XP` : 'Недостаточно XP на кошельке'}
                    className={`h-11 min-w-16 rounded-full border-2 px-4 font-black transition disabled:cursor-not-allowed disabled:opacity-35 ${
                      wager === n
                        ? 'border-orange-500 bg-orange-500 text-white'
                        : 'border-orange-100 bg-white text-gray-700 hover:border-orange-300'
                    }`}
                  >
                    {n === 0 ? 'Без ставки' : `${n} XP`}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] font-semibold text-gray-400">
              {wager > 0
                ? `Победитель забирает банк: ${(wager * 2).toLocaleString('ru-RU')} XP. Сопернику тоже нужно ${wager} XP на счету.`
                : 'XP — универсальная валюта: тратится в магазине и на ставки, копится за ответы.'}
            </p>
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

function ResultsScreen({
  results,
  mySlot,
  rankedBefore,
  onExit,
  onRematch,
  rematchBusy,
}: {
  results: DuelResults
  mySlot: 1 | 2
  rankedBefore: RankedState | null
  onExit: () => void
  onRematch: () => void
  rematchBusy: boolean
}) {
  const profile = usePlayer((s) => s.profile)
  const history = usePlayer((s) => s.history)
  const me = results.players.find((p) => p.slot === mySlot)
  const opp = results.players.find((p) => p.slot !== mySlot)
  const tie = results.winnerSlot === 'tie'
  const won = results.winnerSlot === (mySlot === 1 ? 'p1' : 'p2')
  const total = results.settings.totalQuestions || results.summary.length
  const wager = results.settings.wager ?? 0
  const fx = won && profile.ownedItems.includes(profile.victoryFx) ? profile.victoryFx : ''
  const fxDef = fx ? FX_STYLES[fx] : null
  // Личные встречи с этим соперником (история хранится локально)
  const h2h = headToHead(history, opp?.playerId ?? '', opp?.name ?? '')

  // ── Рейтинговый итог: сравниваем снимок до дуэли с текущим (синхронизированным) состоянием ──
  const beforeIdx = rankedBefore ? rankIndexOf(rankedBefore.league, rankedBefore.division) : null
  const afterIdx = rankIndexOf(profile.rankLeague, profile.rankDiv)
  const lpDelta = rankedBefore ? profile.lp - rankedBefore.lp : 0
  const promoFailed = Boolean(rankedBefore?.promo) && !profile.promo && beforeIdx === afterIdx
  const showLpDelta = beforeIdx !== null && beforeIdx === afterIdx && !profile.promo && !promoFailed
  const promoNote = profile.promo
    ? `Промо Bo${profile.promo.bestOf}: нужно ${promoWinsNeeded(profile.promo.bestOf)} победы до ${rankShortName(
        Math.floor((afterIdx + 1) / 4),
        (afterIdx + 1) % 4,
      )}`
    : null

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="relative rounded-3xl border border-orange-100 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        {/* Победная анимация (из магазина) */}
        {fxDef && fxDef.emojiRain.length > 0 && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden>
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

        <div className={`text-6xl ${won ? 'fx-trophy-zoom' : ''}`} aria-hidden>
          {tie ? '🤝' : won ? '🏆' : '😓'}
        </div>
        <h1 className={`mt-2 text-3xl font-black ${tie ? 'text-gray-700' : won ? 'text-teal-600' : 'text-orange-500'}`}>
          {tie ? 'Ничья!' : won ? 'Победа!' : 'Поражение'}
        </h1>
        {results.forfeit && <p className="mt-1 text-sm font-bold text-gray-400">Соперник покинул дуэль</p>}
        {wager > 0 && (
          <p className="mt-2 inline-block rounded-full bg-orange-100 px-4 py-1 text-sm font-black text-orange-700">
            {tie ? `Ставка ${wager} XP возвращена обоим` : won ? `Вы забрали банк: +${wager} XP` : `Ставка проиграна: −${wager} XP`}
          </p>
        )}
        {/* Награда XP за дуэль (начисляется в кошелёк всегда) */}
        <p className={`mt-2 inline-block rounded-full px-4 py-1 text-sm font-black ${tie ? 'bg-gray-100 text-gray-600' : won ? 'bg-teal-100 text-teal-700' : 'bg-orange-100 text-orange-700'} ${wager > 0 ? 'ml-2' : ''}`}>
          {tie ? 'Награда за дуэль: +60 XP' : won ? 'Награда за победу: +100 XP' : 'Награда за участие: +30 XP'}
        </p>

        {/* Счёт: ник игрока рядом с очками — сразу видно, кто сколько набрал */}
        <div className="mt-4 flex items-center justify-center gap-4 sm:gap-8">
          <div className="w-32 sm:w-40">
            <PlayerAvatar avatar={me?.avatar ?? '❔'} frame={mySlot === 1 ? profile.frame : ''} size="mx-auto h-12 w-12 text-3xl" />
            <div className="mt-1 truncate text-sm font-black text-gray-900" title={me?.name}>
              {me?.name ?? '—'} <span className="text-xs font-bold text-orange-400">(вы)</span>
            </div>
            <div className="text-4xl font-black text-orange-500">{me?.score ?? 0}</div>
            <div className="text-xs font-bold text-gray-400">
              {me?.correctCount ?? 0}/{total} верных
            </div>
          </div>
          <div className="text-xl font-black text-gray-300">vs</div>
          <div className="w-32 sm:w-40">
            <PlayerAvatar avatar={opp?.avatar ?? '❔'} frame={mySlot === 2 ? profile.frame : ''} size="mx-auto h-12 w-12 text-3xl" />
            <div className="mt-1 truncate text-sm font-black text-gray-900" title={opp?.name}>
              {opp?.name ?? '—'}
            </div>
            <div className="text-4xl font-black text-teal-500">{opp?.score ?? 0}</div>
            <div className="text-xs font-bold text-gray-400">
              {opp?.correctCount ?? 0}/{total} верных
            </div>
          </div>
        </div>

        {/* Рейтинговый итог: ранг, изменение LP, промо-серия */}
        <div className="mt-4 rounded-2xl border border-purple-100 bg-purple-50/40 px-4 py-3 text-left">
          <div className="text-[11px] font-black uppercase tracking-wide text-gray-400">Рейтинговый итог</div>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">
            <RankBadge league={profile.rankLeague} division={profile.rankDiv} promo={profile.promo} />
            {showLpDelta && lpDelta !== 0 && (
              <span
                className={`rounded-full px-3 py-1 text-sm font-black ${
                  lpDelta > 0 ? 'bg-teal-100 text-teal-700' : 'bg-red-50 text-red-500'
                }`}
              >
                {lpDelta > 0 ? `+${lpDelta} LP` : `${lpDelta} LP`}
              </span>
            )}
            {beforeIdx !== null && afterIdx > beforeIdx && (
              <span className="rounded-full bg-teal-100 px-3 py-1 text-sm font-black text-teal-700">🏆 Ранг повышен!</span>
            )}
            {beforeIdx !== null && afterIdx < beforeIdx && (
              <span className="rounded-full bg-red-50 px-3 py-1 text-sm font-black text-red-500">📉 Ранг понижен</span>
            )}
            {promoFailed && (
              <span className="rounded-full bg-orange-100 px-3 py-1 text-sm font-black text-orange-600">
                Промо-серия не пройдена
              </span>
            )}
          </div>
          {promoNote && <p className="mt-1.5 text-center text-[11px] font-bold text-purple-500">{promoNote}</p>}
          <div className="mt-2">
            <RankProgress
              league={profile.rankLeague}
              division={profile.rankDiv}
              lp={profile.lp}
              promo={profile.promo}
              demotionShield={profile.demotionShield}
              compact
            />
          </div>
        </div>

        {/* Личные встречи с этим игроком */}
        {opp && (
          <div className="mt-4 rounded-2xl bg-gray-50 px-4 py-3">
            <div className="text-[11px] font-black uppercase tracking-wide text-gray-400">
              Личные встречи с {opp.name}
            </div>
            {h2h ? (
              <>
                <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm font-black">
                  <span className="text-teal-600">
                    {h2h.wins} {pluralRu(h2h.wins, ['победа', 'победы', 'побед'])}
                  </span>
                  <span className="text-gray-300">·</span>
                  <span className="text-orange-500">
                    {h2h.losses} {pluralRu(h2h.losses, ['поражение', 'поражения', 'поражений'])}
                  </span>
                  {h2h.ties > 0 && (
                    <>
                      <span className="text-gray-300">·</span>
                      <span className="text-gray-500">
                        {h2h.ties} {pluralRu(h2h.ties, ['ничья', 'ничьих', 'ничьих'])}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] font-semibold text-gray-400">
                  всего дуэлей с этим игроком: {h2h.wins + h2h.losses + h2h.ties} — полная история во вкладке «Профиль»
                </div>
              </>
            ) : (
              <div className="mt-1 text-sm font-bold text-gray-500">Первая дуэль с этим игроком 🤝</div>
            )}
          </div>
        )}

        {/* Ход дуэли: что ответил каждый игрок */}
        <div className="mt-5 text-left">
          <h3 className="mb-2 text-sm font-black uppercase tracking-wide text-gray-500">Ход дуэли — кто что ответил</h3>

          {/* Шапка с никами над колонками ответов */}
          <div className="grid grid-cols-2 gap-1.5 px-3 text-[11px] font-black text-gray-500">
            <div className="truncate" title={me?.name}>
              {me?.name ?? 'Игрок 1'} (вы)
            </div>
            <div className="truncate text-right" title={opp?.name}>
              {opp?.name ?? 'Игрок 2'}
            </div>
          </div>

          <div className="mt-1.5 max-h-96 space-y-1.5 overflow-y-auto pr-1">
            {results.summary.map((row) => {
              const mine = mySlot === 1 ? row.p1 : row.p2
              const theirs = mySlot === 1 ? row.p2 : row.p1
              const topic = row.topic as QuestionTopic
              return (
                <div key={row.index} className="rounded-xl bg-gray-50 px-3 py-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="shrink-0" aria-hidden>
                      {TOPIC_ICONS[topic] ?? '❓'}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold text-gray-700" title={row.prompt}>
                      {row.prompt}
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-gray-400">{TOPIC_LABELS[topic] ?? row.topic}</span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    <AnswerPill answer={mine?.answer ?? ''} correct={Boolean(mine?.correct)} align="left" correctAnswer={row.correctAnswer} />
                    <AnswerPill answer={theirs?.answer ?? ''} correct={Boolean(theirs?.correct)} align="right" correctAnswer={row.correctAnswer} />
                  </div>
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-gray-400">
            ✓ — верно, ✗ — ошибка, «—» — нет ответа. Наведите на ответ, чтобы увидеть правильный.
          </p>
        </div>

        {/* Реванш + выход */}
        <div className="mt-5 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
          <Button
            onClick={onRematch}
            disabled={rematchBusy}
            className="h-12 w-full min-w-0 shrink rounded-full bg-orange-500 px-4 font-black shadow-lg shadow-orange-200 hover:bg-orange-600 disabled:opacity-50 sm:w-auto sm:max-w-xs"
          >
            {rematchBusy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <RefreshCw className="h-4 w-4 shrink-0" />}
            <span className="shrink-0">Реванш с</span>
            <span className="min-w-0 flex-1 truncate text-left" title={opp?.name}>
              {opp?.name ?? 'соперником'}
            </span>
          </Button>
          <Button
            onClick={onExit}
            variant="outline"
            className="h-12 w-full shrink rounded-full font-black text-gray-500 sm:w-auto"
          >
            В меню дуэлей
          </Button>
        </div>
        <p className="mt-2 text-[11px] font-semibold text-gray-400">
          Реванш создаст новую дуэль с теми же настройками — соперник попадёт в неё автоматически.
        </p>
      </div>
    </div>
  )
}

function AnswerPill({
  answer,
  correct,
  align,
  correctAnswer,
}: {
  answer: string
  correct: boolean
  align: 'left' | 'right'
  correctAnswer: string
}) {
  const hasAnswer = answer.trim().length > 0
  const text = hasAnswer ? answer : '—'
  const color = !hasAnswer
    ? 'bg-gray-100 text-gray-400'
    : correct
      ? 'bg-teal-50 text-teal-700'
      : 'bg-red-50 text-red-500'
  return (
    <div
      title={hasAnswer && !correct ? `Правильный ответ: ${formatAnswer(correctAnswer)}` : text}
      className={`flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${color} ${align === 'right' ? 'justify-end' : ''}`}
    >
      {hasAnswer && <span className="shrink-0 font-black">{correct ? '✓' : '✗'}</span>}
      <span className="min-w-0 truncate">{text}</span>
    </div>
  )
}
