'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { applyServerStats, pluralRu, usePlayer } from '@/lib/player'
import { captureFrogBackup, readFrogBackup } from '@/lib/frog-backup'
import {
  FROG_EVOLUTION_STEPS,
  FROG_XP_PER_WORD,
  frogEvolutionProgress,
  frogNormForDay,
  frogStageOf,
  type FrogFeedStatus,
  type FrogFedWord,
  type FrogRitualStatus,
  type FrogStateDto,
} from '@/lib/frog'
import { FrogDeathScene, FrogScene, OlyaPeek } from './frog-scene'
import { useFrogStatus } from '@/lib/frog-status'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { sfx } from '@/lib/sound'
import { useActivity } from '@/lib/use-activity' // Task 2-b: активность для списка друзей
import { useAuthState } from '@/lib/account'
import { isGodAccount, useGodMode } from '@/lib/god-mode'
import { BookOpen, Dices, Egg, Flame, Loader2, Lock, Sparkles, Unlock, X } from 'lucide-react'

// ─── «Побег от Оли»: самостоятельное вспоминание слов ────────────────────────
// Игрок сам вспоминает пары «русское — английское» и кормит ими лягушку, чтобы
// та набрала сил сбежать от Оли до её прихода (локальная полночь игрока).
// Выполненная дневная норма = побег, проваленная = «Лягушка погибла от кринжа».
// Игра занимает весь экран (fullscreen) в стиле мультяшного болота-референса.

// 'ritual' — обряд воскрешения: духи предлагают слова погибшего забега по одному.
type Phase = 'loading' | 'error' | 'new' | 'game' | 'dead' | 'ritual'

interface Bubble {
  text: string
  tone: 'info' | 'good' | 'warn'
}

// Милые имена для кубика
const NAME_IDEAS = [
  'Ква', 'Пузырик', 'Балбес', 'Лягушонок Пётр', 'Кваня', 'Болотник', 'Прыгун',
  'Зелёный Шустрик', 'Тофик', 'Жабандрос', 'Квакер', 'Моська', 'Квакуша',
  'Гоша', 'Аля', 'Лимфа', 'Шлёпа', 'Тумба', 'Йося', 'Багс',
]

const WORD_ICONS = ['🐸', '📕', '📗', '📘', '📙', '📖', '🍁', '🌿', '✨', '🍀']

function iconForWord(index: number): string {
  return WORD_ICONS[index % WORD_ICONS.length]
}

// Миллисекунды до ближайшей локальной полуночи игрока (приход Оли)
function msUntilMidnight(now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0)
  return Math.max(0, midnight.getTime() - now.getTime())
}

