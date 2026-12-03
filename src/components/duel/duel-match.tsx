'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { QuestionCard } from './question-card'
import { GameLogo } from './game-logo'
import { PlayerAvatar } from './player-avatar'
import type { AnswerAck, DuelQuestion, LobbyState, OpponentProgress } from '@/lib/duel-client'
import { playQuestionAudio, stopQuestionAudio } from '@/lib/question-audio'
import { sfx } from '@/lib/sound'
import { isTextAnswerCorrect } from './quiz-runner'
import { formatAnswer } from '@/lib/utils'
import { Smile } from 'lucide-react'

interface DuelMatchProps {
  questions: DuelQuestion[]
  settings: LobbyState['settings']
  startedAt: number
  me: { name: string; avatar: string; frame?: string }
  opponent: { name: string; avatar: string }
  oppProgress: OpponentProgress
  soundOn: boolean
  speechRate: number
  emotes: string[]
  incomingEmote: { emoji: string; from: string; at: number } | null
  onSendEmote: (emoji: string) => void
  onAnswer: (index: number, answer: string) => Promise<AnswerAck>
  onTimeout: (index: number) => Promise<AnswerAck>
  onLeave: () => void
}

interface Reveal {
  correct: boolean
  correctAnswer: string
  explanation: string
  gained: number
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// Один шаг дуэли: вопрос + таймер + проверка на сервере. Пересоздаётся на каждый вопрос.
function DuelStep({
  q,
  index,
  timePerQuestion,
  soundOn,
  speechRate,
  onSubmit,
  onAcked,
  onAdvanced,
}: {
  q: DuelQuestion
  index: number
  timePerQuestion: number
  soundOn: boolean
  speechRate: number
  onSubmit: (answer: string | null) => Promise<AnswerAck>
  onAcked: (ack: AnswerAck) => void
  onAdvanced: () => void
}) {
  const [phase, setPhase] = useState<'answering' | 'revealed'>('answering')
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [busy, setBusy] = useState(false)
  const [timeLeftMs, setTimeLeftMs] = useState(timePerQuestion * 1000)

  const answeredRef = useRef(false)
  const busyRef = useRef(false)
  const deadlineRef = useRef(Date.now() + timePerQuestion * 1000)
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
      stopQuestionAudio()
    }
  }, [])

  const submit = useCallback(
    async (answer: string | null) => {
      if (answeredRef.current || busyRef.current) return
      busyRef.current = true
      setBusy(true)
      try {
        const ack = await onSubmit(answer)
        answeredRef.current = true
        setReveal({
          correct: ack.correct,
          correctAnswer: ack.correctAnswer,
          explanation: ack.explanation ?? '',
          gained: ack.scoreGained,
        })
        setPhase('revealed')
        if (soundOn) (ack.correct ? sfx.correct : sfx.wrong)()
        stopQuestionAudio()
        onAcked(ack)
        if (!ack.finished) {
          if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
          advanceTimerRef.current = setTimeout(onAdvanced, 1900)
        }
      } catch {
        // сеть моргнула — оставляем возможность ответить ещё раз
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [onSubmit, onAcked, onAdvanced, soundOn],
  )

  // Тик таймера + авто-таймаут
  useEffect(() => {
    const int = setInterval(() => {
      const left = deadlineRef.current - Date.now()
      setTimeLeftMs(Math.max(0, left))
      if (left <= 0) {
        clearInterval(int)
        void submit(null)
      }
    }, 100)
    return () => clearInterval(int)
  }, [submit])

  // Озвучка аудирования
  useEffect(() => {
    if (q.type !== 'LISTENING') return
    const t = setTimeout(() => playQuestionAudio(q, q.speechLang, speechRate), 300)
    return () => clearTimeout(t)
  }, [])

  const timeSec = Math.ceil(timeLeftMs / 1000)
  const timerDanger = timeSec <= 5

  return (
    <div className="bg-white">
      <QuestionCard
        q={q}
        phase={phase}
        selected={selected}
        typed={typed}
        revealedAnswer={reveal?.correctAnswer}
        disabled={busy}
        onSelect={(opt) => {
          if (phase !== 'answering' || busy) return
          setSelected(opt)
          void submit(opt)
        }}
        onTypedChange={setTyped}
        onSubmitTyped={() => void submit(typed)}
        onReplay={() => q.type === 'LISTENING' && playQuestionAudio(q, q.speechLang, speechRate)}
      />

      {phase === 'revealed' && reveal && (
        <div
          className={`border-t p-3 text-center ${reveal.correct ? 'border-teal-100 bg-teal-50/70' : 'border-orange-100 bg-orange-50/70'}`}
        >
          <div className={`font-black ${reveal.correct ? 'text-teal-700' : 'text-orange-600'}`}>
            {reveal.correct ? `✓ Верно! +${reveal.gained}` : `✗ Правильный ответ: ${formatAnswer(reveal.correctAnswer)}`}
          </div>
          {reveal.explanation && <div className="mt-0.5 text-xs text-gray-600">{reveal.explanation}</div>}
          <div className="mt-1 text-[11px] font-bold text-gray-400">следующий вопрос…</div>
        </div>
      )}

      {phase === 'answering' && (
        <div className="px-4 pb-3">
          <div className="flex items-center gap-3">
            <div
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-black text-white ${timerDanger ? 'animate-pulse bg-red-500' : 'bg-teal-500'}`}
            >
              {timeSec}с
            </div>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200">
              <div
                className={`h-full rounded-full transition-[width] duration-100 ${timerDanger ? 'bg-red-500' : 'bg-teal-400'}`}
                style={{ width: `${(timeLeftMs / (timePerQuestion * 1000)) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Экран живой дуэли — повторяет концепт: шапка с игроками, таймер матча, счёт, карточка вопроса
export function DuelMatch({
  questions,
  settings,
  startedAt,
  me,
  opponent,
  oppProgress,
  soundOn,
  speechRate,
  emotes,
  incomingEmote,
  onSendEmote,
  onAnswer,
  onTimeout,
  onLeave,
}: DuelMatchProps) {
  const [index, setIndex] = useState(0)
  const [myScore, setMyScore] = useState(0)
  const [myFinished, setMyFinished] = useState(false)
  const [elapsed, setElapsed] = useState(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
  const [emoteBarOpen, setEmoteBarOpen] = useState(false)
  const [myEmote, setMyEmote] = useState<{ emoji: string; at: number } | null>(null)

  const finishedRef = useRef(false)

  const total = questions.length
  const q = questions[index]

  // Общий таймер матча
  useEffect(() => {
    const int = setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => clearInterval(int)
  }, [startedAt])

  const handleAcked = useCallback((ack: AnswerAck) => {
    setMyScore(ack.score)
    if (ack.finished) {
      finishedRef.current = true
      setMyFinished(true)
      if (soundOn) setTimeout(() => sfx.finish(), 600)
    }
  }, [soundOn])

  const sendEmote = (emoji: string) => {
    setMyEmote({ emoji, at: Date.now() })
    setEmoteBarOpen(false)
    onSendEmote(emoji)
  }

  if (!q) return null

  const unitLabel =
    settings.unitTitles.length === 1 ? settings.unitTitles[0] : settings.unitTitles.length > 1 ? 'Микс юнитов' : ''

  const playerBadge = (
    side: 'left' | 'right',
    p: { name: string; avatar: string; frame?: string },
    progress: number,
    score: number,
    mine: boolean,
  ) => (
    <div className={`flex min-w-0 flex-1 items-center gap-2 ${side === 'right' ? 'flex-row-reverse text-right' : ''}`}>
      <PlayerAvatar avatar={p.avatar} frame={p.frame} size="h-11 w-11 text-2xl" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-black text-gray-900">{p.name}</div>
        <div className={`text-[11px] font-bold text-gray-400 ${side === 'right' ? 'text-right' : ''}`}>
          {progress}/{total}
        </div>
        <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-gray-200">
          <div
            className={`h-full rounded-full transition-all duration-500 ${mine ? 'bg-orange-400' : 'bg-teal-400'}`}
            style={{ width: `${Math.min(100, (progress / total) * 100)}%` }}
          />
        </div>
        <div className={`text-xs font-black text-gray-500 ${side === 'right' ? 'text-right' : ''}`}>{score} очк.</div>
      </div>
    </div>
  )

  return (
    <div className="mx-auto max-w-3xl px-3 pb-6 sm:px-4">
      {/* Шапка дуэли */}
      <div className="-mx-3 mb-4 bg-teal-500 py-2.5 text-center font-black uppercase tracking-wider text-white shadow-md sm:mx-0 sm:rounded-2xl">
        <span className="inline-flex items-center gap-2 text-sm sm:text-base">
          <GameLogo size={26} className="rounded-lg shadow-none" />
          Битва за булочки: {settings.courseEmoji} {settings.courseName}
          <button
            onClick={onLeave}
            aria-label="Покинуть дуэль"
            className="ml-2 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold normal-case hover:bg-white/30"
          >
            выйти
          </button>
        </span>
      </div>

      {/* Игроки, таймер, счёт */}
      <div className="mb-4 grid grid-cols-[1fr_auto] items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        {playerBadge('left', me, index, myScore, true)}
        <div className="order-first col-span-2 mb-1 text-center sm:order-none sm:col-span-1 sm:mb-0">
          <div className="text-[10px] font-black uppercase tracking-widest text-gray-400">Таймер матча</div>
          <div className="inline-block rounded-full bg-orange-500 px-4 py-1.5 text-xl font-black text-white shadow-md">
            {formatTime(elapsed)}
          </div>
          <div className="mt-1 text-base font-black text-gray-800">
            СЧЁТ: <span className="text-orange-500">{myScore}</span> :{' '}
            <span className="text-teal-500">{oppProgress.score}</span>
          </div>
        </div>
        {playerBadge('right', opponent, oppProgress.index, oppProgress.score, false)}
      </div>

      {/* Карточка вопроса */}
      <div className="relative">
        <div className="overflow-hidden rounded-3xl border border-orange-100 shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          {unitLabel && (
            <div className="bg-teal-100/80 py-2 text-center text-xs font-black uppercase tracking-wide text-teal-800">
              {unitLabel} · вопрос {index + 1} из {total}
            </div>
          )}
          <DuelStep
            key={`${q.id}-${index}`}
            q={q}
            index={index}
            timePerQuestion={settings.timePerQuestion}
            soundOn={soundOn}
            speechRate={speechRate}
            onSubmit={(answer) => (answer === null ? onTimeout(index) : onAnswer(index, answer))}
            onAcked={handleAcked}
            onAdvanced={() => setIndex((i) => i + 1)}
          />
        </div>

        {/* Оверлей: я закончил, жду соперника */}
        {myFinished && (
          <div className="absolute inset-0 grid place-items-center rounded-3xl bg-white/95 backdrop-blur-sm">
            <div className="p-6 text-center">
              <div className="text-5xl" aria-hidden>
                🏁
              </div>
              <h3 className="mt-2 text-xl font-black text-gray-900">Вы закончили!</h3>
              <p className="mt-1 font-bold text-orange-500">Ваш счёт: {myScore}</p>
              <p className="mt-2 animate-pulse text-sm font-semibold text-gray-500">
                {oppProgress.finished ? 'Подводим итоги…' : `Ждём соперника: ${oppProgress.index}/${total}`}
              </p>
            </div>
          </div>
        )}

        {/* Плашка: соперник закончил */}
        {oppProgress.finished && !myFinished && (
          <div className="mt-2 rounded-2xl bg-teal-50 px-3 py-2 text-center text-xs font-black text-teal-600">
            Соперник уже закончил — его счёт: {oppProgress.score}. Догоняйте!
          </div>
        )}

        {/* Быстрые реакции: кнопка + набор эмодзи */}
        {emotes.length > 0 && (
          <div className="absolute bottom-3 right-3 z-20">
            {emoteBarOpen && (
              <div
                role="toolbar"
                aria-label="Быстрые реакции"
                className="absolute bottom-14 right-0 grid grid-cols-4 gap-1 rounded-3xl border border-orange-100 bg-white p-2 shadow-xl"
              >
                {emotes.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => sendEmote(e)}
                    aria-label={`Отправить реакцию ${e}`}
                    className="grid h-11 w-11 place-items-center rounded-2xl text-2xl transition hover:scale-110 hover:bg-orange-50 active:scale-95"
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setEmoteBarOpen((v) => !v)}
              aria-expanded={emoteBarOpen}
              aria-label="Показать быстрые реакции"
              className="grid h-12 w-12 place-items-center rounded-full bg-white text-orange-500 shadow-lg ring-2 ring-orange-200 transition hover:bg-orange-50 active:scale-95"
            >
              <Smile className="h-6 w-6" />
            </button>
          </div>
        )}
      </div>

      {/* Всплывающие эмодзи: свои и от соперника */}
      {myEmote && (
        <div key={`my-${myEmote.at}`} className="pointer-events-none fixed inset-x-0 bottom-28 z-50 grid place-items-center">
          <div className="emote-pop flex items-center gap-2 rounded-full bg-white/95 px-4 py-2 shadow-xl">
            <span className="text-5xl">{myEmote.emoji}</span>
          </div>
        </div>
      )}
      {incomingEmote && (
        <div key={`opp-${incomingEmote.at}`} className="pointer-events-none fixed inset-x-0 top-24 z-50 grid place-items-center">
          <div className="emote-pop flex items-center gap-2 rounded-full bg-white/95 px-4 py-2 shadow-xl">
            <span className="text-5xl" aria-hidden>
              {incomingEmote.emoji}
            </span>
            <span className="text-sm font-black text-gray-700">
              {incomingEmote.from}: «{incomingEmote.emoji}»
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
