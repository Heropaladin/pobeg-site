'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { QuestionCard } from './question-card'
import { GameLogo } from './game-logo'
import { TOPIC_ICONS, TOPIC_LABELS, type QuestionTopic, type QuizQuestion } from '@/lib/types'
import { playQuestionAudio, stopQuestionAudio } from '@/lib/question-audio'
import { sfx } from '@/lib/sound'
import { usePlayer } from '@/lib/player'
import { sendXpGuaranteed } from '@/lib/xp-sync'
import { X } from 'lucide-react'

import { isTextAnswerCorrect, evaluateTextAnswerWithRequirements, normalizeAnswer, textRequirementsOf } from '@/lib/answer-match'
import { formatAnswer } from '@/lib/utils'
import { useEnterAction } from '@/hooks/use-enter-action'
import { api } from '@/lib/api'
import { updateBugContext } from '@/lib/bug-context'

// Проверка текстовых ответов живёт в '@/lib/answer-match' — общие правила
// (регистр, пунктуация, краткие/полные формы, порядок строк).
export { isTextAnswerCorrect }

// МЕХАНИКА ПЕНАЛЬТИ: за ошибку в конец очереди добавляются до 5 похожих
// вопросов (то же правило/тема, но другие) — подбираются на сервере.
const SIMILAR_COUNT = 5

interface QuizRunnerProps {
  title: string
  subtitle?: string
  questions: QuizQuestion[]
  timePerQuestion: number // 0 — без таймера
  soundOn: boolean
  speechRate: number
  onExit: () => void
  onRestart: () => void
}

interface QuizResult {
  score: number
  correct: number
  perTopic: Partial<Record<QuestionTopic, { correct: number; total: number }>>
  mistakes: { prompt: string; answer: string }[]
}

interface Reveal {
  correct: boolean
  revealedAnswer: string
  explanation: string
  gained: number
}

