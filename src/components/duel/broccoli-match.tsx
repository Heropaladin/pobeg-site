'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  BroccoliClient,
  type BroccoliDestroyed,
  type BroccoliEaten,
  type BroccoliLobbyPlayer,
  type BroccoliResults,
  type BroccoliSnapshot,
  type BroccoliWaveClear,
} from '@/lib/broccoli-client'
import { api } from '@/lib/api'
import { localDayKey, localTzOffset } from '@/lib/player'
import { queueStudyDay } from '@/lib/study-day-queue'
import { sfx } from '@/lib/sound'
import { PlayerAvatar } from './player-avatar'
import { useToast } from '@/hooks/use-toast'
import { Loader2 } from 'lucide-react'

// ─── Арена «броуГалли»: 4 конвеера → лягушка в центре ───────────────────────
// Арена масштабируется под разрешение экрана: ширина подгоняется под доступную
// высоту viewport, все элементы арены — в container query единицах (cqw).

interface FxItem {
  key: number
  kind: 'destroyed' | 'eaten'
  lane: number
  progress: number
  text: string
  sub?: string
  at: number
}

interface WaveBannerState {
  wave: number
  speed: number
  intervalMs?: number
  perfect?: boolean
  breather?: boolean
}

interface BroccoliMatchProps {
  client: BroccoliClient
  code: string
  myPlayerId: string
  myName: string
  myAvatar: string
  myFrame?: string
  soundOn: boolean
  onExit: () => void
  onRestart: () => void
}

const FX_LIFETIME_MS = 1300

// Ширина игровой колонки (и арены): упирается в свободную высоту экрана.
// Во время матча нижняя навигация скрыта, поэтому резерв всего ~250px —
// шапка, HUD, шкала калорий и ввод. Потолок 1400px — арена крупная, но без гигантомании.
const COLUMN_WIDTH = 'min(100%, calc(max(52vh, 100dvh - 250px) * 4 / 3), 1400px)'

// Угол дорожки: дорожки идут по кругу от верхней (0) по часовой —
// при 2 дорожках верх/низ, при 4 — как раньше, при 6 добавляются диагонали
function laneAngle(lane: number, lanes: number): number {
  return (lane * 360) / Math.max(2, lanes)
}

// Позиция булочки на конвеере, % арены (p=0 — край, p=1 — центр с лягушкой).
// Старт не вплотную к краю (9%), иначе чип слова на спавне наполовину срезается
// краем арены и слово не прочитать. Обобщает прежние 4 направления на 2/4/6 дорожек.
function lanePos(lane: number, lanes: number, p: number): { x: number; y: number } {
  const dist = 41 * (1 - p)
  const rad = (laneAngle(lane, lanes) * Math.PI) / 180
  return { x: 50 + dist * Math.sin(rad), y: 50 - dist * Math.cos(rad) }
}

function caloriesColor(fraction: number): string {
  if (fraction >= 0.85) return '#E11D48'
  if (fraction >= 0.6) return '#F59E0B'
  return '#10B981'
}

function intervalSeconds(ms?: number): string {
  return ((ms ?? 3600) / 1000).toFixed(1)
}

