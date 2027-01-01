'use client'

// ─── Вкладка «Экзамены»: уровни языка, допуск, прохождение и результаты ───────
// Лестница уровней (pre-A1, A1-, A1 … C2) — своя для каждого изучаемого языка.
// Экзамен создаёт учитель (god): обязательные юниты + порог слов уровня N+
// + вопросы из банков юнитов + порог сдачи (по умолчанию 80%).
// Сдал — уровень языка присваивается (только вверх), профиль это показывает.

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Award,
  BookOpen,
  Check,
  ChevronRight,
  GraduationCap,
  Loader2,
  Lock,
  Plus,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { api, type AttemptResultDto, type ExamDto, type ExamQuestionDto, type LanguageLevelDefDto, type PrevBestDto } from '@/lib/api'
import { languageLevelLabel, LANGUAGE_LEVELS } from '@/lib/language-levels'
import { langLabel, speechLangFor } from '@/lib/langs'
import { isTextAnswerCorrect } from '@/lib/answer-match'
import { speak } from '@/lib/speech'

// ── Подсветка против прошлой лучшей попытки: лучше — зелёный, хуже — красный, поровну — серый ──
function cmpCls(now: number, before?: number): string {
  if (before === undefined) return 'text-gray-800'
  if (now > before) return 'text-emerald-600'
  if (now < before) return 'text-rose-600'
  return 'text-gray-400'
}

function ResultStats({
  attempt,
  prevBest,
  totalLabel,
}: {
  attempt: { correct: number; wrong?: number; total?: number; percent: number }
  prevBest: PrevBestDto | null
  totalLabel?: string
}) {
  const total = attempt.total ?? (attempt.correct + (attempt.wrong ?? 0))
  const wrong = attempt.wrong ?? Math.max(0, total - attempt.correct)
  return (
    <div className="mx-auto mt-4 max-w-md rounded-3xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-4">
      <div className="text-sm font-black text-gray-700">Статистика попытки{totalLabel ? ` · ${totalLabel}` : ''}</div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div>
          <div className={`text-2xl font-black ${cmpCls(attempt.correct, prevBest?.correct)}`}>{attempt.correct}</div>
          <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">правильно</div>
        </div>
        <div>
          <div className={`text-2xl font-black ${cmpCls(wrong, prevBest?.wrong)}`}>{wrong}</div>
          <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">неправильно</div>
        </div>
        <div>
          <div className={`text-2xl font-black ${cmpCls(attempt.percent, prevBest?.percent)}`}>{attempt.percent}%</div>
          <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">верных ответов</div>
        </div>
      </div>
      <p className="mt-2 text-[11px] font-semibold leading-snug text-gray-400">
        {prevBest ? (
          <>
            Прошлая лучшая попытка: правильно {prevBest.correct}, неправильно {prevBest.wrong ?? Math.max(0, (prevBest.total ?? 0) - prevBest.correct)}, {prevBest.percent}%.{' '}
            <span className="text-emerald-500">Зелёный — лучше</span> · <span className="text-rose-500">красный — хуже</span> · <span>серый — поровну</span>
          </>
        ) : (
          'Это ваша первая попытка — следующий результат сравним с этим.'
        )}
      </p>
    </div>
  )
}

// ═══ Ранер экзамена: вопросы по одному, результат с подсветкой ═════════════════

