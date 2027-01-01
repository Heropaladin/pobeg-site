'use client'

// ─── Редактор юнита-мастер (god-режим) — редизайн по концепт-арту ──────────────
// Линейный мастер вместо табов: Обзор → Шаг 1 → Шаг 2 → … → Грамматика.
// Сверху — прогресс («N% · X/Y шагов») и чипсы шагов, снизу — «Назад / Дальше».
// Каждая страница — шаблон шага: переименование, контент по виду шага,
// «Создать слово» с аудио, Word-подобный текст (курсив, заливка, цвет).
// Клавиатура: Enter отправляет слово/пункт, Enter вне полей жмёт «Дальше»,
// появившиеся поля ввода сразу в фокусе — мышку тянуть не нужно.
// Автосохранение шага — дебаунс 800 мс + сброс при уходе со страницы.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
import { api } from '@/lib/api'
import { useToast } from '@/hooks/use-toast'
import { formatAnswer } from '@/lib/utils'
import { playQuestionAudio, playWordAudio } from '@/lib/question-audio'
import { usePlayer } from '@/lib/player'
import {
  evaluateTextAnswerWithRequirements,
  textRequirementsOf,
  type AnswerEvaluationWithRequirements,
} from '@/lib/answer-match'
import { RichTextEditor } from './rich-text-editor'
import { useSyncedRef } from '@/hooks/use-synced-ref'
import {
  TYPE_LABELS,
  type GrammarItem,
  type IntroBody,
  type LessonExample,
  type LessonStepItem,
  type LessonStepKind,
  type QuestionItem,
  type QuestionTopic,
  type QuestionType,
  type QuizBody,
  type TheoryBody,
  type UnitDetail,
  type VocabTestBody,
  type VocabWord,
  type WordItem,
} from '@/lib/types'
import {
  ArrowLeft,
  ChevronDown,
  FlaskConical,
  Image as ImageIcon,
  Loader2,
  Music,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'

const QUESTION_TYPES: QuestionType[] = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

const inputCls = 'h-11 rounded-2xl'
const iconBtnCls = 'h-9 w-9 shrink-0 rounded-full'

const KIND_EMOJI: Record<LessonStepKind, string> = {
  INTRO: '🎯',
  THEORY: '📘',
  QUIZ: '✏️',
  VOCABULARY: '📖',
  VOCAB_TEST: '🔤',
}

const KIND_LABEL: Record<LessonStepKind, string> = {
  INTRO: 'Обзор',
  THEORY: 'Теория',
  QUIZ: 'Проверка',
  VOCABULARY: 'Слова',
  VOCAB_TEST: 'Тест слов',
}

const KIND_DEFAULT_TITLE: Record<LessonStepKind, string> = {
  INTRO: 'Обзор юнита',
  THEORY: 'Теория',
  QUIZ: 'Проверка',
  VOCABULARY: 'Слова юнита',
  VOCAB_TEST: 'Тест слов',
}

// Виды шагов, которые можно добавить в мастер (Обзор — отдельная первая страница)
const ADDABLE_KINDS: LessonStepKind[] = ['THEORY', 'VOCABULARY', 'QUIZ', 'VOCAB_TEST']

// Клонирование JSON-объекта (body шага) — правки черновика не должны трогать оригинал
function jsonClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v ?? {})) as T
}

// ─── Страницы мастера ──────────────────────────────────────────────────────────

type EditorPage =
  | { type: 'OVERVIEW'; step: LessonStepItem | null }
  | { type: 'STEP'; step: LessonStepItem; num: number }
  | { type: 'GRAMMAR' }

function buildPages(unit: UnitDetail): EditorPage[] {
  const intro = unit.steps.find((s) => s.kind === 'INTRO') ?? null
  const rest = unit.steps.filter((s) => s.kind !== 'INTRO')
  return [
    { type: 'OVERVIEW', step: intro },
    ...rest.map((s, i) => ({ type: 'STEP' as const, step: s, num: i + 1 })),
    { type: 'GRAMMAR' },
  ]
}

function chipLabelOf(page: EditorPage): string {
  if (page.type === 'OVERVIEW') return 'Обзор'
  if (page.type === 'GRAMMAR') return 'Грамматика'
  if (page.step.kind === 'QUIZ') return `Шаг ${page.num} · Проверка`
  if (page.step.kind === 'VOCAB_TEST') return `Шаг ${page.num} · Слова`
  return `Шаг ${page.num}`
}

function chipEmojiOf(page: EditorPage): string {
  if (page.type === 'OVERVIEW') return KIND_EMOJI.INTRO
  if (page.type === 'GRAMMAR') return '🧩'
  return KIND_EMOJI[page.step.kind]
}

// Заполнен ли шаг контентом — из этого считается «N% · X/Y шагов»
function stepFilled(step: LessonStepItem, unitWordsCount: number): boolean {
  const body = (step.body ?? {}) as Record<string, unknown>
  switch (step.kind) {
    case 'INTRO':
      return (
        (Array.isArray(body.objectives) && body.objectives.some((x) => String(x).trim())) ||
        (Array.isArray(body.applications) && body.applications.some((x) => String(x).trim()))
      )
    case 'THEORY': {
      const tb = body as unknown as TheoryBody
      return Boolean(tb.html?.trim()) || (tb.sections?.length ?? 0) > 0 || (tb.examples?.length ?? 0) > 0
    }
    case 'QUIZ':
      return Array.isArray(body.questionIds) && body.questionIds.length > 0
    case 'VOCABULARY':
      return unitWordsCount > 0
    case 'VOCAB_TEST': {
      const vb = body as unknown as VocabTestBody
      return (vb.words?.length ?? 0) > 0 || unitWordsCount > 0
    }
    default:
      return false
  }
}

// ─── Хук загрузки аудиофайла (общий для всех форм редактора) ───────────────────
function useAudioUploader(afterUpload: (url: string) => void, onError: (msg: string) => void) {
  const pickRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const pick = () => pickRef.current?.click()

  const onChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const { url } = await api.uploadAudio(file)
      afterUpload(url)
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Не удалось загрузить аудио')
    } finally {
      setBusy(false)
    }
  }

  const input = (
    <input
      ref={pickRef}
      type="file"
      accept="audio/*,.mp3,.wav,.ogg,.m4a"
      className="hidden"
      onChange={(e) => void onChosen(e)}
    />
  )

  return { pick, busy, input }
}

// ─── Поле аудио: url-строка + загрузка + превью <audio> + очистка ───────────────
function AudioField({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (v: string) => void
  label?: string
}) {
  const { toast } = useToast()
  const uploader = useAudioUploader(onChange, (msg) => toast({ title: msg, variant: 'destructive' }))
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-gray-500">{label ?? 'Свой аудиофайл (mp3) — вместо синтеза речи'}</Label>
      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="/audio/… или https://… (необязательно)"
          className={`${inputCls} min-w-0 flex-1`}
        />
        <Button
          type="button"
          variant="outline"
          onClick={uploader.pick}
          disabled={uploader.busy}
          className="h-11 shrink-0 rounded-2xl border-orange-200 px-3 font-bold text-orange-600 hover:border-orange-400 hover:bg-orange-50"
        >
          {uploader.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music className="h-4 w-4" />}
          <span className="ml-1">Загрузить mp3</span>
        </Button>
      </div>
      {value && (
        <div className="flex items-center gap-2">
          <audio controls src={value} preload="metadata" className="h-9 w-full max-w-sm" />
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Убрать аудио"
            title="Убрать аудио"
            className="shrink-0 rounded-full p-1.5 text-gray-300 hover:bg-red-50 hover:text-red-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {uploader.input}
    </div>
  )
}

// ─── Кнопка удаления с подтверждением (AlertDialog) ────────────────────────────
function ConfirmDeleteButton({
  title,
  description,
  onConfirm,
  disabled,
  ariaLabel,
}: {
  title: string
  description?: string
  onConfirm: () => void
  disabled?: boolean
  ariaLabel: string
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={ariaLabel}
          className={`${iconBtnCls} text-gray-300 hover:bg-red-50 hover:text-red-500`}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-2xl">Отмена</AlertDialogCancel>
          <AlertDialogAction className="rounded-2xl bg-red-500 hover:bg-red-600" onClick={onConfirm}>
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// ─── Автосохранение шага: дебаунс + сброс при размонтировании ──────────────────
// Каждая страница-шаг держит черновик локально; schedule() помечает несохранённое
// и через 800 мс тихо патчит шаг. При уходе со страницы («Дальше», чипс, выход)
// несохранённое дожимается — ничего не теряется.
function useAutosaveStep(
  stepId: string,
  getPayload: () => { title: string; subtitle: string; body: unknown } | null,
  onSaved: (payload: { title: string; subtitle: string; body: unknown }) => void,
  onError: (msg: string) => void,
) {
  const getRef = useSyncedRef(getPayload)
  const savedRef = useSyncedRef(onSaved)
  const errRef = useSyncedRef(onError)
  const pendingRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Обычные функции (без memoization): всё состояние читается через refs,
  // поэтому функции безопасно пересоздаются на каждый рендер.
  const schedule = () => {
    pendingRef.current = true
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      if (!pendingRef.current) return
      const payload = getRef.current()
      if (!payload) {
        pendingRef.current = false
        return
      }
      pendingRef.current = false
      api
        .updateStep(stepId, payload)
        .then(() => savedRef.current(payload))
        .catch((e: unknown) => {
          // вернём в очередь: следующее изменение/уход со страницы повторит попытку
          pendingRef.current = true
          errRef.current(e instanceof Error ? e.message : 'Не удалось сохранить шаг')
        })
    }, 800)
  }

  // Несохранённое дожимается при уходе со страницы шага (unmount)
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (!pendingRef.current) return
      pendingRef.current = false
      const payload = getRef.current()
      if (!payload) return
      api
        .updateStep(stepId, payload)
        .then(() => savedRef.current(payload))
        .catch(() => undefined)
    }
  }, [stepId, getRef, savedRef, errRef])

  return { schedule }
}