// Один вопрос соло-тренировки. Монтируется заново на каждый вопрос (key), поэтому
// состояние фазы/ответа не нужно сбрасывать эффектами.
function QuizStep({
  q,
  index,
  total,
  timePerQuestion,
  soundOn,
  speechRate,
  onSettled,
  onNext,
}: {
  q: QuizQuestion
  index: number
  total: number
  timePerQuestion: number
  soundOn: boolean
  speechRate: number
  onSettled: (r: { correct: boolean; gained: number; answer: string }) => void
  onNext: () => void
}) {
  const [phase, setPhase] = useState<'answering' | 'revealed'>('answering')
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [timeLeftMs, setTimeLeftMs] = useState(timePerQuestion * 1000)

  const answeredRef = useRef(false)
  const deadlineRef = useRef(Date.now() + timePerQuestion * 1000)
  // Зеркало введённого текста для таймера (эффект не пересоздаётся на каждый символ)
  const typedRef = useRef('')

  const settle = useCallback(
    (isCorrect: boolean, answer: string, requirementHint?: string, timeNote?: string) => {
      if (answeredRef.current) return
      answeredRef.current = true
      const gained = isCorrect
        ? 100 +
          (timePerQuestion > 0
            ? Math.round((50 * Math.max(0, deadlineRef.current - Date.now())) / (timePerQuestion * 1000))
            : 0)
        : 0
      setReveal({
        correct: isCorrect,
        revealedAnswer: q.correctAnswer ?? '',
        // Подсказка о требованиях (минимум слов / обязательные слова) и пометка
        // «время вышло» (если ответ зафиксирован по истечении времени) — рядом с пояснением
        explanation: [timeNote, q.explanation ?? '', requirementHint].filter(Boolean).join(' '),
        gained,
      })
      setPhase('revealed')
      if (soundOn) (isCorrect ? sfx.correct : sfx.wrong)()
      stopQuestionAudio()
      onSettled({ correct: isCorrect, gained, answer })
    },
    [q, soundOn, timePerQuestion, onSettled],
  )

  // Тик таймера вопроса (+ авто-провал по истечении)
  useEffect(() => {
    if (timePerQuestion <= 0) return
    const int = setInterval(() => {
      const left = deadlineRef.current - Date.now()
      setTimeLeftMs(Math.max(0, left))
      if (left <= 0) {
        clearInterval(int)
        // Время вышло — но если ученик УСПЕЛ ВВЕСТИ ответ, проверяем его как обычный
        // сабмит: верный текст больше не падает с «Правильный ответ: lives» при
        // введённом «lives» (раньше истечение просто засчитывало провал вслепую).
        const typedNow = typedRef.current
        if (q.type === 'TEXT_INPUT' && typedNow.trim()) {
          const ev = evaluateTextAnswerWithRequirements(typedNow, q.correctAnswer ?? '', textRequirementsOf(q))
          settle(ev.correct, typedNow, ev.requirementHint, '⏰ Время вышло!')
        } else {
          settle(false, '', undefined, '⏰ Время вышло!')
        }
      }
    }, 100)
    return () => clearInterval(int)
  }, [timePerQuestion, settle, q])

  // Озвучка аудирования
  useEffect(() => {
    if (q.type !== 'LISTENING') return
    const t = setTimeout(() => playQuestionAudio(q, q.speechLang, speechRate), 350)
    return () => clearTimeout(t)
  }, [])

  const timeSec = Math.ceil(timeLeftMs / 1000)
  const timerDanger = timePerQuestion > 0 && timeSec <= 5

  // Контекст баг-репорта: репортим конкретный вопрос соло без отрыва
  useEffect(() => {
    updateBugContext({ prompt: q.prompt })
  }, [q.prompt])

  // Enter жмёт «Далее →» на экране результата (соло-тренировка, как в концепт-арте №2)
  useEnterAction(phase === 'revealed' && Boolean(reveal), onNext)

  return (
    <div>
      <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        <QuestionCard
          q={q}
          phase={phase}
          selected={selected}
          typed={typed}
          revealedAnswer={reveal?.revealedAnswer}
          onSelect={(option) => {
            if (phase !== 'answering') return
            setSelected(option)
            // Регистр/пунктуация не важны: эталон мог храниться в другом регистре
            settle(normalizeAnswer(option) === normalizeAnswer(q.correctAnswer ?? ''), option)
          }}
          onTypedChange={(v) => {
            typedRef.current = v
            setTyped(v)
          }}
          onSubmitTyped={() => {
            // Проверка с требованиями учителя (минимум слов / обязательные слова);
            // у вопросов без требований поведение прежнее
            const ev = evaluateTextAnswerWithRequirements(typed, q.correctAnswer ?? '', textRequirementsOf(q))
            settle(ev.correct, typed, ev.requirementHint)
          }}
          onReplay={() => q.type === 'LISTENING' && playQuestionAudio(q, q.speechLang, speechRate)}
        />

        {phase === 'revealed' && reveal && (
          <div
            className={`border-t p-4 ${reveal.correct ? 'border-teal-100 bg-teal-50/60' : 'border-orange-100 bg-orange-50/60'}`}
          >
            <div className={`font-black ${reveal.correct ? 'text-teal-700' : 'text-orange-600'}`}>
              {reveal.correct ? `✓ Верно! +${reveal.gained}` : `✗ Правильный ответ: ${formatAnswer(reveal.revealedAnswer)}`}
            </div>
            {reveal.explanation && <div className="mt-1 text-sm text-gray-600">{reveal.explanation}</div>}
            <div className="mt-3 text-center">
              <Button
                onClick={onNext}
                className="h-11 w-full max-w-xs rounded-full bg-teal-500 font-black hover:bg-teal-600"
              >
                {index + 1 >= total ? 'Показать результаты' : 'Далее →'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {phase === 'answering' && timePerQuestion > 0 && (
        <div className="mt-2 flex items-center gap-3">
          <div
            className={`shrink-0 rounded-full px-3 py-1 text-sm font-black text-white ${timerDanger ? 'animate-pulse bg-red-500' : 'bg-teal-500'}`}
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
      )}
    </div>
  )
}

// Движок соло-практики: счёт, статистика по темам, разбор ошибок, результаты
export function QuizRunner({
  title,
  subtitle,
  questions,
  timePerQuestion,
  soundOn,
  speechRate,
  onExit,
  onRestart,
}: QuizRunnerProps) {
  // Очередь — state: за ошибку в неё дописываются похожие вопросы (пенальти)
  const [queue, setQueue] = useState<QuizQuestion[]>(questions)
  const [index, setIndex] = useState(0)
  const [score, setScore] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [results, setResults] = useState<QuizResult | null>(null)

  const scoreRef = useRef(0)
  const correctRef = useRef(0)
  const topicStatsRef = useRef<Partial<Record<QuestionTopic, { correct: number; total: number }>>>({})
  const mistakesRef = useRef<{ prompt: string; answer: string }[]>([])
  const registeredRef = useRef(false)
  const askedRef = useRef<Set<string>>(new Set())
  // Прогресс по вопросам прогона (для умной выдачи практики на сервере):
  // верно/неверно по каждому отвеченному вопросу
  const resultsRef = useRef<{ questionId: string; correct: boolean }[]>([])
  const reportedRef = useRef(false)

  const registerSolo = usePlayer((s) => s.registerSolo)
  const addMistakes = usePlayer((s) => s.addMistakes)
  const clearMistake = usePlayer((s) => s.clearMistake)
  const settingsSound = usePlayer((s) => s.settings.sound)
  const playSound = soundOn && settingsSound

  const q = queue[index]
  const total = queue.length

  // Контекст баг-репорта: название тренировки на кнопке «🐞»
  useEffect(() => {
    updateBugContext({ taskTitle: title })
  }, [title])

  const handleSettled = useCallback(
    ({ correct, gained, answer }: { correct: boolean; gained: number; answer: string }) => {
      scoreRef.current += gained
      if (correct) correctRef.current += 1
      askedRef.current.add(q.id)
      // Для отчёта о прогрессе (reportQuestionProgress на финише)
      resultsRef.current.push({ questionId: q.id, correct })
      const st = topicStatsRef.current[q.topic] ?? { correct: 0, total: 0 }
      topicStatsRef.current[q.topic] = { correct: st.correct + (correct ? 1 : 0), total: st.total + 1 }
      if (!correct) {
        mistakesRef.current.push({ prompt: q.prompt, answer: q.correctAnswer ?? '' })
        // Сохраняем ошибку для режима «Работа над ошибками»
        addMistakes([
          {
            qid: q.id,
            prompt: q.prompt,
            correct: q.correctAnswer ?? '',
            your: answer,
            topic: q.topic,
            at: Date.now(),
          },
        ])
        // Пенальти: ошибка → до 5 похожих вопросов (то же правило/тема) в конец очереди.
        // Ошибка сети не роняет тренировку — просто идём дальше без добавки.
        void api
          .getSimilarQuestions({
            questionId: q.id,
            excludeIds: [...askedRef.current, ...queue.map((x) => x.id)],
            count: SIMILAR_COUNT,
          })
          .then((res) => {
            if (res.questions.length > 0) {
              const speechLang = q.speechLang
              setQueue((prev) => [...prev, ...res.questions.map((x) => ({ ...x, speechLang }))])
            }
          })
          .catch(() => undefined)
      } else {
        // Верный ответ убирает вопрос из списка ошибок
        clearMistake(q.id)
      }
      setScore(scoreRef.current)
      setCorrectCount(correctRef.current)
    },
    [q, addMistakes, clearMistake, queue],
  )

  const finish = useCallback(() => {
    setResults({
      score: scoreRef.current,
      correct: correctRef.current,
      perTopic: topicStatsRef.current,
      mistakes: mistakesRef.current,
    })
    if (playSound) sfx.finish()
    // Отчёт о прогрессе вопросов (умная выдача практики): один раз за прогон,
    // fire-and-forget — сбой сети не влияет на результаты
    if (!reportedRef.current) {
      reportedRef.current = true
      api
        .reportQuestionProgress({ playerId: usePlayer.getState().profile.id, results: resultsRef.current })
        .catch(() => undefined)
    }
    if (!registeredRef.current) {
      registeredRef.current = true
      registerSolo(correctRef.current, queue.length)
      // XP на серверный кошелёк: +10 за каждый верный ответ. Гарантированная
      // доставка: при сбое сети событие уходит в очередь и повторяется движком
      // раз в секунду, пока сервер не подтвердит; статы применяются только
      // из ответа сервера (никаких фейковых значений и молчаливых потерь).
      void sendXpGuaranteed({
        playerId: usePlayer.getState().profile.id,
        name: usePlayer.getState().profile.name,
        avatar: usePlayer.getState().profile.avatar,
        xp: correctRef.current * 10,
        source: 'solo',
      })
    }
  }, [playSound, registerSolo, queue.length])

  const next = useCallback(() => {
    if (index + 1 >= total) finish()
    else setIndex((i) => i + 1)
  }, [index, total, finish])

  if (!q && !results) return null

  if (results) {
    const pct = total ? Math.round((results.correct / total) * 100) : 0
    return (
      <div className="mx-auto max-w-2xl px-4 pb-6">
        <div className="rounded-3xl border border-orange-100 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <div className="text-5xl" aria-hidden>
            {pct >= 80 ? '🏆' : pct >= 50 ? '💪' : '📚'}
          </div>
          <h2 className="mt-2 text-2xl font-black text-gray-900">Тренировка завершена!</h2>
          <div className="mt-4 inline-block rounded-2xl bg-orange-50 px-6 py-3">
            <div className="text-3xl font-black text-orange-500">{results.score}</div>
            <div className="text-xs font-bold uppercase text-orange-400">очков</div>
          </div>
          <p className="mt-3 font-bold text-gray-700">
            Верно {results.correct} из {total} ({pct}%)
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {(Object.keys(results.perTopic) as QuestionTopic[]).map((t) => {
              const st = results.perTopic[t]!
              return (
                <span key={t} className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700">
                  {TOPIC_ICONS[t]} {TOPIC_LABELS[t]}: {st.correct}/{st.total}
                </span>
              )
            })}
          </div>
          {results.mistakes.length > 0 && (
            <div className="mt-5 text-left">
              <h3 className="mb-2 text-sm font-black uppercase tracking-wide text-gray-500">Разбор ошибок</h3>
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {results.mistakes.map((m, i) => (
                  <div key={i} className="rounded-2xl border border-orange-100 bg-orange-50/50 p-3 text-sm">
                    <div className="font-semibold text-gray-800">{m.prompt}</div>
                    <div className="mt-1 font-bold text-teal-700">✓ {formatAnswer(m.answer)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button onClick={onRestart} className="h-12 rounded-full bg-teal-500 px-8 font-black hover:bg-teal-600">
              🔄 Ещё раз
            </Button>
            <Button onClick={onExit} variant="outline" className="h-12 rounded-full px-8 font-black">
              К настройкам
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl px-3 pb-6 sm:px-4">
      <div className="mb-3 flex items-center gap-2 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={onExit} aria-label="Выйти" className="shrink-0 rounded-full">
          <X className="h-5 w-5" />
        </Button>
        <GameLogo size={36} className="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black text-gray-800">{title}</div>
          {subtitle && <div className="truncate text-xs text-gray-500">{subtitle}</div>}
        </div>
        <div className="shrink-0 rounded-full bg-orange-100 px-3 py-1 text-sm font-black text-orange-600">⭐ {score}</div>
      </div>
      <div className="mb-4 flex items-center gap-3">
        <span className="shrink-0 text-xs font-bold text-gray-400">
          {index + 1}/{total}
        </span>
        <Progress value={((index + (results ? 1 : 0)) / total) * 100} className="h-2 bg-orange-100 [&>div]:bg-orange-400" />
      </div>
      <div className="sr-only" aria-live="polite">
        Вопрос {index + 1} из {total}. Верно отвечено: {correctCount}.
      </div>

      <QuizStep
        key={`${q.id}-${index}`}
        q={q}
        index={index}
        total={total}
        timePerQuestion={timePerQuestion}
        soundOn={playSound}
        speechRate={speechRate}
        onSettled={handleSettled}
        onNext={next}
      />
    </div>
  )
}
