'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { QuestionCard } from './question-card'
import { GameLogo } from './game-logo'
import { usePlayer } from '@/lib/player'
import { sendXpGuaranteed } from '@/lib/xp-sync'
import { evaluateTextAnswerWithRequirements, normalizeAnswer, textRequirementsOf } from '@/lib/answer-match'
import { sfx } from '@/lib/sound'
import { playQuestionAudio, stopQuestionAudio } from '@/lib/question-audio'
import { X } from 'lucide-react'

const SPRINT_SECONDS = 60
const SPRINT_XP_PER_CORRECT = 5

interface SpeedrunRunnerProps {
  questions: import('@/lib/types').QuizQuestion[]
  soundOn: boolean
  speechRate: number
  onExit: () => void
  onRestart: () => void
}

// Спринт: максимум верных ответов за 60 секунд, ошибка или таймаут завершает забег
export function SpeedrunRunner({ questions, soundOn, speechRate, onExit, onRestart }: SpeedrunRunnerProps) {
  const [index, setIndex] = useState(0)
  const [timeLeft, setTimeLeft] = useState(SPRINT_SECONDS)
  const [finished, setFinished] = useState(false)
  const [flashCorrect, setFlashCorrect] = useState(false)
  const [typed, setTyped] = useState('')

  const correctRef = useRef(0)
  const answeredRef = useRef(false)
  const finishedRef = useRef(false)
  const registeredRef = useRef(false)

  const profile = usePlayer((s) => s.profile)
  const q = questions[index % questions.length]

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    stopQuestionAudio()
    setFinished(true)
    if (soundOn) sfx.finish()
    // Начисляем XP на серверный кошелёк (один раз). Гарантированная доставка:
    // при сбое сети событие остаётся в очереди (тот же eventId — без задвоений)
    // и повторяется движком раз в секунду до подтверждения сервером; рекорд
    // спринта и кошелёк обновляются строго из ответа сервера.
    if (!registeredRef.current) {
      registeredRef.current = true
      void sendXpGuaranteed({
        playerId: profile.id,
        name: profile.name,
        avatar: profile.avatar,
        xp: correctRef.current * SPRINT_XP_PER_CORRECT,
        source: 'speedrun',
        speedrunScore: correctRef.current,
      })
    }
  }, [soundOn, profile])

  // Глобальный таймер 60 секунд
  useEffect(() => {
    const int = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          clearInterval(int)
          finish()
          return 0
        }
        return t - 1
      })
    }, 1000)
    return () => clearInterval(int)
  }, [finish])

  const advance = useCallback(() => {
    answeredRef.current = false
    setTyped('')
    setFlashCorrect(false)
    setIndex((i) => i + 1)
  }, [])

  const settle = useCallback(
    (correct: boolean) => {
      if (answeredRef.current || finishedRef.current) return
      answeredRef.current = true
      if (correct) {
        correctRef.current += 1
        setFlashCorrect(true)
        if (soundOn) sfx.correct()
        setTimeout(advance, 450)
      } else {
        if (soundOn) sfx.wrong()
        setTimeout(finish, 700)
      }
    },
    [advance, finish, soundOn],
  )

  // Таймаут на вопрос тоже завершает спринт
  useEffect(() => {
    const t = setTimeout(() => settle(false), 10_000)
    return () => clearTimeout(t)
  }, [index, settle])

  // Озвучка аудирования
  useEffect(() => {
    if (q?.type === 'LISTENING') {
      const t = setTimeout(() => playQuestionAudio(q, q.speechLang, speechRate), 250)
      return () => clearTimeout(t)
    }
  }, [q, speechRate])

  if (!q) return null

  if (finished) {
    const best = Math.max(usePlayer.getState().profile.bestSpeedrun, correctRef.current)
    const isRecord = correctRef.current >= best && correctRef.current > 0
    return (
      <div className="mx-auto max-w-2xl px-4 pb-6">
        <div className="rounded-3xl border border-orange-100 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <div className="text-6xl" aria-hidden>
            {isRecord ? '🏅' : '⏱'}
          </div>
          <h1 className="mt-2 text-3xl font-black text-gray-900">
            {isRecord ? 'Новый рекорд!' : 'Спринт завершён'}
          </h1>
          <div className="mt-4 inline-block rounded-2xl bg-orange-50 px-8 py-4">
            <div className="text-5xl font-black text-orange-500">{correctRef.current}</div>
            <div className="text-xs font-bold uppercase text-orange-400">верных ответов</div>
          </div>
          <p className="mt-3 font-bold text-teal-600">
            +{correctRef.current * SPRINT_XP_PER_CORRECT} XP на кошелёк · рекорд: {best}
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button onClick={onRestart} className="h-12 rounded-full bg-orange-500 px-8 font-black hover:bg-orange-600">
              ⏱ Ещё спринт
            </Button>
            <Button onClick={onExit} variant="outline" className="h-12 rounded-full px-8 font-black">
              К настройкам
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const timerDanger = timeLeft <= 10

  return (
    <div className="mx-auto max-w-3xl px-3 pb-6 sm:px-4">
      <div className="mb-3 flex items-center gap-2 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={onExit} aria-label="Выйти" className="shrink-0 rounded-full">
          <X className="h-5 w-5" />
        </Button>
        <GameLogo size={36} className="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-black text-gray-800">⏱ Спринт 60 секунд</div>
          <div className="text-xs text-gray-500">ошибка завершает забег · вопросов в наборе: {questions.length}</div>
        </div>
        <div className="shrink-0 rounded-full bg-teal-100 px-3 py-1 text-sm font-black text-teal-600">✓ {correctRef.current}</div>
        <div
          className={`shrink-0 rounded-full px-4 py-1.5 text-xl font-black text-white ${timerDanger ? 'animate-pulse bg-red-500' : 'bg-teal-500'}`}
          role="timer"
          aria-label={`Осталось ${timeLeft} секунд`}
        >
          {timeLeft}с
        </div>
      </div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-gray-200">
        <div
          className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${timerDanger ? 'bg-red-500' : 'bg-teal-400'}`}
          style={{ width: `${(timeLeft / SPRINT_SECONDS) * 100}%` }}
        />
      </div>

      <div className={flashCorrect ? 'rounded-3xl ring-4 ring-teal-300 transition' : ''}>
        <QuestionCard
          q={q}
          phase="answering"
          selected={null}
          typed={typed}
          disabled={false}
          // Регистр/пунктуация не важны: эталон мог храниться в другом регистре
          onSelect={(opt) => settle(normalizeAnswer(opt) === normalizeAnswer(q.correctAnswer ?? ''))}
          onTypedChange={setTyped}
          // Спринт: требования учителя учитываются в верности ответа (подсказку не показываем —
          // в спринте нет экрана разбора, ошибка просто завершает забег)
          onSubmitTyped={() =>
            settle(evaluateTextAnswerWithRequirements(typed, q.correctAnswer ?? '', textRequirementsOf(q)).correct)
          }
          onReplay={() => q.type === 'LISTENING' && playQuestionAudio(q, q.speechLang, speechRate)}
        />
      </div>

      <div className="sr-only" aria-live="polite">
        Верно отвечено: {correctRef.current}. Осталось {timeLeft} секунд.
      </div>
    </div>
  )
}
