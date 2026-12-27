'use client'

// ─── Редактор ЭКЗАМЕНА на языковой уровень (god, полноэкранный оверлей) ───────
// Создание и правка экзамена внутри курса: 4 секции фиксированного порядка
// (Аудирование → Чтение → Лексика → Грамматика), в каждой — пул вопросов
// учителя, pick (сколько вопросов на попытке) и minCorrect (порог секции).
// Сохранение — api.createExam (upsert по паре «язык + уровень»).
//
// JSON-импорт/экспорт: формат учителя
//   { "sections": { "listening": [...], "reading": [...], "vocab": [...], "grammar": [...] } }
// вопрос: { type: 'audio_text'|'mcq'|'text', prompt, passage?, audio_script?,
//           options?, answer?, accepted_answers? } (ключ vocab ≡ vocabulary;
//   допускаются также верхнеуровневые ключи и массив секций с полем key).

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { LANGUAGE_LEVELS } from '@/lib/language-levels'
import { langFromSpeechLang, langLabel } from '@/lib/langs'
import type { CourseWithUnits } from '@/lib/types'
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileAudio,
  GraduationCap,
  Headphones,
  Loader2,
  Plus,
  Puzzle,
  Save,
  Trash2,
  Upload,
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
type SectionKey = (typeof SECTION_ORDER)[number]
const DEFAULT_MIN_CORRECT: Record<string, number> = { listening: 5, reading: 6, vocabulary: 6, grammar: 6 }

const emptySection = (key: SectionKey): UnitExamSectionFullDto => ({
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
                Пул пуст — добавьте вопросы или импортируйте JSON (план: 30–40 на секцию)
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

// ── JSON импорт/экспорт ───────────────────────────────────────────────────────

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v))

/** Вопрос учителя → «пользовательский» JSON (type/audio_script/accepted_answers) */
function exportQuestion(s: UnitExamSectionFullDto, q: UnitExamQuestionDto): Record<string, unknown> {
  const item: Record<string, unknown> = {
    type: s.key === 'listening' && q.mode === 'text' ? 'audio_text' : q.mode === 'choice' ? 'mcq' : 'text',
    prompt: q.prompt,
  }
  if (q.passage.trim()) item.passage = q.passage
  if (q.audioText.trim()) item.audio_script = q.audioText
  if (q.mode === 'choice') {
    const opts = q.options.filter((o) => o.trim())
    if (opts.length) item.options = opts
    if ((q.answer ?? '').trim()) item.answer = q.answer ?? ''
  } else {
    const answers = (q.answer ?? '')
      .split('|')
      .map((a) => a.trim())
      .filter(Boolean)
    if (answers.length) item.accepted_answers = answers
  }
  return item
}

/** Импортный вопрос → UnitExamQuestionDto (null — бракованный) */
function mapImportedQuestion(raw: Record<string, unknown>): UnitExamQuestionDto | null {
  const prompt = str(raw.prompt)
  const passage = str(raw.passage)
  const options = Array.isArray(raw.options)
    ? raw.options.map((o) => str(o)).filter((o) => o.trim().length > 0)
    : []
  const accepted = Array.isArray(raw.accepted_answers)
    ? raw.accepted_answers.map((a) => str(a)).filter((a) => a.trim().length > 0)
    : []
  const answerSingle = str(raw.answer).trim()
  const type = str(raw.type).toLowerCase()

  let mode: 'choice' | 'text'
  let answer: string
  let audioText = ''
  if (type === 'mcq') {
    mode = 'choice'
    answer = answerSingle
  } else if (type === 'audio_text') {
    mode = 'text'
    audioText = str(raw.audio_script)
    answer = (accepted.length > 0 ? accepted : answerSingle ? [answerSingle] : []).join('|')
  } else if (type === 'text') {
    mode = 'text'
    answer = (accepted.length > 0 ? accepted : answerSingle ? [answerSingle] : []).join('|')
  } else if (options.length >= 2) {
    // Тип не указан — угадываем по содержимому
    mode = 'choice'
    answer = answerSingle
  } else {
    mode = 'text'
    answer = (accepted.length > 0 ? accepted : answerSingle ? [answerSingle] : []).join('|')
  }

  if (mode === 'choice' && options.length < 2) return null // mcq без вариантов
  if (!prompt.trim() && !audioText.trim()) return null // пустышка

  return {
    id: str(raw.id).trim() || newQuestionId(),
    prompt,
    passage,
    audioUrl: '',
    audioText,
    mode,
    options: mode === 'choice' ? options : [],
    answer,
    explanation: '',
  }
}

