'use client'

// ─── Прохождение ЭКЗАМЕНА на языковой уровень (ученик) ────────────────────────
// Порт UnitExamRunner для экзаменов уровня языка: открывается из списка
// экзаменов курса. Три фазы:
//  1) INTRO — метаданные экзамена (секции, пороги, допуск, правила попыток);
//  2) RUN — вопросы по одному (аудирование с автоплей на speechLang курса,
//     пассаж над вопросом чтения, выбор варианта / ввод ответа), проверка
//     строго на сервере после сабмита;
//  3) RESULT — сдан/не сдан: общий % и порог, таблица секций с минимумами,
//     баннер присвоения уровня, разбор ошибок, врата пересдачи.
//
// Кулдаун известен серверу: 1–2-я попытки сразу, 3-я через час, далее раз в
// 6 часов; сдал — пересдача всегда открыта. Если попытка началась раньше
// времени — сервер отвечает 423, показываем тост и возвращаемся на intro.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { api, type ExamDto, type ExamResultDto, type ExamStartDto } from '@/lib/api'
import { speak } from '@/lib/speech'
import { languageLevelLabel } from '@/lib/language-levels'
import { langLabel } from '@/lib/langs'
import { Award, Check, ChevronRight, ChevronLeft, CircleAlert, GraduationCap, Loader2, Volume2, X } from 'lucide-react'

const SECTION_ICONS: Record<string, string> = {
  listening: '🎧',
  reading: '📖',
  vocabulary: '📚',
  grammar: '🧩',
}

type StartQuestion = ExamStartDto['sections'][number]['questions'][number]

interface RunnerQuestion {
  sectionKey: string
  sectionTitle: string
  question: StartQuestion
}

type Phase = 'intro' | 'loading' | 'run' | 'submitting' | 'result'

