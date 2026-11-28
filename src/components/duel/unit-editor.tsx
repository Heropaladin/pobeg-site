'use client'

// ─── Редактор юнита для учителя (god-режим) — Task 2-a ────────────────────────
// Полноэкранная замена контента юнита: внутренние табы «Шаги урока», «Вопросы»,
// «Слова», «Грамматика». Открывается компактной кнопкой в шапке страницы юнита
// ТОЛЬКО для god-аккаунта при включённом god-режиме (см. unit-view.tsx).
// Все операции через api.ts; после каждого сохранения юнит перезагружается.

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import {
  TYPE_LABELS,
  type GrammarItem,
  type IntroBody,
  type LessonStepItem,
  type LessonStepKind,
  type QuestionItem,
  type QuestionTopic,
  type QuestionType,
  type QuizBody,
  type TheorySection,
  type UnitDetail,
  type VocabTestBody,
  type VocabWord,
  type WordItem,
} from '@/lib/types'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  ClipboardCheck,
  FlaskConical,
  Flag,
  GraduationCap,
  Layers,
  Loader2,
  Music,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-react'

const QUESTION_TYPES: QuestionType[] = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

const inputCls = 'h-11 rounded-2xl'
const iconBtnCls = 'h-9 w-9 shrink-0 rounded-full'

// Клонирование JSON-объекта (body шага) — правки черновика не должны трогать оригинал
function jsonClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v ?? {})) as T
}

// Метаданные видов шагов урока: подпись, иконка, название по умолчанию, подсказка
const STEP_KIND_META: Record<LessonStepKind, { label: string; icon: LucideIcon; defaultTitle: string; hint: string }> = {
  INTRO: { label: 'Обзор', icon: Flag, defaultTitle: 'Обзор юнита', hint: 'Цели урока и где применить знания' },
  THEORY: { label: 'Теория', icon: BookOpen, defaultTitle: 'Теория', hint: 'Секции: абзацы, примеры, врезка' },
  QUIZ: { label: 'Проверка', icon: ClipboardCheck, defaultTitle: 'Проверка', hint: 'Вопросы юнита, адаптивные раунды' },
  VOCABULARY: { label: 'Слова', icon: Layers, defaultTitle: 'Слова юнита', hint: 'Карточки слов и фраз юнита' },
  VOCAB_TEST: { label: 'Тест слов', icon: GraduationCap, defaultTitle: 'Тест слов', hint: 'Проверка слов перед заданиями' },
}

// ─── Хук загрузки аудиофайла (общий для всех форм редактора) ───────────────────
// Один скрытый <input type=file> на компонент; pick() открывает выбор файла,
// afterUpload получает публичный URL загруженного файла.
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

  // Скрытый input нужно отрендерить рядом с кнопками вызова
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