type ParsedPools = Partial<Record<SectionKey, UnitExamQuestionDto[]>>

/** Разобрать JSON импорта (3 допустимых формы) → пулы по секциям */
function parseImportedJson(text: string): ParsedPools | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const root = data as Record<string, unknown>

  // → плоский словарь «ключ секции → список вопросов»
  let byKey: Record<string, unknown> = {}
  const rawSections = root.sections !== undefined ? root.sections : root
  if (Array.isArray(rawSections)) {
    // Массив секций с полем key
    for (const item of rawSections) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const it = item as Record<string, unknown>
      const key = str(it.key).toLowerCase()
      if (key) byKey[key] = it.questions ?? it.pool ?? []
    }
  } else if (rawSections && typeof rawSections === 'object') {
    byKey = rawSections as Record<string, unknown>
  }

  const result: ParsedPools = {}
  for (const key of SECTION_ORDER) {
    // vocab ≡ vocabulary
    const rawList = byKey[key] ?? (key === 'vocabulary' ? byKey.vocab : undefined)
    if (!Array.isArray(rawList)) continue
    const pool: UnitExamQuestionDto[] = []
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
      const q = mapImportedQuestion(raw as Record<string, unknown>)
      if (q) pool.push(q)
    }
    result[key] = pool
  }
  return result
}

// ── Главный компонент редактора ───────────────────────────────────────────────