// ─── Редактор списка строк: строки-инпуты + добавление по Enter ────────────────
// Появившееся поле ввода сразу в фокусе; Enter в поле добавления добавляет пункт
// и оставляет фокус в нём — можно вводить пункты подряд, не трогая мышку.
function ChecklistEditor({
  items,
  onChange,
  placeholder,
  addLabel,
  autoFocusAdd = false,
  itemAriaLabel = 'Пункт',
}: {
  items: string[]
  onChange: (items: string[]) => void
  placeholder?: string
  addLabel: string
  autoFocusAdd?: boolean
  itemAriaLabel?: string
}) {
  const [draft, setDraft] = useState('')
  const addRef = useRef<HTMLInputElement>(null)

  const add = () => {
    const v = draft.trim()
    if (!v) {
      addRef.current?.focus()
      return
    }
    onChange([...items, v])
    setDraft('')
    // Фокус остаётся в поле добавления — вводим следующий пункт сразу
    requestAnimationFrame(() => addRef.current?.focus())
  }

  return (
    <div className="space-y-1.5">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <Input
            value={item}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
            placeholder={placeholder}
            className={`${inputCls} min-w-0 flex-1`}
            aria-label={`${itemAriaLabel} ${i + 1}`}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label={`Удалить: ${item.slice(0, 40) || 'пункт'}`}
            className={`${iconBtnCls} border-orange-200 text-orange-500 hover:bg-orange-50`}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Input
          ref={addRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder={placeholder ?? 'Введите и нажмите Enter'}
          autoFocus={autoFocusAdd}
          className={`${inputCls} min-w-0 flex-1 border-teal-200 bg-teal-50/40`}
          aria-label={addLabel}
        />
        <Button
          type="button"
          variant="outline"
          onClick={add}
          className="h-11 shrink-0 rounded-2xl border-teal-200 px-3 font-bold text-teal-600 hover:bg-teal-50"
        >
          <Plus className="mr-1 h-4 w-4" /> {addLabel}
        </Button>
      </div>
    </div>
  )
}

// ─── Раскрывающаяся карточка-секция (как «Чему вы научитесь» в концепт-арте) ───
function CollapseCard({
  emoji,
  title,
  count,
  open,
  onToggle,
  children,
  accent = 'teal',
}: {
  emoji: string
  title: string
  count?: number
  open: boolean
  onToggle: () => void
  children: ReactNode
  accent?: 'teal' | 'orange'
}) {
  const accentCls = accent === 'teal' ? 'border-teal-200' : 'border-orange-200'
  return (
    <div className={`rounded-3xl border-2 ${accentCls} bg-white shadow-sm`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
      >
        <span className="text-lg" aria-hidden>
          {emoji}
        </span>
        <span className="min-w-0 flex-1 font-black text-gray-800">{title}</span>
        {typeof count === 'number' && (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-black ${accent === 'teal' ? 'bg-teal-100 text-teal-700' : 'bg-orange-100 text-orange-600'}`}>
            {count}
          </span>
        )}
        <ChevronDown className={`h-5 w-5 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && <div className="border-t border-dashed border-gray-100 p-4">{children}</div>}
    </div>
  )
}

// ─── Шапка страницы-шага: иконка + переименование ──────────────────────────────
function StepTitleCard({
  emoji,
  title,
  subtitle,
  onTitle,
  onSubtitle,
  titlePlaceholder,
  actions,
}: {
  emoji: string
  title: string
  subtitle: string
  onTitle: (v: string) => void
  onSubtitle: (v: string) => void
  titlePlaceholder?: string
  actions?: ReactNode
}) {
  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-teal-500 text-2xl text-white" aria-hidden>
          {emoji}
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <Input
            value={title}
            onChange={(e) => onTitle(e.target.value)}
            placeholder={titlePlaceholder ?? 'Название шага'}
            aria-label="Название шага"
            className="h-11 rounded-2xl border-orange-100 text-lg font-black"
          />
          <Input
            value={subtitle}
            onChange={(e) => onSubtitle(e.target.value)}
            placeholder="Подзаголовок (необязательно)"
            aria-label="Подзаголовок шага"
            className="h-8 rounded-xl border-transparent bg-gray-50 text-xs text-gray-500 hover:border-orange-100"
          />
        </div>
        {actions}
      </div>
    </div>
  )
}

// ─── Слова юнита: форма создания + список (общие для Теории и Словаря) ─────────

interface WordDraft {
  term: string
  translation: string
  transcription: string
  example: string
  kind: string // WORD | PHRASE
  audioUrl: string
}

const EMPTY_WORD_DRAFT: WordDraft = { term: '', translation: '', transcription: '', example: '', kind: 'WORD', audioUrl: '' }

// Кнопка «Создать слово»: слово + перевод, Enter отправляет (как в концепт-арте №2),
// появившаяся графа сразу в фокусе. После добавления форма чистится, фокус
// возвращается в «Слово» — можно вводить слова подряд.
function WordCreateForm({
  unit,
  run,
}: {
  unit: UnitDetail
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
}) {
  const { toast } = useToast()
  const [draft, setDraft] = useState<WordDraft>(EMPTY_WORD_DRAFT)
  const termRef = useRef<HTMLInputElement>(null)
  const translationRef = useRef<HTMLInputElement>(null)

  // Появление формы — слово можно печатать сразу
  useEffect(() => {
    termRef.current?.focus()
  }, [])

  const submit = async () => {
    const term = draft.term.trim()
    const translation = draft.translation.trim()
    if (!term || !translation) {
      toast({ title: 'Нужны слово и перевод', variant: 'destructive' })
      if (!term) termRef.current?.focus()
      else translationRef.current?.focus()
      return
    }
    const res = await run(() => api.addWords(unit.id, [{ ...draft, term, translation }]), 'Слово добавлено')
    if (res) {
      setDraft({ ...EMPTY_WORD_DRAFT, kind: draft.kind })
      requestAnimationFrame(() => termRef.current?.focus())
    }
  }

  const onTermEnter = () => {
    if (!draft.translation.trim()) translationRef.current?.focus()
    else void submit()
  }

  return (
    <div className="rounded-2xl border border-teal-100 bg-teal-50/40 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs font-black uppercase tracking-wide text-teal-700">Создать слово</span>
        <span className="text-[11px] font-semibold text-gray-400">Enter — отправить</span>
      </div>
      <div className="space-y-2">
        <Input
          ref={termRef}
          value={draft.term}
          onChange={(e) => setDraft({ ...draft, term: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onTermEnter()
            }
          }}
          placeholder="Слово (глагол — с «to»: to cook)"
          className={inputCls}
          aria-label="Слово"
        />
        <Input
          ref={translationRef}
          value={draft.translation}
          onChange={(e) => setDraft({ ...draft, translation: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void submit()
            }
          }}
          placeholder="Перевод (варианты через |: готовить|варить)"
          className={inputCls}
          aria-label="Перевод"
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            value={draft.transcription}
            onChange={(e) => setDraft({ ...draft, transcription: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submit()
              }
            }}
            placeholder="Транскрипция (необязательно)"
            className={inputCls}
            aria-label="Транскрипция"
          />
          <Input
            value={draft.example}
            onChange={(e) => setDraft({ ...draft, example: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submit()
              }
            }}
            placeholder="Пример (необязательно)"
            className={inputCls}
            aria-label="Пример"
          />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs text-gray-500">Тип карточки</Label>
            <Select value={draft.kind} onValueChange={(v) => setDraft({ ...draft, kind: v })}>
              <SelectTrigger className={inputCls} aria-label="Тип карточки">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="WORD">Слово (в тесте слов)</SelectItem>
                <SelectItem value="PHRASE">Фраза (карточка вокабуляра)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <AudioField value={draft.audioUrl} onChange={(v) => setDraft({ ...draft, audioUrl: v })} label="Аудио слова (mp3)" />
        </div>
        <Button
          type="button"
          onClick={() => void submit()}
          disabled={!draft.term.trim() || !draft.translation.trim()}
          className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
        >
          <Plus className="mr-1 h-4 w-4" /> Создать слово
        </Button>
      </div>
    </div>
  )
}

// Строка списка слов с инлайн-правкой: Enter в правке сохраняет слово
function WordRow({
  word,
  unit,
  run,
}: {
  word: WordItem
  unit: UnitDetail
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
}) {
  const { toast } = useToast()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<WordDraft>(EMPTY_WORD_DRAFT)
  const [audioBusy, setAudioBusy] = useState(false)
  const speechLang = unit.course.speechLang
  const settings = usePlayer((s) => s.settings)

  const startEdit = () => {
    setDraft({
      term: word.term,
      translation: word.translation,
      transcription: word.transcription,
      example: word.example,
      kind: word.kind === 'PHRASE' ? 'PHRASE' : 'WORD',
      audioUrl: word.audioUrl,
    })
    setEditing(true)
  }

  const saveEdit = async () => {
    if (!draft.term.trim() || !draft.translation.trim()) {
      toast({ title: 'Нужны слово и перевод', variant: 'destructive' })
      return
    }
    const ok = await run(() => api.updateWord(word.id, { ...draft }), 'Слово обновлено')
    if (ok) setEditing(false)
  }

  const attachAudio = async (file: File) => {
    setAudioBusy(true)
    try {
      const { url } = await api.uploadAudio(file)
      await run(() => api.updateWord(word.id, { audioUrl: url }), 'Аудио прикреплено')
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Не удалось загрузить аудио', variant: 'destructive' })
    } finally {
      setAudioBusy(false)
    }
  }

  if (editing) {
    return (
      <div className="rounded-2xl border-2 border-teal-200 bg-teal-50/40 px-3 py-3">
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              value={draft.term}
              onChange={(e) => setDraft({ ...draft, term: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && void saveEdit()}
              placeholder="Слово"
              className={inputCls}
              aria-label="Слово"
            />
            <Input
              value={draft.translation}
              onChange={(e) => setDraft({ ...draft, translation: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && void saveEdit()}
              placeholder="Перевод (через |)"
              className={inputCls}
              aria-label="Перевод"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              value={draft.transcription}
              onChange={(e) => setDraft({ ...draft, transcription: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && void saveEdit()}
              placeholder="Транскрипция"
              className={inputCls}
              aria-label="Транскрипция"
            />
            <Input
              value={draft.example}
              onChange={(e) => setDraft({ ...draft, example: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && void saveEdit()}
              placeholder="Пример"
              className={inputCls}
              aria-label="Пример"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs text-gray-500">Тип карточки</Label>
              <Select value={draft.kind} onValueChange={(v) => setDraft({ ...draft, kind: v })}>
                <SelectTrigger className={inputCls} aria-label="Тип карточки">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WORD">Слово (в тесте слов)</SelectItem>
                  <SelectItem value="PHRASE">Фраза (карточка вокабуляра)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <AudioField value={draft.audioUrl} onChange={(v) => setDraft({ ...draft, audioUrl: v })} label="Аудио слова (mp3)" />
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => void saveEdit()}
              disabled={!draft.term.trim() || !draft.translation.trim()}
              className="h-10 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
            >
              Сохранить (Enter)
            </Button>
            <Button onClick={() => setEditing(false)} variant="outline" className="h-10 rounded-2xl font-bold">
              Отмена
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-1.5 rounded-xl bg-orange-50/50 px-3 py-2 text-sm">
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
          word.kind === 'PHRASE' ? 'bg-orange-100 text-orange-600' : 'bg-teal-100 text-teal-700'
        }`}
      >
        {word.kind === 'PHRASE' ? 'фраза' : 'слово'}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <b>{word.term}</b> — {formatAnswer(word.translation)}
        {word.transcription && <span className="text-gray-400"> {word.transcription}</span>}
      </span>
      {word.audioUrl && (
        <button
          onClick={() => playWordAudio(word, speechLang, settings.speechRate)}
          aria-label={`Прослушать: ${word.term}`}
          className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
        >
          <Volume2 className="h-4 w-4" />
        </button>
      )}
      <label
        className={`${iconBtnCls} grid shrink-0 cursor-pointer place-items-center bg-orange-100 text-orange-500 hover:bg-orange-200 ${audioBusy ? 'opacity-50' : ''}`}
        title="Прикрепить аудио к слову"
        aria-label={`Прикрепить аудио к слову ${word.term}`}
      >
        {audioBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music className="h-4 w-4" />}
        <input
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.m4a"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void attachAudio(file)
          }}
        />
      </label>
      <Button
        variant="ghost"
        size="icon"
        onClick={startEdit}
        aria-label={`Редактировать слово ${word.term}`}
        className={`${iconBtnCls} bg-teal-100 text-teal-600 hover:bg-teal-200`}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <ConfirmDeleteButton
        title={`Удалить «${word.term}»?`}
        ariaLabel={`Удалить слово ${word.term}`}
        onConfirm={() => void run(() => api.deleteWord(word.id), 'Слово удалено')}
      />
    </div>
  )
}

// Секция слов: создание + список (в Теории — свёрнутая, в Словаре — раскрыта)
function WordsSection({
  unit,
  run,
  defaultOpen = false,
  collapsible = true,
}: {
  unit: UnitDetail
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
  defaultOpen?: boolean
  collapsible?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const body = (
    <div className="space-y-3">
      <WordCreateForm unit={unit} run={run} />
      <div className="nice-scroll max-h-96 space-y-1.5 overflow-y-auto pr-1">
        {unit.words.map((w) => (
          <WordRow key={w.id} word={w} unit={unit} run={run} />
        ))}
        {unit.words.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-3 text-center text-sm text-gray-500">
            Слов пока нет — они пойдут в карточки вокабуляра и тест слов.
          </div>
        )}
      </div>
      <p className="text-[11px] font-semibold leading-snug text-gray-400">
        Глаголы — в начальной форме с «to» (to cook). Варианты перевода через «|»: засчитается любой. Аудио можно
        прикрепить к слову кнопкой с нотой — иначе озвучит робот.
      </p>
    </div>
  )

  if (!collapsible) return <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">{body}</div>

  return (
    <CollapseCard
      emoji="📖"
      title="Слова юнита"
      count={unit.words.length}
      open={open}
      onToggle={() => setOpen((v) => !v)}
      accent="orange"
    >
      {body}
    </CollapseCard>
  )
}

// ─── Страница «Обзор» (INTRO): Чему научитесь / Где применить ───────────────────

function IntroStepEditor({
  step,
  patchLocal,
  onError,
}: {
  step: LessonStepItem
  patchLocal: (id: string, patch: { title: string; subtitle: string; body: unknown }) => void
  onError: (msg: string) => void
}) {
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  const [body, setBodyState] = useState<IntroBody>(() => jsonClone(step.body as unknown as IntroBody))
  const [openLearn, setOpenLearn] = useState(true)
  const [openApply, setOpenApply] = useState(true)

  // Черновик → refs (для flush при уходе со страницы)
  const draftRef = useSyncedRef({ title, subtitle, body })

  const { schedule } = useAutosaveStep(
    step.id,
    () => {
      const d = draftRef.current
      // Пустые строки-черновики в списках не сохраняем
      return {
        title: d.title,
        subtitle: d.subtitle,
        body: {
          ...d.body,
          objectives: d.body.objectives.map((s) => s.trim()).filter(Boolean),
          applications: (d.body.applications ?? []).map((s) => s.trim()).filter(Boolean),
        },
      }
    },
    (payload) => patchLocal(step.id, payload),
    onError,
  )

  const setBody = (patch: Partial<IntroBody>) => {
    setBodyState((prev) => ({ ...prev, ...patch }))
    schedule()
  }

  return (
    <div className="space-y-3">
      <StepTitleCard
        emoji={KIND_EMOJI.INTRO}
        title={title}
        subtitle={subtitle}
        onTitle={(v) => {
          setTitle(v)
          schedule()
        }}
        onSubtitle={(v) => {
          setSubtitle(v)
          schedule()
        }}
      />

      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
        <p className="mb-3 text-sm font-semibold text-gray-500">
          Нажмите на кнопку — список раскроется. Так на экране только то, что вам сейчас нужно.
        </p>
        <div className="space-y-3">
          <CollapseCard
            emoji="🎓"
            title="Чему вы научитесь"
            count={body.objectives.filter((s) => s.trim()).length}
            open={openLearn}
            onToggle={() => setOpenLearn((v) => !v)}
          >
            {/* Появившееся поле сразу в фокусе; Enter добавляет пункт */}
            <ChecklistEditor
              items={body.objectives}
              onChange={(items) => setBody({ objectives: items })}
              placeholder="Запомнить слова юнита и строить present continuous"
              addLabel="Добавить"
              autoFocusAdd
              itemAriaLabel="Цель"
            />
          </CollapseCard>

          <CollapseCard
            emoji="🌍"
            title="Где применить эти знания"
            count={(body.applications ?? []).filter((s) => s.trim()).length}
            open={openApply}
            onToggle={() => setOpenApply((v) => !v)}
            accent="orange"
          >
            <ChecklistEditor
              items={body.applications ?? []}
              onChange={(items) => setBody({ applications: items })}
              placeholder="В дуэлях: быстрые вопросы на скорость"
              addLabel="Добавить"
              autoFocusAdd
              itemAriaLabel="Сфера применения"
            />
          </CollapseCard>
        </div>
      </div>

      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <AudioField
          value={typeof body.audioUrl === 'string' ? body.audioUrl : ''}
          onChange={(v) => setBody({ audioUrl: v } as Partial<IntroBody>)}
          label="Аудио к шагу «Обзор» (mp3)"
        />
      </div>
    </div>
  )
}

// ─── Страница «Теория»: Word-текст + примеры + слова + аудио ────────────────────

function TheoryStepEditor({
  step,
  unit,
  patchLocal,
  onError,
  run,
}: {
  step: LessonStepItem
  unit: UnitDetail
  patchLocal: (id: string, patch: { title: string; subtitle: string; body: unknown }) => void
  onError: (msg: string) => void
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
}) {
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  const [body, setBodyState] = useState<TheoryBody>(() => jsonClone(step.body as unknown as TheoryBody))

  const draftRef = useSyncedRef({ title, subtitle, body })

  const { schedule } = useAutosaveStep(
    step.id,
    () => {
      const d = draftRef.current
      return {
        title: d.title,
        subtitle: d.subtitle,
        body: {
          ...d.body,
          examples: (d.body.examples ?? []).filter((e) => e.text.trim()),
        },
      }
    },
    (payload) => patchLocal(step.id, payload),
    onError,
  )

  const setBody = (patch: Partial<TheoryBody>) => {
    setBodyState((prev) => ({ ...prev, ...patch }))
    schedule()
  }

  const examples = body.examples ?? []

  return (
    <div className="space-y-3">
      <StepTitleCard
        emoji={KIND_EMOJI.THEORY}
        title={title}
        subtitle={subtitle}
        onTitle={(v) => {
          setTitle(v)
          schedule()
        }}
        onSubtitle={(v) => {
          setSubtitle(v)
          schedule()
        }}
      />

      {/* Word-подобный редактор текста шага */}
      <div className="space-y-1.5 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <Label className="text-xs font-black uppercase tracking-wide text-teal-700">Текст шага</Label>
        <p className="text-[11px] font-semibold leading-snug text-gray-400">
          Выделите слово и примените курсив, заливку цветом, списки — как в Word. Сохраняется автоматически.
        </p>
        <RichTextEditor
          value={body.html ?? ''}
          onChange={(html) => setBody({ html })}
          placeholder="Текст теории шага: объясните правило, приведите фразы…"
        />
      </div>

      {/* Тапабельные примеры с озвучкой: «текст | перевод» */}
      <div className="space-y-2 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <Label className="text-xs font-black uppercase tracking-wide text-teal-700">Примеры с озвучкой</Label>
        <p className="text-[11px] font-semibold text-gray-400">
          Ученик тапнет пример — он произнесётся. Enter добавляет следующий пример.
        </p>
        <ExampleRowsEditor
          items={examples}
          onChange={(items) => setBody({ examples: items })}
        />
      </div>

      <WordsSection unit={unit} run={run} />

      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <AudioField
          value={typeof body.audioUrl === 'string' ? body.audioUrl : ''}
          onChange={(v) => setBody({ audioUrl: v } as Partial<TheoryBody>)}
          label="Аудио шага теории (mp3)"
        />
      </div>
    </div>
  )
}

// Строки «текст | перевод» с Enter-добавлением (примеры теории)
function ExampleRowsEditor({
  items,
  onChange,
}: {
  items: LessonExample[]
  onChange: (items: LessonExample[]) => void
}) {
  const addRef = useRef<HTMLInputElement>(null)
  const [draftText, setDraftText] = useState('')
  const [draftTranslation, setDraftTranslation] = useState('')

  const add = () => {
    const text = draftText.trim()
    if (!text) {
      addRef.current?.focus()
      return
    }
    onChange([...items, { text, translation: draftTranslation.trim() || undefined }])
    setDraftText('')
    setDraftTranslation('')
    requestAnimationFrame(() => addRef.current?.focus())
  }

  return (
    <div className="space-y-1.5">
      {items.map((ex, i) => (
        <div key={i} className="flex gap-2">
          <Input
            value={ex.text}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
            placeholder="I am working."
            className={`${inputCls} min-w-0 flex-1`}
            aria-label={`Пример ${i + 1}`}
          />
          <Input
            value={ex.translation ?? ''}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, translation: e.target.value } : x)))}
            placeholder="Я работаю."
            className={`${inputCls} min-w-0 flex-1`}
            aria-label={`Перевод примера ${i + 1}`}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label="Удалить пример"
            className={`${iconBtnCls} border-orange-200 text-orange-500 hover:bg-orange-50`}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Input
          ref={addRef}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="Пример: She is playing the piano."
          autoFocus
          className={`${inputCls} min-w-0 flex-1 border-teal-200 bg-teal-50/40`}
          aria-label="Новый пример"
        />
        <Input
          value={draftTranslation}
          onChange={(e) => setDraftTranslation(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="Перевод"
          className={`${inputCls} min-w-0 flex-1 border-teal-200 bg-teal-50/40`}
          aria-label="Перевод нового примера"
        />
        <Button
          type="button"
          variant="outline"
          onClick={add}
          className="h-11 shrink-0 rounded-2xl border-teal-200 px-3 font-bold text-teal-600 hover:bg-teal-50"
        >
          <Plus className="mr-1 h-4 w-4" /> Добавить
        </Button>
      </div>
    </div>
  )
}

// ─── Диалог вопроса (перенесён из старого редактора) ────────────────────────────

interface QuestionDraft {
  type: QuestionType
  topic: QuestionTopic
  prompt: string
  options: string[]
  correctAnswer: string
  altAnswers: string[]
  minWords: string
  requiredTokens: string
  explanation: string
  audioText: string
  audioUrl: string
  imageUrl: string
  ruleTag: string
}

function questionToDraft(q: QuestionItem): QuestionDraft {
  return {
    type: q.type,
    topic: q.topic,
    prompt: q.prompt,
    options: (q.options ?? []).length ? (q.options ?? []) : ['', ''],
    correctAnswer: q.correctAnswer,
    altAnswers: q.correctAnswer.split('|').map((s) => s.trim()).filter(Boolean),
    minWords: q.minWords && q.minWords > 0 ? String(q.minWords) : '',
    requiredTokens: q.requiredTokens ?? '',
    explanation: q.explanation,
    audioText: q.audioText,
    audioUrl: q.audioUrl,
    imageUrl: q.imageUrl,
    ruleTag: q.ruleTag ?? '',
  }
}

const EMPTY_QUESTION_DRAFT: QuestionDraft = {
  type: 'TEXT_INPUT',
  topic: 'VOCABULARY',
  prompt: '',
  options: ['', ''],
  correctAnswer: '',
  altAnswers: [''],
  minWords: '',
  requiredTokens: '',
  explanation: '',
  audioText: '',
  audioUrl: '',
  imageUrl: '',
  ruleTag: '',
}

// Тестер ответа: показывает, как оценится ответ ученика с учётом требований
function AnswerTester({ draft }: { draft: QuestionDraft }) {
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<AnswerEvaluationWithRequirements | null>(null)

  const runTest = () => {
    const preview =
      draft.type === 'TEXT_INPUT'
        ? draft.altAnswers.map((a) => a.trim()).filter(Boolean).join('|')
        : draft.correctAnswer
    const req =
      draft.type === 'TEXT_INPUT'
        ? textRequirementsOf({ minWords: Number(draft.minWords) || 0, requiredTokens: draft.requiredTokens })
        : undefined
    setResult(evaluateTextAnswerWithRequirements(typed, preview, req))
  }

  return (
    <div className="space-y-2 rounded-2xl border border-teal-100 bg-teal-50/50 p-3">
      <Label className="flex items-center gap-1 text-xs font-black text-teal-700">
        <FlaskConical className="h-3.5 w-3.5" aria-hidden /> Проверить ответ — как оценится у ученика
      </Label>
      <div className="flex gap-2">
        <Input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && runTest()}
          placeholder="Введите ответ ученика…"
          className={`${inputCls} min-w-0 flex-1`}
        />
        <Button
          type="button"
          onClick={runTest}
          className="h-11 shrink-0 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
        >
          Проверить
        </Button>
      </div>
      {result && (
        <div
          className={`rounded-2xl p-3 text-sm ${
            result.correct ? 'border border-teal-200 bg-teal-50/80' : 'border border-orange-200 bg-orange-50/80'
          }`}
          role="status"
          aria-live="polite"
        >
          <div className={`font-black ${result.correct ? 'text-teal-700' : 'text-orange-600'}`}>
            {result.correct ? (result.strict ? '✓ Верно (строго)' : '✓ Засчитано (мягко)') : '✗ Не засчитано'}
          </div>
          {!result.correct && !result.strict && result.issues.length === 0 && (
            <div className="mt-1 text-xs font-semibold text-gray-500">Ответ не совпал ни с одним эталоном.</div>
          )}
          {result.issues.length > 0 && (
            <ul className="mt-1 space-y-0.5">
              {result.issues.map((issue, i) => (
                <li key={i} className="text-xs font-semibold text-amber-700">
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
          {result.correct && (
            <div className="mt-1 text-xs font-bold text-gray-500">
              {result.requirementsMet ? 'Требования к минимуму выполнены' : 'Требования не выполнены'}
              {result.matched ? ` · совпало с: ${result.matched}` : ''}
            </div>
          )}
          {result.requirementHint && (
            <div className="mt-1 rounded-xl bg-white px-2 py-1.5 text-xs font-bold text-orange-600">
              {result.requirementHint}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function QuestionDialog({
  unitId,
  question,
  onClose,
  onSave,
  busy,
}: {
  unitId: string
  question: QuestionItem | null
  onClose: () => void
  onSave: (draft: QuestionDraft) => Promise<boolean>
  busy: boolean
}) {
  const [draft, setDraft] = useState<QuestionDraft>(() =>
    question ? questionToDraft(question) : { ...EMPTY_QUESTION_DRAFT },
  )
  const set = (patch: Partial<QuestionDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const isTextInput = draft.type === 'TEXT_INPUT'
  const isChoice = draft.type === 'MULTIPLE_CHOICE' || draft.type === 'LISTENING'

  // Картинка вопроса: кнопка «Загрузить» — файл уезжает в /api/images/upload
  // (Supabase Storage, прямой URL) и подставляется в draft.imageUrl — как в
  // банке вопросов, чтобы к заданиям можно было прикладывать картинки без
  // ручного копирования URL
  const imagePickRef = useRef<HTMLInputElement>(null)
  const [imageUploading, setImageUploading] = useState(false)
  const { toast } = useToast()
  const onImageChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImageUploading(true)
    try {
      const { url } = await api.uploadImage(file)
      set({ imageUrl: url })
      toast({ title: 'Картинка готова — не забудьте «Сохранить вопрос»', description: file.name })
    } catch (err) {
      // Форма остаётся заполненной: учитель может вставить URL вручную
      toast({
        title: err instanceof Error ? err.message : 'Не удалось загрузить картинку',
        variant: 'destructive',
      })
    } finally {
      setImageUploading(false)
    }
  }

  const save = async () => {
    const ok = await onSave(draft)
    if (ok) onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="nice-scroll max-h-[90dvh] overflow-y-auto rounded-3xl border-orange-100 p-4 sm:max-w-xl sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-left">{question ? 'Правка вопроса' : 'Новый вопрос'}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs text-gray-500">Тип</Label>
              <Select value={draft.type} onValueChange={(v) => set({ type: v as QuestionType })}>
                <SelectTrigger className={inputCls}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUESTION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-gray-500">Тема</Label>
              <Select value={draft.topic} onValueChange={(v) => set({ topic: v as QuestionTopic })}>
                <SelectTrigger className={inputCls}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUESTION_TOPICS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t === 'VOCABULARY' ? '📖' : t === 'GRAMMAR' ? '🧩' : t === 'LISTENING' ? '🔊' : '✍️'}{' '}
                      {TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Input
            value={draft.prompt}
            onChange={(e) => set({ prompt: e.target.value })}
            placeholder="Текст вопроса: Переведи «Я сейчас работаю»"
            className={inputCls}
          />

          {isChoice && (
            <div className="space-y-1.5">
              <Label className="text-xs text-gray-500">
                Варианты ответа (правильный отметьте точкой; для аудирования — перевод услышанного)
              </Label>
              {draft.options.map((opt, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="correct-option"
                    checked={draft.correctAnswer === opt && opt.trim() !== ''}
                    onChange={() => opt.trim() && set({ correctAnswer: opt })}
                    aria-label={`Сделать правильным вариант ${i + 1}`}
                    className="h-4 w-4 shrink-0 accent-teal-500"
                  />
                  <Input
                    value={opt}
                    onChange={(e) => {
                      const options = draft.options.map((x, j) => (j === i ? e.target.value : x))
                      const correctAnswer = draft.correctAnswer === opt ? e.target.value : draft.correctAnswer
                      set({ options, correctAnswer })
                    }}
                    placeholder={`Вариант ${i + 1}`}
                    className={`${inputCls} min-w-0 flex-1`}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => set({ options: draft.options.filter((_, j) => j !== i) })}
                    aria-label="Удалить вариант"
                    className={`${iconBtnCls} border-orange-200 text-orange-500 hover:bg-orange-50`}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                onClick={() => set({ options: [...draft.options, ''] })}
                className="h-10 w-full rounded-2xl border-teal-200 font-bold text-teal-600 hover:bg-teal-50"
              >
                <Plus className="mr-1 h-4 w-4" /> Добавить вариант
              </Button>
            </div>
          )}

          {isTextInput && (
            <>
              <div className="space-y-1.5 rounded-2xl border border-orange-100 bg-orange-50/40 p-3">
                <Label className="text-xs font-black text-orange-600">Принимаемые ответы (эталоны)</Label>
                <ChecklistEditor
                  items={draft.altAnswers}
                  onChange={(items) => set({ altAnswers: items.length ? items : [''] })}
                  placeholder="I am working"
                  addLabel="Добавить эталон"
                  itemAriaLabel="Эталон ответа"
                />
                <p className="text-[11px] font-semibold leading-snug text-gray-500">
                  Каждый вариант — отдельный эталон, они склеиваются через «|». Артикли, «сейчас→now» и краткие
                  формы (i&apos;m = i am) засчитываются автоматически — варианты нужны только для РАЗНЫХ
                  формулировок.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs text-gray-500">Минимум слов (0 — без ограничения)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={draft.minWords}
                    onChange={(e) => set({ minWords: e.target.value })}
                    placeholder="0"
                    className={inputCls}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-gray-500">Обязательные слова (достаточно одного)</Label>
                  <Input
                    value={draft.requiredTokens}
                    onChange={(e) => set({ requiredTokens: e.target.value })}
                    placeholder="am, is, are"
                    className={inputCls}
                  />
                  <p className="text-[11px] font-semibold leading-snug text-gray-500">
                    Через запятую или «|». Одно из слов обязано быть в ответе целым словом: «am|is|are» для
                    present continuous. Краткие формы учитываются (i&apos;m = i am).
                  </p>
                </div>
              </div>
            </>
          )}

          {draft.type === 'LISTENING' && (
            <Input
              value={draft.audioText}
              onChange={(e) => set({ audioText: e.target.value })}
              placeholder="Фраза для прослушивания: ¡Hola! Me llamo María."
              className={inputCls}
            />
          )}

          <Input
            value={draft.explanation}
            onChange={(e) => set({ explanation: e.target.value })}
            placeholder="Пояснение после ответа (необязательно)"
            className={inputCls}
          />

          <AudioField
            value={draft.audioUrl}
            onChange={(v) => set({ audioUrl: v })}
            label="Свой аудиофайл вопроса (mp3) — иначе озвучит робот"
          />

          <div>
            <div className="flex gap-2">
              <Input
                value={draft.imageUrl}
                onChange={(e) => set({ imageUrl: e.target.value })}
                placeholder="Картинка к вопросу: URL или кнопка «Загрузить» (необязательно)"
                className={`${inputCls} min-w-0 flex-1`}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => imagePickRef.current?.click()}
                disabled={imageUploading}
                className="h-11 shrink-0 rounded-2xl border-teal-200 px-3 font-bold text-teal-600 hover:border-teal-400 hover:bg-teal-50"
              >
                {imageUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
                <span className="ml-1">Загрузить</span>
              </Button>
            </div>
            {draft.imageUrl.trim() && (
              <div className="mt-2 flex items-center gap-2">
                <img
                  src={draft.imageUrl}
                  alt="Картинка вопроса"
                  className="h-16 w-16 rounded-xl border border-orange-100 bg-white object-cover"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => set({ imageUrl: '' })}
                  className="h-9 rounded-2xl px-3 text-xs font-bold text-gray-500"
                >
                  <X className="mr-1 h-3.5 w-3.5" /> Убрать картинку
                </Button>
              </div>
            )}
            {/* Скрытый input: выбор файла картинки (кнопка «Загрузить» кликает его) */}
            <input
              ref={imagePickRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void onImageChosen(e)}
            />
          </div>

          <Input
            value={draft.ruleTag}
            onChange={(e) => set({ ruleTag: e.target.value })}
            placeholder="Тег правила для адаптивного квиза (необязательно), напр. present-continuous"
            className={inputCls}
          />

          {isTextInput && <AnswerTester draft={draft} />}
        </div>

        <div className="mt-4 flex gap-2">
          <Button
            onClick={() => void save()}
            disabled={busy || !draft.prompt.trim()}
            className="h-11 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
          >
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Сохранить вопрос
          </Button>
          <Button onClick={onClose} variant="outline" className="h-11 rounded-2xl font-bold">
            Отмена
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Страница «Проверка» (QUIZ): выбор вопросов + диалоги ───────────────────────

function QuizStepEditor({
  step,
  unit,
  patchLocal,
  onError,
  run,
  busy,
}: {
  step: LessonStepItem
  unit: UnitDetail
  patchLocal: (id: string, patch: { title: string; subtitle: string; body: unknown }) => void
  onError: (msg: string) => void
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
  busy: boolean
}) {
  const { toast } = useToast()
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  const [body, setBodyState] = useState<QuizBody>(() => jsonClone(step.body as unknown as QuizBody))
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const editing = editingId ? (unit.questions.find((q) => q.id === editingId) ?? null) : null

  const draftRef = useSyncedRef({ title, subtitle, body })

  const { schedule } = useAutosaveStep(
    step.id,
    () => ({ title: draftRef.current.title, subtitle: draftRef.current.subtitle, body: draftRef.current.body }),
    (payload) => patchLocal(step.id, payload),
    onError,
  )

  const setBody = (patch: Partial<QuizBody>) => {
    setBodyState((prev) => ({ ...prev, ...patch }))
    schedule()
  }

  const ids = body.questionIds ?? []

  const saveQuestion = async (draft: QuestionDraft): Promise<boolean> => {
    const alts = draft.altAnswers.map((a) => a.trim()).filter(Boolean)
    const options = draft.options.map((o) => o.trim()).filter(Boolean)

    if (draft.prompt.trim() === '') {
      toast({ title: 'Укажите текст вопроса', variant: 'destructive' })
      return false
    }
    if (draft.type === 'TEXT_INPUT' && alts.length === 0) {
      toast({ title: 'Добавьте хотя бы один принимаемый ответ', variant: 'destructive' })
      return false
    }
    if (draft.type !== 'TEXT_INPUT') {
      if (options.length < 2) {
        toast({ title: 'Добавьте минимум 2 варианта ответа', variant: 'destructive' })
        return false
      }
      if (!options.includes(draft.correctAnswer.trim())) {
        toast({ title: 'Отметьте правильный вариант точкой', variant: 'destructive' })
        return false
      }
    }
    if (draft.type === 'LISTENING' && !draft.audioText.trim() && !draft.audioUrl.trim()) {
      toast({ title: 'Для аудирования нужны фраза озвучки или аудиофайл', variant: 'destructive' })
      return false
    }

    const minWords = draft.type === 'TEXT_INPUT' ? Math.max(0, Math.floor(Number(draft.minWords) || 0)) : 0
    const requiredTokens = draft.type === 'TEXT_INPUT' ? draft.requiredTokens : ''

    const base = {
      type: draft.type,
      topic: draft.topic,
      prompt: draft.prompt,
      correctAnswer: draft.type === 'TEXT_INPUT' ? alts.join('|') : draft.correctAnswer.trim(),
      explanation: draft.explanation,
      audioText: draft.audioText,
      audioUrl: draft.audioUrl,
      imageUrl: draft.imageUrl,
      ruleTag: draft.ruleTag,
      minWords,
      requiredTokens,
    }

    if (editing) {
      // У текстового ввода вариантов нет — очищаем (PATCH принимает null)
      const ok = await run(
        () => api.updateQuestion(editing.id, { ...base, options: draft.type === 'TEXT_INPUT' ? null : options }),
        'Вопрос обновлён',
      )
      return ok !== null
    }
    // Новый вопрос: после добавления сразу включаем его в проверку
    const res = await run(
      () => api.addQuestion(unit.id, { ...base, options: draft.type === 'TEXT_INPUT' ? undefined : options }),
      'Вопрос добавлен',
    )
    if (res && !ids.includes(res.question.id)) {
      setBody({ questionIds: [...ids, res.question.id] })
    }
    return res !== null
  }

  return (
    <div className="space-y-3">
      <StepTitleCard
        emoji={KIND_EMOJI.QUIZ}
        title={title}
        subtitle={subtitle}
        onTitle={(v) => {
          setTitle(v)
          schedule()
        }}
        onSubtitle={(v) => {
          setSubtitle(v)
          schedule()
        }}
      />

      <div className="space-y-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Вступление перед проверкой (необязательно)</Label>
          <Input
            value={body.intro ?? ''}
            onChange={(e) => setBody({ intro: e.target.value })}
            placeholder="Пройдите проверку, чтобы завершить урок."
            className={inputCls}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">
            Размер адаптивного раунда (необязательно; пусто — все вопросы подряд)
          </Label>
          <Input
            type="number"
            min={1}
            value={body.batchSize && body.batchSize > 0 ? String(body.batchSize) : ''}
            onChange={(e) => {
              const n = Math.floor(Number(e.target.value) || 0)
              setBody({ batchSize: n > 0 ? n : undefined })
            }}
            placeholder="5"
            className={inputCls}
          />
        </div>
      </div>

      {/* Вопросы юнита: галочка = вопрос входит в проверку */}
      <div className="space-y-2 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <Label className="text-xs font-black uppercase tracking-wide text-teal-700">
          Вопросы проверки ({ids.length} из {unit.questions.length})
        </Label>
        <div className="nice-scroll max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {unit.questions.length === 0 && (
            <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-3 text-center text-sm text-gray-500">
              В юните пока нет вопросов — добавьте первый кнопкой ниже.
            </div>
          )}
          {unit.questions.map((q) => {
            const altCount = q.correctAnswer.split('|').filter((s) => s.trim()).length
            const req = textRequirementsOf(q)
            return (
              <div key={q.id} className="flex items-center gap-2 rounded-xl bg-gray-50 px-2.5 py-2 text-sm">
                <Checkbox
                  checked={ids.includes(q.id)}
                  onCheckedChange={(v) => setBody({ questionIds: v === true ? [...ids, q.id] : ids.filter((x) => x !== q.id) })}
                  aria-label={`Включить в проверку: ${q.prompt.slice(0, 40)}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-gray-800">{q.prompt}</span>
                  <span className="block truncate text-xs text-gray-400">
                    {TYPE_LABELS[q.type]}
                    {q.type === 'TEXT_INPUT' && altCount > 1 ? ` · эталонов: ${altCount}` : ''}
                    {q.type === 'TEXT_INPUT' && req?.minWords ? ` · мин. слов: ${req.minWords}` : ''}
                    {q.type === 'TEXT_INPUT' && req?.requiredTokens?.length ? ` · обязат.: ${req.requiredTokens.join('|')}` : ''}
                    {q.type !== 'TEXT_INPUT' ? ` · ответ: ${formatAnswer(q.correctAnswer)}` : ''}
                  </span>
                </span>
                {req && (
                  <span
                    className="shrink-0 rounded-full bg-teal-100 p-1.5 text-teal-700"
                    title={`Требования к ответу: ${[req.minWords ? `минимум ${req.minWords} слов` : '', req.requiredTokens ? `одно из слов: ${req.requiredTokens.join(', ')}` : ''].filter(Boolean).join('; ')}`}
                  >
                    <ShieldCheck className="h-4 w-4" aria-label="Есть требования к ответу" />
                  </span>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setEditingId(q.id)
                    setDialogOpen(true)
                  }}
                  aria-label={`Редактировать вопрос: ${q.prompt.slice(0, 30)}`}
                  className={`${iconBtnCls} bg-teal-100 text-teal-600 hover:bg-teal-200`}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <ConfirmDeleteButton
                  title="Удалить вопрос?"
                  description="Вопрос исчезнет из практики, дуэлей и шагов проверки. Действие нельзя отменить."
                  ariaLabel={`Удалить вопрос: ${q.prompt.slice(0, 30)}`}
                  onConfirm={() => void run(() => api.deleteQuestion(q.id), 'Вопрос удалён')}
                />
              </div>
            )
          })}
        </div>
        <Button
          onClick={() => {
            setEditingId(null)
            setDialogOpen(true)
          }}
          className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
        >
          <Plus className="mr-1 h-4 w-4" /> Добавить вопрос
        </Button>
      </div>

      {dialogOpen && (
        <QuestionDialog
          unitId={unit.id}
          question={editing}
          busy={busy}
          onClose={() => {
            setDialogOpen(false)
            setEditingId(null)
          }}
          onSave={saveQuestion}
        />
      )}
    </div>
  )
}

// ─── Страница «Словарь» (VOCABULARY): слова юнита ───────────────────────────────

function VocabularyStepEditor({
  step,
  unit,
  patchLocal,
  onError,
  run,
}: {
  step: LessonStepItem
  unit: UnitDetail
  patchLocal: (id: string, patch: { title: string; subtitle: string; body: unknown }) => void
  onError: (msg: string) => void
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
}) {
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  const [body, setBodyState] = useState<{ intro?: string }>(() => jsonClone(step.body as unknown as { intro?: string }))

  const draftRef = useSyncedRef({ title, subtitle, body })

  const { schedule } = useAutosaveStep(
    step.id,
    () => ({ title: draftRef.current.title, subtitle: draftRef.current.subtitle, body: draftRef.current.body }),
    (payload) => patchLocal(step.id, payload),
    onError,
  )

  return (
    <div className="space-y-3">
      <StepTitleCard
        emoji={KIND_EMOJI.VOCABULARY}
        title={title}
        subtitle={subtitle}
        onTitle={(v) => {
          setTitle(v)
          schedule()
        }}
        onSubtitle={(v) => {
          setSubtitle(v)
          schedule()
        }}
      />
      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <Label className="text-xs text-gray-500">Вступление (необязательно)</Label>
        <Input
          value={body.intro ?? ''}
          onChange={(e) => {
            setBodyState((prev) => ({ ...prev, intro: e.target.value }))
            schedule()
          }}
          placeholder="Нажмите на 🔊, чтобы прослушать"
          className={inputCls}
        />
      </div>
      <WordsSection unit={unit} run={run} collapsible={false} />
    </div>
  )
}

// ─── Страница «Тест слов» (VOCAB_TEST): строки «слово | переводы» ───────────────

function VocabTestStepEditor({
  step,
  patchLocal,
  onError,
}: {
  step: LessonStepItem
  patchLocal: (id: string, patch: { title: string; subtitle: string; body: unknown }) => void
  onError: (msg: string) => void
}) {
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  const [body, setBodyState] = useState<VocabTestBody>(() => jsonClone(step.body as unknown as VocabTestBody))
  const [rows, setRows] = useState<{ term: string; translationsText: string }[]>(() =>
    ((step.body as unknown as VocabTestBody).words ?? []).map((w) => ({
      term: w.term ?? '',
      translationsText: (w.translations ?? []).join('|'),
    })),
  )
  const rowTermRefs = useRef<(HTMLInputElement | null)[]>([])
  const rowTranslationRefs = useRef<(HTMLInputElement | null)[]>([])

  const draftRef = useSyncedRef({ title, subtitle, body })

  const { schedule } = useAutosaveStep(
    step.id,
    () => ({ title: draftRef.current.title, subtitle: draftRef.current.subtitle, body: draftRef.current.body }),
    (payload) => patchLocal(step.id, payload),
    onError,
  )

  const sync = (next: { term: string; translationsText: string }[]) => {
    setRows(next)
    const clean: VocabWord[] = next
      .map((r) => ({
        term: r.term.trim(),
        translations: r.translationsText
          .split('|')
          .map((t) => t.trim())
          .filter(Boolean),
      }))
      .filter((w) => w.term && w.translations.length > 0)
    setBodyState((prev) => ({ ...prev, words: clean }))
    schedule()
  }

  const addRow = () => {
    sync([...rows, { term: '', translationsText: '' }])
    requestAnimationFrame(() => rowTermRefs.current[rows.length]?.focus())
  }

  const onTermEnter = (i: number) => {
    if (!rows[i].translationsText.trim()) rowTranslationRefs.current[i]?.focus()
    else if (i === rows.length - 1) addRow()
    else rowTermRefs.current[i + 1]?.focus()
  }

  const onTranslationsEnter = (i: number) => {
    if (i === rows.length - 1) addRow()
    else rowTermRefs.current[i + 1]?.focus()
  }

  return (
    <div className="space-y-3">
      <StepTitleCard
        emoji={KIND_EMOJI.VOCAB_TEST}
        title={title}
        subtitle={subtitle}
        onTitle={(v) => {
          setTitle(v)
          schedule()
        }}
        onSubtitle={(v) => {
          setSubtitle(v)
          schedule()
        }}
      />
      <div className="space-y-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Вступление (необязательно)</Label>
          <Input
            value={body.intro ?? ''}
            onChange={(e) => {
              setBodyState((prev) => ({ ...prev, intro: e.target.value }))
              schedule()
            }}
            placeholder="Сначала проверим слова — потом задания."
            className={inputCls}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Слова теста: слово + переводы через «|» (достаточно любого)</Label>
          <div className="space-y-1.5">
            {rows.map((r, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  ref={(el) => {
                    rowTermRefs.current[i] = el
                  }}
                  value={r.term}
                  onChange={(e) => sync(rows.map((x, j) => (j === i ? { ...x, term: e.target.value } : x)))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      onTermEnter(i)
                    }
                  }}
                  placeholder="Слово: floor"
                  className={`${inputCls} min-w-0 flex-1`}
                  aria-label={`Слово теста ${i + 1}`}
                />
                <Input
                  ref={(el) => {
                    rowTranslationRefs.current[i] = el
                  }}
                  value={r.translationsText}
                  onChange={(e) => sync(rows.map((x, j) => (j === i ? { ...x, translationsText: e.target.value } : x)))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      onTranslationsEnter(i)
                    }
                  }}
                  placeholder="Переводы: пол|этаж"
                  className={`${inputCls} min-w-0 flex-1`}
                  aria-label={`Переводы слова ${i + 1}`}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => sync(rows.filter((_, j) => j !== i))}
                  aria-label="Удалить слово теста"
                  className={`${iconBtnCls} border-orange-200 text-orange-500 hover:bg-orange-50`}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={addRow}
            className="h-10 w-full rounded-2xl border-teal-200 font-bold text-teal-600 hover:bg-teal-50"
          >
            <Plus className="mr-1 h-4 w-4" /> Добавить слово теста
          </Button>
          <p className="text-[11px] font-semibold text-gray-400">
            Если слов в тесте нет — тест возьмёт слова из вкладки «Слова» (и из теории).
          </p>
        </div>
      </div>
    </div>
  )
}

// ─── Страница «Грамматика» (перенесена из старого редактора) ────────────────────

interface GrammarDraft {
  title: string
  explanation: string
  examplesText: string
}

const EMPTY_GRAMMAR_DRAFT: GrammarDraft = { title: '', explanation: '', examplesText: '' }

function GrammarPage({
  unit,
  run,
}: {
  unit: UnitDetail
  run: <T>(fn: () => Promise<T>, okMsg?: string) => Promise<T | null>
}) {
  const { toast } = useToast()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [draft, setDraft] = useState<GrammarDraft>(EMPTY_GRAMMAR_DRAFT)
  const editing = editId ? (unit.grammar.find((g) => g.id === editId) ?? null) : null

  const parseExamples = (raw: string) =>
    raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [text, translation] = l.split(/\s+[—–]\s*/)
        return { text: (text ?? '').trim(), translation: (translation ?? '').trim() }
      })
      .filter((e) => e.text)

  const openDialog = (g: GrammarItem | null) => {
    setEditId(g?.id ?? null)
    setDraft(
      g
        ? {
            title: g.title,
            explanation: g.explanation,
            examplesText: (g.examples ?? []).map((e) => `${e.text} — ${e.translation ?? ''}`.trim()).join('\n'),
          }
        : EMPTY_GRAMMAR_DRAFT,
    )
    setDialogOpen(true)
  }

  const save = () => {
    if (!draft.title.trim() || !draft.explanation.trim()) {
      toast({ title: 'Для правила нужны заголовок и объяснение', variant: 'destructive' })
      return
    }
    void (async () => {
      const payload = {
        title: draft.title,
        explanation: draft.explanation,
        examples: parseExamples(draft.examplesText),
      }
      const ok = editing
        ? await run(() => api.updateGrammar(editing.id, payload), 'Правило обновлено')
        : await run(() => api.addGrammar(unit.id, payload), 'Правило добавлено')
      if (ok !== null) setDialogOpen(false)
    })()
  }

  return (
    <div className="space-y-3">
      <StepTitleCard emoji="🧩" title="Грамматика юнита" subtitle="" onTitle={() => undefined} onSubtitle={() => undefined} titlePlaceholder="Грамматика юнита" />

      <p className="px-1 text-xs font-semibold text-gray-400">
        Правила показываются между раундами адаптивной проверки и собираются в теорию старых юнитов.
      </p>

      <div className="nice-scroll max-h-96 space-y-1.5 overflow-y-auto rounded-3xl border border-orange-100 bg-white p-3 shadow-sm">
        {unit.grammar.map((g) => (
          <div key={g.id} className="flex items-center gap-2 rounded-xl bg-teal-50/60 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold text-teal-800">{g.title}</span>
              <span className="block truncate text-xs text-gray-400">
                {g.explanation.slice(0, 80)}
                {(g.examples ?? []).length > 0 ? ` · примеров: ${(g.examples ?? []).length}` : ''}
              </span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => openDialog(g)}
              aria-label={`Редактировать правило ${g.title}`}
              className={`${iconBtnCls} bg-teal-100 text-teal-600 hover:bg-teal-200`}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <ConfirmDeleteButton
              title={`Удалить правило «${g.title}»?`}
              ariaLabel={`Удалить правило ${g.title}`}
              onConfirm={() => void run(() => api.deleteGrammar(g.id), 'Правило удалено')}
            />
          </div>
        ))}
        {unit.grammar.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
            Правил пока нет.
          </div>
        )}
      </div>

      <Button onClick={() => openDialog(null)} className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
        <Plus className="mr-1 h-4 w-4" /> Добавить правило
      </Button>

      {dialogOpen && (
        <Dialog open onOpenChange={(open) => !open && setDialogOpen(false)}>
          <DialogContent className="nice-scroll max-h-[90dvh] overflow-y-auto rounded-3xl border-orange-100 p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="text-left">{editing ? 'Правка правила' : 'Новое правило'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <Input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Заголовок: Present Continuous"
                className={inputCls}
              />
              <textarea
                value={draft.explanation}
                onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                placeholder="Объяснение правила…"
                rows={4}
                className="w-full rounded-2xl border border-orange-100 bg-white p-3 text-sm outline-none focus:border-orange-300"
                aria-label="Объяснение правила"
              />
              <textarea
                value={draft.examplesText}
                onChange={(e) => setDraft({ ...draft, examplesText: e.target.value })}
                placeholder={'Примеры «текст — перевод», по одному в строке:\nI am working. — Я работаю.'}
                rows={3}
                className="w-full rounded-2xl border border-orange-100 bg-white p-3 text-sm outline-none focus:border-orange-300"
                aria-label="Примеры правила"
              />
            </div>
            <div className="mt-3 flex gap-2">
              <Button onClick={save} className="h-11 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
                Сохранить правило
              </Button>
              <Button onClick={() => setDialogOpen(false)} variant="outline" className="h-11 rounded-2xl font-bold">
                Отмена
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

// ─── Кнопка «+ Шаг»: выбор вида нового шага ─────────────────────────────────────

function AddStepMenu({ onAdd, busy }: { onAdd: (kind: LessonStepKind) => void; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        aria-label="Добавить шаг урока"
        title="Добавить шаг урока"
        className="flex h-8 items-center gap-1 rounded-full border-2 border-dashed border-orange-300 bg-white px-2.5 text-xs font-black text-orange-500 transition hover:bg-orange-50 disabled:opacity-40"
      >
        <Plus className="h-3.5 w-3.5" /> Шаг
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-44 rounded-2xl border border-orange-100 bg-white p-1.5 shadow-lg">
          {ADDABLE_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                setOpen(false)
                onAdd(kind)
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm font-bold text-gray-700 transition hover:bg-orange-50"
            >
              <span aria-hidden>{KIND_EMOJI[kind]}</span> {KIND_LABEL[kind]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── ГЛАВНЫЙ КОМПОНЕНТ: мастер редактирования юнита ─────────────────────────────

export function UnitEditor({ unitId, onExit }: { unitId: string; onExit: () => void }) {
  const { toast } = useToast()
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState(0)
  // Защита от двойного запуска эффекта (StrictMode) при материализации
  const materializingRef = useRef(false)
  // Прыжок на только что созданный шаг
  const [jumpToStepId, setJumpToStepId] = useState<string | null>(null)

  const onError = useCallback(
    (msg: string) => toast({ title: msg, variant: 'destructive' }),
    [toast],
  )

  // Загрузка юнита: при открытии и после каждой структурной операции
  const reload = useCallback(async (): Promise<UnitDetail | null> => {
    try {
      const res = await api.getUnit(unitId)
      // Материализация авто-шагов: если урок ещё собирается автоматически (в базе
      // нет ни одного шага), сохраняем составленные шаги как настоящие при первом
      // открытии редактора — иначе первый созданный шаг «спрятал» бы весь авто-урок.
      if (res.stepsAreFallback && res.unit.steps.length > 0 && !materializingRef.current) {
        materializingRef.current = true
        try {
          for (const s of res.unit.steps) {
            await api.createStep(unitId, {
              kind: s.kind,
              title: s.title,
              subtitle: s.subtitle,
              body: s.body,
            })
          }
          const again = await api.getUnit(unitId)
          setUnit(again.unit)
          return again.unit
        } finally {
          materializingRef.current = false
        }
      }
      setUnit(res.unit)
      return res.unit
    } catch {
      setLoadError('Юнит не найден')
      return null
    }
  }, [unitId])

  useEffect(() => {
    void reload()
  }, [reload])

  // Структурные операции: busy-состояние, тост, перезагрузка юнита.
  // Возвращает результат fn (или null при ошибке) — чтобы поймать id созданного.
  // Несохранённые правки шага не теряются: автосохранение доживёт их после
  // перезагрузки (черновик страницы живёт дольше перезагрузки).
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | null> => {
      setBusy(true)
      try {
        const value = await fn()
        if (okMsg) toast({ title: okMsg })
        await reload()
        return value
      } catch (e) {
        toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
        return null
      } finally {
        setBusy(false)
      }
    },
    [reload, toast],
  )

  // Локальный патч шага после автосохранения (без перезагрузки юнита)
  const patchLocal = useCallback(
    (id: string, patch: { title: string; subtitle: string; body: unknown }) => {
      setUnit((u) =>
        u
          ? {
              ...u,
              steps: u.steps.map((s) =>
                s.id === id ? { ...s, title: patch.title, subtitle: patch.subtitle, body: patch.body as LessonStepItem['body'] } : s,
              ),
            }
          : u,
      )
    },
    [],
  )

  const pages = useMemo(() => (unit ? buildPages(unit) : []), [unit])

  // Индекс страницы не должен вылезти за границы (после удаления шага)
  useEffect(() => {
    setPage((p) => Math.min(p, Math.max(0, pages.length - 1)))
  }, [pages.length])

  // Прыжок на созданный шаг (после перезагрузки юнита)
  useEffect(() => {
    if (!unit || !jumpToStepId) return
    const idx = buildPages(unit).findIndex((p) => p.type === 'STEP' && p.step.id === jumpToStepId)
    if (idx >= 0) setPage(idx)
    setJumpToStepId(null)
  }, [unit, jumpToStepId])

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })

  const jump = useCallback((i: number) => {
    // Несохранённый черновик уходит при размонтировании страницы-шага
    setPage(i)
    scrollTop()
  }, [])

  const addStep = useCallback(
    async (kind: LessonStepKind) => {
      if (!unit) return
      const res = await run(() => api.createStep(unit.id, { kind, title: KIND_DEFAULT_TITLE[kind] }), 'Шаг добавлен')
      if (res) setJumpToStepId(res.step.id)
    },
    [unit, run],
  )

  const createOverview = useCallback(async () => {
    if (!unit) return
    await run(async () => {
      const res = await api.createStep(unit.id, { kind: 'INTRO', title: KIND_DEFAULT_TITLE.INTRO })
      // Обзор ставим первым
      await api.reorderSteps(unit.id, [res.step.id, ...unit.steps.map((s) => s.id)])
    }, 'Шаг «Обзор» создан')
  }, [unit, run])

  // Enter вне полей ввода и кнопок = «Дальше» (концепт-арт №2: не тянуться мышкой)
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter') return
    const t = e.target as HTMLElement
    const tag = t.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A' || t.isContentEditable) return
    e.preventDefault()
    if (page < pages.length - 1) void jump(page + 1)
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-md px-4 py-10 text-center">
        <p className="font-semibold text-red-500">{loadError}</p>
        <Button onClick={onExit} variant="outline" className="mt-3 rounded-full">
          Выйти из редактора
        </Button>
      </div>
    )
  }
  if (!unit) {
    return (
      <div className="grid place-items-center py-20 text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  const safePage = Math.min(page, pages.length - 1)
  const cur = pages[safePage]

  // Прогресс заполнения шагов: «N% · X/Y шагов»
  const filledCount = pages.filter((p) => {
    if (p.type === 'GRAMMAR') return unit.grammar.length > 0
    if (p.type === 'OVERVIEW') return p.step ? stepFilled(p.step, unit.words.length) : false
    return stepFilled(p.step, unit.words.length)
  }).length
  const percent = pages.length ? Math.round((filledCount / pages.length) * 100) : 0

  const pageTitle =
    cur.type === 'OVERVIEW' ? (cur.step?.title ?? 'Обзор') : cur.type === 'GRAMMAR' ? 'Грамматика' : chipLabelOf(cur)

  const renderPage = () => {
    if (cur.type === 'GRAMMAR') return <GrammarPage unit={unit} run={run} />

    if (cur.type === 'OVERVIEW') {
      if (!cur.step) {
        return (
          <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-6 text-center">
            <div className="text-4xl" aria-hidden>
              🎯
            </div>
            <h2 className="mt-2 text-lg font-black text-gray-900">Шага «Обзор» ещё нет</h2>
            <p className="mt-1 text-sm font-semibold text-gray-500">
              Создайте обзор: чему научится ученик и где применить эти знания.
            </p>
            <Button onClick={() => void createOverview()} className="mt-3 h-11 rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
              <Plus className="mr-1 h-4 w-4" /> Создать обзор
            </Button>
          </div>
        )
      }
      return (
        <IntroStepEditor
          key={cur.step.id}
          step={cur.step}
          patchLocal={patchLocal}
          onError={onError}
        />
      )
    }

    const step = cur.step
    switch (step.kind) {
      case 'THEORY':
        return <TheoryStepEditor key={step.id} step={step} unit={unit} patchLocal={patchLocal} onError={onError} run={run} />
      case 'QUIZ':
        return <QuizStepEditor key={step.id} step={step} unit={unit} patchLocal={patchLocal} onError={onError} run={run} busy={busy} />
      case 'VOCABULARY':
        return <VocabularyStepEditor key={step.id} step={step} unit={unit} patchLocal={patchLocal} onError={onError} run={run} />
      case 'VOCAB_TEST':
        return <VocabTestStepEditor key={step.id} step={step} patchLocal={patchLocal} onError={onError} />
      default:
        return <TheoryStepEditor key={step.id} step={step} unit={unit} patchLocal={patchLocal} onError={onError} run={run} />
    }
  }

  // Кнопка удаления шага на странице (кроме страницы-обзора без шага и грамматики)
  const deleteStepButton =
    cur.type === 'STEP' ? (
      <ConfirmDeleteButton
        title={`Удалить шаг «${cur.step.title}»?`}
        description="Шаг исчезнет из урока. Действие нельзя отменить."
        ariaLabel={`Удалить шаг «${cur.step.title}»`}
        onConfirm={() => void run(() => api.deleteStep(cur.step.id), 'Шаг удалён')}
      />
    ) : null

  return (
    <div className="space-y-4" onKeyDown={onKeyDown}>
      {/* ── Шапка редактора: выход + название юнита ── */}
      <div className="flex items-center gap-2 rounded-3xl border border-orange-100 bg-white p-3 shadow-sm">
        <Button
          variant="ghost"
          size="icon"
          onClick={onExit}
          aria-label="Выйти из редактора юнита"
          className="shrink-0 rounded-full"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-black text-gray-900">Редактор: {unit.title}</div>
          <div className="truncate text-xs text-gray-400">
            {unit.subtitle || unit.course.name} · шагов: {unit.steps.length} · вопросов: {unit.questions.length} · слов:{' '}
            {unit.words.length}
          </div>
        </div>
        {busy && <Loader2 className="h-5 w-5 shrink-0 animate-spin text-teal-500" aria-label="Сохранение" />}
      </div>

      {/* ── Прогресс-карточка мастера: название, %, шкала, чипсы шагов ── */}
      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="flex items-center gap-1.5 text-sm font-black text-gray-800">
            <span aria-hidden>{chipEmojiOf(cur)}</span> {pageTitle}
          </span>
          <span className="text-xs font-bold text-teal-600">
            {percent}% · {filledCount}/{pages.length} страниц
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-orange-100">
          <div className="h-full rounded-full bg-teal-500 transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>

        {/* Чипсы страниц: Обзор → Шаги → Грамматика → «+ Шаг» */}
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {pages.map((p, i) => {
            const active = i === safePage
            return (
              <button
                key={p.type === 'STEP' ? p.step.id : p.type}
                type="button"
                onClick={() => void jump(i)}
                aria-current={active ? 'step' : undefined}
                className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-black transition ${
                  active ? 'bg-orange-500 text-white shadow-sm' : 'bg-gray-100 text-gray-500 hover:bg-orange-50 hover:text-orange-600'
                }`}
              >
                <span aria-hidden>{chipEmojiOf(p)}</span>
                {chipLabelOf(p)}
              </button>
            )
          })}
          <AddStepMenu onAdd={(kind) => void addStep(kind)} busy={busy} />
        </div>
      </div>

      {/* ── Контент страницы ── */}
      {renderPage()}

      {deleteStepButton && <div className="flex justify-end">{deleteStepButton}</div>}

      {/* ── Навигация мастера ── */}
      <nav className="flex gap-2" aria-label="Навигация по мастеру редактора">
        <Button
          onClick={() => void jump(safePage - 1)}
          disabled={safePage === 0}
          variant="outline"
          className="h-14 flex-1 rounded-2xl border-2 border-orange-100 font-black text-gray-500 hover:bg-orange-50 disabled:opacity-30"
        >
          Назад
        </Button>
        <Button
          onClick={() => void jump(safePage + 1)}
          disabled={safePage >= pages.length - 1}
          className="h-14 flex-[2] rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600 disabled:opacity-40"
        >
          Дальше <span aria-hidden>→</span>
        </Button>
      </nav>
    </div>
  )
}