function ExamRunner({
  exam,
  questions,
  playerId,
  onExit,
}: {
  exam: ExamDto
  questions: ExamQuestionDto[]
  playerId: string
  onExit: (refreshList: boolean) => void
}) {
  const { toast } = useToast()
  const [idx, setIdx] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [answeredCount, setAnsweredCount] = useState(0)
  const [chosen, setChosen] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{
    attempt: AttemptResultDto
    prevBest: PrevBestDto | null
    levelAwarded: { code: string; label: string } | null
  } | null>(null)

  const q = questions[idx] ?? null
  const isLast = idx >= questions.length - 1
  const options = useMemo(() => (q?.options ?? []).filter((o) => String(o).trim()), [q])

  const answer = useCallback(
    (optionIdx: number | null) => {
      if (revealed || !q) return
      let ok = false
      if (optionIdx !== null) {
        ok = String(options[optionIdx] ?? '').trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()
      } else {
        ok = isTextAnswerCorrect(typed, q.correctAnswer)
      }
      setChosen(optionIdx)
      setRevealed(true)
      setAnsweredCount((c) => c + 1)
      if (ok) setCorrectCount((c) => c + 1)
    },
    [options, q, revealed, typed],
  )

  const next = useCallback(() => {
    setChosen(null)
    setTyped('')
    setRevealed(false)
    setIdx((i) => i + 1)
  }, [])

  const finish = useCallback(async () => {
    setSubmitting(true)
    try {
      const res = await api.submitExamAttempt(exam.id, { playerId, correct: correctCount, total: answeredCount })
      setResult({ attempt: res.attempt, prevBest: res.prevBest, levelAwarded: res.levelAwarded })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить попытку', variant: 'destructive' })
      // Даже без сети показываем локальный результат
      const total = answeredCount
      setResult({
        attempt: {
          id: 'local',
          correct: correctCount,
          total,
          wrong: total - correctCount,
          percent: total > 0 ? Math.round((correctCount / total) * 100) : 0,
          createdAt: new Date().toISOString(),
        },
        prevBest: null,
        levelAwarded: null,
      })
    } finally {
      setSubmitting(false)
    }
  }, [answeredCount, correctCount, exam.id, playerId, toast])

  // ── Экран результата ──
  if (result) {
    const passed = result.attempt.passed === true
    return (
      <div className="rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-sm">
        <div className="text-6xl" aria-hidden>
          {passed ? '🎓' : '📖'}
        </div>
        <h2 className="mt-2 text-2xl font-black text-gray-900">{passed ? 'Экзамен сдан!' : 'Экзамен не сдан'}</h2>
        <p className="mt-1 text-sm font-semibold text-gray-500">
          Уровень «{languageLevelLabel(exam.code)}» · порог сдачи {exam.passPercent}%
        </p>
        {passed && result.levelAwarded && (
          <div className="mx-auto mt-3 flex max-w-md items-center justify-center gap-2 rounded-3xl border-2 border-violet-300 bg-violet-50 p-4 font-black text-violet-700">
            <Award className="h-5 w-5 shrink-0" aria-hidden />
            Присвоен уровень: {result.levelAwarded.label}! Профиль обновлён
          </div>
        )}
        {passed && !result.levelAwarded && (
          <p className="mt-3 rounded-2xl bg-teal-50 px-4 py-2 text-sm font-bold text-teal-700">
            Уровень подтверждён — в профиле уже значится не ниже «{languageLevelLabel(exam.code)}».
          </p>
        )}
        <ResultStats attempt={result.attempt} prevBest={result.prevBest} totalLabel="экзамен" />
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button
            onClick={() => {
              setIdx(0)
              setCorrectCount(0)
              setAnsweredCount(0)
              setChosen(null)
              setTyped('')
              setRevealed(false)
              setResult(null)
            }}
            variant="outline"
            className="h-12 rounded-2xl px-6 font-black"
          >
            Пройти ещё раз
          </Button>
          <Button onClick={() => onExit(true)} className="h-12 rounded-2xl bg-teal-500 px-6 font-black text-white hover:bg-teal-600">
            К списку экзаменов
          </Button>
        </div>
      </div>
    )
  }

  if (!q) {
    return (
      <div className="rounded-3xl border border-amber-200 bg-amber-50/60 p-8 text-center text-sm font-bold text-amber-700">
        В этом экзамене пока нет вопросов. Учитель ещё готовит его.
        <div className="mt-4">
          <Button variant="outline" onClick={() => onExit(false)}>
            Назад
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-3xl border border-teal-200 bg-white p-4 shadow-sm sm:p-6">
      {/* Шапка экзамена */}
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
          <GraduationCap className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-black text-gray-900">Экзамен · {languageLevelLabel(exam.code)}</div>
          <div className="truncate text-xs font-semibold text-gray-400">
            Вопрос {idx + 1} из {questions.length} · верных: {correctCount}
          </div>
        </div>
        <Button size="icon" variant="outline" onClick={() => onExit(false)} aria-label="Прервать экзамен" className="h-10 w-10 shrink-0 rounded-full">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Прогресс */}
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-200/80">
        <div className="h-full rounded-full bg-gradient-to-r from-teal-500 to-teal-600 transition-all duration-300" style={{ width: `${Math.round((answeredCount / Math.max(1, questions.length)) * 100)}%` }} />
      </div>

      {/* Вопрос */}
      <div className="mt-5 flex flex-col items-center">
        <p className="max-w-full break-words text-center text-xl font-black text-gray-900">{q.prompt}</p>
        {(q.type === 'LISTENING' || q.audioUrl || q.audioText) && (
          <button
            type="button"
            onClick={() => {
              // Язык озвучки — язык ЭКЗАМЕНА (ExamDto.language): раньше был speechLangFor('')
              // с фолбэком-заглушкой, и экзамены озвучивались не тем языком
              const speakLang = speechLangFor(exam.language)
              if (q.audioUrl) {
                const el = new Audio(q.audioUrl)
                el.play().catch(() => speak(q.audioText || q.prompt, speakLang, 0.9))
              } else {
                speak(q.audioText || q.prompt, speakLang, 0.9)
              }
            }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#E6F7F4] px-4 py-2 text-xs font-bold text-[#009682] transition hover:bg-[#D9F2EC]"
          >
            <Volume2 className="h-4 w-4" aria-hidden /> Прослушать
          </button>
        )}
      </div>

      {/* Варианты или ввод */}
      {options.length >= 2 ? (
        <div className="mt-4 grid grid-cols-1 gap-2" role="group" aria-label="Варианты ответа">
          {options.map((opt, i) => {
            const isCorrectOpt = revealed && opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()
            const isWrongChosen = revealed && chosen === i && !isCorrectOpt
            return (
              <button
                key={`${i}`}
                type="button"
                onClick={() => answer(i)}
                disabled={revealed}
                className={`flex min-h-14 items-center gap-2 rounded-2xl border-2 px-4 py-3 text-left text-[15px] font-bold transition-all duration-150 ${
                  isCorrectOpt
                    ? 'border-emerald-500 bg-emerald-500 text-white shadow-md'
                    : isWrongChosen
                      ? 'border-rose-500 bg-rose-500 text-white shadow-md'
                      : revealed
                        ? 'border-transparent bg-white text-gray-400 opacity-40'
                        : 'border-[#EFECE6] bg-white text-gray-800 hover:border-teal-400/60 hover:bg-[#FAF6EC]/60'
                }`}
              >
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[11px] font-black ${isCorrectOpt || isWrongChosen ? 'bg-white/25 text-white' : 'bg-[#FAF6EC] text-gray-400'}`} aria-hidden>
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 break-words">{opt}</span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={revealed}
            placeholder="Введите ответ…"
            className="h-12 rounded-2xl text-[15px] font-bold"
            aria-label="Ваш ответ"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && typed.trim()) answer(null)
            }}
          />
          {!revealed && (
            <Button onClick={() => typed.trim() && answer(null)} disabled={!typed.trim()} className="h-11 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600">
              Ответить
            </Button>
          )}
        </div>
      )}

      {/* Пояснение + далее */}
      {revealed && (
        <div className="mt-4 space-y-3">
          {q.explanation.trim() && (
            <div className="rounded-2xl bg-[#FAF6EC] p-3.5 text-sm font-semibold leading-relaxed text-gray-700">
              <span className="mr-1 font-black text-teal-700">Пояснение:</span>
              {q.explanation}
            </div>
          )}
          <Button onClick={() => (isLast ? void finish() : next())} disabled={submitting} className="h-12 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600">
            {submitting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {isLast ? 'Завершить экзамен' : 'Дальше'}
            {!isLast && <ChevronRight className="ml-1 h-4 w-4" aria-hidden />}
          </Button>
        </div>
      )}
    </div>
  )
}

// ═══ Диалог создания экзамена (god) ════════════════════════════════════════════

function ExamFormDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const { toast } = useToast()
  const [courses, setCourses] = useState<{ id: string; name: string; speechLang: string; units: { id: string; title: string }[] }[]>([])
  const [language, setLanguage] = useState('')
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [minWords, setMinWords] = useState(80)
  const [minWordLevel, setMinWordLevel] = useState(2)
  const [passPercent, setPassPercent] = useState(80)
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [questions, setQuestions] = useState<Record<string, ExamQuestionDto[]>>({})
  const [questionIds, setQuestionIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  // Курсы + юниты (для выбора обязательных юнитов) и их вопросы (для набора экзамена)
  useEffect(() => {
    if (!open) return
    let alive = true
    void (async () => {
      try {
        const res = await api.getCourses()
        if (!alive) return
        const withUnits = res.courses.map((c) => ({
          id: c.id,
          name: c.name,
          speechLang: c.speechLang,
          units: c.units.map((u) => ({ id: u.id, title: u.title })),
        }))
        setCourses(withUnits)
      } catch {
        if (alive) setCourses([])
      }
    })()
    return () => {
      alive = false
    }
  }, [open])

  // Выбраны юниты → подтягиваем их вопросы (для выбора вопросов экзамена)
  useEffect(() => {
    if (!open) return
    for (const uid of unitIds) {
      if (questions[uid]) continue
      void api
        .getUnit(uid)
        .then((res) => {
          setQuestions((prev) => ({ ...prev, [uid]: res.unit.questions.map((q) => ({ ...q })) as ExamQuestionDto[] }))
        })
        .catch(() => undefined)
    }
  }, [unitIds, open])

  const toggleUnit = (uid: string) => {
    setUnitIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]))
    setQuestionIds((prev) => prev.filter((qid) => !questions[uid]?.some((q) => q.id === qid)))
  }

  const save = async () => {
    if (!language || !code) {
      toast({ title: 'Выберите язык и уровень экзамена', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      await api.createExam({
        language,
        code,
        title,
        description,
        unitIds,
        minWords,
        minWordLevel,
        questionIds,
        passPercent,
      })
      toast({ title: 'Экзамен сохранён' })
      onOpenChange(false)
      onCreated()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить экзамен', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null
  const langCourses = courses.filter((c) => (language ? c.speechLang.toLowerCase().startsWith(language) : true))

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal aria-label="Новый экзамен">
      <div className="nice-scroll max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl">
        <h3 className="text-lg font-black text-gray-900">Новый экзамен</h3>
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-gray-500">Язык</label>
              <select
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value)
                  setUnitIds([])
                  setQuestionIds([])
                }}
                className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2 text-sm font-bold text-gray-800 outline-none focus:border-teal-400"
              >
                <option value="">— выберите —</option>
                {['es', 'en', 'ja', 'de', 'fr', 'ru'].map((l) => (
                  <option key={l} value={l}>
                    {langLabel(l)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-gray-500">Уровень</label>
              <select
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2 text-sm font-bold text-gray-800 outline-none focus:border-teal-400"
              >
                <option value="">— выберите —</option>
                {LANGUAGE_LEVELS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название (например, «Экзамен Pre-A1»)" className="rounded-xl" />
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Описание экзамена (необязательно)" className="min-h-16 rounded-2xl" />

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-gray-500">Слов нужно</label>
              <Input type="number" min={0} value={minWords} onChange={(e) => setMinWords(Math.max(0, Number(e.target.value) || 0))} className="rounded-xl" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-gray-500">От уровня</label>
              <Input type="number" min={1} max={5} value={minWordLevel} onChange={(e) => setMinWordLevel(Math.max(1, Math.min(5, Number(e.target.value) || 2)))} className="rounded-xl" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-gray-500">Порог сдачи, %</label>
              <Input type="number" min={10} max={100} value={passPercent} onChange={(e) => setPassPercent(Math.max(10, Math.min(100, Number(e.target.value) || 80)))} className="rounded-xl" />
            </div>
          </div>
          <p className="text-xs font-semibold text-gray-400">
            Допуск: ученик знает ≥ {minWords} слов уровня {minWordLevel}+ на этом языке и закрыл все обязательные юниты.
          </p>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-gray-500">Обязательные юниты (допуск — все закрыты)</label>
            {langCourses.length === 0 ? (
              <p className="text-xs text-gray-400">Курсов этого языка нет.</p>
            ) : (
              <div className="space-y-2">
                {langCourses.map((c) => (
                  <div key={c.id} className="rounded-2xl border border-[#EFECE6] bg-white p-2.5">
                    <div className="text-xs font-black text-gray-700">{c.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {c.units.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => toggleUnit(u.id)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition ${
                            unitIds.includes(u.id) ? 'bg-teal-500 text-white' : 'bg-[#FAF6EC] text-gray-500 hover:bg-[#F3EDE0]'
                          }`}
                        >
                          {unitIds.includes(u.id) && <Check className="h-3 w-3" aria-hidden />}
                          {u.title}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {unitIds.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-bold text-gray-500">Вопросы экзамена (из банков выбранных юнитов)</label>
              <div className="nice-scroll max-h-56 space-y-2 overflow-y-auto rounded-2xl bg-white p-2.5">
                {unitIds.map((uid) => (
                  <div key={uid} className="rounded-xl bg-[#FAF6EC]/60 p-2">
                    <div className="mb-1 text-[11px] font-black text-gray-500">{courses.flatMap((c) => c.units).find((u) => u.id === uid)?.title ?? 'Юнит'}</div>
                    {(questions[uid] ?? []).length === 0 ? (
                      <p className="text-xs text-gray-400">Вопросы загружаются…</p>
                    ) : (
                      questions[uid].map((q) => (
                        <label key={q.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1 text-sm hover:bg-white">
                          <input
                            type="checkbox"
                            checked={questionIds.includes(q.id)}
                            onChange={() =>
                              setQuestionIds((prev) => (prev.includes(q.id) ? prev.filter((x) => x !== q.id) : [...prev, q.id]))
                            }
                            className="mt-1 h-4 w-4 shrink-0 accent-teal-600"
                          />
                          <span className="min-w-0 text-gray-700">{q.prompt}</span>
                        </label>
                      ))
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-1 text-xs font-semibold text-gray-400">Выбрано вопросов: {questionIds.length}</p>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-full px-6">
            Отмена
          </Button>
          <Button onClick={() => void save()} disabled={saving} className="rounded-full bg-teal-500 px-6 font-black text-white hover:bg-teal-600">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Сохранить
          </Button>
        </div>
      </div>
    </div>
  )
}

// ═══ Вкладка «Экзамены»: список по языкам ══════════════════════════════════════

export function ExamsView({ playerId, isGod }: { playerId: string; isGod: boolean }) {
  const { toast } = useToast()
  const [exams, setExams] = useState<ExamDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [running, setRunning] = useState<{ exam: ExamDto; questions: ExamQuestionDto[] } | null>(null)
  const [formOpen, setFormOpen] = useState(false)

  const load = useCallback(() => {
    api
      .listExams(playerId)
      .then((res) => setExams(res.exams))
      .catch(() => setLoadError('Не удалось загрузить экзамены — проверьте связь'))
  }, [playerId])

  useEffect(() => {
    load()
  }, [load])

  const startExam = async (exam: ExamDto) => {
    try {
      const res = await api.getExam(exam.id, playerId)
      setRunning({ exam: res.exam, questions: res.questions })
    } catch {
      toast({ title: 'Не удалось загрузить экзамен', variant: 'destructive' })
    }
  }

  const deleteExam = async (exam: ExamDto) => {
    try {
      await api.deleteExam(exam.id)
      toast({ title: `Экзамен «${languageLevelLabel(exam.code)}» удалён` })
      load()
    } catch {
      toast({ title: 'Не удалось удалить экзамен', variant: 'destructive' })
    }
  }

  if (running) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 pb-10 pt-4">
        <ExamRunner exam={running.exam} questions={running.questions} playerId={playerId} onExit={(refresh) => { setRunning(null); if (refresh) load() }} />
      </div>
    )
  }

  if (exams === null) {
    return (
      <div className="grid place-items-center py-24 text-teal-500">
        {loadError ? <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-500">{loadError}</p> : <Loader2 className="h-6 w-6 animate-spin" />}
      </div>
    )
  }

  // Группировка по языкам в порядке лестницы уровней
  const byLanguage = new Map<string, ExamDto[]>()
  for (const e of exams) {
    const list = byLanguage.get(e.language) ?? []
    list.push(e)
    byLanguage.set(e.language, list)
  }
  for (const list of byLanguage.values()) {
    list.sort((a, b) => LANGUAGE_LEVELS.findIndex((l) => l.code === a.code) - LANGUAGE_LEVELS.findIndex((l) => l.code === b.code))
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
            <GraduationCap className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-black text-gray-900">Экзамены</h2>
            <p className="text-xs font-semibold text-gray-400">Сдайте экзамен — получите уровень языка. Порог — 80% верных ответов.</p>
          </div>
        </div>
        {isGod && (
          <Button onClick={() => setFormOpen(true)} className="rounded-full bg-teal-500 font-black text-white hover:bg-teal-600">
            <Plus className="mr-1 h-4 w-4" /> Новый экзамен
          </Button>
        )}
      </div>

      {exams.length === 0 && (
        <div className="mt-6 rounded-3xl border-2 border-dashed border-teal-200 bg-teal-50/30 p-8 text-center">
          <p className="text-sm font-bold text-gray-500">Экзамены пока не созданы.</p>
          <p className="mt-1 text-xs font-semibold text-gray-400">Учитель создаёт экзамен: обязательные юниты + порог слов + вопросы из юнитов.</p>
        </div>
      )}

      <div className="mt-6 space-y-6">
        {[...byLanguage.entries()].map(([lang, list]) => (
          <section key={lang} aria-label={`Экзамены ${langLabel(lang)}`}>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-black uppercase tracking-wider text-gray-400">
              <BookOpen className="h-4 w-4" aria-hidden /> {langLabel(lang)}
              {list[0]?.admission.myLevelLabel && (
                <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-black normal-case text-violet-700">
                  ваш уровень: {list[0].admission.myLevelLabel}
                </span>
              )}
            </h3>
            <div className="space-y-3">
              {list.map((exam) => {
                const adm = exam.admission
                const levelLabel = languageLevelLabel(exam.code)
                return (
                  <div key={exam.id} className="rounded-3xl border border-[#EFECE6] bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-black text-teal-700">{levelLabel}</span>
                        {adm.passedAlready && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-black text-emerald-700">
                            <Award className="h-3 w-3" aria-hidden /> уровень получен
                          </span>
                        )}
                      </div>
                      {isGod && (
                        <button type="button" onClick={() => void deleteExam(exam)} aria-label="Удалить экзамен" title="Удалить экзамен" className="rounded-full p-1.5 text-gray-300 transition hover:bg-rose-50 hover:text-rose-500">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {exam.title.trim() && <div className="mt-1.5 font-black text-gray-900">{exam.title}</div>}
                    {exam.description.trim() && <p className="mt-0.5 text-xs font-semibold leading-snug text-gray-400">{exam.description}</p>}

                    {/* Условия допуска */}
                    <div className="mt-3 space-y-1.5 rounded-2xl bg-[#FAF6EC]/70 p-3 text-xs font-bold text-gray-600">
                      <div className="flex items-center justify-between gap-2">
                        <span>Слов уровня {exam.minWordLevel}+ в изучении</span>
                        <span className={adm.wordsKnown >= exam.minWords ? 'text-emerald-600' : 'text-rose-500'}>
                          {adm.wordsKnown} / {exam.minWords}
                        </span>
                      </div>
                      {exam.unitIdList.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="shrink-0">Юниты:</span>
                          {adm.units.map((u) => (
                            <span
                              key={u.id}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${u.done ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-50 text-rose-500'}`}
                              title={u.done ? 'Юнит пройден' : 'Юнит ещё не пройден'}
                            >
                              {u.done ? <Check className="h-3 w-3" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
                              {u.title}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span>Порог сдачи</span>
                        <span>{exam.passPercent}% · вопросов: {exam.questionCount}</span>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      {exam.questionCount === 0 ? (
                        <span className="text-xs font-semibold text-gray-400">Вопросы ещё не подобраны.</span>
                      ) : adm.eligible ? (
                        <span className="text-xs font-bold text-emerald-600">Допуск получен — можно приступить!</span>
                      ) : (
                        <span className="text-xs font-semibold text-gray-400">
                          {adm.missingUnits.length > 0 ? 'Закройте обязательные юниты' : `Наберите порог слов (${adm.wordsKnown}/${exam.minWords})`}
                        </span>
                      )}
                      <Button
                        onClick={() => void startExam(exam)}
                        disabled={exam.questionCount === 0}
                        className="h-11 shrink-0 rounded-full bg-teal-500 px-6 font-black text-white hover:bg-teal-600 disabled:opacity-40"
                      >
                        {adm.eligible ? 'Начать экзамен' : 'Пройти (для интереса)'}
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      <ExamFormDialog open={formOpen} onOpenChange={setFormOpen} onCreated={load} />
    </div>
  )
}