export function ExamEditor({
  open,
  onClose,
  language,
  examId,
}: {
  open: boolean
  onClose: (saved: boolean) => void
  language: string
  examId?: string | null
}) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [passPercent, setPassPercent] = useState(80)
  const [minWords, setMinWords] = useState(0)
  const [minWordLevel, setMinWordLevel] = useState(1)
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [sections, setSections] = useState<UnitExamSectionFullDto[]>(SECTION_ORDER.map(emptySection))
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({ listening: true })
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [courses, setCourses] = useState<CourseWithUnits[]>([])
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonMode, setJsonMode] = useState<'import' | 'export'>('import')
  const [jsonText, setJsonText] = useState('')

  const fillDefaults = () => {
    setCode('')
    setTitle('')
    setDescription('')
    setPassPercent(80)
    setMinWords(0)
    setMinWordLevel(1)
    setUnitIds([])
    setSections(SECTION_ORDER.map(emptySection))
    setOpenSections({ listening: true })
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (examId) {
        const res = await api.getExamForGod(examId)
        const exam = res.exam
        setCode(exam.code)
        setTitle(exam.title)
        setDescription(exam.description)
        setPassPercent(exam.passPercent)
        setMinWords(exam.minWords)
        setMinWordLevel(exam.minWordLevel)
        setUnitIds([...exam.unitIdList])
        // Собираем секции в фиксированном порядке (сервер отдаёт как сохранено)
        setSections(
          SECTION_ORDER.map((key) => {
            const found = exam.sections.find((s) => s.key === key)
            return found ? { ...found, questions: found.questions.map((q) => ({ ...q })) } : emptySection(key)
          }),
        )
        setOpenSections({ listening: true })
      } else {
        fillDefaults()
      }
      setDirty(false)
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить экзамен', variant: 'destructive' })
      fillDefaults()
    } finally {
      setLoading(false)
    }
  }, [examId, toast])

  // Открыли редактор — загружаем конфиг (или сбрасываем в дефолт для нового)
  useEffect(() => {
    if (open) void load()
  }, [open, load])

  // Курсы с юнитами — для выбора обязательных юнитов языка экзамена
  useEffect(() => {
    if (!open) return
    let alive = true
    api
      .getCourses()
      .then((res) => {
        if (alive) setCourses(res.courses)
      })
      .catch(() => {
        if (alive) setCourses([])
      })
    return () => {
      alive = false
    }
  }, [open])

  const totalPick = sections.reduce((acc, s) => acc + (s.questions.length > 0 ? s.pick : 0), 0)
  const readySections = sections.filter((s) => s.questions.length >= s.pick).length
  const langCourses = courses.filter((c) => langFromSpeechLang(c.speechLang) === language)

  const toggleUnit = (uid: string) => {
    setUnitIds((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]))
    setDirty(true)
  }

  // ── Сохранение: createExam делает upsert по (language, code) ──
  const save = async () => {
    if (!code) {
      toast({ title: 'Выберите уровень экзамена', variant: 'destructive' })
      return
    }
    setSaving(true)
    try {
      await api.createExam({
        language,
        code,
        title,
        description,
        passPercent,
        minWords,
        minWordLevel,
        unitIds,
        sections,
      })
      setDirty(false)
      toast({ title: 'Экзамен сохранён', description: `${totalPick} вопросов на попытке · секций готово: ${readySections}/4` })
      onClose(true)
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить экзамен', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const removeExam = async () => {
    if (!examId) return
    setSaving(true)
    try {
      await api.deleteExam(examId)
      toast({ title: 'Экзамен удалён' })
      onClose(true)
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить экзамен', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  // ── JSON-инструменты ──
  const openImport = () => {
    setJsonText('')
    setJsonMode('import')
    setJsonOpen(true)
  }

  const openExport = () => {
    const out: Record<string, unknown> = {}
    for (const s of sections) {
      const exportKey = s.key === 'vocabulary' ? 'vocab' : s.key
      out[exportKey] = s.questions.map((q) => exportQuestion(s, q))
    }
    setJsonText(JSON.stringify({ sections: out }, null, 2))
    setJsonMode('export')
    setJsonOpen(true)
  }

  const copyExport = async () => {
    try {
      await navigator.clipboard.writeText(jsonText)
      toast({ title: 'JSON скопирован в буфер обмена' })
    } catch {
      toast({ title: 'Не удалось скопировать — выделите текст в поле вручную', variant: 'destructive' })
    }
  }

  const applyImport = () => {
    const parsed = parseImportedJson(jsonText)
    if (!parsed) {
      toast({ title: 'Не удалось разобрать JSON — проверьте синтаксис', variant: 'destructive' })
      return
    }
    const imported = SECTION_ORDER.reduce((n, key) => n + (parsed[key]?.length ?? 0), 0)
    if (imported === 0) {
      toast({ title: 'В JSON не нашлось ни одного вопроса', variant: 'destructive' })
      return
    }
    setSections((prev) =>
      prev.map((s) => {
        const pool = parsed[s.key]
        return pool ? { ...s, questions: pool } : s
      }),
    )
    setDirty(true)
    setJsonOpen(false)
    toast({ title: 'Пулы заменены из JSON', description: `${imported} вопросов по секциям` })
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-2 sm:p-4" role="dialog" aria-modal="true" aria-label="Редактор экзамена">
      <div className="mx-auto flex h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* Шапка оверлея */}
        <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
            <GraduationCap className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-black text-gray-900">{examId ? 'Редактор экзамена' : 'Новый экзамен'}</h2>
            <p className="truncate text-xs font-semibold text-gray-400">{langLabel(language) || 'Экзамен'} · экзамен на языковой уровень</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onClose(false)}
            aria-label="Закрыть редактор"
            className="shrink-0 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Прокручиваемый контент */}
        <div className="nice-scroll flex-1 overflow-y-auto px-4 py-4">
          {loading ? (
            <div className="grid place-items-center py-16 text-teal-500">
              <Loader2 className="h-7 w-7 animate-spin" />
            </div>
          ) : (
            <div className="space-y-3">
              {/* Мета экзамена */}
              <div className="rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  <Button type="button" variant="outline" size="sm" onClick={openImport} className="h-8 rounded-full text-xs font-black">
                    <Upload className="mr-1 h-3.5 w-3.5" /> Импорт JSON
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={openExport} className="h-8 rounded-full text-xs font-black">
                    <Download className="mr-1 h-3.5 w-3.5" /> Экспорт JSON
                  </Button>
                  <span className="ml-auto rounded-full bg-gray-100 px-3 py-1 text-xs font-black text-gray-500">язык: {langLabel(language)}</span>
                </div>

                <div className="mt-2 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-gray-600">Уровень</Label>
                      <Select
                        value={code}
                        onValueChange={(v) => {
                          setCode(v)
                          setDirty(true)
                        }}
                      >
                        <SelectTrigger className="h-10 rounded-xl text-sm font-bold">
                          <SelectValue placeholder="— выберите уровень —" />
                        </SelectTrigger>
                        <SelectContent>
                          {LANGUAGE_LEVELS.map((l) => (
                            <SelectItem key={l.code} value={l.code}>
                              {l.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-gray-600">Название</Label>
                      <Input
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value)
                          setDirty(true)
                        }}
                        placeholder="Например: Экзамен Pre-A1"
                        className="h-10 rounded-xl text-sm font-bold"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-gray-600">Описание</Label>
                    <Textarea
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value)
                        setDirty(true)
                      }}
                      placeholder="Описание экзамена (необязательно)"
                      className="min-h-16 rounded-2xl"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-gray-600">Порог сдачи, %</Label>
                      <Input
                        type="number"
                        min={10}
                        max={100}
                        value={passPercent}
                        onChange={(e) => {
                          setPassPercent(Math.max(10, Math.min(100, Number(e.target.value) || 80)))
                          setDirty(true)
                        }}
                        className="h-10 rounded-xl text-sm font-black"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-gray-600">Слов нужно</Label>
                      <Input
                        type="number"
                        min={0}
                        value={minWords}
                        onChange={(e) => {
                          setMinWords(Math.max(0, Number(e.target.value) || 0))
                          setDirty(true)
                        }}
                        className="h-10 rounded-xl text-sm font-black"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-gray-600">От уровня</Label>
                      <Input
                        type="number"
                        min={1}
                        max={5}
                        value={minWordLevel}
                        onChange={(e) => {
                          setMinWordLevel(Math.max(1, Math.min(5, Number(e.target.value) || 1)))
                          setDirty(true)
                        }}
                        className="h-10 rounded-xl text-sm font-black"
                      />
                    </div>
                  </div>

                  <p className="rounded-2xl bg-gray-50 px-3.5 py-2.5 text-[11px] font-bold leading-relaxed text-gray-500">
                    Допуск: ученик знает ≥ {minWords} слов уровня {minWordLevel}+ на этом языке и закрыл все обязательные юниты.
                    Сохранение перезаписывает экзамен того же уровня (язык + уровень = один экзамен).
                  </p>

                  {/* Обязательные юниты */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-gray-600">Обязательные юниты (допуск — все закрыты)</Label>
                    {langCourses.length === 0 ? (
                      <p className="text-xs font-semibold text-gray-400">Курсов языка «{langLabel(language)}» нет.</p>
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

                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-3 py-1 text-xs font-black ${readySections === 4 ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-100 text-amber-700'}`}>
                      секций готово: {readySections}/4
                    </span>
                    <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-black text-gray-500">
                      вопросов на попытке: {totalPick}
                    </span>
                  </div>
                </div>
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
          )}
        </div>

        {/* Липкая панель сохранения */}
        <div className="border-t border-gray-100 bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            {examId && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Удалить экзамен"
                    className="shrink-0 border-red-200 text-red-500 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Удалить экзамен?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Экзамен исчезнет из списка, а вместе с ним — вся история попыток учеников. Действие необратимо.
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
            <Button
              onClick={() => void save()}
              disabled={saving}
              className="h-11 flex-1 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
            >
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
              {examId ? 'Сохранить экзамен' : 'Создать экзамен'}
              {dirty && <span className="ml-1 text-xs font-bold opacity-70">• есть правки</span>}
            </Button>
          </div>
        </div>
      </div>

      {/* Диалог импорта/экспорта JSON */}
      <Dialog open={jsonOpen} onOpenChange={setJsonOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{jsonMode === 'import' ? 'Импорт JSON' : 'Экспорт JSON'}</DialogTitle>
            <DialogDescription>
              {jsonMode === 'import'
                ? 'Вставьте JSON с секциями listening / reading / vocab (или vocabulary) / grammar — пулы будут заменены после подтверждения. Вопрос: { type: «audio_text» | «mcq» | «text», prompt, passage, audio_script, options, answer, accepted_answers }.'
                : 'Скопируйте JSON текущих пулов — его можно отредактировать и импортировать обратно.'}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            readOnly={jsonMode === 'export'}
            rows={12}
            placeholder={jsonMode === 'import' ? '{ "sections": { "listening": [ … ], "reading": [ … ], "vocab": [ … ], "grammar": [ … ] } }' : ''}
            className="nice-scroll font-mono text-xs"
          />
          <DialogFooter>
            {jsonMode === 'export' ? (
              <>
                <Button variant="outline" onClick={() => setJsonOpen(false)} className="rounded-full px-5">
                  Закрыть
                </Button>
                <Button onClick={() => void copyExport()} className="rounded-full bg-teal-500 px-5 font-black text-white hover:bg-teal-600">
                  <Copy className="mr-1 h-4 w-4" /> Скопировать
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => setJsonOpen(false)} className="rounded-full px-5">
                  Отмена
                </Button>
                <Button onClick={applyImport} className="rounded-full bg-teal-500 px-5 font-black text-white hover:bg-teal-600">
                  <Upload className="mr-1 h-4 w-4" /> Заменить пулы
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
