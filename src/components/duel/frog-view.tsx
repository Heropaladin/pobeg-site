'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { applyServerStats, pluralRu, usePlayer } from '@/lib/player'
import {
  FROG_EVOLUTION_STEPS,
  FROG_XP_PER_WORD,
  frogEvolutionProgress,
  frogNormForDay,
  frogStageOf,
  type FrogFeedStatus,
  type FrogFedWord,
  type FrogStateDto,
} from '@/lib/frog'
import { sfx } from '@/lib/sound'
import { Dices, Loader2, PartyPopper, Skull, Timer } from 'lucide-react'

// ─── «Побег от Оли»: самостоятельное вспоминание слов ────────────────────────
// Игрок сам вспоминает пары «русское — английское» и кормит ими лягушку, чтобы
// та набрала сил сбежать от Оли до её прихода (локальная полночь игрока).
// Выполненная дневная норма = побег, проваленная = «Лягушка погибла от кринжа».

type Phase = 'loading' | 'error' | 'new' | 'game' | 'dead'

interface Bubble {
  text: string
  tone: 'info' | 'good' | 'warn'
}

// Милые имена для кубика
const NAME_IDEAS = [
  'Ква', 'Пузырик', 'Балбес', 'Лягушонок Пётр', 'Кваня', 'Болотник', 'Прыгун',
  'Зелёный Шустрик', 'Тофик', 'Жабандрос', 'Крок interpreter', 'Моська', 'Квакуша',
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

export function FrogView() {
  const profile = usePlayer((s) => s.profile)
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
      const res = await api.getFrogState({ playerId: profile.id, name: profile.name, avatar: profile.avatar, tzOffset })
      if (!mountedRef.current) return 'ok'
      applyServerStats(res.stats)
      setState(res.state)
      if (!res.state.exists) {
        setPhase('new')
        setBubble(null)
      } else if (!res.state.alive) {
        setPhase('dead')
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
          setBubble({ text: 'Дневной рацион выполнен! Я набралась сил и готова сбежать от Оли.', tone: 'good' })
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
    // Смена профиля (вход в другой аккаунт) — перезагружаем лягушку
  }, [loadState])

  // ── Таймер до прихода Оли ──────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== 'game') return
    const tick = () => setCountdown(msUntilMidnight())
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  // Полночь наступила: сервер должен закрыть день (побег или смерть).
  // Часы клиента и сервера могут чуть расходиться — опрашиваем до смены дня.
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
  const startRun = useCallback(async () => {
    setBusy(true)
    try {
      const res = await api.createFrogRun({ playerId: profile.id, frogName: newName, tzOffset, name: profile.name, avatar: profile.avatar })
      if (!mountedRef.current) return
      applyServerStats(res.stats)
      setState(res.state)
      setPhase('game')
      setCelebrate(null)
      sfx.start()
      setBubble({ text: 'Привет! Я — ' + res.state.frogName + '. Покормите меня словами, и я сбегу от Оли!', tone: 'info' })
    } catch (e) {
      if (mountedRef.current) {
        setBubble({ text: e instanceof Error ? e.message : 'Не удалось начать забег', tone: 'warn' })
      }
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [profile.id, profile.name, profile.avatar, newName, tzOffset])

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
      if (res.state) setState(res.state)
      applyFeedResult(res.status, res.message, res.hint, res.state)
    } catch (e) {
      if (!mountedRef.current) return
      setBubble({ text: e instanceof Error ? e.message : 'Не получилось скормить слово. Попробуй ещё раз.', tone: 'warn' })
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [busy, en, profile.avatar, profile.id, profile.name, ru, tzOffset])

  const applyFeedResult = useCallback(
    (status: FrogFeedStatus, message: string, hint: string | undefined, nextState: FrogStateDto | null) => {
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
            window.setTimeout(() => enRef.current?.focus(), 30)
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
          setBubble({ text: hint ? `${message} (верно будет: «${hint}»)` : message, tone: status === 'RATION_DONE' || status === 'DEAD' ? 'info' : 'warn' })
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
  const vocabNewestFirst = useMemo(() => [...vocab].reverse(), [vocab])

  // ── Экран ошибки ───────────────────────────────────────────────────────────
  if (phase === 'loading') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <div className="flex items-center justify-center gap-2 font-black text-teal-600">
          <Loader2 className="h-5 w-5 animate-spin" /> Лягушка пробирается сквозь болота…
        </div>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="mb-4 font-bold text-red-600">{errorText || 'Болото затопило соединение.'}</p>
        <Button onClick={() => void loadState()} className="bg-teal-600 text-white hover:bg-teal-700">
          Попробовать снова
        </Button>
      </div>
    )
  }

  // ── Экран заведения лягушки ────────────────────────────────────────────────
  if (phase === 'new' || phase === 'dead') {
    const dead = phase === 'dead'
    return (
      <div className="mx-auto max-w-xl px-4 py-6">
        <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 text-white shadow-2xl">
          <div className="relative h-52 overflow-hidden sm:h-64">
            { }
            <img
              src={dead ? '/frog/stage-1.jpg' : '/frog/stage-0.jpg'}
              alt={dead ? 'Лягушка не сбежала от Оли' : 'Головастик на кувшинке'}
              className={`h-full w-full object-cover ${dead ? 'grayscale' : ''}`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4">
              <h1 className="flex items-center gap-2 text-2xl font-black">
                {dead ? <Skull className="h-6 w-6 text-red-400" /> : <PartyPopper className="h-6 w-6 text-amber-400" />}
                {dead ? 'Лягушка погибла от кринжа!' : 'Заведи лягушку'}
              </h1>
            </div>
          </div>
          <div className="space-y-4 p-5">
            {dead && state && (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-900 p-3">
                  <div className="text-xl font-black text-amber-400">{state.totalWords}</div>
                  <div className="text-[11px] text-slate-400">слов съедено</div>
                </div>
                <div className="rounded-xl bg-slate-900 p-3">
                  <div className="text-xl font-black text-amber-400">{state.dayNumber}</div>
                  <div className="text-[11px] text-slate-400">{pluralRu(state.dayNumber, ['день', 'дня', 'дней'])} в забеге</div>
                </div>
                <div className="rounded-xl bg-slate-900 p-3">
                  <div className="text-xl font-black text-amber-400">{state.bestTotalWords}</div>
                  <div className="text-[11px] text-slate-400">рекорд слов</div>
                </div>
              </div>
            )}
            {dead && (
              <p className="text-sm text-slate-300">
                Оля пришла, а дневная норма слов так и не была выполнена. Весь прогресс забега сброшен —
                новый питомец ждёт имени!
              </p>
            )}
            {!dead && (
              <ul className="space-y-1.5 text-sm text-slate-300">
                <li>🐸 Ты сам вспоминаешь пару: слово на русском и его перевод на английский.</li>
                <li>⏰ Один таймер — до прихода Оли (полночь по твоим часам). Думай в своём темпе.</li>
                <li>📈 Норма 1-го дня: {frogNormForDay(1)} слов, каждый следующий день — на 1 больше.</li>
                <li>💀 Не успеешь до прихода Оли — лягушка погибнет от кринжа, и всё начнётся заново.</li>
                <li>✨ За каждое слово: +{FROG_XP_PER_WORD} XP. На брейкпоинтах лягушка эволюционирует.</li>
              </ul>
            )}
            <div>
              <label htmlFor="frog-name" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-400">
                Имя лягушки
              </label>
              <div className="flex gap-2">
                <Input
                  id="frog-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={24}
                  placeholder="Например, Ква"
                  className="h-11 border-slate-700 bg-slate-900 text-white placeholder:text-slate-500"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !busy) void startRun()
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNewName(pickName())}
                  className="h-11 shrink-0 border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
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
              className="h-12 w-full bg-amber-400 text-lg font-black text-slate-950 hover:bg-amber-300"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : dead ? 'Начать новый забег' : 'Начать забег'}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  // ── Игровая сцена ──────────────────────────────────────────────────────────
  if (!state || !stageInfo || !evo) return null
  const rationDone = state.rationDone

  return (
    <div className="mx-auto max-w-5xl px-3 pb-6 pt-1 sm:px-4">
      {/* Шапка вкладки */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-black text-slate-800">🐸 Побег от Оли</h1>
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <span className="rounded-full bg-slate-900 px-2.5 py-1 text-white">День {state.dayNumber}</span>
          <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-white">{stageInfo.stage.title}</span>
          <span className="rounded-full bg-amber-400 px-2.5 py-1 text-slate-950">+{FROG_XP_PER_WORD} XP за слово</span>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* ── Сцена ── На мобиле панели идут в потоке вокруг картинки (сцена 16/10
            слишком низкая для всех оверлеев), на lg — всё поверх сцены как в концепте */}
        <div className="relative flex flex-col overflow-hidden rounded-3xl border-4 border-slate-900 bg-slate-950 shadow-2xl">
          {/* Затемнение снизу — читаемость реплики и ввода поверх картинки */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent" />

          {/* Оля подсматривает справа */}
          <img
            src="/frog/olga.jpg"
            alt="Оля подсматривает из кустов"
            className="pointer-events-none absolute bottom-28 right-0 h-[38%] w-auto max-w-[45%] opacity-90 lg:bottom-0 lg:h-[55%]"
            style={{
              maskImage: 'radial-gradient(ellipse 90% 90% at 60% 55%, black 52%, transparent 76%)',
              WebkitMaskImage: 'radial-gradient(ellipse 90% 90% at 60% 55%, black 52%, transparent 76%)',
            }}
          />

          {/* Верхние панели: таймер + прогресс дня. Флекс-строка — панели
              не перекрываются и аккуратно переносятся на узких экранах */}
          <div className="pointer-events-none relative z-20 flex flex-wrap items-start gap-2 p-3 lg:absolute lg:inset-x-4 lg:top-4 lg:p-0">
            <div className="pointer-events-auto rounded-2xl border-2 border-amber-500/80 bg-slate-950/90 px-4 py-2 shadow-lg backdrop-blur">
              <div className="mb-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-200/90">До прихода Оли:</div>
              <div
                className="font-mono text-2xl font-black tabular-nums text-cyan-300 sm:text-3xl"
                style={{ textShadow: '0 0 12px rgba(103,232,249,0.55)' }}
              >
                {countdown === null ? '--:--:--' : formatCountdown(countdown)}
              </div>
            </div>

            <div className="pointer-events-auto min-w-[260px] flex-1 rounded-2xl border-2 border-slate-900/70 bg-slate-950/85 px-4 py-2.5 shadow-lg backdrop-blur sm:max-w-[540px]">
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-black text-white sm:text-base">
                  Покормлено: <span className="text-emerald-400">{state.fedToday}</span> / {state.dailyNorm}{' '}
                  {pluralRu(state.dailyNorm, ['слово', 'слова', 'слов'])}
                </span>
                {xpFloat > 0 && (
                  <span key={xpFloat} className="frog-xp-float text-sm font-black text-amber-300">
                    +{FROG_XP_PER_WORD} XP
                  </span>
                )}
              </div>
              {/* Шкала эволюции с брейкпоинтами */}
              <div className="relative pb-4">
                <div className="h-3 overflow-hidden rounded-full border border-slate-700 bg-slate-900">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 transition-[width] duration-500"
                    style={{ width: `${Math.round(evo.progress * 100)}%` }}
                  />
                </div>
                {FROG_EVOLUTION_STEPS.map((step) => {
                  const reached = state.totalWords >= step
                  const left = (step / maxStep) * 100
                  return (
                    <div key={step} className="absolute top-0 -translate-x-1/2" style={{ left: `${left}%` }}>
                      <span
                        className={`mx-auto block h-3 w-3 -translate-y-0 rounded-full ring-2 ring-slate-950 ${
                          reached ? 'bg-amber-400' : 'bg-slate-600'
                        }`}
                      />
                      <span className={`mt-0.5 block text-center text-[10px] font-bold ${reached ? 'text-amber-300' : 'text-slate-400'}`}>
                        {step}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="text-[11px] font-bold text-slate-300">
                {evo.nextAt === null
                  ? 'Максимальная стадия — легенда болот!'
                  : `Эволюция: ${stageInfo.stage.title} → следующая на ${evo.nextAt} словах`}
              </div>
            </div>
          </div>

          {/* Картинка сцены: на мобиле — после панелей, на lg — под оверлеями */}
          <img
            src={stageInfo.stage.img}
            alt={`${state.frogName} — стадия «${stageInfo.stage.title}»`}
            className="aspect-[16/10] w-full object-cover"
          />

          {/* Реплика лягушки */}
          <div aria-live="polite" className="relative z-20 px-3 pb-1 lg:absolute lg:inset-x-4 lg:bottom-28 lg:px-0 lg:pb-0">
            {bubble && (
              <div
                className={`inline-block max-w-lg rounded-2xl border px-4 py-2 text-sm font-bold shadow-xl ${
                  bubble.tone === 'good'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : bubble.tone === 'warn'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-amber-200 bg-amber-50 text-slate-900'
                }`}
              >
                {bubble.text}
              </div>
            )}
          </div>

          {/* Ввод пары слов */}
          <div className="relative z-20 mt-2 px-3 pb-3 lg:absolute lg:inset-x-4 lg:bottom-4 lg:mt-0 lg:px-0 lg:pb-0">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-3 shadow-2xl backdrop-blur">
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                <div>
                  <label htmlFor="frog-ru" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400">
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
                    className="h-11 border-slate-700 bg-slate-900 text-white placeholder:text-slate-500"
                  />
                </div>
                <Button
                  onClick={() => void feed()}
                  disabled={busy || rationDone}
                  className="h-11 bg-amber-50 px-6 font-black text-slate-950 hover:bg-white disabled:opacity-50 sm:mt-5"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Скормить'}
                </Button>
                <div>
                  <label htmlFor="frog-en" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-400">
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
                    className="h-11 border-slate-700 bg-slate-900 text-white placeholder:text-slate-500"
                  />
                </div>
              </div>
              {rationDone && (
                <p className="mt-2 text-center text-xs font-bold text-emerald-300">
                  🍽️ Дневной рацион выполнен — {state.frogName} ждёт прихода Оли. Новая норма откроется после полуночи!
                </p>
              )}
            </div>
          </div>

          {/* Оверлей празднования побега */}
          {celebrate && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm">
              <div className="w-full max-w-sm rounded-3xl border-2 border-amber-400/70 bg-slate-950 p-6 text-center shadow-2xl">
                <div className="mb-2 text-5xl">🎉🐸</div>
                <h2 className="mb-1.5 text-xl font-black text-amber-300">{celebrate.title}</h2>
                <p className="mb-4 text-sm text-slate-300">{celebrate.text}</p>
                <Button
                  onClick={() => setCelebrate(null)}
                  className="h-11 w-full bg-amber-400 font-black text-slate-950 hover:bg-amber-300"
                >
                  Отлично!
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* ── Словарный запас ──────────────────────────────────────────────── */}
        <aside className="overflow-hidden rounded-3xl border-4 border-slate-900 bg-slate-950 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <h2 className="font-black text-white">Словарный запас</h2>
            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">{vocab.length}</span>
          </div>
          <div className="nice-scroll max-h-64 overflow-y-auto p-2 lg:max-h-[420px]" role="list" aria-label="Съеденные слова">
            {vocabNewestFirst.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-slate-500">
                Лягушка пока не попробовала ни одного слова. Скорми первую пару!
              </p>
            ) : (
              vocabNewestFirst.map((w: FrogFedWord, i) => (
                <div
                  key={`${w.ru}-${w.en}`}
                  role="listitem"
                  className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm odd:bg-slate-900/70"
                >
                  <span aria-hidden className="text-base">{iconForWord(vocabNewestFirst.length - 1 - i)}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-bold text-slate-100">{w.ru}</span>
                    <span className="text-slate-500"> — </span>
                    <span className="text-slate-300">{w.en}</span>
                  </span>
                  <span className="text-[10px] font-bold text-slate-500">д.{w.day}</span>
                </div>
              ))
            )}
          </div>
          <div className="border-t border-slate-800 px-4 py-2.5 text-[11px] leading-relaxed text-slate-400">
            Съедено за забег: <span className="font-bold text-slate-200">{state.totalWords}</span> · Рекорд:{' '}
            <span className="font-bold text-slate-200">{state.bestTotalWords}</span> · Побегов:{' '}
            <span className="font-bold text-slate-200">{state.escapes}</span>
          </div>
        </aside>
      </div>
    </div>
  )
}