// ─── Панель игрока в углу арены: аватар с рамкой, имя, уровень, спасённые ───
function PlayerCornerPanel({ p, me }: { p: BroccoliLobbyPlayer; me: boolean }) {
  return (
    <div
      className={`flex max-w-[44%] items-center gap-2 rounded-2xl border-2 bg-gradient-to-b from-white to-orange-50/95 px-2 py-1.5 shadow-[0_2px_10px_rgba(120,80,20,0.16)] backdrop-blur-[2px] ${
        me ? 'border-teal-300 ring-2 ring-teal-200/80' : 'border-[#EAD9B8]'
      }`}
    >
      <PlayerAvatar avatar={p.avatar} frame={p.frame || undefined} size="h-11 w-11 text-2xl" />
      <span className="min-w-0 text-left">
        <span className="flex items-center gap-1 leading-tight">
          <span className="max-w-[96px] truncate text-[12px] font-black text-gray-800">{p.name}</span>
          {me && (
            <span className="shrink-0 rounded-full bg-teal-500 px-1.5 py-px text-[9px] font-black uppercase text-white">
              вы
            </span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-1 leading-tight">
          <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-black text-amber-700">
            Ур. {p.level ?? 1}
          </span>
          <span
            className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-px text-[10px] font-black text-emerald-700"
            title="Спасено булочек"
          >
            🥦 {p.destroyed}
          </span>
        </span>
      </span>
    </div>
  )
}

// Пустой слот: приглушённая панель «ждём игрока»
function EmptyCornerPanel({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-[#C9BC9C]/70 bg-white/50 px-2 py-1.5 backdrop-blur-[2px]">
      <span
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-orange-50 text-xl text-orange-300"
        aria-hidden
      >
        ?
      </span>
      <span className="text-[10px] font-bold leading-tight text-gray-400">{text}</span>
    </div>
  )
}

export function BroccoliMatch({
  client,
  code,
  myPlayerId,
  myName,
  myAvatar,
  myFrame,
  soundOn,
  onExit,
  onRestart,
}: BroccoliMatchProps) {
  const [snap, setSnap] = useState<BroccoliSnapshot | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [final, setFinal] = useState<BroccoliResults | null>(null)
  const [fx, setFx] = useState<FxItem[]>([])
  const [input, setInput] = useState('')
  const [missText, setMissText] = useState('')
  const [wobble, setWobble] = useState(0)
  const [connected, setConnected] = useState(client.connected)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const { toast } = useToast()
  // Бипка за победу (10 волн) — раз в день, как за прохождение юнита
  const streakRequestedRef = useRef(false)
  // Баннер «волна очищена» прячем через 2.6с
  const [waveBanner, setWaveBanner] = useState<WaveBannerState | null>(null)
  const waveBannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Позиции булочек: сервер шлёт progress каждые ~150мс, клиент плавно
  // дотягивает между тиками по времени — часы клиента не влияют.
  const [interp, setInterp] = useState<Record<string, { p: number; t: number; travelMs: number }>>({})
  const inputRef = useRef<HTMLInputElement | null>(null)
  const soundRef = useRef(soundOn)
  useEffect(() => {
    soundRef.current = soundOn
  }, [soundOn])
  const fxSeq = useRef(0)

  const setWaveBannerSafe = useCallback((value: WaveBannerState | null) => {
    setWaveBanner(value)
    if (waveBannerTimer.current) clearTimeout(waveBannerTimer.current)
    if (value) {
      waveBannerTimer.current = setTimeout(() => setWaveBanner(null), 2600)
    }
  }, [])

  // На размонтировании гасим отложенное скрытие баннера — таймер не стреляет
  // в мёртвый компонент
  useEffect(() => {
    return () => {
      if (waveBannerTimer.current) clearTimeout(waveBannerTimer.current)
    }
  }, [])

  // ── Socket-события ────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onState = (payload: unknown) => {
      const s = payload as BroccoliSnapshot
      if (!s || typeof s !== 'object' || !Array.isArray(s.pastries)) return
      const t = Date.now()
      const nextInterp: Record<string, { p: number; t: number; travelMs: number }> = {}
      for (const p of s.pastries) {
        nextInterp[p.id] = { p: p.progress, t, travelMs: p.travelMs }
      }
      setInterp(nextInterp)
      setSnap(s)
    }

    const onDestroyed = (payload: unknown) => {
      const d = payload as BroccoliDestroyed
      if (!d?.pastryId) return
      setSnap((prev) => (prev ? { ...prev, pastries: prev.pastries.filter((x) => x.id !== d.pastryId) } : prev))
      setInterp((prev) => {
        const next = { ...prev }
        delete next[d.pastryId]
        return next
      })
      fxSeq.current += 1
      setFx((prev) => [
        ...prev.slice(-8),
        {
          key: fxSeq.current,
          kind: 'destroyed',
          lane: d.lane,
          progress: d.progress,
          text: '🥦 Спасено!',
          sub: `${d.term} → ${d.translation}`,
          at: Date.now(),
        },
      ])
      if (soundRef.current) sfx.correct()
    }

    const onEaten = (payload: unknown) => {
      const e = payload as BroccoliEaten
      if (!e?.pastryId) return
      setSnap((prev) => (prev ? { ...prev, pastries: prev.pastries.filter((x) => x.id !== e.pastryId) } : prev))
      setInterp((prev) => {
        const next = { ...prev }
        delete next[e.pastryId]
        return next
      })
      fxSeq.current += 1
      setFx((prev) => [
        ...prev.slice(-8),
        {
          key: fxSeq.current,
          kind: 'eaten',
          lane: 0,
          progress: 1,
          text: '+1000 ккал',
          sub: `${e.term} → ${e.translation}`,
          at: Date.now(),
        },
      ])
      setWobble((w) => w + 1)
      if (soundRef.current) sfx.wrong()
    }

    const onWaveClear = (payload: unknown) => {
      const w = payload as BroccoliWaveClear
      setWaveBannerSafe({
        wave: w.clearedWave ?? 0,
        speed: w.nextWaveSpeedMul ?? 1,
        intervalMs: w.nextWaveIntervalMs,
        perfect: Boolean(w.perfect),
        breather: Boolean(w.breather),
      })
    }

    const onCountdown = (payload: unknown) => {
      const c = payload as { seconds?: number }
      setCountdown(c?.seconds ?? null)
      if (soundRef.current) sfx.countdown()
    }

    const onStart = () => {
      setCountdown(null)
      if (soundRef.current) sfx.start()
    }

    const onFinished = (payload: unknown) => {
      const f = payload as BroccoliResults
      setFinal(f)
      setCountdown(null)
      // Победа (все волны) — бипка для учебного стрика, раз в день, как за юнит
      if (f.outcome === 'victory' && !streakRequestedRef.current) {
        streakRequestedRef.current = true
        const dayPayload = {
          playerId: myPlayerId,
          localDay: localDayKey(),
          tzOffset: localTzOffset(),
        }
        api
          .recordStudyDay({ ...dayPayload, name: myName, avatar: myAvatar })
          .then((res) => {
            if (res.countedToday) {
              toast({
                title: '⚡ Бипка за победу!',
                description: `Все ${f.totalWaves} волн — день учёбы засчитан. Серия: ${res.streak}`,
              })
            }
          })
          .catch(() => {
            // Сервер недоступен — бипка уйдёт в очередь и дОтправится позже
            queueStudyDay(dayPayload)
          })
      }
    }

    const onConnect = () => {
      setConnected(true)
      setJoinError(null)
      // Реконнект: переприсоединяемся к комнате (сервер поддерживает rejoin).
      // Если комната исчезла (сервис перезапустился без снапшота) — показываем
      // понятный экран «Матч прерван», а не бесконечное «Переподключение…».
      client
        .join(code, { id: myPlayerId, name: myName, avatar: myAvatar, frame: myFrame })
        .catch((err) => setJoinError(err instanceof Error ? err.message : 'Не удалось вернуться в игру'))
    }
    const onLost = () => setConnected(false)

    client.on('broccoli:state', onState)
    client.on('broccoli:destroyed', onDestroyed)
    client.on('broccoli:eaten', onEaten)
    client.on('broccoli:waveClear', onWaveClear)
    client.on('broccoli:countdown', onCountdown)
    client.on('broccoli:start', onStart)
    client.on('broccoli:finished', onFinished)
    client.on('connect', onConnect)
    client.on('disconnect', onLost)
    client.on('connect_error', onLost)

    return () => {
      client.off('broccoli:state', onState)
      client.off('broccoli:destroyed', onDestroyed)
      client.off('broccoli:eaten', onEaten)
      client.off('broccoli:waveClear', onWaveClear)
      client.off('broccoli:countdown', onCountdown)
      client.off('broccoli:start', onStart)
      client.off('broccoli:finished', onFinished)
      client.off('connect', onConnect)
      client.off('disconnect', onLost)
      client.off('connect_error', onLost)
    }
  }, [client, code, myPlayerId, myName, myAvatar, myFrame, setWaveBannerSafe, toast])

  // ── Игровой цикл отрисовки (~30 fps) ──────────────────────────────────────
  useEffect(() => {
    let raf = 0
    let last = 0
    const loop = (ts: number) => {
      if (ts - last > 33) {
        last = ts
        setNow(Date.now())
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  // ── Ответ игрока ──────────────────────────────────────────────────────────
  const submitAnswer = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault()
      const value = input.trim()
      if (!value || final) return
      try {
        const res = await client.answer(code, myPlayerId, value)
        setInput('')
        if (res.correct) {
          setMissText('')
        } else {
          setMissText('Мимо! Ни одна булочка не узнала свой перевод')
          inputRef.current?.animate(
            [
              { transform: 'translateX(0)' },
              { transform: 'translateX(-7px)' },
              { transform: 'translateX(7px)' },
              { transform: 'translateX(-5px)' },
              { transform: 'translateX(5px)' },
              { transform: 'translateX(0)' },
            ],
            { duration: 450, easing: 'ease-out' },
          )
          if (soundRef.current) sfx.wrong()
          setTimeout(() => setMissText(''), 1600)
        }
      } catch (err) {
        // Комната исчезла (сервис перезапустился) — покажем «Матч прерван»,
        // простая сетевая ошибка — оставляем ввод
        if (err instanceof Error && /Комната не найдена/.test(err.message)) {
          setJoinError(err.message)
        }
      }
    },
    [client, code, myPlayerId, input, final],
  )

  const calFraction = snap ? Math.min(1, snap.calories / snap.maxCalories) : 0
  const ringColor = caloriesColor(calFraction)
  const circumference = 2 * Math.PI * 46

  const players = snap?.players ?? []
  const lanes = Math.max(2, snap?.lanes ?? 4)

  const renderedPastries = useMemo(() => {
    if (!snap) return []
    return snap.pastries.map((p) => {
      const st = interp[p.id]
      const progress = st
        ? Math.min(0.985, st.p + Math.max(0, now - st.t) / st.travelMs)
        : p.progress
      // Чип ближе к лягушке — выше по z: при сближении у центра читается самое
      // срочное слово, а не случайное по порядку DOM.
      return { ...p, pos: lanePos(p.lane, lanes, progress), z: 12 + Math.round(progress * 12) }
    })
  }, [snap, interp, now, lanes])

  const renderedFx = useMemo(() => fx.filter((f) => now - f.at < FX_LIFETIME_MS), [fx, now])

  return (
    <div className="mx-auto w-full max-w-[1440px] px-3 pb-4">
      {/* Игровая колонка: по ширине арены, чтобы HUD и ввод не разъезжались */}
      <div className="mx-auto flex w-full flex-col" style={{ width: COLUMN_WIDTH }}>
        {/* HUD: волна, скорость, интервал слов (игроки — панелями в углах арены) */}
        <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
          <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-black text-teal-700">
            Волна {snap?.wave ?? 1}/{snap?.totalWaves ?? 10}
          </span>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-black text-amber-700">
            Скорость ×{(snap?.speedMul ?? 1).toFixed(2)}
          </span>
          <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-black text-orange-600">
            Слово каждые {intervalSeconds(snap?.spawnIntervalMs)} с
          </span>
          {snap?.travelMs ? (
            <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-black text-purple-700">
              Слово едет {Math.round(snap.travelMs / 1000)} с
            </span>
          ) : null}
          <span className="rounded-full bg-stone-200/80 px-3 py-1 text-xs font-black text-stone-600">
            Слов в волне: {snap?.spawnedInWave ?? 0}/{snap?.waveTotal ?? 0}
          </span>
        </div>

        {/* Шкала калорий */}
        <div className="mb-2 w-full">
          <div className="flex items-baseline justify-between text-xs font-bold">
            <span className={calFraction >= 0.85 ? 'text-rose-600' : 'text-gray-600'}>
              🐸 Лягуха: {snap?.calories ?? 0} / {snap?.maxCalories ?? 30000} ккал
            </span>
            <span className="text-gray-400">по {snap?.calPerPastry ?? 1000} ккал за булочку</span>
          </div>
          <div className="mt-1 h-3.5 overflow-hidden rounded-full bg-gray-200/90">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${Math.round(calFraction * 100)}%`,
                background: caloriesColor(calFraction),
              }}
            />
          </div>
        </div>

        {/* Арена: на десктопе 4/3 от колонки, на узких экранах выше (до бюджета высоты) */}
        <div
          className="relative aspect-[4/3] w-full max-[640px]:aspect-auto max-[640px]:h-[min(calc(100dvh_-_250px),calc((100vw_-_24px)_*_5_/_4))] select-none overflow-hidden rounded-3xl border-4 border-[#EADFC3] bg-[#FAF3E3]"
          role="img"
          aria-label={`Арена: ${lanes} конвееров с выпечкой едут к лягушке в центре`}
          style={{ containerType: 'inline-size' }}
        >
          {/* Панельки игроков в углах: аватар, имя, уровень, спасённые булочки */}
          <div className="absolute left-2 top-2 z-[25]">
            {players.find((p) => p.slot === 1) ? (
              <PlayerCornerPanel p={players.find((p) => p.slot === 1)!} me={players.find((p) => p.slot === 1)!.playerId === myPlayerId} />
            ) : (
              <EmptyCornerPanel text="Слот свободен" />
            )}
          </div>
          <div className="absolute right-2 top-2 z-[25] flex justify-end">
            {players.find((p) => p.slot === 2) ? (
              <PlayerCornerPanel p={players.find((p) => p.slot === 2)!} me={players.find((p) => p.slot === 2)!.playerId === myPlayerId} />
            ) : (
              <EmptyCornerPanel text="Ждём второго" />
            )}
          </div>

          {/* Конвееры: 2, 4 или 6 (настройка комнаты). Полосы — по кругу от верхней
              по часовой: контейнер вращается на угол дорожки, внутри — «верхняя»
              полоса с бегущими штрихами к центру. Цвет чередуется синий/розовый. */}
          {Array.from({ length: lanes }, (_, i) => {
            const ang = laneAngle(i, lanes)
            const diagonal = ang % 90 !== 0
            const blue = i % 2 === 0
            return (
              <div key={i} className="absolute inset-0" style={{ transform: `rotate(${ang}deg)` }} aria-hidden>
                <div
                  className={`absolute left-1/2 top-0 -translate-x-1/2 rounded-b-xl border-2 border-t-0 ${
                    blue ? 'border-[#6D9CBB] bg-[#A9CBE0]' : 'border-[#C4709B] bg-[#E49CBE]'
                  }`}
                  style={{ height: diagonal ? '55%' : '47%', width: 'max(34px,8cqw)' }}
                >
                  <div
                    className="absolute left-1/2 top-1 h-[calc(100%-10px)] w-1.5 -translate-x-1/2"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(to bottom, rgba(255,255,255,0.9) 0 8px, transparent 8px 22px)',
                      animation: 'belt-down 0.85s linear infinite',
                    }}
                  />
                </div>
              </div>
            )
          })}

          {/* Центр: кольцо калорий + тарелка с лягушкой */}
          <svg
            className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-[max(84px,21cqw)] w-[max(84px,21cqw)] -translate-x-1/2 -translate-y-1/2 -rotate-90"
            viewBox="0 0 100 100"
            aria-hidden="true"
          >
            <circle cx="50" cy="50" r="46" fill="none" stroke="#E7E2D3" strokeWidth="5" />
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke={ringColor}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={`${Math.round(calFraction * circumference)} ${circumference}`}
            />
          </svg>
          <div className="absolute left-1/2 top-1/2 z-10 h-[max(72px,18cqw)] w-[max(72px,18cqw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full border-4 border-[#D9B98A] bg-white shadow-md">
            <img
              key={wobble}
              src="/broccoli/frog.png"
              alt="Лягуха на тарелке"
              className={`h-full w-full object-cover ${wobble > 0 ? 'broccoli-frog-wobble' : ''}`}
            />
          </div>

          {/* Выпечка на конвеерах */}
          {renderedPastries.map((p) => (
            <div
              key={p.id}
              className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
              style={{ left: `${p.pos.x}%`, top: `${p.pos.y}%`, zIndex: p.z }}
            >
              <span
                className="text-[max(26px,6cqw)] leading-none drop-shadow-md"
                style={{ animation: 'pastry-bob 1.6s ease-in-out infinite' }}
              >
                {p.emoji}
              </span>
              <span className="mt-1 max-w-[30cqw] rounded-xl border border-stone-300/90 bg-white px-2 py-0.5 text-center text-[max(12px,2.1cqw)] font-bold leading-tight text-gray-800 shadow-[0_1px_3px_rgba(0,0,0,0.18),0_0_0_3px_rgba(255,255,255,0.8)] line-clamp-3 break-words">
                {p.term}
              </span>
            </div>
          ))}

          {/* Всплывающие эффекты (спасено/съедено) */}
          {renderedFx.map((f) => {
            const pos = f.kind === 'eaten' ? { x: 50, y: 42 } : lanePos(f.lane, lanes, f.progress)
            return (
              <div
                key={f.key}
                className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                style={{ left: `${pos.x}%`, top: `${pos.y}%`, animation: 'fx-float 1.25s ease-out forwards' }}
              >
                <span
                  className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[max(12px,1.9cqw)] font-black text-white shadow-lg ${
                    f.kind === 'destroyed' ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                >
                  {f.text}
                </span>
                {f.sub && (
                  <span className="mt-0.5 max-w-[28cqw] truncate rounded bg-white/90 px-1.5 py-0.5 text-[max(10px,1.5cqw)] font-semibold text-gray-700 shadow">
                    {f.sub}
                  </span>
                )}
              </div>
            )
          })}

          {/* Баннер «волна очищена» */}
          {waveBanner && !final && (
            <div
              className="absolute left-1/2 top-2 z-20 max-w-[94%] -translate-x-1/2 rounded-full px-3 py-1 text-center text-[max(12px,1.8cqw)] font-black text-white shadow"
              style={{
                background: waveBanner.breather ? '#D97706' : waveBanner.perfect ? '#059669' : '#0D9488',
              }}
            >
              {waveBanner.breather
                ? `Волна ${waveBanner.wave} очищена. Передышка — темп сбавим: ×${waveBanner.speed.toFixed(2)}, слово каждые ${intervalSeconds(waveBanner.intervalMs)} с`
                : waveBanner.perfect
                  ? `Идеально! Волна ${waveBanner.wave} без потерь. Дальше бодрее: ×${waveBanner.speed.toFixed(2)}`
                  : `Волна ${waveBanner.wave} очищена! Скорость ×${waveBanner.speed.toFixed(2)} · слово каждые ${intervalSeconds(waveBanner.intervalMs)} с`}
            </div>
          )}
          {snap?.waveState === 'clearing' && !final && !waveBanner && (
            <div className="absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-gray-700 shadow">
              Зачистите конвееры!
            </div>
          )}
          {snap?.waveState === 'intermission' && !final && (
            <div className="absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-full bg-teal-600 px-3 py-1 text-xs font-black text-white shadow">
              Следующая волна через {Math.ceil(snap.intermissionMsLeft / 1000)}…
            </div>
          )}

          {/* Анти-затор: слишком много булочек — сервер дал передышку */}
          {snap?.throttled && !final && (
            <div className="absolute left-1/2 bottom-2 z-20 -translate-x-1/2 rounded-full bg-amber-500 px-3 py-1 text-[max(11px,1.7cqw)] font-black text-white shadow">
              Целая лавина булочек! Пауза — разгребайте завал
            </div>
          )}

          {/* Отсчёт 3-2-1 */}
          {countdown !== null && (
            <div className="absolute inset-0 z-30 grid place-items-center bg-white/60 backdrop-blur-[2px]">
              <span
                key={countdown}
                className="text-[max(72px,17cqw)] font-black text-teal-600 drop-shadow"
                style={{ animation: 'count-zoom 0.9s ease-out' }}
              >
                {countdown}
              </span>
            </div>
          )}

          {/* Обрыв связи: карточка с ручным возвратом (авто-реконнект продолжается) */}
          {!connected && !final && !joinError && (
            <div className="absolute inset-0 z-30 grid place-items-center bg-white/85 p-4">
              <div className="w-full max-w-[300px] rounded-3xl border-2 border-amber-200 bg-white p-4 text-center shadow-xl">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-amber-500" aria-hidden />
                <p className="mt-2 text-sm font-black text-gray-800">Переподключение…</p>
                <p className="mt-0.5 text-[11px] font-semibold leading-snug text-gray-400">
                  Соединение восстановится автоматически. Код комнаты: <span className="font-black text-amber-600">{code}</span>
                </p>
                <div className="mt-3 flex gap-2">
                  <Button
                    onClick={() => client.reconnectNow()}
                    className="h-10 flex-1 bg-amber-500 text-sm font-bold hover:bg-amber-600"
                  >
                    Вернуться сейчас
                  </Button>
                  <Button
                    onClick={onExit}
                    variant="outline"
                    className="h-10 flex-1 border-gray-200 text-sm font-bold text-gray-500"
                  >
                    В меню
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Комната исчезла (сервис перезапустился без снапшота): понятный финал,
              а не бесконечное «Переподключение…» — можно сразу начать заново */}
          {joinError && !final && (
            <div className="absolute inset-0 z-30 grid place-items-center bg-white/90 p-4">
              <div className="w-full max-w-[320px] rounded-3xl border-2 border-rose-200 bg-white p-4 text-center shadow-xl">
                <span className="text-3xl" aria-hidden>
                  🐸
                </span>
                <p className="mt-1.5 text-sm font-black text-gray-800">Матч прерван</p>
                <p className="mt-0.5 text-[11px] font-semibold leading-snug text-gray-400">
                  {joinError}. Игровой сервер мог перезапуститься — создайте новую комнату и продолжите.
                </p>
                <div className="mt-3 flex gap-2">
                  <Button onClick={onRestart} className="h-10 flex-1 bg-teal-600 text-sm font-bold hover:bg-teal-700">
                    Ещё раз
                  </Button>
                  <Button
                    onClick={onExit}
                    variant="outline"
                    className="h-10 flex-1 border-gray-200 text-sm font-bold text-gray-500"
                  >
                    В меню
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Ввод перевода */}
        <form onSubmit={submitAnswer} className="mt-3 flex gap-2">
          <Input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Введите перевод слова и нажмите Enter"
            aria-label="Перевод слова с булочки"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            className="h-12 flex-1 text-base"
          />
          <Button type="submit" className="h-12 bg-teal-600 px-6 text-base font-bold hover:bg-teal-700">
            Стоп!
          </Button>
        </form>
        <p className="mt-1.5 h-4 text-center text-[11px] font-semibold text-rose-500">{missText}</p>
        <p className="text-center text-[11px] text-gray-400">
          Останавливайте выпечку переводом слов из юнита. Пропустили булочку — лягуха съест её и получит 1000 ккал!
        </p>
      </div>

      {/* Финал: ожирение */}
      {final && final.outcome === 'obesity' && (
        <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[#20150A]/95 p-4">
          <img
            src="/broccoli/frog-fat.png"
            alt="Жирная грустная лягушка"
            className="max-h-[55vh] w-auto max-w-full rounded-3xl shadow-2xl"
            style={{ animation: 'overlay-pop 0.5s cubic-bezier(0.22,1.4,0.36,1) both' }}
          />
          <h2 className="text-center text-3xl font-black text-rose-400">Ожирение!</h2>
          <p className="max-w-sm text-center text-sm font-semibold text-orange-100">
            Лягуха съедал всё подряд и набрал {final.calories} ккал. Диета провалена — но вы спасли{' '}
            {final.totalDestroyed} булочек!
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {final.players.map((p) => (
              <span key={p.playerId} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white">
                {p.avatar} {p.name}: 🥦 {p.destroyed} · +{p.xp ?? p.destroyed} XP
              </span>
            ))}
          </div>
          <div className="mt-1 flex gap-2">
            <Button onClick={onRestart} className="h-11 bg-teal-600 px-6 font-bold hover:bg-teal-700">
              Ещё раз
            </Button>
            <Button
              onClick={onExit}
              variant="outline"
              className="h-11 border-white/30 bg-transparent px-6 font-bold text-white hover:bg-white/10"
            >
              В меню
            </Button>
          </div>
          <audio
            src="/broccoli/game-over.mp3"
            autoPlay
            ref={(el) => {
              if (el && el.paused) void el.play().catch(() => undefined)
            }}
          />
        </div>
      )}

      {/* Финал: победа */}
      {final && final.outcome === 'victory' && (
        <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[#0B2B1F]/95 p-4">
          <div className="relative">
            <img
              src="/broccoli/frog.png"
              alt="Фитнес-лягушка"
              className="h-44 w-44 rounded-full border-4 border-emerald-300 bg-white object-cover shadow-2xl"
              style={{ animation: 'overlay-pop 0.5s cubic-bezier(0.22,1.4,0.36,1) both' }}
            />
            <span className="absolute -right-2 -top-2 text-4xl" style={{ animation: 'pastry-bob 1.2s ease-in-out infinite' }}>
              🥦
            </span>
          </div>
          <h2 className="text-center text-3xl font-black text-emerald-300">Диета выдержана!</h2>
          <p className="max-w-sm text-center text-sm font-semibold text-emerald-100">
            Все {final.totalWaves} волн отбиты, лягуха остался в форме. Съедено всего {final.calories} ккал,
            спасено {final.totalDestroyed} булочек!
          </p>
          <p className="max-w-sm text-center text-xs font-black text-emerald-300/90">
            ⚡ За победу — бипка (раз в день) · 🎁 по 1 XP за каждую спасённую булочку
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {final.players.map((p) => (
              <span key={p.playerId} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white">
                {p.avatar} {p.name}: 🥦 {p.destroyed} · +{p.xp ?? p.destroyed} XP
              </span>
            ))}
          </div>
          <div className="mt-1 flex gap-2">
            <Button onClick={onRestart} className="h-11 bg-teal-600 px-6 font-bold hover:bg-teal-700">
              Ещё раз
            </Button>
            <Button
              onClick={onExit}
              variant="outline"
              className="h-11 border-white/30 bg-transparent px-6 font-bold text-white hover:bg-white/10"
            >
              В меню
            </Button>
          </div>
          {/* Звук победы (пользовательский win.mp3) */}
          <audio
            src="/broccoli/win.mp3"
            autoPlay
            ref={(el) => {
              if (el && el.paused) void el.play().catch(() => undefined)
            }}
          />
        </div>
      )}
    </div>
  )
}