// ─── Редактор списка строк: input в каждой строке + добавить/удалить ───────────
function StringListEditor({
  items,
  onChange,
  placeholder,
  addLabel,
}: {
  items: string[]
  onChange: (items: string[]) => void
  placeholder?: string
  addLabel: string
}) {
  const update = (i: number, v: string) => onChange(items.map((x, j) => (j === i ? v : x)))
  return (
    <div className="space-y-1.5">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <Input
            value={item}
            onChange={(e) => update(i, e.target.value)}
            placeholder={placeholder}
            className={`${inputCls} min-w-0 flex-1`}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label="Удалить строку"
            className={`${iconBtnCls} border-orange-200 text-orange-500 hover:bg-orange-50`}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        onClick={() => onChange([...items, ''])}
        className="h-10 w-full rounded-2xl border-teal-200 font-bold text-teal-600 hover:bg-teal-50"
      >
        <Plus className="mr-1 h-4 w-4" /> {addLabel}
      </Button>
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
      <AlertDialogContent className="rounded-3xl border-orange-100">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {description ?? 'Действие нельзя отменить.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-2xl">Отмена</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="rounded-2xl bg-red-500 font-black text-white hover:bg-red-600"
          >
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ТАБ «ШАГИ УРОКА»
// ═══════════════════════════════════════════════════════════════════════════════

// Черновик THEORY-секции: поля формы (конвертируются в TheorySection при сохранении)
interface SectionDraft {
  heading: string
  paragraphsText: string // каждая строка = абзац
  examplesText: string // строки «text | translation»
  // Пункты списка: редактируем lead/text, существующие examples внутри пункта
  // сохраняются как есть (не теряются при правке)
  bullets: { lead: string; text: string; examples?: { text: string; translation?: string }[] }[]
  calloutTitle: string
  calloutText: string
  tableText: string // первая строка — заголовки, дальше — строки; ячейки через «|»
}

function sectionToDraft(s: TheorySection): SectionDraft {
  return {
    heading: s.heading ?? '',
    paragraphsText: (s.paragraphs ?? []).join('\n'),
    examplesText: (s.examples ?? []).map((e) => [e.text, e.translation ?? ''].join(' | ')).join('\n'),
    bullets: (s.bullets ?? []).map((b) => ({
      lead: b.lead ?? '',
      text: b.text ?? '',
      examples: b.examples,
    })),
    calloutTitle: s.callout?.title ?? '',
    calloutText: s.callout?.text ?? '',
    tableText: s.table ? [s.table.headers.join(' | '), ...s.table.rows.map((r) => r.join(' | '))].join('\n') : '',
  }
}

function draftToSection(d: SectionDraft): TheorySection | null {
  const heading = d.heading.trim()
  const paragraphs = d.paragraphsText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const examples = d.examplesText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [text, translation] = l.split('|')
      return { text: (text ?? '').trim(), translation: (translation ?? '').trim() }
    })
    .filter((e) => e.text)
  const bullets = d.bullets
    .map((b) => ({
      lead: b.lead.trim(),
      text: b.text.trim(),
      examples: b.examples,
    }))
    .filter((b) => b.lead || b.text)
  const calloutText = d.calloutText.trim()
  const callout = calloutText
    ? { title: d.calloutTitle.trim() || undefined, text: calloutText }
    : undefined

  // Таблица: первая строка — заголовки, остальные — строки данных
  let table: TheorySection['table'] | undefined
  const tableLines = d.tableText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (tableLines.length > 0) {
    const cells = (line: string) => line.split('|').map((c) => c.trim())
    const headers = cells(tableLines[0]).filter(Boolean)
    if (headers.length > 0) {
      table = {
        headers,
        rows: tableLines.slice(1).map((l) => cells(l)).filter((r) => r.some(Boolean)),
      }
    }
  }

  // Полностью пустую секцию не сохраняем
  if (!heading && !paragraphs.length && !examples.length && !bullets.length && !callout && !table) return null
  return {
    heading: heading || undefined,
    paragraphs: paragraphs.length ? paragraphs : undefined,
    examples: examples.length ? examples : undefined,
    bullets: bullets.length ? bullets : undefined,
    callout,
    table,
  }
}

// Общая секция диалога шага: title + subtitle
function StepTitleFields({
  title,
  subtitle,
  setTitle,
  setSubtitle,
}: {
  title: string
  subtitle: string
  setTitle: (v: string) => void
  setSubtitle: (v: string) => void
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">Название шага</Label>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">Подзаголовок (необязательно)</Label>
        <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className={inputCls} />
      </div>
    </div>
  )
}

// ─── INTRO-шаг: objectives, applications, аудио ────────────────────────────────
// Пустые строки в списках — черновики в процессе ввода; фильтруются при сохранении
// (см. StepEditDialog), чтобы «Добавить цель» не стирала пустую строку на лету
function IntroBodyEditor({
  body,
  setBody,
}: {
  body: Record<string, unknown>
  setBody: (patch: Record<string, unknown>) => void
}) {
  const objectives = Array.isArray(body.objectives) ? body.objectives.map(String) : []
  const applications = Array.isArray(body.applications) ? body.applications.map(String) : []
  const audioUrl = typeof body.audioUrl === 'string' ? body.audioUrl : ''
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">Чему научится ученик (objectives)</Label>
        <StringListEditor
          items={objectives}
          onChange={(items) => setBody({ objectives: items })}
          placeholder="Запомнить слова юнита и строить present continuous"
          addLabel="Добавить цель"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">Где применить (applications, необязательно)</Label>
        <StringListEditor
          items={applications}
          onChange={(items) => setBody({ applications: items })}
          placeholder="В дуэлях: быстрые вопросы на скорость"
          addLabel="Добавить пункт"
        />
      </div>
      <AudioField value={audioUrl} onChange={(v) => setBody({ audioUrl: v })} label="Аудио к шагу «Обзор» (mp3)" />
    </div>
  )
}