function formatCountdown(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function pickName(): string {
  return NAME_IDEAS[Math.floor(Math.random() * NAME_IDEAS.length)]
}

// Тёмная «панельная» тема референса: тёмно-синие панели со светлым контуром
const PANEL = 'border bg-[#0a1523]/92 shadow-2xl backdrop-blur-md'

// ─── Полный экран: каркас тёмной болотной темы ──────────────────────────────

function FullScreen({ children, scene }: { children: React.ReactNode; scene?: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-30 overflow-hidden bg-[#041c19] text-white">{scene}{children}</div>
  )
}

// ─── Панель «Словарный запас» (сайдбар на lg, дровер на мобиле) ───────────────

function VocabPanel({
  vocab,
  totalWords,
  bestTotalWords,
  escapes,
  onClose,
}: {
  vocab: FrogFedWord[]
  totalWords: number
  bestTotalWords: number
  escapes: number
  onClose?: () => void
}) {
  const vocabNewestFirst = useMemo(() => [...vocab].reverse(), [vocab])
  return (
    <>
      <div className="shrink-0 border-b border-slate-400/20 px-4 pb-2 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-black text-white">Словарный запас</h2>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">{vocab.length}</span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть словарный запас"
                className="grid h-8 w-8 place-items-center rounded-lg border border-slate-400/30 text-slate-300 hover:bg-slate-700/60"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {/* орнаментальный разделитель в стиле референса */}
        <div className="mt-2 flex items-center gap-1.5" aria-hidden="true">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent via-purple-300/50 to-transparent" />
          <span className="h-1.5 w-1.5 rotate-45 bg-purple-300/80" />
          <span className="h-px flex-1 bg-gradient-to-l from-transparent via-purple-300/50 to-transparent" />
        </div>
      </div>

      <div className="nice-scroll frog-dict-scroll flex-1 overflow-y-auto p-2" role="list" aria-label="Съеденные слова">
        {vocabNewestFirst.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-400">
            Лягушка пока не попробовала ни одного слова. Скорми первую пару!
          </p>
        ) : (
          vocabNewestFirst.map((w: FrogFedWord, i) => (
            <div
              key={`${w.ru}-${w.en}`}
              role="listitem"
              className="mb-1 flex items-center gap-2 rounded-lg border border-slate-400/15 bg-slate-800/70 px-2.5 py-1.5 text-sm"
            >
              <span aria-hidden className="text-base">{iconForWord(vocabNewestFirst.length - 1 - i)}</span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-bold capitalize text-slate-100">{w.ru}</span>
                <span className="text-slate-500"> — </span>
                <span className="text-slate-300">{w.en}</span>
              </span>
              <span className="text-[10px] font-bold text-slate-500">д.{w.day}</span>
            </div>
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-slate-400/20 px-4 py-2.5 text-[11px] leading-relaxed text-slate-300">
        Съедено за забег: <span className="font-bold text-white">{totalWords}</span> · Рекорд:{' '}
        <span className="font-bold text-white">{bestTotalWords}</span> · Побегов:{' '}
        <span className="font-bold text-white">{escapes}</span>
      </div>
    </>
  )
}

export function FrogView({ onExitMenu }: { onExitMenu?: () => void }) {
  const profile = usePlayer((s) => s.profile)
  // God-режим: владелец (Li) может снять дневной лимит ПРАМО ЗДЕСЬ — раньше кнопка
  // жила только в god-панели профиля, и «снять блокировку по дням» казалось сломанным
  const auth = useAuthState((s) => s.auth)
  const godEnabled = useGodMode((s) => s.enabled)
  const godActive = godEnabled && isGodAccount(auth?.username)
  const [godBusy, setGodBusy] = useState(false)
  // Task 2-b: пока открыт «Побег», друзья видят активность «играет в Побег»
  useActivity('frog', 'играет в Побег')
  const mountedRef = useRef(true)
  const [phase, setPhase] = useState<Phase>('loading')
  const [state, setState] = useState<FrogStateDto | null>(null)
  const [errorText, setErrorText] = useState('')
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [busy, setBusy] = useState(false)
  const [ru, setRu] = useState('')
  const [en, setEn] = useState('')
  const [newName, setNewName] = useState(() => pickName())
  // Оверлей успешного побега / нового дня (закрывается кнопкой)
  const [celebrate, setCelebrate] = useState<{ title: string; text: string } | null>(null)
  const [xpFloat, setXpFloat] = useState(0) // счётчик для анимации «+2 XP»
  const [countdown, setCountdown] = useState<number | null>(null)
  const [dictOpen, setDictOpen] = useState(false)
  const [runError, setRunError] = useState('') // ошибка старта забега (экран new/dead)
  // Диалог «новая лягушка»: бросить живую лягушку и завести новую (force-рестарт)
  const [newFrogOpen, setNewFrogOpen] = useState(false)
  const [newFrogName, setNewFrogName] = useState(() => pickName())
  // ── Обряд воскрешения ──
  const [ritualBusy, setRitualBusy] = useState(false)
  const [ritualAnswer, setRitualAnswer] = useState('')
  const [ritualNote, setRitualNote] = useState<{ tone: 'good' | 'warn' | 'info'; text: string } | null>(null)
  const ritualInputRef = useRef<HTMLInputElement | null>(null)
  const enRef = useRef<HTMLInputElement | null>(null)
  const ruRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const tzOffset = useMemo(() => (typeof window === 'undefined' ? 0 : new Date().getTimezoneOffset()), [])

  // ── Загрузка состояния ─────────────────────────────────────────────────────
  const loadState = useCallback(async (): Promise<'ok' | 'fail'> => {
    try {
      // Бэкап лягушки шлём с каждым запросом: если серверная база пересоздана
      // (exists:false) — сервер восстановит лягушку со словарём и рекордами.
      const res = await api.getFrogState({
        playerId: profile.id,
        name: profile.name,
        avatar: profile.avatar,
        tzOffset,
        backup: readFrogBackup(profile.id) ?? undefined,
      })
      if (!mountedRef.current) return 'ok'
      applyServerStats(res.stats)
      setState(res.state)
      // Глобальный статус лягушки (значок «Побега» на панели задач) обновляется из игры мгновенно
      useFrogStatus.getState().setState(res.state)
      captureFrogBackup(profile.id, res.state)
      if (!res.state.exists) {
        setPhase('new')
        setBubble(null)
      } else if (!res.state.alive) {
        // Лягушка погибла: если обряд воскрешения уже идёт — сразу в него
        setPhase(res.state.ritual?.active ? 'ritual' : 'dead')
        setBubble(null)
      } else {
        setPhase('game')
        if (res.rollover.kind === 'escaped') {
          setCelebrate({
            title: 'Новый день!',
            text: `${res.state.frogName} успешно сбежала вчера. Норма на сегодня: ${res.state.dailyNorm} ${pluralRu(res.state.dailyNorm, ['слово', 'слова', 'слов'])}.`,
          })
          setBubble(null)
        } else if (res.state.rationDone) {
          // Без реплики: в панели ввода и так есть зелёная пометка «Рацион выполнен…» —
          // две одинаковые надписи друг над другом выглядели как перекрытие/мусор
          setBubble(null)
        } else {
          setBubble((b) =>
            b ?? {
              text: 'Покормите лягушку, чтобы у неё были силы сбежать от Оли!',
              tone: 'info',
            },
          )
        }
      }
      return 'ok'
    } catch (e) {
      if (!mountedRef.current) return 'fail'
      setErrorText(e instanceof Error ? e.message : 'Не удалось загрузить лягушку')
      setPhase((p) => (p === 'loading' ? 'error' : p))
      return 'fail'
    }
  }, [profile.id, profile.name, profile.avatar, tzOffset])

  useEffect(() => {
    void loadState()
  }, [loadState])

  // ── God: снять/вернуть дневной лимит своей лягушки прямо из игры ───────────
  const godUnlock = async (): Promise<void> => {
    if (!state?.exists || godBusy) return
    setGodBusy(true)
    const unlocking = !state.godUnlocked
    try {
      const res = await api.godFrogAction({ targetPlayerId: profile.id, action: unlocking ? 'unlock' : 'lock' })
      if (!mountedRef.current) return
      setState(res.state)
      useFrogStatus.getState().setState(res.state)
      setBubble({
        text: unlocking
          ? 'Дневной лимит снят: выполненные дни засчитываются сразу — кормите 10, потом 11, 12 и т.д. без ожидания полуночи.'
          : 'Дневной лимит возвращён: один день в сутки, как у всех.',
        tone: 'good',
      })
    } catch (e) {
      if (!mountedRef.current) return
      setBubble({ text: e instanceof Error ? e.message : 'God-действие не удалось', tone: 'warn' })
    } finally {
      if (mountedRef.current) setGodBusy(false)
    }
  }

  // ── Таймер до прихода Оли ──────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== 'game') return
    const tick = () => setCountdown(msUntilMidnight())
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  // Полночь наступила: сервер должен закрыть день (побег или смерть).
  useEffect(() => {
    if (phase !== 'game' || countdown === null || countdown > 0) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void loadState()
    }, 5000)
    return () => window.clearInterval(timer)
  }, [phase, countdown, loadState, state?.lastDayKey])

  // Возврат на вкладку: свежее состояние (за ночь лягушка могла сбежать или погибнуть)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && phase !== 'loading') void loadState()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [loadState, phase])

  // ── Создание забега (новая лягушка или рестарт после смерти) ───────────────
  // opts.force — бросить живую лягушку и завести новую: сервер завершит забег
  // как смерть (+1), дни и словарь сбросятся, рекорды останутся.
  const startRun = useCallback(async (opts?: { force?: boolean; frogName?: string }) => {
    setBusy(true)
    setRunError('')
    try {
      const res = await api.createFrogRun({
        playerId: profile.id,
        frogName: opts?.frogName ?? newName,
        force: opts?.force === true ? true : undefined,
        tzOffset,
        name: profile.name,
        avatar: profile.avatar,
      })
      if (!mountedRef.current) return
      applyServerStats(res.stats)
      setState(res.state)
      useFrogStatus.getState().setState(res.state)
      captureFrogBackup(profile.id, res.state)
      setPhase('game')
      setCelebrate(null)
      setNewFrogOpen(false)
      sfx.start()
      setBubble({
        text: opts?.force
          ? `Привет! Я — ${res.state.frogName}. Новый забег — новые слова! Покормите меня, и я сбегу от Оли.`
          : `Привет! Я — ${res.state.frogName}. Покормите меня словами, и я сбегу от Оли!`,
        tone: 'info',
      })
    } catch (e) {
      if (mountedRef.current) {
        setRunError(e instanceof Error ? e.message : 'Не удалось начать забег')
      }
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [profile.id, profile.name, profile.avatar, newName, tzOffset])

  // ── Обряд воскрешения: результат (звуки, переходы фаз, реплика духов) ──────
  const applyRitualResult = useCallback(
    (action: 'start' | 'answer' | 'cancel', status: FrogRitualStatus, message: string, nextState: FrogStateDto | null) => {
      if (action === 'cancel') {
        setRitualNote(null)
        setPhase('dead')
        return
      }
      if (action === 'start') {
        sfx.start()
        setRitualNote({ tone: 'info', text: message })
        setPhase('ritual')
        window.setTimeout(() => ritualInputRef.current?.focus(), 50)
        return
      }
      // action === 'answer'
      if (status === 'SAVED') {
        sfx.correct()
        setRitualNote({ tone: 'good', text: message })
        setRitualAnswer('')
        window.setTimeout(() => ritualInputRef.current?.focus(), 50)
      } else if (status === 'BURNED') {
        sfx.wrong()
        setRitualNote({ tone: 'warn', text: message })
        setRitualAnswer('')
        window.setTimeout(() => ritualInputRef.current?.focus(), 50)
      } else if (status === 'VALIDATION_DOWN') {
        setRitualNote({ tone: 'info', text: message }) // слово НЕ горит — можно повторить
      } else {
        setRitualNote({ tone: 'info', text: message })
      }
      if (status === 'RESURRECTED' && nextState) {
        // Обряд завершён: лягушка снова жива — продолжаем забег с нового дня
        setPhase('game')
        setRitualNote(null)
        setRitualAnswer('')
        sfx.finish()
        const left = Math.max(0, nextState.dailyNorm - nextState.fedToday)
        setCelebrate({
          title: `${nextState.frogName} воскрешена!`,
          text: `Обряд завершён: в словаре ${nextState.totalWords} ${pluralRu(nextState.totalWords, ['слово', 'слова', 'слов'])}. День ${nextState.dayNumber}: ${nextState.fedToday} из ${nextState.dailyNorm}${left > 0 ? ` — скорми ещё ${left} ${pluralRu(left, ['слово', 'слова', 'слов'])}, и лягушка будет сыта сегодня` : ' — рацион сегодняшнего дня уже выполнен'}.`,
        })
      }
    },
    [],
  )

  // action 'start' — духи предлагают слова погибшего забега; 'answer' — ответ на
  // текущее слово (верный — спасено, ошибочный — сгорело); 'cancel' — прервать.
  // Обряд завершается воскрешением: сервер сам считает день из оставшихся слов.
  const ritualAct = useCallback(
    async (action: 'start' | 'answer' | 'cancel', answer?: string) => {
      if (ritualBusy) return
      setRitualBusy(true)
      try {
        const res = await api.frogRitual({
          playerId: profile.id,
          action,
          answer,
          tzOffset,
          name: profile.name,
          avatar: profile.avatar,
        })
        if (!mountedRef.current) return
        if (res.stats) applyServerStats(res.stats)
        if (res.state) {
          setState(res.state)
          useFrogStatus.getState().setState(res.state)
          captureFrogBackup(profile.id, res.state)
        }
        applyRitualResult(action, res.status, res.message, res.state)
      } catch (e) {
        if (mountedRef.current) {
          setRitualNote({ tone: 'warn', text: e instanceof Error ? e.message : 'Обряд прервался — попробуй ещё раз' })
        }
      } finally {
        if (mountedRef.current) setRitualBusy(false)
      }
    },
    [ritualBusy, profile.id, profile.name, profile.avatar, tzOffset, applyRitualResult],
  )

  // Страховка: фаза «ritual» без активного обряда на сервере — вернуться к экрану смерти
  useEffect(() => {
    if (phase === 'ritual' && state && !state.ritual?.active) setPhase('dead')
  }, [phase, state])

  // ── Кормление ──────────────────────────────────────────────────────────────
  const feed = useCallback(async () => {
    if (busy) return
    const ruWord = ru.trim()
    const enWord = en.trim()
    if (!ruWord || !enWord) {
      setBubble({ text: 'Напиши оба слова: русское и английское.', tone: 'warn' })
      return
    }
    setBusy(true)
    setBubble({ text: 'Лягушка пробует слово…', tone: 'info' })
    try {
      const res = await api.feedFrog({ playerId: profile.id, ru: ruWord, en: enWord, tzOffset, name: profile.name, avatar: profile.avatar })
      if (!mountedRef.current) return
      if (res.stats) applyServerStats(res.stats)
      if (res.state) {
        setState(res.state)
        // Значок на панели задач: сытая жаба/надгробие меняются сразу после кормления
        useFrogStatus.getState().setState(res.state)
        captureFrogBackup(profile.id, res.state)
      }
      applyFeedResult(res.status, res.message, res.state)
    } catch (e) {
      if (!mountedRef.current) return
      setBubble({ text: e instanceof Error ? e.message : 'Не получилось покормить лягушку. Попробуй ещё раз.', tone: 'warn' })
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [busy, en, profile.avatar, profile.id, profile.name, ru, tzOffset])

  // Результат кормления. Подсказки перевода НЕТ: игрок должен вспомнить сам.
  const applyFeedResult = useCallback(
    (status: FrogFeedStatus, message: string, nextState: FrogStateDto | null) => {
      switch (status) {
        case 'FED': {
          sfx.correct()
          setRu('')
          setEn('')
          setXpFloat((v) => v + 1)
          setBubble({ text: message, tone: 'good' })
          const done = nextState?.rationDone ?? false
          if (done && nextState) {
            sfx.finish()
            setCelebrate({
              title: `${nextState.frogName} сбежала от Оли!`,
              text: `Дневная норма выполнена (${nextState.fedToday} из ${nextState.dailyNorm}). Норма на следующий день: ${frogNormForDay(nextState.dayNumber + 1)} ${pluralRu(frogNormForDay(nextState.dayNumber + 1), ['слово', 'слова', 'слов'])}.`,
            })
          } else {
            window.setTimeout(() => ruRef.current?.focus(), 30)
          }
          break
        }
        case 'REPEAT':
        case 'INVALID_WORD':
        case 'BAD_PAIR':
        case 'JUNK':
        case 'VALIDATION_DOWN':
        case 'RATION_DONE':
        case 'DEAD': {
          sfx.wrong()
          setBubble({ text: message, tone: status === 'RATION_DONE' || status === 'DEAD' ? 'info' : 'warn' })
          if (status === 'DEAD') setPhase('dead')
          break
        }
        default:
          setBubble({ text: message, tone: 'info' })
      }
    },
    [],
  )

  // ── Эволюция и производные значения ────────────────────────────────────────
  const stageInfo = state ? frogStageOf(state.totalWords) : null
  const evo = state ? frogEvolutionProgress(state.totalWords) : null
  const maxStep = FROG_EVOLUTION_STEPS[FROG_EVOLUTION_STEPS.length - 1]
  const vocab = state?.fedWords ?? []

  // ── Экран ошибки ───────────────────────────────────────────────────────────
  if (phase === 'loading') {
    return (
      <FullScreen>
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-2 font-black text-teal-300">
            <Loader2 className="h-5 w-5 animate-spin" /> Лягушка пробирается сквозь болота…
          </div>
        </div>
      </FullScreen>
    )
  }

  if (phase === 'error') {
    return (
      <FullScreen>
        <div className="absolute inset-0 grid place-items-center p-4">
          <div className={`w-full max-w-sm rounded-2xl border-slate-400/30 p-5 text-center ${PANEL}`}>
            <p className="mb-4 font-bold text-red-300">{errorText || 'Болото затопило соединение.'}</p>
            <Button onClick={() => void loadState()} className="h-11 w-full bg-teal-600 font-black text-white hover:bg-teal-500">
              Попробовать снова
            </Button>
          </div>
        </div>
      </FullScreen>
    )
  }

  // ── Экран обряда воскрешения (духи предлагают слова погибшего забега) ──
  if (phase === 'ritual' && state?.ritual?.active) {
    const ritual = state.ritual
    const current = ritual.current
    const remaining = Math.max(0, ritual.total - ritual.asked)
    const ruToEn = current?.dir !== 'EN2RU'
    return (
      <FullScreen
        scene={
          <>
            <FrogDeathScene className="absolute inset-0 h-full w-full" frogName={state.frogName} />
            <div className="pointer-events-none absolute inset-0 bg-[#02110f]/55" />
          </>
        }
      >
        <div className="absolute inset-0 grid place-items-center overflow-y-auto p-3 sm:p-4">
          <div className={`frog-panel-in w-full max-w-md rounded-2xl border-slate-400/30 p-4 sm:p-5 ${PANEL}`}>
            <h1 className="text-center text-2xl font-black tracking-wide text-purple-300 sm:text-3xl">
              ОБРЯД ВОСКРЕШЕНИЯ
            </h1>
            <p className="mt-1.5 text-center text-xs leading-relaxed text-slate-300 sm:text-sm">
              Духи болота предлагают слова, которые ела «{state.frogName}». Верный перевод — слово спасено, ошибка —
              слово <span className="font-bold text-red-300">сгорает навсегда</span>. Когда все слова кончатся — лягушка воскреснет.
            </p>

            {/* Счёт обряда: спасено / сгорело / осталось */}
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2 py-2">
                <div className="text-lg font-black text-emerald-300">{ritual.kept}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-200/80">Спасено</div>
              </div>
              <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-2 py-2">
                <div className="text-lg font-black text-red-300">{ritual.burned}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-red-200/80">Сгорело</div>
              </div>
              <div className="rounded-xl border border-slate-400/30 bg-slate-800/70 px-2 py-2">
                <div className="text-lg font-black text-slate-200">{remaining}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-slate-300">Осталось</div>
              </div>
            </div>

            {current ? (
              <>
                {/* Текущее слово: то русское (вводим английский), то английское (вводим русский) */}
                <div className="mt-4 rounded-xl border border-purple-300/30 bg-purple-500/10 px-4 py-3 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-purple-200/90">
                    {ruToEn ? 'Переведи на английский:' : 'Переведи на русский:'}
                  </p>
                  <p className="frog-timer-glow mt-1 break-words text-2xl font-black text-white sm:text-3xl">
                    {ruToEn ? current.ru : current.en}
                  </p>
                </div>
                <div className="mt-3">
                  <label htmlFor="ritual-answer" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-300">
                    Твой перевод
                  </label>
                  <Input
                    id="ritual-answer"
                    ref={ritualInputRef}
                    value={ritualAnswer}
                    disabled={ritualBusy}
                    onChange={(e) => setRitualAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && ritualAnswer.trim()) void ritualAct('answer', ritualAnswer.trim())
                    }}
                    placeholder={ruToEn ? 'английский перевод' : 'русский перевод'}
                    className="h-12 border-purple-300/40 bg-slate-800/80 text-lg text-white placeholder:text-slate-500"
                    autoComplete="off"
                  />
                  <Button
                    onClick={() => void ritualAct('answer', ritualAnswer.trim())}
                    disabled={ritualBusy || !ritualAnswer.trim()}
                    className="mt-2.5 h-12 w-full bg-gradient-to-b from-purple-500 to-purple-700 text-base font-black tracking-wide text-white shadow-[0_0_24px_rgba(168,85,247,0.35)] hover:from-purple-400 hover:to-purple-600 disabled:opacity-50"
                  >
                    {ritualBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flame className="mr-1.5 h-4 w-4" />}
                    Ответить духам
                  </Button>
                </div>
                {ritualNote && (
                  <p
                    aria-live="polite"
                    className={`mt-2.5 text-center text-sm font-bold ${
                      ritualNote.tone === 'good' ? 'text-emerald-300' : ritualNote.tone === 'warn' ? 'text-red-300' : 'text-sky-200'
                    }`}
                  >
                    {ritualNote.text}
                  </p>
                )}
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  Слово {Math.min(ritual.asked + 1, ritual.total)} из {ritual.total} · подсказки перевода не будет — вспоминай сам
                </p>
              </>
            ) : (
              <div className="mt-4 flex items-center justify-center gap-2 text-sm font-bold text-purple-200">
                <Loader2 className="h-4 w-4 animate-spin" /> Завершаем обряд…
              </div>
            )}

            <Button
              variant="outline"
              onClick={() => void ritualAct('cancel')}
              disabled={ritualBusy}
              className="mt-4 h-10 w-full border-slate-500/50 bg-slate-800/60 font-bold text-slate-300 hover:bg-slate-700/70"
            >
              Прервать обряд (спасённое уже учтено)
            </Button>
          </div>
        </div>
      </FullScreen>
    )
  }

  // ── Экран заведения лягушки / экран смерти ─────────────────────────────────
  if (phase === 'new' || phase === 'dead') {
    const dead = phase === 'dead'
    const nextEvoAt = dead && state ? frogEvolutionProgress(state.totalWords).nextAt : null
    const evoLeft = dead && state && nextEvoAt ? nextEvoAt - state.totalWords : 0
    return (
      <FullScreen
        scene={
          dead ? (
            <>
              <FrogDeathScene className="absolute inset-0 h-full w-full" frogName={state?.frogName} />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#02110f] via-[#02110f]/35 to-transparent" />
            </>
          ) : (
            <>
              <FrogScene stageIndex={0} />
              <div className="pointer-events-none absolute inset-0 bg-[#02110f]/45" />
            </>
          )
        }
      >
        {/* Панель слева на планшетах/десктопе: надгробие с именем питомца остаётся видно
            справа — раньше центральное меню перекрывало весь фон с могилой */}
        <div className="absolute inset-0 grid place-items-center overflow-y-auto p-3 sm:p-4 md:justify-items-start md:pl-6">
          <div className={`frog-panel-in w-full max-w-md rounded-2xl border-slate-400/30 p-4 sm:p-5 ${PANEL}`}>
            {dead && state ? (
              <>
                <h1 className="frog-timer-glow text-center text-3xl font-black tracking-wide text-cyan-300 sm:text-4xl">
                  ИГРА ОКОНЧЕНА!
                </h1>
                <p className="mt-2 text-center text-sm font-bold text-amber-200 sm:text-base">
                  Оля настигла и съела «{state.frogName}»! Она погибла от кринжа…
                </p>
                {/* Надгробие на фоне, но имя читается и в панели: R.I.P. + имя питомца */}
                <p className="mt-2 text-center text-xs font-black uppercase tracking-[0.2em] text-slate-400">
                  🕯 R.I.P. — <span className="normal-case tracking-normal">{state.frogName}</span>
                </p>
                {/* Реплика Ольги у надгробия (как на референсе) */}
                <div className="relative mx-auto mt-3 max-w-[95%] rounded-2xl border-2 border-amber-200/70 bg-[#f7f1df] px-4 py-2.5 text-center shadow-[0_6px_20px_rgba(0,0,0,0.45)]">
                  <span className="absolute -bottom-2 left-8 h-4 w-4 rotate-45 border-b-2 border-r-2 border-amber-200/70 bg-[#f7f1df]" aria-hidden />
                  <p className="text-sm font-black text-[#5a4632] sm:text-base">«Я всегда мечтала о такой лягушке!»</p>
                  <p className="mt-0.5 text-[11px] font-bold text-[#8a7358]">— Оля, забирая лягушку себе</p>
                </div>
                <div className="mt-4 space-y-1.5 rounded-xl border border-slate-400/20 bg-slate-800/60 p-3.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-300">Прожито дней:</span>
                    <span className="font-black text-amber-300">{state.dayNumber}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-300">Скормлено слов:</span>
                    <span className="font-black text-amber-300">{state.totalWords}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-300">До эволюции оставалось:</span>
                    <span className="font-black text-amber-300">
                      {evoLeft} {pluralRu(evoLeft, ['слово', 'слова', 'слов'])}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 border-t border-slate-400/20 pt-1.5">
                    <span className="text-slate-300">Рекорд слов за забег:</span>
                    <span className="font-black text-amber-300">{state.bestTotalWords}</span>
                  </div>
                </div>
                <p className="mt-3 text-center text-xs text-slate-400">
                  {state.totalWords > 0
                    ? 'Или проведи обряд воскрешения: вспомни скормленные слова — верные спасут лягушку, ошибочные сгорят.'
                    : 'Весь прогресс забега сброшен — новый питомец ждёт имени!'}
                </p>
                {state.totalWords > 0 && (
                  <Button
                    onClick={() => void ritualAct('start')}
                    disabled={ritualBusy}
                    className="mt-3 h-12 w-full bg-gradient-to-b from-purple-500 to-purple-700 text-base font-black tracking-wide text-white shadow-[0_0_24px_rgba(168,85,247,0.3)] hover:from-purple-400 hover:to-purple-600"
                  >
                    {ritualBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="mr-1.5 h-5 w-5" />}
                    ОБРЯД ВОСКРЕШЕНИЯ
                  </Button>
                )}
              </>
            ) : (
              <>
                <h1 className="text-center text-2xl font-black text-amber-300 sm:text-3xl">🐸 Заведи лягушку</h1>
                <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-slate-300">
                  <li>🐸 Ты сам вспоминаешь пару: слово на русском и его перевод на английский.</li>
                  <li>⏰ Один таймер — до прихода Оли (полночь по твоим часам). Думай в своём темпе.</li>
                  <li>📈 Норма 1-го дня: {frogNormForDay(1)} слов, каждый следующий день — на 1 больше.</li>
                  <li>💀 Не успеешь до прихода Оли — лягушка погибнет от кринжа, и всё начнётся заново.</li>
                  <li>✨ За каждое слово: +{FROG_XP_PER_WORD} XP. На брейкпоинтах лягушка эволюционирует.</li>
                </ul>
              </>
            )}

            <div className="mt-4">
              <label htmlFor="frog-name" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-400">
                Имя лягушки
              </label>
              <div className="flex gap-2">
                <Input
                  id="frog-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={60}
                  placeholder="Например, Ква"
                  className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !busy) void startRun()
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNewName(pickName())}
                  className="h-11 shrink-0 border-slate-500/50 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80"
                  aria-label="Случайное имя"
                  title="Случайное имя"
                >
                  <Dices className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <Button
              onClick={() => void startRun()}
              disabled={busy || !newName.trim()}
              className="mt-4 h-12 w-full bg-gradient-to-b from-sky-400 to-cyan-600 text-lg font-black tracking-wide text-white shadow-[0_0_24px_rgba(34,211,238,0.35)] hover:from-sky-300 hover:to-cyan-500"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : dead ? 'НАЧАТЬ ЗАНОВО' : 'Начать забег'}
            </Button>
            {runError && <p className="mt-2 text-center text-sm font-bold text-red-300">{runError}</p>}
            {dead && onExitMenu && (
              <Button
                variant="outline"
                onClick={onExitMenu}
                className="mt-2 h-11 w-full border-slate-500/50 bg-slate-800/60 font-bold text-slate-200 hover:bg-slate-700/70"
              >
                В меню
              </Button>
            )}
          </div>
        </div>
      </FullScreen>
    )
  }

  // ── Игровая сцена (fullscreen) ─────────────────────────────────────────────
  if (!state || !stageInfo || !evo) return null
  const rationDone = state.rationDone

  const bubbleTone =
    bubble?.tone === 'good'
      ? 'border-emerald-400/50 bg-[#06231b]/92 text-emerald-100'
      : bubble?.tone === 'warn'
        ? 'border-red-400/60 bg-[#260c0c]/92 text-red-100'
        : 'border-amber-300/50 bg-[#1d1505]/92 text-amber-100'

  return (
    <FullScreen scene={<FrogScene stageIndex={stageInfo.index} />}>
      {/* Оля подсматривает из-за панели словаря (на мобиле — из правого края) */}
      <OlyaPeek className="pointer-events-none absolute bottom-[34%] right-0 z-10 hidden h-[36%] w-auto sm:block lg:bottom-[24%] lg:h-[48%] lg:right-[302px]" />

      {/* ── Верхние панели: таймер + прогресс ── */}
      <div className="absolute left-0 right-0 top-0 z-20 flex flex-wrap items-start gap-2 p-3 sm:gap-3 sm:p-4 lg:right-[324px]">
        {/* Таймер: до прихода Оли, а после выполненного рациона — до следующего дня
            (лягушка уже сбежала, Оля не придёт — осталось дождаться новой нормы) */}
        <div
          className={`shrink-0 rounded-xl border-sky-400/40 px-3 py-1.5 sm:px-4 sm:py-2 ${PANEL}`}
          style={{ boxShadow: 'inset 0 0 0 2px rgba(56,189,248,0.14), 0 8px 24px rgba(0,0,0,0.5)' }}
        >
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wide text-sky-200/90 sm:text-[11px]">
              {rationDone ? 'До следующего дня' : 'До прихода Оли'}
            </span>
            <span className="rounded-full bg-sky-500/25 px-2 py-0.5 text-[10px] font-black text-sky-100">День {state.dayNumber}</span>
          </div>
          <div className="frog-timer-glow font-mono text-2xl font-black tabular-nums text-cyan-300 sm:text-3xl">
            {countdown === null ? '--:--:--' : formatCountdown(countdown)}
          </div>
        </div>

        {/* Кнопка словаря (мобильная): в одной строке с таймером, на sm+ — в конце ряда */}
        <button
          type="button"
          onClick={() => setDictOpen(true)}
          aria-label="Открыть словарный запас"
          className={`relative ml-auto grid h-12 w-12 shrink-0 place-items-center rounded-xl border-slate-400/30 text-slate-200 hover:bg-slate-700/50 sm:order-last sm:ml-0 ${PANEL} lg:hidden`}
        >
          <BookOpen className="h-5 w-5" />
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-emerald-500 px-1 text-[10px] font-black text-white">
            {vocab.length}
          </span>
        </button>

        {/* Новая лягушка: бросить текущий забег и завести нового питомца (на всех экранах) */}
        <button
          type="button"
          onClick={() => {
            setNewFrogName(pickName())
            setNewFrogOpen(true)
          }}
          aria-label="Завести новую лягушку"
          title="Завести новую лягушку"
          className={`relative grid h-12 w-12 shrink-0 place-items-center rounded-xl border-slate-400/30 text-slate-200 hover:bg-slate-700/50 sm:order-last ${PANEL}`}
        >
          <Egg className="h-5 w-5" />
        </button>

        {/* God-режим: снять/вернуть дневной лимит своей лягушки — кнопка прямо в игре,
            чтобы владельцу не приходилось искать её в god-панели профиля */}
        {godActive && state.alive && (
          <button
            type="button"
            onClick={() => void godUnlock()}
            aria-label={state.godUnlocked ? 'Вернуть дневной лимит' : 'Снять дневной лимит'}
            title={state.godUnlocked ? 'God: вернуть дневной лимит' : 'God: снять дневной лимит (дни идут подряд без ожидания полуночи)'}
            className={`relative grid h-12 w-12 shrink-0 place-items-center rounded-xl border-purple-400/40 text-purple-200 hover:bg-purple-900/40 sm:order-last ${PANEL}`}
          >
            {godBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : state.godUnlocked ? <Lock className="h-5 w-5" /> : <Unlock className="h-5 w-5" />}
            {state.godUnlocked && <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-purple-500 text-[9px] font-black text-white">∞</span>}
          </button>
        )}

        {/* Прогресс дня + эволюция. На узких экранах уходит второй строкой на всю ширину */}
        <div className={`relative w-full min-w-0 rounded-xl border-slate-400/30 px-3 py-2 sm:w-auto sm:max-w-xl sm:flex-1 sm:px-4 sm:py-2.5 ${PANEL}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-black text-white sm:text-base">
              Покормлено: <span className="text-emerald-400">{state.fedToday}</span> / {state.dailyNorm}{' '}
              {pluralRu(state.dailyNorm, ['слово', 'слова', 'слов'])}
            </span>
            <span className="hidden shrink-0 rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-black text-slate-950 sm:inline">
              +{FROG_XP_PER_WORD} XP за слово
            </span>
            {xpFloat > 0 && (
              <span key={xpFloat} className="frog-xp-float pointer-events-none absolute right-3 top-1 text-sm font-black text-amber-300">
                +{FROG_XP_PER_WORD} XP
              </span>
            )}
          </div>
          {/* Шкала эволюции с брейкпоинтами. Метки разнесены по двум рядам:
              соседние точки (10 и 50) на узкой панели сливаются в одно пятно */}
          <div className="relative mt-1.5 pb-6">
            <div className="h-2.5 overflow-hidden rounded-full border border-slate-600/60 bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 transition-[width] duration-500"
                style={{ width: `${Math.round(evo.progress * 100)}%` }}
              />
            </div>
            {FROG_EVOLUTION_STEPS.map((step, i) => {
              const reached = state.totalWords >= step
              const left = (step / maxStep) * 100
              return (
                <div key={step} className="absolute top-0 -translate-x-1/2" style={{ left: `${left}%` }}>
                  <span
                    className={`mx-auto -mt-0.5 block h-3.5 w-3.5 rounded-full ring-2 ring-[#0a1523] ${reached ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]' : 'bg-slate-500'}`}
                  />
                  <span
                    className={`hidden text-center text-[9px] font-bold sm:block ${i % 2 === 1 ? 'sm:mt-3.5' : 'mt-0.5'} ${reached ? 'text-amber-300' : 'text-slate-400'}`}
                  >
                    {step}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="text-[10px] font-bold text-slate-300 sm:text-[11px]">
            {evo.nextAt === null
              ? 'Максимальная стадия — легенда болот!'
              : `Эволюция: ${stageInfo.stage.title} → следующая на ${evo.nextAt} словах`}
          </div>
        </div>
      </div>

      {/* ── Словарный запас: сайдбар (lg) ── */}
      <aside
        aria-label="Словарный запас"
        className={`absolute bottom-4 right-4 top-4 z-20 hidden w-[300px] flex-col overflow-hidden rounded-2xl border-slate-400/30 lg:flex ${PANEL}`}
      >
        <VocabPanel vocab={vocab} totalWords={state.totalWords} bestTotalWords={state.bestTotalWords} escapes={state.escapes} />
      </aside>

      {/* ── Низ: реплика лягушки + ввод пары ── */}
      <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 px-3 pb-[calc(64px+env(safe-area-inset-bottom))] sm:px-4 lg:right-[324px]">
        <div aria-live="polite" className="w-full max-w-2xl">
          {bubble && (
            <div className={`inline-block max-w-full rounded-xl border px-4 py-2 text-sm font-bold shadow-xl ${bubbleTone}`}>
              {bubble.text}
            </div>
          )}
        </div>

        <div className={`w-full max-w-2xl rounded-2xl border-slate-400/30 p-3 ${PANEL}`}>
          {/* Сначала оба поля, потом кнопка */}
          <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
            <div>
              <label htmlFor="frog-ru" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-300">
                Слово на русском
              </label>
              <Input
                id="frog-ru"
                ref={ruRef}
                value={ru}
                disabled={busy || rationDone}
                onChange={(e) => setRu(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (en.trim()) void feed()
                    else enRef.current?.focus()
                  }
                }}
                placeholder="книга"
                className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
              />
            </div>
            <div>
              <label htmlFor="frog-en" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-300">
                Слово на английском
              </label>
              <Input
                id="frog-en"
                ref={enRef}
                value={en}
                disabled={busy || rationDone}
                onChange={(e) => setEn(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void feed()
                }}
                placeholder="book"
                className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
              />
            </div>
          </div>
          <div className="mt-2.5 flex justify-center">
            <Button
              onClick={() => void feed()}
              disabled={busy || rationDone}
              className="h-11 w-full bg-amber-400 text-base font-black tracking-wide text-slate-950 shadow-[0_6px_20px_rgba(251,191,36,0.3)] hover:bg-amber-300 disabled:opacity-50 sm:w-64"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Покормить'}
            </Button>
          </div>
          {rationDone && (
            <p className="mt-2 text-center text-xs font-bold text-emerald-300">
              🍽️ Рацион выполнен — {state.frogName} ждёт прихода Оли. Новая норма откроется после полуночи!
            </p>
          )}
        </div>
      </div>

      {/* ── Словарный запас: дровер (мобильный) ── */}
      {dictOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Закрыть словарный запас"
            className="absolute inset-0 h-full w-full cursor-default bg-black/60"
            onClick={() => setDictOpen(false)}
          />
          <aside
            role="dialog"
            aria-label="Словарный запас"
            className={`frog-panel-in absolute inset-y-0 right-0 flex w-[86%] max-w-[340px] flex-col overflow-hidden rounded-l-2xl border-slate-400/30 ${PANEL}`}
          >
            <VocabPanel
              vocab={vocab}
              totalWords={state.totalWords}
              bestTotalWords={state.bestTotalWords}
              escapes={state.escapes}
              onClose={() => setDictOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* ── Диалог «новая лягушка»: подтверждение бросить текущий забег ── */}
      <AlertDialog open={newFrogOpen} onOpenChange={setNewFrogOpen}>
        <AlertDialogContent className="max-w-md rounded-2xl border-slate-400/30 bg-[#0a1523] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-amber-300">Завести новую лягушку?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              {state.frogName} останется у Оли: забег завершится (смерть +1), дни и словарный запас сбросятся. Рекорд слов
              и побеги останутся.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="new-frog-name" className="block text-[11px] font-bold uppercase tracking-wide text-slate-300">
              Имя новой лягушки
            </label>
            <div className="flex gap-2">
              <Input
                id="new-frog-name"
                value={newFrogName}
                onChange={(e) => setNewFrogName(e.target.value)}
                maxLength={60}
                placeholder="Например, Ква"
                className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newFrogName.trim() && !busy) void startRun({ force: true, frogName: newFrogName })
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewFrogName(pickName())}
                className="h-11 shrink-0 border-slate-500/50 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80"
                aria-label="Случайное имя"
                title="Случайное имя"
              >
                <Dices className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={busy}
              className="rounded-xl border-slate-500/50 bg-slate-800/80 font-bold text-slate-200 hover:bg-slate-700/80"
            >
              Оставить {state.frogName}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void startRun({ force: true, frogName: newFrogName })}
              disabled={busy || !newFrogName.trim()}
              className="rounded-xl bg-gradient-to-b from-sky-400 to-cyan-600 font-black tracking-wide text-white hover:from-sky-300 hover:to-cyan-500"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Завести новую'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Оверлей празднования побега ── */}
      {celebrate && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-[#02110f]/75 p-4 backdrop-blur-sm">
          <div className={`frog-panel-in w-full max-w-sm rounded-2xl border-slate-400/30 p-6 text-center ${PANEL}`}>
            <div className="mb-2 text-5xl" aria-hidden>🎉🐸</div>
            <h2 className="mb-1.5 text-xl font-black text-amber-300">{celebrate.title}</h2>
            <p className="mb-4 text-sm text-slate-300">{celebrate.text}</p>
            <Button
              onClick={() => setCelebrate(null)}
              className="h-11 w-full bg-gradient-to-b from-sky-400 to-cyan-600 font-black tracking-wide text-white hover:from-sky-300 hover:to-cyan-500"
            >
              Отлично!
            </Button>
          </div>
        </div>
      )}
    </FullScreen>
  )
}
