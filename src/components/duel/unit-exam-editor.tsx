'use client'

// ─── Редактор ЭКЗАМЕНА юнита (god-режим, вкладка «Экзамен» страницы юнита) ─────
// 4 секции фиксированного порядка: Аудирование → Чтение → Лексика → Грамматика.
// В каждой секции — ПУЛ вопросов учителя (план 30–40), на экзамене ученику
// выпадает pick (по умолчанию 9) вопросов из пула → 36 вопросов = 4 × 9.
//
// Типы вопросов: «Варианты» (выбор из 2–6, один правильный) и «Ввод ответа»
// (ручной ввод, мягкая проверка эталона: «|» — варианты, регистр/пунктуация
// не важны — та же логика, что в соло-практике).
// Аудирование: mp3-файл (грузится в Supabase Storage) или текст для синтеза
// речи, если файла нет.
//
// Пороги сдачи (настраиваемые): общий % (по умолчанию 80 → 29/36) и минимум
// верных по секции (аудирование 5/9, остальные 6/9).

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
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
import { api, type UnitExamQuestionDto, type UnitExamSectionFullDto } from '@/lib/api'
import { uploadLessonMedia } from '@/lib/media'
import { isTextAnswerCorrect } from '@/lib/answer-match'
import {
  BookOpen,
  BookMarked,
  ChevronDown,
  FileAudio,
  GraduationCap,
  Headphones,
  Loader2,
  Plus,
  Puzzle,
  Save,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'

const SECTION_ICONS: Record<string, typeof Headphones> = {
  listening: Headphones,
  reading: BookOpen,
  vocabulary: BookMarked,
  grammar: Puzzle,
}

const SECTION_LABELS: Record<string, string> = {
  listening: 'Аудирование',
  reading: 'Чтение',
  vocabulary: 'Лексика',
  grammar: 'Грамматика',
}

const SECTION_HINTS: Record<string, string> = {
  listening: 'Услышал аудио (слово, число, короткая фраза) → выбрал вариант или написал ответ.',
  reading: 'Короткий текст, вывеска, диалог → вопросы на понимание смысла.',
  vocabulary: 'Перевод, синонимы/антонимы, коллокации — выбор или ручной ввод слова.',
  grammar: 'Формы слов, времена, артикли, порядок слов, исправление ошибки.',
}

const SECTION_ORDER = ['listening', 'reading', 'vocabulary', 'grammar'] as const
const DEFAULT_MIN_CORRECT: Record<string, number> = { listening: 5, reading: 6, vocabulary: 6, grammar: 6 }

const emptySection = (key: (typeof SECTION_ORDER)[number]): UnitExamSectionFullDto => ({
  key,
  pick: 9,
  minCorrect: DEFAULT_MIN_CORRECT[key],
  questions: [],
})

function newQuestionId(): string {
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function emptyQuestion(mode: 'choice' | 'text'): UnitExamQuestionDto {
  return {
    id: newQuestionId(),
    prompt: '',
    passage: '',
    audioUrl: '',
    audioText: '',
    mode,
    options: mode === 'choice' ? ['', '', '', ''] : [],
    answer: '',
    explanation: '',
  }
}

// ── Строка вопроса (раскрывающийся редактор) ──────────────────────────────────

function QuestionRow({
  index,
  question,
  sectionKey,
  onChange,
  onDelete,
}: {
  index: number
  question: UnitExamQuestionDto
  sectionKey: string
  onChange: (q: UnitExamQuestionDto) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const [uploadingAudio, setUploadingAudio] = useState(false)
  const [testInput, setTestInput] = useState('')
  const [testResult, setTestResult] = useState<null | boolean>(null)
  const audioFileRef = useRef<HTMLInputElement>(null)
  const isListening = sectionKey === 'listening'
  const answer = question.answer ?? ''
  const set = (patch: Partial<UnitExamQuestionDto>) => onChange({ ...question, ...patch })

  const uploadAudio = async (file: File) => {
    setUploadingAudio(true)
    try {
      const res = await uploadLessonMedia(file, 'audio')
      set({ audioUrl: res.url })
    } catch {
      // ошибка загрузки — тост покажет родитель через исключение? Показываем просто в статусе
      alert('Не удалось загрузить аудио. Попробуйте другой файл.')
    } finally {
      setUploadingAudio(false)
    }
  }

  const options = question.mode === 'choice' ? question.options : []

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-gray-50"
        aria-expanded={open}
      >
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-gray-100 text-[11px] font-black text-gray-500" aria-hidden>
          {index + 1}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-bold text-gray-800">
          {question.prompt || 'Без текста задания'}
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${question.mode === 'choice' ? 'bg-violet-50 text-violet-600' : 'bg-orange-50 text-orange-600'}`}>
          {question.mode === 'choice' ? 'варианты' : 'ввод'}
        </span>
        {question.answer && (
          <span className="hidden max-w-28 shrink-0 truncate rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-600 sm:block">
            эталон: {question.answer}
          </span>
        )}
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="space-y-3 border-t border-gray-100 px-3 py-3">
          {/* Текст задания */}
          <div className="space-y-1">
            <Label className="text-xs font-bold text-gray-600">Задание / вопрос</Label>
            <Textarea
              value={question.prompt}
              onChange={(e) => set({ prompt: e.target.value })}
              rows={2}
              placeholder={
                sectionKey === 'listening'
                  ? 'Например: Что вы услышали? Напишите число.'
                  : sectionKey === 'reading'
                    ? 'Например: Что означает эта вывеска?'
                    : 'Например: Выберите правильный вариант / Переведите слово'
              }
              className="rounded-xl text-sm"
            />
          </div>

          {/* Аудирование: mp3 или синтез речи */}
          {isListening && (
            <div className="space-y-2 rounded-2xl bg-sky-50/70 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={audioFileRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void uploadAudio(f)
                    e.target.value = ''
                  }}
                />
                <Button type="button" variant="outline" size="sm" onClick={() => audioFileRef.current?.click()} disabled={uploadingAudio} className="h-8 rounded-full text-xs font-black">
                  {uploadingAudio ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <FileAudio className="mr-1 h-3.5 w-3.5" />}
                  {question.audioUrl ? 'Заменить mp3' : 'Загрузить mp3'}
                </Button>
                {question.audioUrl && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ audioUrl: '' })} className="h-8 rounded-full px-2 text-xs font-bold text-red-500 hover:bg-red-50">
                    <X className="h-3.5 w-3.5" /> убрать
                  </Button>
                )}
                {question.audioUrl && (
                  <audio controls src={question.audioUrl} className="h-8 max-w-full" preload="none" />
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold text-gray-600">
                  Текст для синтеза речи <span className="font-normal text-gray-400">(проигрывается, если mp3 нет)</span>
                </Label>
                <Input
                  value={question.audioText}
                  onChange={(e) => set({ audioText: e.target.value })}
                  placeholder="Например: dieciséis"
                  className="h-9 rounded-xl text-sm"
                />
              </div>
              {!question.audioUrl && !question.audioText && (
                <p className="text-[11px] font-bold text-amber-600">Добавьте mp3 или текст синтеза — иначе вопрос не будет звучать.</p>
              )}
            </div>
          )}

          {/* Чтение: пассаж */}
          {sectionKey === 'reading' && (
            <div className="space-y-1">
              <Label className="text-xs font-bold text-gray-600">Текст / вывеска / диалог <span className="font-normal text-gray-400">(виден ученику над вопросом)</span></Label>
              <Textarea
                value={question.passage}
                onChange={(e) => set({ passage: e.target.value })}
                rows={3}
                placeholder="Например: SE VENDE — Se vende coche usado, 5000 euros. Preguntar por Antonio."
                className="rounded-xl text-sm"
              />
            </div>
          )}

          {/* Тип ответа */}
          <div className="flex items-center gap-2">
            <Label className="text-xs font-bold text-gray-600">Ответ:</Label>
            <div className="flex overflow-hidden rounded-full border border-gray-200">
              <button
                type="button"
                onClick={() => {
                  if (question.mode === 'choice') return
                  set({ mode: 'choice', options: ['', '', '', ''], answer: '' })
                }}
                className={`px-3 py-1 text-xs font-black transition ${question.mode === 'choice' ? 'bg-violet-500 text-white' : 'bg-white text-gray-500 hover:text-gray-700'}`}
              >
                Варианты
              </button>
              <button
                type="button"
                onClick={() => set({ mode: 'text', options: [] })}
                className={`px-3 py-1 text-xs font-black transition ${question.mode === 'text' ? 'bg-orange-500 text-white' : 'bg-white text-gray-500 hover:text-gray-700'}`}
              >
                Ввод ответа
              </button>
            </div>
          </div>

          {/* Варианты (mode=choice) */}
          {question.mode === 'choice' && (
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-gray-600">Варианты — отметьте правильный</Label>
              {options.map((opt, i) => {
                const isCorrect = question.answer === opt && opt.trim().length > 0
                return (
                  <div key={i} className="flex items-center gap-1.5">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isCorrect}
                      aria-label={`Вариант ${i + 1} правильный`}
                      onClick={() => set({ answer: opt })}
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 text-[10px] font-black transition ${
                        isCorrect ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-300 bg-white text-gray-400 hover:border-emerald-300'
                      }`}
                    >
                      {isCorrect ? '✓' : String.fromCharCode(65 + i)}
                    </button>
                    <Input
                      value={opt}
                      onChange={(e) => {
                        const next = [...question.options]
                        next[i] = e.target.value
                        // Правильный вариант привязан к тексту: синхронизируем
                        set({ options: next, answer: question.answer && question.answer === opt ? e.target.value : question.answer })
                      }}
                      placeholder={`Вариант ${i + 1}`}
                      className="h-9 rounded-xl text-sm"
                    />
                    {question.options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = question.options.filter((_, j) => j !== i)
                          set({ options: next, answer: question.answer === opt ? '' : question.answer })
                        }}
                        aria-label="Удалить вариант"
                        className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )
              })}
              {question.options.length < 6 && (
                <Button type="button" variant="ghost" size="sm" onClick={() => set({ options: [...question.options, ''] })} className="h-8 rounded-full text-xs font-black text-teal-600">
                  <Plus className="mr-1 h-3.5 w-3.5" /> вариант
                </Button>
              )}
            </div>
          )}

          {/* Эталон ввода (mode=text) */}
          {question.mode === 'text' && (
            <div className="space-y-1.5 rounded-2xl bg-orange-50/60 p-3">
              <Label className="text-xs font-bold text-gray-600">
                Правильный ответ <span className="font-normal text-gray-400">(варианты через «|»; регистр и пунктуация не важны)</span>
              </Label>
              <Input
                value={answer}
                onChange={(e) => set({ answer: e.target.value })}
                placeholder="Например: dieciséis|16"
                className="h-9 rounded-xl text-sm"
              />
              <div className="flex items-center gap-2 pt-0.5">
                <Input
                  value={testInput}
                  onChange={(e) => {
                    setTestInput(e.target.value)
                    setTestResult(null)
                  }}
                  placeholder="Проверка: введите ответ ученика…"
                  className="h-8 rounded-xl text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTestResult(isTextAnswerCorrect(testInput, answer))}
                  disabled={!testInput.trim() || !answer.trim()}
                  className="h-8 shrink-0 rounded-full text-xs font-black"
                >
                  <Volume2 className="mr-1 h-3.5 w-3.5" /> Проверить
                </Button>
                {testResult !== null && (
                  <span className={`shrink-0 text-xs font-black ${testResult ? 'text-emerald-600' : 'text-red-500'}`}>
                    {testResult ? 'засчитается ✓' : 'не засчитается ✗'}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Пояснение */}
          <div className="space-y-1">
            <Label className="text-xs font-bold text-gray-600">Пояснение <span className="font-normal text-gray-400">(в разборе после экзамена)</span></Label>
            <Input
              value={question.explanation ?? ''}
              onChange={(e) => set({ explanation: e.target.value })}
              placeholder="Коротко: почему так"
              className="h-9 rounded-xl text-sm"
            />
          </div>

          <div className="flex justify-end">
            <Button type="button" variant="ghost" size="sm" onClick={onDelete} className="h-8 rounded-full text-xs font-bold text-red-500 hover:bg-red-50">
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Удалить вопрос
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Карточка секции ───────────────────────────────────────────────────────────

function SectionCard({
  section,
  open,
  onToggle,
  onChange,
}: {
  section: UnitExamSectionFullDto
  open: boolean
  onToggle: () => void
  onChange: (s: UnitExamSectionFullDto) => void
}) {
  const Icon = SECTION_ICONS[section.key] ?? GraduationCap
  const pool = section.questions.length
  const enough = pool >= section.pick
  const set = (patch: Partial<UnitExamSectionFullDto>) => onChange({ ...section, ...patch })

  const addQuestion = () => {
    // Аудирование по умолчанию — варианты; остальное — ввод (частый кейс переводов)
    const mode: 'choice' | 'text' = section.key === 'listening' ? 'choice' : 'text'
    set({ questions: [...section.questions, emptyQuestion(mode)] })
  }

  return (
    <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left transition hover:bg-gray-50"
        aria-expanded={open}
      >
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-2xl ${enough ? 'bg-teal-50 text-teal-600' : 'bg-amber-50 text-amber-600'}`} aria-hidden>
          <Icon className="h-4.5 w-4.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-black text-gray-900">
            {SECTION_LABELS[section.key]}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${enough ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-100 text-amber-700'}`}>
              в пуле {pool} · на экзамене {section.pick}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[11px] font-semibold text-gray-400">{SECTION_HINTS[section.key]}</span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-gray-400 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="space-y-3 border-t border-gray-100 bg-gray-50/50 px-4 py-3">
          {/* Настройки секции */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-28 space-y-1">
              <Label className="text-[11px] font-bold text-gray-500">На экзамене</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={section.pick}
                onChange={(e) => set({ pick: Math.min(20, Math.max(1, Number(e.target.value) || 1)) })}
                className="h-9 rounded-xl text-sm font-black"
              />
            </div>
            <div className="w-36 space-y-1">
              <Label className="text-[11px] font-bold text-gray-500">Минимум верных</Label>
              <Input
                type="number"
                min={0}
                max={20}
                value={section.minCorrect}
                onChange={(e) => set({ minCorrect: Math.min(20, Math.max(0, Number(e.target.value) || 0)) })}
                className="h-9 rounded-xl text-sm font-black"
              />
            </div>
            {!enough && (
              <p className="pb-2 text-[11px] font-bold text-amber-600">
                Пул меньше выборки: добавьте ещё {section.pick - pool} вопр. — иначе порог {section.minCorrect}/{section.pick} может быть недостижим.
              </p>
            )}
          </div>

          {/* Вопросы пула */}
          <div className="space-y-2">
            {section.questions.map((q, i) => (
              <QuestionRow
                key={q.id}
                index={i}
                question={q}
                sectionKey={section.key}
                onChange={(nq) => set({ questions: section.questions.map((old) => (old.id === q.id ? nq : old)) })}
                onDelete={() => set({ questions: section.questions.filter((old) => old.id !== q.id) })}
              />
            ))}
            {pool === 0 && (
              <p className="rounded-2xl border border-dashed border-gray-200 bg-white px-3 py-4 text-center text-xs font-bold text-gray-400">
                Пул пуст — добавьте вопросы (план: 30–40 на секцию)
              </p>
            )}
            <Button type="button" onClick={addQuestion} variant="outline" className="h-10 w-full rounded-2xl border-dashed font-black text-teal-600 hover:bg-teal-50">
              <Plus className="mr-1 h-4 w-4" /> Добавить вопрос в «{SECTION_LABELS[section.key]}»
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Главный компонент редактора ───────────────────────────────────────────────

export function UnitExamEditor({
  unitId,
  unitTitle,
  onChanged,
}: {
  unitId: string
  unitTitle: string
  onChanged?: () => void
}) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [examId, setExamId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [sections, setSections] = useState<UnitExamSectionFullDto[]>(SECTION_ORDER.map(emptySection))
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({ listening: true })
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setForbidden(false)
    try {
      const res = await api.getUnitExamForGod(unitId)
      const exam = res.exam
      if (exam) {
        setExamId(exam.id)
        setTitle(exam.title)
        setDescription(exam.description)
        // Собираем секции в фиксированном порядке (сервер отдаёт как сохранено)
        const merged = SECTION_ORDER.map((key) => {
          const found = exam.sections.find((s) => s.key === key)
          return found ? { ...found } : emptySection(key)
        })
        setSections(merged)
      } else {
        setExamId(null)
        setTitle('')
        setDescription('')
        setSections(SECTION_ORDER.map(emptySection))
      }
      setDirty(false)
    } catch (e) {
      if (e instanceof Error && e.message.includes('владельцу')) setForbidden(true)
      else toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить экзамен', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [unitId, toast])

  useEffect(() => {
    void load()
  }, [load])

  const totalPick = sections.reduce((acc, s) => acc + (s.questions.length > 0 ? s.pick : 0), 0)
  const readySections = sections.filter((s) => s.questions.length >= s.pick).length

  const save = async () => {
    setSaving(true)
    try {
      const res = await api.saveUnitExam(unitId, { title, description, passPercent: 80, sections })
      setExamId(res.id)
      setDirty(false)
      toast({ title: 'Экзамен сохранён', description: `${totalPick} вопросов на попытке · секций готово: ${readySections}/4` })
      onChanged?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить экзамен', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const removeExam = async () => {
    setSaving(true)
    try {
      await api.deleteUnitExam(unitId)
      toast({ title: 'Экзамен удалён' })
      await load()
      onChanged?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить экзамен', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  if (forbidden) {
    return (
      <div className="rounded-3xl border border-amber-200 bg-amber-50/60 p-6 text-center text-sm font-bold text-amber-700">
        Редактор экзамена доступен только владельцу курса (god-режим аккаунта Li).
      </div>
    )
  }

  if (loading) {
    return (
      <div className="grid place-items-center py-16 text-teal-500">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Шапка: правила + мета */}
      <div className="rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
            <GraduationCap className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-black text-gray-900">Экзамен юнита</h2>
            <p className="truncate text-xs font-semibold text-gray-400">{unitTitle}</p>
          </div>
          {examId && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Удалить экзамен" className="shrink-0 text-gray-300 hover:bg-red-50 hover:text-red-500">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Удалить экзамен юнита?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Исчезнет с плашки юнита, а вместе с ним — вся история попыток учеников. Действие необратимо.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Отмена</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void removeExam()} className="bg-red-500 hover:bg-red-600">
                    Удалить
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>

        <div className="mt-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-gray-600">Название экзамена</Label>
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setDirty(true)
                }}
                placeholder="Например: Экзамен за Юнит 4"
                className="h-10 rounded-xl text-sm font-bold"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-gray-600">Подсказка ученику (необязательно)</Label>
              <Input
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value)
                  setDirty(true)
                }}
                placeholder="Что повторить перед экзаменом"
                className="h-10 rounded-xl text-sm"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-gray-50 px-3.5 py-2.5 text-[11px] font-bold leading-relaxed text-gray-500">
            Формат: 36 вопросов = 4 секции × 9. Вопросы берутся из пула СЛУЧАЙНО, при пересдаче — другие (исчерпан пул — реже всего выпадавшие).
            Сдача: ≥ 80% (29 из 36) и порог по каждой секции (аудирование 5/9, остальные 6/9).
            Кулдаун: 1–2-я попытки сразу, 3-я через час, далее раз в 6 часов; после сдачи пересдача без ожидания.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-black ${readySections === 4 ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-100 text-amber-700'}`}>
              секций готово: {readySections}/4
            </span>
            <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-black text-gray-500">
              вопросов на попытке: {totalPick}
            </span>
          </div>
        </div>

        <Button
          onClick={() => void save()}
          disabled={saving}
          className="mt-3 h-11 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
        >
          {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
          {examId ? 'Сохранить экзамен' : 'Создать экзамен'}
          {dirty && <span className="ml-1 text-xs font-bold opacity-70">• есть правки</span>}
        </Button>
      </div>

      {/* Секции */}
      {sections.map((s) => (
        <SectionCard
          key={s.key}
          section={s}
          open={openSections[s.key] ?? false}
          onToggle={() => setOpenSections((prev) => ({ ...prev, [s.key]: !(prev[s.key] ?? false) }))}
          onChange={(ns) => {
            setSections((prev) => prev.map((old) => (old.key === s.key ? ns : old)))
            setDirty(true)
          }}
        />
      ))}
    </div>
  )
}