// ─── THEORY-шаг: секции со стрелками ↑↓, абзацы, примеры, врезка, таблица ──────
function TheoryBodyEditor({
  body,
  setBody,
}: {
  body: Record<string, unknown>
  setBody: (patch: Record<string, unknown>) => void
}) {
  const sections: TheorySection[] = Array.isArray(body.sections) ? (body.sections as TheorySection[]) : []
  const [drafts, setDrafts] = useState<SectionDraft[]>(() => sections.map(sectionToDraft))

  const sync = (next: SectionDraft[]) => {
    setDrafts(next)
    // Конвертируем черновики обратно в секции (пустые отбрасываем) на каждый чендж —
    // при сохранении body.sections уже актуален
    const converted = next.map(draftToSection).filter((s): s is TheorySection => s !== null)
    setBody({ sections: converted })
  }

  const update = (i: number, patch: Partial<SectionDraft>) => {
    sync(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  }
  const move = (i: number, dir: -1 | 1) => {
    const target = i + dir
    if (target < 0 || target >= drafts.length) return
    const next = [...drafts]
    ;[next[i], next[target]] = [next[target], next[i]]
    sync(next)
  }

  // Аудио шага теории (body.audioUrl) — озвучка объяснения учителем
  const audioUrl = typeof body.audioUrl === 'string' ? body.audioUrl : ''

  return (
    <div className="space-y-3">
      <AudioField value={audioUrl} onChange={(v) => setBody({ audioUrl: v })} label="Аудио шага теории (mp3)" />
      <p className="text-xs font-semibold text-gray-400">
        Каждая секция — блок теории: заголовок, абзацы, примеры, врезка-подсказка и таблица.{' '}
        <b>Жирный</b> в абзацах выделяется двойными звёздочками: <code>**спасибо**</code>.
      </p>
      {drafts.map((d, i) => (
        <div key={i} className="space-y-2 rounded-2xl border border-orange-100 bg-orange-50/40 p-3">
          <div className="flex items-center gap-1.5">
            <span className="flex-1 text-xs font-black uppercase tracking-wide text-orange-500">
              Секция {i + 1}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label="Секцию выше"
              className={iconBtnCls}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={i === drafts.length - 1}
              onClick={() => move(i, 1)}
              aria-label="Секцию ниже"
              className={iconBtnCls}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => sync(drafts.filter((_, j) => j !== i))}
              aria-label="Удалить секцию"
              className={`${iconBtnCls} text-gray-300 hover:bg-red-50 hover:text-red-500`}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <Input
            value={d.heading}
            onChange={(e) => update(i, { heading: e.target.value })}
            placeholder="Заголовок секции (необязательно)"
            className={inputCls}
          />
          <Textarea
            value={d.paragraphsText}
            onChange={(e) => update(i, { paragraphsText: e.target.value })}
            placeholder={'Абзацы — каждый с новой строки.\n**Жирный** — в двойных звёздочках.'}
            rows={3}
            className="rounded-2xl border-orange-100"
          />
          <Textarea
            value={d.examplesText}
            onChange={(e) => update(i, { examplesText: e.target.value })}
            placeholder={'Примеры — «текст | перевод», по одному в строке:\nI am working. | Я работаю.'}
            rows={2}
            className="rounded-2xl border-orange-100"
          />
          {/* Пункты с выделенным началом (lead): напр. lead «am», text — описание */}
          <div className="space-y-1.5">
            <Label className="text-xs text-gray-500">Пункты-списки (необязательно): выделенное слово + описание</Label>
            {d.bullets.map((b, bi) => (
              <div key={bi} className="flex gap-1.5">
                <Input
                  value={b.lead}
                  onChange={(e) =>
                    update(i, {
                      bullets: d.bullets.map((x, bj) => (bj === bi ? { ...x, lead: e.target.value } : x)),
                    })
                  }
                  placeholder="Слово: am"
                  className={`${inputCls} w-28 shrink-0`}
                />
                <Input
                  value={b.text}
                  onChange={(e) =>
                    update(i, {
                      bullets: d.bullets.map((x, bj) => (bj === bi ? { ...x, text: e.target.value } : x)),
                    })
                  }
                  placeholder="Описание: для «я» — I am working"
                  className={`${inputCls} min-w-0 flex-1`}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => update(i, { bullets: d.bullets.filter((_, bj) => bj !== bi) })}
                  aria-label="Удалить пункт"
                  className={`${iconBtnCls} border-orange-200 text-orange-500 hover:bg-orange-50`}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              onClick={() => update(i, { bullets: [...d.bullets, { lead: '', text: '' }] })}
              className="h-9 w-full rounded-2xl border-teal-200 text-xs font-bold text-teal-600 hover:bg-teal-50"
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Добавить пункт
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              value={d.calloutTitle}
              onChange={(e) => update(i, { calloutTitle: e.target.value })}
              placeholder="Врезка: заголовок (необязательно)"
              className={inputCls}
            />
            <Input
              value={d.calloutText}
              onChange={(e) => update(i, { calloutText: e.target.value })}
              placeholder="Врезка: текст подсказки (необязательно)"
              className={inputCls}
            />
          </div>
          <Textarea
            value={d.tableText}
            onChange={(e) => update(i, { tableText: e.target.value })}
            placeholder={'Таблица (необязательно): первая строка — заголовки, ячейки через «|»\nФорма | Пример\nam | I am working'}
            rows={2}
            className="rounded-2xl border-orange-100 font-mono text-xs"
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          sync([
            ...drafts,
            {
              heading: '',
              paragraphsText: '',
              examplesText: '',
              bullets: [],
              calloutTitle: '',
              calloutText: '',
              tableText: '',
            },
          ])
        }
        className="h-10 w-full rounded-2xl border-teal-200 font-bold text-teal-600 hover:bg-teal-50"
      >
        <Plus className="mr-1 h-4 w-4" /> Добавить секцию
      </Button>
    </div>
  )
}

// ─── QUIZ-шаг: intro, batchSize, выбор вопросов чекбоксами ─────────────────────
function QuizBodyEditor({
  unit,
  body,
  setBody,
}: {
  unit: UnitDetail
  body: Record<string, unknown>
  setBody: (patch: Record<string, unknown>) => void
}) {
  const intro = typeof body.intro === 'string' ? body.intro : ''
  const batchSizeRaw = body.batchSize
  const batchSize = typeof batchSizeRaw === 'number' && batchSizeRaw > 0 ? String(batchSizeRaw) : ''
  const ids: string[] = Array.isArray(body.questionIds) ? body.questionIds.map(String) : []

  const toggle = (id: string, on: boolean) => {
    setBody({ questionIds: on ? [...ids, id] : ids.filter((x) => x !== id) })
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">Вступление перед проверкой (необязательно)</Label>
        <Input
          value={intro}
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
          value={batchSize}
          onChange={(e) => {
            const n = Math.floor(Number(e.target.value) || 0)
            setBody({ batchSize: n > 0 ? n : undefined })
          }}
          placeholder="5"
          className={inputCls}
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">
          Вопросы проверки ({ids.length} из {unit.questions.length} выбрано)
        </Label>
        <div className="nice-scroll max-h-72 space-y-1 overflow-y-auto rounded-2xl border border-orange-100 p-2">
          {unit.questions.length === 0 && (
            <p className="p-2 text-sm text-gray-400">
              В юните пока нет вопросов — добавьте их во вкладке «Вопросы».
            </p>
          )}
          {unit.questions.map((q) => (
            <label
              key={q.id}
              className="flex cursor-pointer items-center gap-2 rounded-xl bg-gray-50 px-2.5 py-2 text-sm hover:bg-teal-50/60"
            >
              <Checkbox checked={ids.includes(q.id)} onCheckedChange={(v) => toggle(q.id, v === true)} />
              <span className="min-w-0 flex-1 truncate font-semibold text-gray-700">{q.prompt}</span>
              <span className="shrink-0 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                {TYPE_LABELS[q.type]}
              </span>
              <span className="shrink-0" aria-hidden>
                {q.topic === 'VOCABULARY' ? '📖' : q.topic === 'GRAMMAR' ? '🧩' : q.topic === 'LISTENING' ? '🔊' : '✍️'}
              </span>
            </label>
          ))}
        </div>
      </div>
    </div>
  )
}

// ─── VOCAB_TEST-шаг: intro + список слов (term + переводы через «|») ───────────
function VocabTestBodyEditor({
  body,
  setBody,
}: {
  body: Record<string, unknown>
  setBody: (patch: Record<string, unknown>) => void
}) {
  const intro = typeof body.intro === 'string' ? body.intro : ''
  const words: VocabWord[] = Array.isArray(body.words) ? (body.words as VocabWord[]) : []
  // Черновики строк: переводы редактируем одной строкой «пол|этаж»
  const [rows, setRows] = useState<{ term: string; translationsText: string }[]>(() =>
    words.map((w) => ({ term: w.term ?? '', translationsText: (w.translations ?? []).join('|') })),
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
    setBody({ words: clean })
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label className="text-xs text-gray-500">Вступление (необязательно)</Label>
        <Input
          value={intro}
          onChange={(e) => setBody({ intro: e.target.value })}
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
                value={r.term}
                onChange={(e) => sync(rows.map((x, j) => (j === i ? { ...x, term: e.target.value } : x)))}
                placeholder="Слово: floor"
                className={`${inputCls} min-w-0 flex-1`}
              />
              <Input
                value={r.translationsText}
                onChange={(e) => sync(rows.map((x, j) => (j === i ? { ...x, translationsText: e.target.value } : x)))}
                placeholder="Переводы: пол|этаж"
                className={`${inputCls} min-w-0 flex-1`}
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
          onClick={() => sync([...rows, { term: '', translationsText: '' }])}
          className="h-10 w-full rounded-2xl border-teal-200 font-bold text-teal-600 hover:bg-teal-50"
        >
          <Plus className="mr-1 h-4 w-4" /> Добавить слово теста
        </Button>
      </div>
    </div>
  )
}

// ─── Диалог правки шага: общие поля + редактор по kind ────────────────────────
function StepEditDialog({
  unit,
  step,
  busy,
  onClose,
  onSave,
}: {
  unit: UnitDetail
  step: LessonStepItem
  busy: boolean
  onClose: () => void
  onSave: (draft: { title: string; subtitle: string; body: Record<string, unknown> }) => void
}) {
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  // Тело шага — JSON произвольной структуры: приводим к Record для правок по kind
  const [body, setBodyState] = useState<Record<string, unknown>>(() =>
    jsonClone(step.body as unknown as Record<string, unknown>),
  )
  const setBody = (patch: Record<string, unknown>) => setBodyState((prev) => ({ ...prev, ...patch }))

  const meta = STEP_KIND_META[step.kind] ?? STEP_KIND_META.THEORY

  // Сохранение: у INTRO вычищаем пустые строки-черновики из списков
  const handleSave = () => {
    let bodyClean = body
    if (step.kind === 'INTRO') {
      bodyClean = {
        ...body,
        objectives: (Array.isArray(body.objectives) ? body.objectives : []).map(String).filter((s) => s.trim()),
        applications: (Array.isArray(body.applications) ? body.applications : []).map(String).filter((s) => s.trim()),
      }
    }
    onSave({ title, subtitle, body: bodyClean })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="nice-scroll max-h-[90dvh] overflow-y-auto rounded-3xl border-orange-100 p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-left">
            <span className="rounded-full bg-teal-100 px-2.5 py-1 text-xs font-black text-teal-700">
              {meta.label}
            </span>
            <span className="truncate">Шаг урока</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <StepTitleFields title={title} subtitle={subtitle} setTitle={setTitle} setSubtitle={setSubtitle} />

          {step.kind === 'INTRO' && <IntroBodyEditor body={body} setBody={setBody} />}
          {step.kind === 'THEORY' && <TheoryBodyEditor body={body} setBody={setBody} />}
          {step.kind === 'QUIZ' && <QuizBodyEditor unit={unit} body={body} setBody={setBody} />}
          {step.kind === 'VOCAB_TEST' && <VocabTestBodyEditor body={body} setBody={setBody} />}
          {step.kind === 'VOCABULARY' && (
            <div className="space-y-1">
              <Label className="text-xs text-gray-500">Вступление (необязательно)</Label>
              <Input
                value={typeof body.intro === 'string' ? body.intro : ''}
                onChange={(e) => setBody({ intro: e.target.value })}
                placeholder="Нажмите на 🔊, чтобы прослушать"
                className={inputCls}
              />
            </div>
          )}
        </div>

        <div className="mt-4 flex gap-2">
          <Button
            onClick={handleSave}
            disabled={busy || !title.trim()}
            className="h-11 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
          >
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Сохранить шаг
          </Button>
          <Button onClick={onClose} variant="outline" className="h-11 rounded-2xl font-bold">
            Отмена
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function StepsTab({
  unit,
  run,
  busy,
}: {
  unit: UnitDetail
  run: (fn: () => Promise<unknown>, okMsg?: string) => Promise<boolean>
  busy: boolean
}) {
  const steps = unit.steps
  const [editingId, setEditingId] = useState<string | null>(null)
  const editing = steps.find((s) => s.id === editingId) ?? null

  // Перестановка: новый порядок всего списка → reorderSteps
  const move = (index: number, dir: -1 | 1) => {
    const target = index + dir
    if (target < 0 || target >= steps.length) return
    const ids = steps.map((s) => s.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    void run(() => api.reorderSteps(unit.id, ids))
  }

  // Новый шаг: создаём с названием по умолчанию и сразу открываем форму правки
  const addStep = async (kind: LessonStepKind) => {
    const meta = STEP_KIND_META[kind]
    const ok = await run(async () => {
      const res = await api.createStep(unit.id, { kind, title: meta.defaultTitle })
      setEditingId(res.step.id)
    })
    if (!ok) setEditingId(null)
  }

  return (
    <div className="space-y-3">
      {/* Список шагов */}
      <div className="space-y-2">
        {steps.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
            Шаги не настроены — урок собирается автоматически; добавьте первый шаг.
          </div>
        )}
        {steps.map((s, i) => {
          const meta = STEP_KIND_META[s.kind] ?? STEP_KIND_META.THEORY
          const Icon = meta.icon
          return (
            <div
              key={s.id}
              className="flex items-center gap-2 rounded-2xl border border-orange-100 bg-white px-3 py-2.5 shadow-sm"
            >
              <span className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600" aria-hidden>
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-black text-gray-800">{s.title}</span>
                <span className="block truncate text-xs text-gray-400">
                  {meta.label}
                  {s.subtitle ? ` · ${s.subtitle}` : ''}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                disabled={i === 0}
                onClick={() => move(i, -1)}
                aria-label={`Шаг «${s.title}» выше`}
                className={iconBtnCls}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={i === steps.length - 1}
                onClick={() => move(i, 1)}
                aria-label={`Шаг «${s.title}» ниже`}
                className={iconBtnCls}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setEditingId(s.id)}
                aria-label={`Редактировать шаг «${s.title}»`}
                className={`${iconBtnCls} bg-teal-100 text-teal-600 hover:bg-teal-200`}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <ConfirmDeleteButton
                title={`Удалить шаг «${s.title}»?`}
                description="Шаг исчезнет из урока. Действие нельзя отменить."
                ariaLabel={`Удалить шаг «${s.title}»`}
                onConfirm={() => void run(() => api.deleteStep(s.id), 'Шаг удалён')}
              />
            </div>
          )
        })}
      </div>

      {/* Добавление шага: кнопки-иконки с подписями */}
      <div className="rounded-2xl border border-teal-100 bg-teal-50/40 p-3">
        <div className="mb-2 text-xs font-black uppercase tracking-wide text-teal-700">Добавить шаг</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(Object.keys(STEP_KIND_META) as LessonStepKind[]).map((kind) => {
            const meta = STEP_KIND_META[kind]
            const Icon = meta.icon
            return (
              <button
                key={kind}
                type="button"
                onClick={() => void addStep(kind)}
                title={meta.hint}
                className="flex flex-col items-center gap-1 rounded-2xl border border-teal-200 bg-white px-2 py-3 text-xs font-bold text-teal-700 transition hover:-translate-y-0.5 hover:border-teal-400 hover:shadow"
              >
                <Icon className="h-5 w-5" aria-hidden />
                {meta.label}
              </button>
            )
          })}
        </div>
      </div>

      {editing && (
        <StepEditDialog
          key={editing.id}
          unit={unit}
          step={editing}
          busy={busy}
          onClose={() => setEditingId(null)}
          onSave={(draft) => {
            void (async () => {
              const ok = await run(
                () => api.updateStep(editing.id, { title: draft.title, subtitle: draft.subtitle, body: draft.body }),
                'Шаг сохранён',
              )
              if (ok) setEditingId(null)
            })()
          }}
        />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ТАБ «ВОПРОСЫ»
// ═══════════════════════════════════════════════════════════════════════════════

// Черновик формы вопроса: один и тот же для добавления и правки
interface QuestionDraft {
  type: QuestionType
  topic: QuestionTopic
  prompt: string
  options: string[] // варианты для MULTIPLE_CHOICE / LISTENING
  correctAnswer: string // для choice — значение отмеченного варианта
  altAnswers: string[] // для TEXT_INPUT — принимаемые ответы (склеиваются в correctAnswer через «|»)
  minWords: string // минимум слов (строка для number-input; '' = 0)
  requiredTokens: string // обязательные слова «am, is, are» или «am|is|are»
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

// ─── Диалог вопроса: добавление/правка ─────────────────────────────────────────
function QuestionDialog({
  unit,
  question, // null — добавление нового
  onClose,
  onSave,
  busy,
}: {
  unit: UnitDetail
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
          {/* Тип и тема */}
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
                      {t === 'VOCABULARY' ? 'Лексика' : t === 'GRAMMAR' ? 'Грамматика' : t === 'LISTENING' ? 'Аудирование' : 'Перевод'}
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

          {/* Типы с вариантами: список + радио «правильный» */}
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
                      // Правильный ответ едет вместе с вариантом, чтобы не разъезжались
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

          {/* TEXT_INPUT: принимаемые ответы + требования к минимуму */}
          {isTextInput && (
            <>
              <div className="space-y-1.5 rounded-2xl border border-orange-100 bg-orange-50/40 p-3">
                <Label className="text-xs font-black text-orange-600">Принимаемые ответы (эталоны)</Label>
                <StringListEditor
                  items={draft.altAnswers}
                  onChange={(items) => set({ altAnswers: items.length ? items : [''] })}
                  placeholder="I am working"
                  addLabel="Добавить эталон"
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

          {/* Аудирование: фраза для озвучки */}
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

          <Input
            value={draft.imageUrl}
            onChange={(e) => set({ imageUrl: e.target.value })}
            placeholder="URL картинки (необязательно): /images/bakery.png или https://…"
            className={inputCls}
          />

          <Input
            value={draft.ruleTag}
            onChange={(e) => set({ ruleTag: e.target.value })}
            placeholder="Тег правила для адаптивного квиза (необязательно), напр. present-continuous"
            className={inputCls}
          />

          {/* Тестер оценки ответа — только для текстового ввода */}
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

function QuestionsTab({
  unit,
  run,
  busy,
}: {
  unit: UnitDetail
  run: (fn: () => Promise<unknown>, okMsg?: string) => Promise<boolean>
  busy: boolean
}) {
  const { toast } = useToast()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const editing = editingId ? (unit.questions.find((q) => q.id === editingId) ?? null) : null
  const speechLang = unit.course.speechLang
  const settings = usePlayer((s) => s.settings)

  // Сохранение из диалога: добавление или правка. Возвращает true при успехе.
  const saveQuestion = async (draft: QuestionDraft): Promise<boolean> => {
    const alts = draft.altAnswers.map((a) => a.trim()).filter(Boolean)
    const options = draft.options.map((o) => o.trim()).filter(Boolean)

    // Валидация по типу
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

    // Требования к минимуму имеют смысл только для TEXT_INPUT
    const minWords = draft.type === 'TEXT_INPUT' ? Math.max(0, Math.floor(Number(draft.minWords) || 0)) : 0
    const requiredTokens = draft.type === 'TEXT_INPUT' ? draft.requiredTokens : ''

    return run(
      () =>
        editing
          ? api.updateQuestion(editing.id, {
              type: draft.type,
              topic: draft.topic,
              prompt: draft.prompt,
              // У текстового ввода вариантов нет — очищаем
              options: draft.type === 'TEXT_INPUT' ? null : options,
              correctAnswer:
                draft.type === 'TEXT_INPUT' ? alts.join('|') : draft.correctAnswer.trim(),
              explanation: draft.explanation,
              audioText: draft.audioText,
              audioUrl: draft.audioUrl,
              imageUrl: draft.imageUrl,
              ruleTag: draft.ruleTag,
              minWords,
              requiredTokens,
            })
          : api.addQuestion(unit.id, {
              type: draft.type,
              topic: draft.topic,
              prompt: draft.prompt,
              options: draft.type === 'TEXT_INPUT' ? undefined : options,
              correctAnswer:
                draft.type === 'TEXT_INPUT' ? alts.join('|') : draft.correctAnswer.trim(),
              explanation: draft.explanation,
              audioText: draft.audioText,
              audioUrl: draft.audioUrl,
              imageUrl: draft.imageUrl,
              ruleTag: draft.ruleTag,
              minWords,
              requiredTokens,
            }),
      editing ? 'Вопрос обновлён' : 'Вопрос добавлен',
    )
  }

  return (
    <div className="space-y-3">
      {/* Список вопросов */}
      <div className="nice-scroll max-h-96 space-y-1.5 overflow-y-auto pr-1">
        {unit.questions.map((q) => {
          const altCount = q.correctAnswer.split('|').filter((s) => s.trim()).length
          const req = textRequirementsOf(q)
          return (
            <div key={q.id} className="flex items-center gap-1.5 rounded-xl bg-gray-50 px-3 py-2 text-sm">
              <span className="shrink-0" aria-hidden>
                {q.topic === 'VOCABULARY' ? '📖' : q.topic === 'GRAMMAR' ? '🧩' : q.topic === 'LISTENING' ? '🔊' : '✍️'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-gray-800">{q.prompt}</span>
                <span className="block truncate text-xs text-gray-400">
                  {TYPE_LABELS[q.type]}
                  {q.type === 'TEXT_INPUT' && altCount > 1 ? ` · эталонов: ${altCount}` : ''}
                  {q.type === 'TEXT_INPUT' && req?.minWords ? ` · мин. слов: ${req.minWords}` : ''}
                  {q.type === 'TEXT_INPUT' && req?.requiredTokens?.length
                    ? ` · обязат.: ${req.requiredTokens.join('|')}`
                    : ''}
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
              {q.audioUrl && (
                <button
                  onClick={() =>
                    playQuestionAudio({ audioUrl: q.audioUrl, audioText: q.audioText || q.prompt }, speechLang, settings.speechRate)
                  }
                  aria-label="Прослушать аудио вопроса"
                  className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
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
        {unit.questions.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
            Без вопросов юнит не сможет участвовать в практике и дуэлях — добавьте первый.
          </div>
        )}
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

      {dialogOpen && (
        <QuestionDialog
          unit={unit}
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

// ═══════════════════════════════════════════════════════════════════════════════
// ТАБ «СЛОВА»
// ═══════════════════════════════════════════════════════════════════════════════

// Черновик слова: общая форма для добавления и правки
interface WordDraft {
  term: string
  translation: string
  transcription: string
  example: string
  kind: string // WORD | PHRASE
  audioUrl: string
}

const EMPTY_WORD_DRAFT: WordDraft = { term: '', translation: '', transcription: '', example: '', kind: 'WORD', audioUrl: '' }

function WordsTab({
  unit,
  run,
}: {
  unit: UnitDetail
  run: (fn: () => Promise<unknown>, okMsg?: string) => Promise<boolean>
}) {
  const { toast } = useToast()
  const [editId, setEditId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<WordDraft>(EMPTY_WORD_DRAFT)
  const [newWord, setNewWord] = useState<WordDraft>(EMPTY_WORD_DRAFT)
  const speechLang = unit.course.speechLang
  const settings = usePlayer((s) => s.settings)

  // ── Загрузка аудио к слову прямо в списке: сразу пишем url в БД ──
  const wordAudioInputRef = useRef<HTMLInputElement>(null)
  const audioTargetRef = useRef<string | null>(null)
  const [audioBusyId, setAudioBusyId] = useState<string | null>(null)

  const pickWordAudio = (wordId: string) => {
    audioTargetRef.current = wordId
    wordAudioInputRef.current?.click()
  }

  const onWordAudioChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    const target = audioTargetRef.current
    if (!file || !target) return
    setAudioBusyId(target)
    try {
      const { url } = await api.uploadAudio(file)
      await run(() => api.updateWord(target, { audioUrl: url }), 'Аудио прикреплено')
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Не удалось загрузить аудио', variant: 'destructive' })
    } finally {
      setAudioBusyId(null)
      audioTargetRef.current = null
    }
  }

  const startEdit = (w: WordItem) => {
    setEditId(w.id)
    setEditDraft({
      term: w.term,
      translation: w.translation,
      transcription: w.transcription,
      example: w.example,
      kind: w.kind === 'PHRASE' ? 'PHRASE' : 'WORD',
      audioUrl: w.audioUrl,
    })
  }

  const saveEdit = () => {
    if (!editId) return
    void (async () => {
      const ok = await run(() => api.updateWord(editId, { ...editDraft }), 'Слово обновлено')
      if (ok) setEditId(null)
    })()
  }

  const addWord = () => {
    if (!newWord.term.trim() || !newWord.translation.trim()) {
      toast({ title: 'Нужны слово и перевод', variant: 'destructive' })
      return
    }
    void (async () => {
      const ok = await run(
        () => api.addWords(unit.id, [{ ...newWord }]),
        'Слово добавлено',
      )
      if (ok) setNewWord(EMPTY_WORD_DRAFT)
    })()
  }

  const kindBadge = (w: WordItem) => (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
        w.kind === 'PHRASE' ? 'bg-orange-100 text-orange-600' : 'bg-teal-100 text-teal-700'
      }`}
    >
      {w.kind === 'PHRASE' ? 'фраза' : 'слово'}
    </span>
  )

  // Поля формы слова (общие для правки и добавления)
  const wordFields = (draft: WordDraft, set: (patch: Partial<WordDraft>) => void) => (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Слово (глагол — с «to»: to cook)</Label>
          <Input value={draft.term} onChange={(e) => set({ term: e.target.value })} className={inputCls} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Перевод (варианты через |)</Label>
          <Input
            value={draft.translation}
            onChange={(e) => set({ translation: e.target.value })}
            placeholder="готовить|варить"
            className={inputCls}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Транскрипция (необязательно)</Label>
          <Input
            value={draft.transcription}
            onChange={(e) => set({ transcription: e.target.value })}
            className={inputCls}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Пример (необязательно)</Label>
          <Input value={draft.example} onChange={(e) => set({ example: e.target.value })} className={inputCls} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Тип карточки</Label>
          <Select value={draft.kind} onValueChange={(v) => set({ kind: v })}>
            <SelectTrigger className={inputCls}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="WORD">Слово (в тесте слов)</SelectItem>
              <SelectItem value="PHRASE">Фраза (карточка вокабуляра)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <AudioField value={draft.audioUrl} onChange={(v) => set({ audioUrl: v })} label="Свой аудиофайл слова (mp3)" />
    </div>
  )

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-gray-400">
        Глаголы — в начальной форме с «to» (to cook), чтобы «cook-готовить» не спутать с «cook-поваром».
        Варианты перевода через «|»: засчитается любой.
      </p>

      {/* Список слов */}
      <div className="nice-scroll max-h-96 space-y-1.5 overflow-y-auto pr-1">
        {unit.words.map((w) =>
          editId === w.id ? (
            // Инлайн-форма правки слова
            <div key={w.id} className="rounded-2xl border-2 border-teal-200 bg-teal-50/40 px-3 py-3">
              {wordFields(editDraft, (patch) => setEditDraft({ ...editDraft, ...patch }))}
              <div className="mt-2 flex gap-2">
                <Button
                  onClick={saveEdit}
                  disabled={!editDraft.term.trim() || !editDraft.translation.trim()}
                  className="h-10 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
                >
                  Сохранить
                </Button>
                <Button onClick={() => setEditId(null)} variant="outline" className="h-10 rounded-2xl font-bold">
                  Отмена
                </Button>
              </div>
            </div>
          ) : (
            <div key={w.id} className="flex items-center gap-1.5 rounded-xl bg-orange-50/50 px-3 py-2 text-sm">
              {kindBadge(w)}
              <span className="min-w-0 flex-1 truncate">
                <b>{w.term}</b> — {formatAnswer(w.translation)}
                {w.transcription && <span className="text-gray-400"> {w.transcription}</span>}
              </span>
              {w.audioUrl && (
                <button
                  onClick={() => playWordAudio(w, speechLang, settings.speechRate)}
                  aria-label={`Прослушать: ${w.term}`}
                  className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => pickWordAudio(w.id)}
                disabled={audioBusyId !== null}
                aria-label={`Прикрепить аудио к слову ${w.term}`}
                className={`${iconBtnCls} bg-orange-100 text-orange-500 hover:bg-orange-200`}
              >
                {audioBusyId === w.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music className="h-4 w-4" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => startEdit(w)}
                aria-label={`Редактировать слово ${w.term}`}
                className={`${iconBtnCls} bg-teal-100 text-teal-600 hover:bg-teal-200`}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <ConfirmDeleteButton
                title={`Удалить «${w.term}»?`}
                ariaLabel={`Удалить слово ${w.term}`}
                onConfirm={() => void run(() => api.deleteWord(w.id), 'Слово удалено')}
              />
            </div>
          ),
        )}
        {unit.words.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
            Слова не добавлены — они идут в карточки вокабуляра и тест слов.
          </div>
        )}
      </div>

      {/* Форма добавления слова */}
      <div className="rounded-2xl border border-teal-100 bg-teal-50/40 p-3">
        <div className="mb-2 text-xs font-black uppercase tracking-wide text-teal-700">Добавить слово</div>
        {wordFields(newWord, (patch) => setNewWord({ ...newWord, ...patch }))}
        <Button
          onClick={addWord}
          disabled={!newWord.term.trim() || !newWord.translation.trim()}
          className="mt-2 h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
        >
          <Plus className="mr-1 h-4 w-4" /> Добавить слово
        </Button>
      </div>

      {/* Скрытый выбор аудиофайла для слова из списка */}
      <input
        ref={wordAudioInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.m4a"
        className="hidden"
        onChange={(e) => void onWordAudioChosen(e)}
      />
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ТАБ «ГРАММАТИКА»
// ═══════════════════════════════════════════════════════════════════════════════

interface GrammarDraft {
  title: string
  explanation: string
  examplesText: string // строки «text — translation»
}

function grammarToDraft(g: GrammarItem): GrammarDraft {
  return {
    title: g.title,
    explanation: g.explanation,
    examplesText: (g.examples ?? []).map((e) => `${e.text} — ${e.translation ?? ''}`.trim()).join('\n'),
  }
}

const EMPTY_GRAMMAR_DRAFT: GrammarDraft = { title: '', explanation: '', examplesText: '' }

function GrammarTab({
  unit,
  run,
}: {
  unit: UnitDetail
  run: (fn: () => Promise<unknown>, okMsg?: string) => Promise<boolean>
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
    setDraft(g ? grammarToDraft(g) : EMPTY_GRAMMAR_DRAFT)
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
      if (ok) setDialogOpen(false)
    })()
  }

  return (
    <div className="space-y-3">
      {/* Список правил */}
      <div className="nice-scroll max-h-96 space-y-1.5 overflow-y-auto pr-1">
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
            Правил пока нет — из них собираются THEORY-шаги урока.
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
              <Textarea
                value={draft.explanation}
                onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                placeholder="Объяснение правила…"
                rows={4}
                className="rounded-2xl border-orange-100"
              />
              <Textarea
                value={draft.examplesText}
                onChange={(e) => setDraft({ ...draft, examplesText: e.target.value })}
                placeholder={'Примеры «текст — перевод», по одному в строке:\nI am working. — Я работаю.'}
                rows={3}
                className="rounded-2xl border-orange-100"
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

// ═══════════════════════════════════════════════════════════════════════════════
// ГЛАВНЫЙ КОМПОНЕНТ РЕДАКТОРА
// ═══════════════════════════════════════════════════════════════════════════════

export function UnitEditor({ unitId, onExit }: { unitId: string; onExit: () => void }) {
  const { toast } = useToast()
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('steps')
  // Защита от двойного запуска эффекта (StrictMode) при материализации: созданные
  // повторно шаги задублировались бы
  const materializingRef = useRef(false)

  // Загрузка юнита: при открытии и после каждого сохранения
  const reload = useCallback(async (): Promise<UnitDetail | null> => {
    try {
      const res = await api.getUnit(unitId)
      // Материализация авто-шагов: если урок ещё собирается автоматически (в базе
      // нет ни одного шага), сохраняем составленные шаги как настоящие при первом
      // открытии редактора. Иначе первый же созданный шаг «прятал» бы весь
      // авто-урок: GET начал бы отдавать единственный шаг из базы вместо семи.
      if (res.stepsAreFallback && res.unit.steps.length > 0 && !materializingRef.current) {
        materializingRef.current = true
        try {
          for (const s of res.unit.steps) {
            await api.createStep(unitId, {
              kind: s.kind,
              title: s.title,
              subtitle: s.subtitle,
              body: s.body,
              // order не задаём: POST ставит шаг последним, а идём по порядку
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

  // Общий раннер операций: busy-состояние, тост, перезагрузка юнита
  const run = useCallback(
    async (fn: () => Promise<unknown>, okMsg?: string): Promise<boolean> => {
      setBusy(true)
      try {
        await fn()
        if (okMsg) toast({ title: okMsg })
        await reload()
        return true
      } catch (e) {
        toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
        return false
      } finally {
        setBusy(false)
      }
    },
    [reload, toast],
  )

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

  return (
    <div>
      {/* ── Шапка редактора: выход + название юнита ── */}
      <div className="mb-4 flex items-center gap-2 rounded-3xl border border-orange-100 bg-white p-3 shadow-sm">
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
            {unit.subtitle || unit.course.name} · шагов: {unit.steps.length} · вопросов: {unit.questions.length} ·
            слов: {unit.words.length}
          </div>
        </div>
        {busy && <Loader2 className="h-5 w-5 shrink-0 animate-spin text-teal-500" aria-label="Сохранение" />}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 grid h-auto w-full grid-cols-2 gap-1 rounded-2xl bg-orange-100/60 sm:grid-cols-4">
          <TabsTrigger value="steps" className="rounded-xl font-black data-[state=active]:bg-white">
            Шаги урока
          </TabsTrigger>
          <TabsTrigger value="questions" className="rounded-xl font-black data-[state=active]:bg-white">
            Вопросы
          </TabsTrigger>
          <TabsTrigger value="words" className="rounded-xl font-black data-[state=active]:bg-white">
            Слова
          </TabsTrigger>
          <TabsTrigger value="grammar" className="rounded-xl font-black data-[state=active]:bg-white">
            Грамматика
          </TabsTrigger>
        </TabsList>

        <TabsContent value="steps">
          <StepsTab unit={unit} run={run} busy={busy} />
        </TabsContent>
        <TabsContent value="questions">
          <QuestionsTab unit={unit} run={run} busy={busy} />
        </TabsContent>
        <TabsContent value="words">
          <WordsTab unit={unit} run={run} />
        </TabsContent>
        <TabsContent value="grammar">
          <GrammarTab unit={unit} run={run} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