// Fisher–Yates: перемешиваем варианты при старте — иначе правильный ответ
// стоял всегда на первой позиции (жалоба игрока). Ответ хранится ТЕКСТОМ,
// поэтому порядок показа на проверку не влияет
function shuffleOptions(options: string[]): string[] {
  const arr = [...options]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function LangExamRunner({
  examId,
  playerId,
  language,
  speechLang,
  onExit,
  autoStart = false,
}: {
  examId: string
  playerId: string
  language: string
  speechLang: string
  onExit: (refresh?: boolean) => void
  /** Открыт по клику «Начать экзамен» из списка: начинать попытку СРАЗУ,
   *  без интро-плашки и второго «Начать» */
  autoStart?: boolean
}) {
  const { toast } = useToast()
  const [phase, setPhase] = useState<Phase>('intro')
  const [exam, setExam] = useState<ExamDto | null>(null)
  const [start, setStart] = useState<ExamStartDto | null>(null)
  const [result, setResult] = useState<ExamResultDto | null>(null)
  const [error, setError] = useState('')

  // ── Прогресс прохождения ──
  const [attemptId, setAttemptId] = useState('')
  const [flat, setFlat] = useState<RunnerQuestion[]>([])
  const [idx, setIdx] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [typed, setTyped] = useState('')
  const [showAllReview, setShowAllReview] = useState(false)

  // Ручное обновление intro (после ошибки старта) — вызывается из обработчиков
  const fetchIntro = useCallback(async () => {
    try {
      const res = await api.getExam(examId, playerId)
      setExam(res.exam)
      return res
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить экзамен')
      return null
    }
  }, [examId, playerId])

  // Первичная загрузка intro (паттерн «alive», как в unit-exam-runner)
  useEffect(() => {
    let alive = true
    api
      .getExam(examId, playerId)
      .then((res) => {
        if (!alive) return
        setExam(res.exam)
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : 'Не удалось загрузить экзамен')
      })
    return () => {
      alive = false
    }
  }, [examId, playerId])

  // ── Метаданные секций (пулы) для интро ──
  const sectionsMeta = exam?.sections ?? []
  const legacyMode = Boolean(exam) && sectionsMeta.length === 0 && (exam?.questionCount ?? 0) > 0
  const totalPick = sectionsMeta.reduce((acc, s) => acc + Math.max(0, Math.min(s.pick, s.poolSize)), 0)
  const passPercent = exam?.passPercent ?? 80
  const neededCorrect = totalPick > 0 ? Math.ceil((passPercent / 100) * totalPick) : 0

  // ── Старт попытки ──
  const beginAttempt = useCallback(async () => {
    setPhase('loading')
    setError('')
    try {
      const res = await api.startExamAttempt(examId, playerId)
      setStart(res)
      setAttemptId(res.attemptId)
      const list: RunnerQuestion[] = []
      for (const s of res.sections) {
        for (const q of s.questions) list.push({ sectionKey: s.key, sectionTitle: s.title, question: q })
      }
      setFlat(list)
      setIdx(0)
      setAnswers({})
      setTyped('')
      setPhase('run')
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Не удалось начать экзамен'
      // 423 — врата попыток (кулдаун): вернёмся на intro и освежим мету
      if (msg.includes('попытка') || msg.includes('доступна')) {
        toast({ title: msg, variant: 'destructive' })
        await fetchIntro()
        setPhase('intro')
        return
      }
      setError(msg)
      setPhase('intro')
    }
  }, [examId, playerId, toast, fetchIntro])

  // autoStart: ранер открыт по клику «Начать экзамен» из списка — начинаем
  // попытку сразу при монтировании (без повторной плашки и второго «Начать»)
  const autoStartRef = useRef(false)
  useEffect(() => {
    if (!autoStart || autoStartRef.current) return
    autoStartRef.current = true
    void beginAttempt()
  }, [autoStart, beginAttempt])

  // ── Ответы ──
  const current = flat[idx]
  const isLast = idx >= flat.length - 1

  // Перемешанные варианты показа — ОДИН раз на вопрос: пока тот же вопрос на
  // экране, порядок стоит на месте (листание назад тоже не перетасовывает)
  const shownOptions = useMemo(() => {
    if (!current || current.question.mode !== 'choice') return []
    return shuffleOptions(current.question.options)
  }, [current?.question.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const recordAnswer = useCallback((questionId: string, answer: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: answer }))
  }, [])

  // Сабмит попытки: сервер проверяет ответы и возвращает результат с разбором
  const finish = useCallback(async () => {
    setPhase('submitting')
    try {
      const res = await api.submitExamAttempt(examId, { playerId, attemptId, answers })
      setResult(res)
      setPhase('result')
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось отправить попытку', variant: 'destructive' })
      setPhase('run')
    }
  }, [examId, playerId, attemptId, answers, toast])

  const advance = useCallback(
    (delayMs = 220) => {
      window.setTimeout(() => {
        if (idx >= flat.length - 1) {
          void finish()
        } else {
          const next = flat[idx + 1]
          setIdx((i) => i + 1)
          // Поле следующего вопроса: если на него уже отвечали (вернулись листать) —
          // подставляем сохранённый ответ (как в unit-exam-runner)
          setTyped(next ? (answers[next.question.id] ?? '') : '')
        }
      }, delayMs)
    },
    [idx, flat, answers, finish],
  )

  // ── Листание назад: вернуться к уже отвеченному вопросу — посмотреть свой ответ,
  //    при желании исправить (как в unit-exam-runner) ──
  const goPrev = useCallback(() => {
    const prevQ = flat[idx - 1]
    setIdx((i) => Math.max(0, i - 1))
    // Сразу подставляем сохранённый ответ: выбор подсветится, ввод заполнится
    setTyped(prevQ ? (answers[prevQ.question.id] ?? '') : '')
  }, [idx, flat, answers])

  // ── Быстрые клавиши 1–9: выбирают вариант без мыши (жалоба: «сломана
  // возможность нажатия на цифры 12345 для быстрого ответа» — в ранере
  // экзамена обработчика вообще не было). Не работает, пока фокус в поле ввода
  useEffect(() => {
    if (phase !== 'run' || !current || current.question.mode !== 'choice') return
    const count = shownOptions.length
    if (count === 0) return
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const num = Number(e.key)
      if (!Number.isInteger(num) || num < 1 || num > count) return
      const opt = shownOptions[num - 1]
      if (!opt) return
      e.preventDefault()
      recordAnswer(current.question.id, opt)
      advance()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [phase, current, shownOptions, recordAnswer, advance])

  const playAudio = (q: StartQuestion) => {
    if (q.audioUrl) {
      const el = new Audio(q.audioUrl)
      el.play().catch(() => speak(q.audioText || q.prompt, speechLang, 0.9))
    } else if (q.audioText) {
      speak(q.audioText, speechLang, 0.9)
    }
  }

  // ── АВТОПРОИГРЫВАНИЕ аудирования: вопрос слушается, а не читается ──
  const lastAutoPlayedId = useRef<string>('')
  useEffect(() => {
    if (phase !== 'run' || !current) return
    if (current.sectionKey !== 'listening') return
    if (lastAutoPlayedId.current === current.question.id) return
    lastAutoPlayedId.current = current.question.id
    // Небольшая задержка: дать браузеру отрисовать вопрос перед звуком
    window.setTimeout(() => playAudio(current.question), 350)
  }, [phase, current?.question.id])

  // ── Экран результата ──
  if (phase === 'result' && result) {
    const passed = result.attempt.passed
    const wrongRows = result.review.filter((r) => !r.correct)
    const reviewRows = showAllReview ? result.review : wrongRows
    const nextBlocked = Boolean(result.nextGate && !result.nextGate.canStart)
    const resultNeeded = Math.ceil((result.passPercent / 100) * result.attempt.total)
    return (
      <div className="mx-auto max-w-2xl space-y-3 px-4 pb-6">
        <div className={`rounded-3xl border-2 p-6 text-center shadow-sm ${passed ? 'border-emerald-300 bg-gradient-to-b from-emerald-50 to-teal-50' : 'border-rose-200 bg-white'}`}>
          <div className="text-6xl" aria-hidden>
            {passed ? '🎓' : '📚'}
          </div>
          <h1 className={`mt-2 text-2xl font-black ${passed ? 'text-emerald-700' : 'text-gray-900'}`}>
            {passed ? 'Экзамен сдан!' : 'Экзамен не сдан'}
          </h1>
          <p className="mt-1 text-sm font-bold text-gray-500">
            {result.attempt.correct} из {result.attempt.total} · {result.attempt.percent}% · порог {result.passPercent}% (минимум {resultNeeded})
          </p>

          {/* Секции с порогами */}
          <div className="mx-auto mt-4 max-w-md space-y-1.5 text-left">
            {result.sections.map((s) => (
              <div key={s.key} className={`flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-black ${s.passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
                <span aria-hidden>{SECTION_ICONS[s.key] ?? '•'}</span>
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <span>
                  {s.correct}/{s.total}
                </span>
                <span className="text-xs font-bold opacity-70">мин. {s.minCorrect}</span>
                <span aria-hidden>{s.passed ? '✓' : '✗'}</span>
              </div>
            ))}
          </div>

          {/* Уровень языка: присвоен / подтверждён */}
          {passed && result.levelAwarded && (
            <div className="mx-auto mt-3 flex max-w-md items-center justify-center gap-2 rounded-3xl border-2 border-violet-300 bg-violet-50 p-4 font-black text-violet-700">
              <Award className="h-5 w-5 shrink-0" aria-hidden />
              Присвоен уровень: {result.levelAwarded.label}! Профиль обновлён
            </div>
          )}
          {passed && !result.levelAwarded && (
            <p className="mt-3 rounded-2xl bg-teal-50 px-4 py-2 text-sm font-bold text-teal-700">
              Уровень подтверждён — в профиле уже значится не ниже „{languageLevelLabel(exam?.code ?? '')}“.
            </p>
          )}
          {!passed && (
            <p className="mt-3 rounded-2xl bg-gray-50 px-4 py-2 text-sm font-bold text-gray-600">
              {nextBlocked && result.nextGate.cooldownLabel
                ? `Следующая попытка — через ${result.nextGate.cooldownLabel}.`
                : 'Следующая попытка доступна прямо сейчас.'}
              {' '}1–2-я попытки без ожидания, 3-я через час, далее раз в 6 часов.
            </p>
          )}
        </div>

        {/* Разбор */}
        <div className="rounded-3xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-gray-900">Разбор ответов</h2>
            {wrongRows.length > 0 && (
              <button type="button" onClick={() => setShowAllReview((v) => !v)} className="text-xs font-black text-teal-600 hover:underline">
                {showAllReview ? 'только ошибки' : `показать все (${result.review.length})`}
              </button>
            )}
          </div>
          {reviewRows.length === 0 ? (
            <p className="mt-2 text-sm font-bold text-emerald-600">Ошибок нет — все 100%! 🎉</p>
          ) : (
            <div className="nice-scroll mt-3 max-h-96 space-y-2 overflow-y-auto pr-1">
              {reviewRows.map((r) => (
                <div key={r.questionId} className={`rounded-2xl border p-3 text-sm ${r.correct ? 'border-emerald-200 bg-emerald-50/50' : 'border-rose-200 bg-rose-50/40'}`}>
                  <div className="flex items-start gap-2">
                    <span aria-hidden className="shrink-0">{SECTION_ICONS[r.sectionKey] ?? '•'}</span>
                    <div className="min-w-0 flex-1">
                      {r.passage && <p className="mb-1 whitespace-pre-line rounded-xl bg-white/80 px-2.5 py-1.5 text-xs italic text-gray-600">{r.passage}</p>}
                      <p className="font-bold text-gray-800">{r.prompt}</p>
                      <p className="mt-1 text-xs font-semibold text-gray-500">
                        Ваш ответ: <span className={r.correct ? 'text-emerald-600' : 'text-rose-600 font-black'}>{r.given.trim() || '—'}</span>
                        {!r.correct && (
                          <>
                            {' '}· Правильно: <span className="font-black text-emerald-600">{r.expected}</span>
                          </>
                        )}
                      </p>
                      {r.explanation && <p className="mt-1 text-xs font-semibold text-gray-400">{r.explanation}</p>}
                    </div>
                    <span className="shrink-0" aria-hidden>{r.correct ? '✓' : '✗'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button onClick={() => onExit(true)} variant="outline" className="h-12 flex-1 rounded-2xl font-black">
            К списку экзаменов
          </Button>
          <Button
            onClick={() => {
              setResult(null)
              setShowAllReview(false)
              setPhase('intro')
              void fetchIntro()
            }}
            disabled={nextBlocked}
            className="h-12 flex-1 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
          >
            {nextBlocked ? `Ещё раз — через ${result.nextGate.cooldownLabel}` : 'Пройти ещё раз'}
          </Button>
        </div>
      </div>
    )
  }

  // ── Фаза прохождения ──
  if (phase === 'run' || phase === 'submitting') {
    if (!current) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-10 text-center">
          <p className="font-bold text-gray-500">Вопросы не загрузились.</p>
          <Button onClick={() => onExit(false)} variant="outline" className="mt-3 rounded-full">
            Назад
          </Button>
        </div>
      )
    }
    const q = current.question
    const sectionIdx = start?.sections.findIndex((s) => s.key === current.sectionKey) ?? 0
    const sectionsCount = start?.sections.length ?? 4
    const answeredCount = Object.keys(answers).length

    return (
      <div className="mx-auto max-w-2xl px-4 pb-6">
        <div className="rounded-3xl border border-teal-200 bg-white p-4 shadow-sm sm:p-6">
          {/* Шапка */}
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
              <GraduationCap className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-black text-gray-900">
                Секция {sectionIdx + 1}/{sectionsCount}: {current.sectionTitle} {SECTION_ICONS[current.sectionKey]}
              </div>
              <div className="text-xs font-semibold text-gray-400">
                Вопрос {idx + 1} из {flat.length}
              </div>
            </div>
            <Button
              size="icon"
              variant="outline"
              aria-label="К предыдущему вопросу"
              disabled={idx === 0 || phase === 'submitting'}
              onClick={goPrev}
              className="h-10 w-10 shrink-0 rounded-full"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="icon" variant="outline" aria-label="Прервать экзамен" className="h-10 w-10 shrink-0 rounded-full">
                  <X className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Прервать экзамен?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Ответы этой попытки не сохранятся, попытка не будет засчитана. Можно вернуться и начать заново в любой момент.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Продолжить экзамен</AlertDialogCancel>
                  <AlertDialogAction onClick={() => onExit(false)} className="bg-red-500 hover:bg-red-600">
                    Прервать
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          {/* Прогресс */}
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-200/80">
            <div className="h-full rounded-full bg-gradient-to-r from-teal-500 to-teal-600 transition-all duration-300" style={{ width: `${Math.round((answeredCount / Math.max(1, flat.length)) * 100)}%` }} />
          </div>

          {/* Аудирование: кнопка прослушивания */}
          {current.sectionKey === 'listening' && (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => playAudio(q)}
                className="inline-flex h-16 items-center gap-2 rounded-full bg-[#E6F7F4] px-7 text-sm font-black text-[#009682] shadow-sm transition hover:bg-[#D9F2EC] active:scale-95"
              >
                <Volume2 className="h-6 w-6" aria-hidden /> Прослушать
              </button>
            </div>
          )}

          {/* Чтение/пассаж */}
          {q.passage && (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
              <p className="whitespace-pre-line text-[15px] font-semibold leading-relaxed text-gray-800">{q.passage}</p>
            </div>
          )}

          {/* Задание */}
          <p className="mt-4 max-w-full break-words text-center text-lg font-black text-gray-900">{q.prompt}</p>

          {/* Варианты (перемешаны — правильный не всегда первый) */}
          {q.mode === 'choice' && shownOptions.length >= 2 ? (
            <div className="mt-4 grid grid-cols-1 gap-2" role="group" aria-label="Варианты ответа">
              {shownOptions.map((opt, i) => {
                // Уже отвечали (вернулись листать) — подсвечиваем сохранённый выбор
                const chosen = answers[q.id] === opt
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      recordAnswer(q.id, opt)
                      advance()
                    }}
                    disabled={phase === 'submitting'}
                    className={`flex min-h-14 items-center gap-2 rounded-2xl border-2 px-4 py-3 text-left text-[15px] font-bold text-gray-800 transition-all duration-150 active:scale-[0.99] ${
                      chosen
                        ? 'border-teal-500 bg-teal-50 ring-1 ring-teal-300'
                        : 'border-[#EFECE6] bg-white hover:border-teal-400/60 hover:bg-[#FAF6EC]/60'
                    }`}
                  >
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[#FAF6EC] text-[11px] font-black text-gray-400" aria-hidden>
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words">{opt}</span>
                    {chosen && <Check className="h-4 w-4 shrink-0 text-teal-600" aria-label="Ваш сохранённый ответ" />}
                  </button>
                )
              })}
            </div>
          ) : (
            /* Ввод ответа */
            <div className="mt-4 space-y-2">
              <Input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                disabled={phase === 'submitting'}
                placeholder="Введите ответ…"
                className="h-12 rounded-2xl text-[15px] font-bold"
                aria-label="Ваш ответ"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && typed.trim()) {
                    recordAnswer(q.id, typed)
                    advance()
                  }
                }}
              />
              <Button
                onClick={() => {
                  if (!typed.trim()) return
                  recordAnswer(q.id, typed)
                  advance()
                }}
                disabled={!typed.trim() || phase === 'submitting'}
                className="h-12 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
              >
                {isLast ? 'Завершить экзамен' : 'Ответить'} <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
              </Button>
            </div>
          )}

          {/* Листание назад: вернулись к отвеченному — можно идти дальше без перезаписи */}
          {answers[q.id] && phase !== 'submitting' && (
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-gray-400">Ответ сохранён — можно изменить или идти дальше</p>
              <Button
                onClick={() => advance(0)}
                variant="outline"
                className="h-10 shrink-0 rounded-2xl border-2 border-teal-200 px-4 font-black text-teal-700 hover:bg-teal-50"
              >
                {isLast ? 'Завершить экзамен' : 'Дальше'} <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
              </Button>
            </div>
          )}

          {phase === 'submitting' && (
            <div className="mt-4 flex items-center justify-center gap-2 text-sm font-bold text-gray-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Проверяем ответы…
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── INTRO / loading / ошибка ──
  const adm = exam?.admission

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <button onClick={() => onExit(false)} className="mb-2 text-sm font-bold text-gray-400 hover:text-teal-600">
        ← К списку экзаменов
      </button>

      {error ? (
        <div className="rounded-3xl border border-rose-200 bg-white p-6 text-center">
          <CircleAlert className="mx-auto h-8 w-8 text-rose-400" aria-hidden />
          <p className="mt-2 font-bold text-gray-700">{error}</p>
          <Button variant="outline" onClick={() => void fetchIntro()} className="mt-3 rounded-full">
            Обновить
          </Button>
        </div>
      ) : !exam ? (
        <div className="grid place-items-center rounded-3xl border border-teal-100 bg-white py-16 text-teal-500">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : (
        <div className="rounded-3xl border border-teal-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
              <GraduationCap className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-black text-gray-900">Экзамен · {languageLevelLabel(exam.code)}</h1>
              <p className="truncate text-xs font-semibold text-gray-400">
                {langLabel(language)}{exam.title.trim() ? ` · ${exam.title}` : ''}
              </p>
            </div>
          </div>

          {exam.description && <p className="mt-3 rounded-2xl bg-gray-50 px-4 py-2.5 text-sm font-semibold text-gray-600">{exam.description}</p>}

          {/* Легаси-экзамен без секций: сервер не выдаст секционную попытку */}
          {legacyMode && (
            <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-700">
              Экзамен ещё не переведён на секции — прохождение недоступно. Учитель пересобирает его в новом формате.
            </p>
          )}
          {!legacyMode && totalPick === 0 && (
            <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-700">
              Вопросы ещё не подобраны — учитель ещё наполняет экзамен.
            </p>
          )}

          {/* Формат */}
          {!legacyMode && sectionsMeta.length > 0 && (
            <div className="mt-4 space-y-2">
              <h2 className="text-xs font-black uppercase tracking-wide text-gray-400">Формат экзамена</h2>
              {sectionsMeta.filter((s) => s.poolSize > 0).map((s) => (
                <div key={s.key} className="flex items-center gap-2 text-sm font-bold text-gray-700">
                  <span aria-hidden>{SECTION_ICONS[s.key] ?? '•'}</span>
                  <span className="min-w-0 flex-1">{s.title}</span>
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-black text-gray-500">
                    {Math.min(s.pick, s.poolSize)} из пула {s.poolSize}
                  </span>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-black text-teal-600">мин. {s.minCorrect}</span>
                </div>
              ))}
              <p className="text-xs font-bold text-gray-400">
                Всего вопросов: {totalPick}. Сдача: ≥ {passPercent}% — минимум {neededCorrect} верных — и порог по каждой секции.
              </p>
              {sectionsMeta.some((s) => s.poolSize > 0 && s.poolSize < s.pick) && (
                <p className="rounded-2xl bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-700">
                  В одной из секций пул меньше выборки — вопросов придёт меньше, порог может стать недостижимым. Учитель ещё наполняет экзамен.
                </p>
              )}
            </div>
          )}

          {/* Допуск: жёстких требований нет — только предыдущий экзамен лестницы */}
          {adm && (
            <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl bg-[#FAF6EC]/70 p-3 text-xs font-bold text-gray-600">
              <span>Допуск к экзамену</span>
              {adm.eligible ? (
                <span className="text-emerald-600">получен</span>
              ) : (
                <span className="text-rose-500">пока не получен — сначала сдайте «{adm.prevLevelLabel || 'предыдущий'}»</span>
              )}
            </div>
          )}

          {/* Правила попыток */}
          <div className="mt-4 rounded-2xl bg-gray-50 px-4 py-3 text-xs font-bold leading-relaxed text-gray-500">
            Попытки: 1-я и 2-я — сразу, 3-я — через час, 4-я и далее — раз в 6 часов.
            Сдали экзамен — пересдача всегда открыта, без ожидания.
          </div>

          {!legacyMode && totalPick > 0 && (
            <Button
              onClick={() => void beginAttempt()}
              disabled={phase === 'loading'}
              className="mt-4 h-12 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
            >
              {phase === 'loading' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Начать экзамен
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
