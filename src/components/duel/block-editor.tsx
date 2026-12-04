'use client'

// ─── Блочный редактор юнита (Notion/Craft-стиль, god-режим) ───────────────────
// Полная замена «мастера шагов»: контент каждого шага — упорядоченные блоки
// (текст H1/H2/абзац, врезка, таблица, пример, карточка слова, тест).
// Минимализм: никаких рамок вокруг полей и кнопок «Сохранить» в блоках —
// одна общая кнопка «Сохранить» на плавающей панели снизу (Ctrl+S тоже работает).
// Наведение на блок открывает меню: перетащить / дублировать / удалить / настройки
// (цвет заливки). Между блоками и внизу — «+ Добавить блок».
// Слева — структура юнита: шаги с составом блоков, «+ Добавить шаг», грамматика
// и слова юнита. Старые шаги (Теория/Обзор/Проверка) преобразуются в блоки кнопкой.

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api } from '@/lib/api'
import { useToast } from '@/hooks/use-toast'
import {
  BLOCK_COLORS,
  BLOCK_MENU,
  blockBgClass,
  blocksOfBody,
  blocksSummary,
  createBlock,
  introToBlocks,
  newBlockId,
  newOptionId,
  quizStepToBlocks,
  theoryToBlocks,
  type BlockColor,
  type BlockType,
  type ContentBlock,
  type QuizBlock,
  type TextBlock,
  type WordCardBlock,
} from '@/lib/blocks'
import type {
  GrammarItem,
  IntroBody,
  LessonStepKind,
  QuizBody,
  TheoryBody,
  UnitDetail,
} from '@/lib/types'
import { QuestionBankEditor } from './question-bank-editor'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  Music,
  Plus,
  Save,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'

// ── Служебные классы «призрачных» полей (без рамок, фон на hover/focus) ───────
const GHOST = 'w-full rounded-xl border-0 bg-transparent px-2 shadow-none hover:bg-gray-50 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-teal-200'
const GHOST_TA = 'w-full min-h-0 resize-none rounded-xl border-0 bg-transparent px-2 py-1.5 shadow-none hover:bg-gray-50 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-teal-200'

const ctrlBtn = 'grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-gray-300 transition hover:bg-gray-100 hover:text-gray-500'
const delBtn = 'grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-gray-300 transition hover:bg-red-50 hover:text-red-400'

function jsonClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v ?? {})) as T
}

// Прилагательное языка курса для плейсхолдеров карточек слов
function langAdj(name: string): string {
  const n = name.toLowerCase()
  if (n.includes('испан')) return 'испанском'
  if (n.includes('англи')) return 'английском'
  if (n.includes('япон')) return 'японском'
  if (n.includes('немец')) return 'немецком'
  if (n.includes('франц')) return 'французском'
  return 'изучаемом'
}

// ── Черновики (до «Сохранить» живут локально) ─────────────────────────────────

interface DraftStep {
  id: string
  title: string
  subtitle: string
  kind: LessonStepKind
  body: Record<string, unknown>
  isNew: boolean // ещё не создан на сервере — сохранится через createStep
}

interface DraftGrammar {
  id: string
  title: string
  explanation: string
  examples: { text: string; translation: string }[]
  isNew: boolean
  deleted: boolean
  orig: string // снимок полей при загрузке — чтобы PATCH уходил только для правленых
}

interface DraftWord {
  id: string
  term: string
  translation: string
  transcription: string
  example: string
  audioUrl: string
  isNew: boolean
  deleted: boolean
  orig: string
}

const PAGE_GRAMMAR = 'page:grammar'
const PAGE_WORDS = 'page:words'
const PAGE_QUESTIONS = 'page:questions'

// Всплывающие панели: если под кнопкой мало места (дно экрана, нижняя навигация) —
// открываем меню ВВЕРХ, иначе оно упирается под панель задач и становится недоступным.
function useFlipUp<T extends HTMLElement>() {
  const [up, setUp] = useState(false)
  const onToggle = (el: T | null) => {
    if (!el) {
      setUp(false)
      return
    }
    const rect = el.getBoundingClientRect()
    setUp(window.innerHeight - rect.bottom < 280 && rect.top > 300)
  }
  return { up, onToggle }
}

const LEGACY_META: Record<Exclude<LessonStepKind, 'BLOCKS'>, { label: string; icon: string }> = {
  INTRO: { label: 'Обзор', icon: '🎯' },
  THEORY: { label: 'Теория', icon: '📘' },
  QUIZ: { label: 'Проверка', icon: '✏️' },
  VOCABULARY: { label: 'Вокабуляр', icon: '📖' },
  VOCAB_TEST: { label: 'Тест слов', icon: '🔤' },
}

// ── Авторастущее многострочное поле (рамок нет, высота по тексту) ─────────────

function AutoTextarea({
  value,
  onChange,
  className,
  placeholder,
  autoFocus,
  ariaLabel,
  maxLength,
}: {
  value: string
  onChange: (v: string) => void
  className?: string
  placeholder?: string
  autoFocus?: boolean
  ariaLabel?: string
  maxLength?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [])
  return (
    <Textarea
      ref={ref}
      value={value}
      rows={1}
      maxLength={maxLength}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`${GHOST_TA} ${className ?? ''}`}
    />
  )
}

// ── Поле аудио: загрузка mp3 / ссылка / прослушивание / очистка ───────────────

function AudioUrlField({ value, onChange, compact = false }: { value: string; onChange: (v: string) => void; compact?: boolean }) {
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const { url } = await api.uploadAudio(file)
      onChange(url)
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Не удалось загрузить аудио', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const play = () => {
    try {
      void new Audio(value).play().catch(() => toast({ title: 'Не удалось воспроизвести аудио', variant: 'destructive' }))
    } catch {
      toast({ title: 'Не удалось воспроизвести аудио', variant: 'destructive' })
    }
  }

  return (
    <div className={`flex shrink-0 items-center gap-1 ${compact ? '' : 'flex-wrap'}`}>
      <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a" className="hidden" onChange={(e) => void onFile(e)} />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        aria-label="Загрузить аудиофайл"
        title="Загрузить mp3"
        className={ctrlBtn}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Music className="h-4 w-4" aria-hidden />}
      </button>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="mp3-ссылка"
        aria-label="Ссылка на аудио"
        className={`${GHOST} h-8 w-36 px-1.5 text-xs text-gray-500`}
      />
      {value.trim() && (
        <>
          <button type="button" onClick={play} aria-label="Прослушать" title="Прослушать" className={ctrlBtn}>
            <span className="text-xs" aria-hidden>
              ▶
            </span>
          </button>
          <button type="button" onClick={() => onChange('')} aria-label="Убрать аудио" title="Убрать аудио" className={delBtn}>
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </>
      )}
    </div>
  )
}

// ── Слот картинки карточки слова: загрузка или ссылка ─────────────────────────

function ImageSlot({ imageUrl, onChange }: { imageUrl: string; onChange: (v: string) => void }) {
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const { url } = await api.uploadImage(file)
      onChange(url)
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Не удалось загрузить картинку', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  if (imageUrl.trim()) {
    return (
      <div className="group/img relative h-24 w-24 shrink-0">
        {
          // Картинка карточки: путь из /api/images/upload или внешняя ссылка
          <img
            src={imageUrl}
            alt="Картинка карточки"
            className="h-24 w-24 rounded-2xl border border-orange-100 bg-orange-50 object-cover"
          />
        }
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Убрать картинку"
          className="absolute -right-2 -top-2 hidden h-6 w-6 cursor-pointer place-items-center rounded-full bg-white text-red-400 shadow-md ring-1 ring-red-100 transition group-hover/img:grid hover:text-red-600"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => fileRef.current?.click()}
      disabled={busy}
      aria-label="Загрузить картинку"
      title="Загрузить картинку (или вставьте ссылку в поле ниже)"
      className="grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/50 text-orange-300 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-500"
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ImageIcon className="h-6 w-6" aria-hidden />}
      <input ref={fileRef} type="file" accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.svg" className="hidden" onChange={(e) => void onFile(e)} />
    </button>
  )
}

// ── Выбор эмодзи для врезки ───────────────────────────────────────────────────

const CALLOUT_ICONS = ['💡', '🔥', '⭐', '⚠️', '📌', '🎯', '🧠', '❗', '✅', '🤔', '🐣', '🥐', '📚', '🗣️']

function EmojiPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const { up, onToggle } = useFlipUp<HTMLButtonElement>()
  return (
    <span className="relative inline-block">
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          onToggle(btnRef.current)
          setOpen((o) => !o)
        }}
        aria-label="Иконка врезки"
        className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl text-xl transition hover:bg-white/70"
      >
        {value || '💡'}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} aria-hidden />
          <div className={`absolute left-0 z-30 mt-1 grid w-56 grid-cols-7 gap-0.5 rounded-2xl border border-orange-100 bg-white p-2 shadow-xl ${up ? 'bottom-full mb-1' : 'top-full'}`}>
            {CALLOUT_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => {
                  onChange(icon)
                  setOpen(false)
                }}
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg text-lg transition hover:bg-orange-50"
                aria-label={`Иконка ${icon}`}
              >
                {icon}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  )
}

// ── Настройки блока: цвет заливки ─────────────────────────────────────────────

function ColorPicker({ value, onChange }: { value: BlockColor; onChange: (v: BlockColor) => void }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const { up, onToggle } = useFlipUp<HTMLButtonElement>()
  return (
    <span className="relative inline-block">
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          onToggle(btnRef.current)
          setOpen((o) => !o)
        }}
        aria-label="Настройки блока: цвет заливки"
        title="Настройки блока"
        className={ctrlBtn}
      >
        <Settings2 className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} aria-hidden />
          <div className={`absolute left-0 z-30 mt-1 w-40 rounded-2xl border border-orange-100 bg-white p-2 shadow-xl ${up ? 'bottom-full mb-1' : 'top-full'}`}>
            <p className="mb-1 px-1 text-[10px] font-black uppercase tracking-wide text-gray-400">Заливка блока</p>
            <div className="flex flex-wrap gap-1.5">
              {BLOCK_COLORS.map((c) => (
                <button
                  key={c.value || 'none'}
                  type="button"
                  onClick={() => {
                    onChange(c.value)
                    setOpen(false)
                  }}
                  title={c.label}
                  aria-label={c.label}
                  className={`grid h-7 w-7 cursor-pointer place-items-center rounded-lg transition hover:scale-110 ${c.swatch}`}
                >
                  {value === c.value && <Check className="h-3.5 w-3.5 text-teal-600" aria-hidden />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </span>
  )
}

// ── Меню «Добавить блок» ──────────────────────────────────────────────────────

function AddBlockMenu({ onAdd, big = false }: { onAdd: (t: BlockType) => void; big?: boolean }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const { up, onToggle } = useFlipUp<HTMLButtonElement>()
  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          onToggle(btnRef.current)
          setOpen((o) => !o)
        }}
        className={`flex w-full cursor-pointer items-center gap-2 rounded-2xl text-gray-300 transition hover:bg-teal-50/70 hover:text-teal-600 ${
          big ? 'px-3 py-3' : 'px-2 py-1.5'
        }`}
      >
        <span className={`grid shrink-0 place-items-center rounded-full border border-current ${big ? 'h-7 w-7' : 'h-6 w-6'}`}>
          <Plus className={big ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden />
        </span>
        <span className="text-xs font-black">Добавить блок</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} aria-hidden />
          <div className={`absolute left-2 z-30 w-72 rounded-3xl border border-orange-100 bg-white p-2 shadow-xl ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
            <div className="grid grid-cols-2 gap-1">
              {BLOCK_MENU.map((m) => (
                <button
                  key={m.type}
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    onAdd(m.type)
                  }}
                  className="flex cursor-pointer items-start gap-2 rounded-2xl p-2 text-left transition hover:bg-teal-50"
                >
                  <span className="text-lg leading-none" aria-hidden>
                    {m.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-gray-800">{m.label}</span>
                    <span className="block text-[11px] font-semibold leading-tight text-gray-400">{m.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ── Редакторы блоков ──────────────────────────────────────────────────────────

function TextBlockEdit({ block, autoFocus, onPatch }: { block: TextBlock; autoFocus?: boolean; onPatch: (p: Partial<TextBlock>) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [])
  return (
    <div className="group/tb w-full">
      <div className="mb-0.5 flex gap-1 opacity-0 transition group-focus-within/tb:opacity-100 group-hover/tb:opacity-100">
        {(
          [
            { v: 'p' as const, label: '¶ Текст' },
            { v: 'h2' as const, label: 'H2' },
            { v: 'h1' as const, label: 'H1' },
          ]
        ).map((o) => (
          <button
            key={o.v}
            type="button"
            onClick={() => onPatch({ variant: o.v })}
            className={`h-6 cursor-pointer rounded-full px-2 text-[11px] font-black transition ${
              block.variant === o.v ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-400 hover:bg-teal-50 hover:text-teal-600'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {block.variant === 'p' ? (
        <AutoTextarea
          value={block.content}
          onChange={(v) => onPatch({ content: v })}
          placeholder="Напишите текст… (**жирный** — двойные звёздочки)"
          ariaLabel="Текст блока"
          autoFocus={autoFocus}
          className="text-[15px] font-medium leading-relaxed text-gray-800"
        />
      ) : (
        <Input
          ref={inputRef}
          value={block.content}
          onChange={(e) => onPatch({ content: e.target.value })}
          placeholder={block.variant === 'h1' ? 'Большой заголовок' : 'Заголовок раздела'}
          aria-label="Заголовок блока"
          className={`${GHOST} ${block.variant === 'h1' ? 'h-12 text-2xl font-black' : 'h-11 text-lg font-black'} text-gray-900`}
        />
      )}
    </div>
  )
}

function CalloutBlockEdit({ block, onPatch }: { block: ContentBlock & { type: 'callout' }; onPatch: (p: Record<string, unknown>) => void }) {
  return (
    <div className={`flex w-full gap-2 rounded-2xl px-3 py-2.5 ${blockBgClass(block.color) || 'bg-orange-100'}`}>
      <EmojiPicker value={block.icon} onChange={(icon) => onPatch({ icon })} />
      <AutoTextarea
        value={block.content}
        onChange={(v) => onPatch({ content: v })}
        placeholder="Важный совет или заметка…"
        ariaLabel="Текст врезки"
        className="text-sm font-semibold leading-relaxed text-gray-800"
      />
    </div>
  )
}

function TableBlockEdit({ block, onPatch }: { block: ContentBlock & { type: 'table' }; onPatch: (p: Record<string, unknown>) => void }) {
  const cols = Math.max(block.headers.length, 1)
  const cellOf = (row: string[], j: number) => row[j] ?? ''

  const addRow = () => onPatch({ rows: [...block.rows, Array.from({ length: cols }, () => '')] })
  const addCol = () =>
    onPatch({ headers: [...block.headers, ''], rows: block.rows.map((r) => [...r, '']) })
  const delCol = (j: number) => {
    if (cols <= 1) return
    onPatch({ headers: block.headers.filter((_, i) => i !== j), rows: block.rows.map((r) => r.filter((_, i) => i !== j)) })
  }
  const delRow = (i: number) => onPatch({ rows: block.rows.filter((_, ri) => ri !== i) })

  return (
    <div className="w-full overflow-x-auto rounded-2xl border border-orange-100 bg-white">
      <div className="min-w-[280px]">
        <div className="flex border-b border-orange-100 bg-orange-50">
          {block.headers.map((h, j) => (
            <div key={j} className="group/h relative min-w-0 flex-1 border-r border-orange-100 last:border-0">
              <Input
                value={h}
                onChange={(e) => onPatch({ headers: block.headers.map((x, i) => (i === j ? e.target.value : x)) })}
                placeholder={`Колонка ${j + 1}`}
                aria-label={`Заголовок колонки ${j + 1}`}
                className="h-10 border-0 bg-transparent text-sm font-black text-gray-800 shadow-none focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-teal-200"
              />
              {cols > 1 && (
                <button
                  type="button"
                  onClick={() => delCol(j)}
                  aria-label="Удалить колонку"
                  className="absolute -right-1 -top-1 hidden h-5 w-5 cursor-pointer place-items-center rounded-full bg-white text-red-400 shadow ring-1 ring-red-100 transition group-hover/h:grid hover:text-red-600"
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={addCol}
            aria-label="Добавить колонку"
            className="grid w-9 shrink-0 cursor-pointer place-items-center text-gray-300 transition hover:text-teal-600"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {block.rows.map((row, i) => (
          <div key={i} className="group/r relative flex border-b border-orange-50 last:border-0 odd:bg-orange-50/20">
            {Array.from({ length: cols }, (_, j) => (
              <div key={j} className="min-w-0 flex-1 border-r border-orange-50 last:border-0">
                <Input
                  value={cellOf(row, j)}
                  onChange={(e) =>
                    onPatch({
                      rows: block.rows.map((r, ri) => (ri === i ? r.map((c, ci) => (ci === j ? e.target.value : c)) : r)),
                    })
                  }
                  placeholder="…"
                  aria-label={`Ячейка ${i + 1}-${j + 1}`}
                  className="h-10 border-0 bg-transparent text-sm font-semibold text-gray-700 shadow-none focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-teal-200"
                />
              </div>
            ))}
            <div className="grid w-9 shrink-0 place-items-center">
              <button
                type="button"
                onClick={() => delRow(i)}
                aria-label="Удалить строку"
                className="cursor-pointer text-gray-200 opacity-0 transition hover:text-red-500 group-hover/r:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={addRow}
          className="flex w-full cursor-pointer items-center justify-center gap-1 py-2 text-xs font-black text-gray-300 transition hover:text-teal-600"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> строка
        </button>
      </div>
    </div>
  )
}

function ExampleBlockEdit({ block, onPatch }: { block: ContentBlock & { type: 'example' }; onPatch: (p: Record<string, unknown>) => void }) {
  return (
    <div className="flex w-full items-start gap-2 border-l-4 border-teal-300 pl-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <Input
          value={block.text}
          onChange={(e) => onPatch({ text: e.target.value })}
          placeholder="Фраза на изучаемом языке"
          aria-label="Фраза примера"
          className={`${GHOST} h-10 font-black text-gray-900`}
        />
        <Input
          value={block.translation}
          onChange={(e) => onPatch({ translation: e.target.value })}
          placeholder="Перевод на русский"
          aria-label="Перевод примера"
          className={`${GHOST} h-9 text-sm font-semibold text-gray-500`}
        />
      </div>
      <AudioUrlField value={block.audioUrl ?? ''} onChange={(v) => onPatch({ audioUrl: v })} />
    </div>
  )
}

function WordCardBlockEdit({
  block,
  autoFocus,
  langName,
  onPatch,
}: {
  block: ContentBlock & { type: 'wordCard' }
  autoFocus?: boolean
  langName: string
  onPatch: (p: Record<string, unknown>) => void
}) {
  const wordRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) wordRef.current?.focus()
  }, [])
  return (
    <div className={`flex w-full flex-col gap-3 rounded-3xl border border-orange-100 bg-white p-4 sm:flex-row sm:items-center ${blockBgClass(block.color)}`}>
      <ImageSlot imageUrl={block.imageUrl ?? ''} onChange={(v) => onPatch({ imageUrl: v })} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <Input
          ref={wordRef}
          value={block.word}
          onChange={(e) => onPatch({ word: e.target.value })}
          placeholder={`Слово на ${langName}`}
          aria-label="Слово"
          className={`${GHOST} h-11 text-xl font-black text-gray-900`}
        />
        <Input
          value={block.transcription ?? ''}
          onChange={(e) => onPatch({ transcription: e.target.value })}
          placeholder="транскрипция (необязательно)"
          aria-label="Транскрипция"
          className={`${GHOST} h-8 text-xs font-bold text-gray-400`}
        />
        <Input
          value={block.translation}
          onChange={(e) => onPatch({ translation: e.target.value })}
          placeholder="Перевод на русский"
          aria-label="Перевод слова"
          className={`${GHOST} h-9 text-sm font-semibold text-gray-600`}
        />
        <div className="pt-1">
          <AudioUrlField value={block.audioUrl ?? ''} onChange={(v) => onPatch({ audioUrl: v })} compact />
        </div>
      </div>
    </div>
  )
}

function QuizBlockEdit({ block, autoFocus, onPatch }: { block: QuizBlock; autoFocus?: boolean; onPatch: (p: Partial<QuizBlock>) => void }) {
  const qRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (autoFocus) qRef.current?.focus()
  }, [])

  const setOptionText = (id: string, text: string) =>
    onPatch({ options: block.options.map((o) => (o.id === id ? { ...o, text } : o)) })
  const toggleCorrect = (id: string) => {
    if (block.multiple) {
      onPatch({ correctIds: block.correctIds.includes(id) ? block.correctIds.filter((x) => x !== id) : [...block.correctIds, id] })
    } else {
      onPatch({ correctIds: [id] })
    }
  }
  const addOption = () => onPatch({ options: [...block.options, { id: newOptionId(), text: '' }] })
  const delOption = (id: string) =>
    onPatch({ options: block.options.filter((o) => o.id !== id), correctIds: block.correctIds.filter((x) => x !== id) })
  const toggleMultiple = () =>
    onPatch({ multiple: !block.multiple, correctIds: block.multiple ? block.correctIds.slice(0, 1) : block.correctIds })

  const valid = block.question.trim() && block.options.length >= 2 && block.correctIds.length > 0 && block.options.every((o) => o.text.trim())

  return (
    <div className="w-full rounded-3xl border-2 border-orange-100 bg-white p-4">
      <AutoTextarea
        value={block.question}
        onChange={(v) => onPatch({ question: v })}
        placeholder="Вопрос…"
        ariaLabel="Вопрос теста"
        className="font-black leading-snug text-gray-900"
        autoFocus={autoFocus}
      />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={toggleMultiple}
          className="h-7 cursor-pointer rounded-full bg-gray-100 px-3 text-[11px] font-black text-gray-500 transition hover:bg-teal-50 hover:text-teal-600"
        >
          {block.multiple ? '☑ Несколько ответов' : '🔘 Один ответ'}
        </button>
        <span className="text-[11px] font-bold text-gray-300">клик по кружку отмечает правильный ответ</span>
      </div>
      <div className="mt-2 space-y-1.5">
        {block.options.map((o, i) => {
          const isCorrect = block.correctIds.includes(o.id)
          return (
            <div key={o.id} className="group/opt flex items-center gap-2 rounded-2xl border border-gray-100 bg-white px-2 transition hover:border-orange-200">
              <button
                type="button"
                onClick={() => toggleCorrect(o.id)}
                aria-label={isCorrect ? 'Убрать отметку правильного ответа' : 'Отметить правильным'}
                aria-pressed={isCorrect}
                className={`grid h-5 w-5 shrink-0 cursor-pointer place-items-center border-2 transition ${
                  block.multiple ? 'rounded-md' : 'rounded-full'
                } ${isCorrect ? 'border-teal-500 bg-teal-500 text-white' : 'border-gray-300 bg-white hover:border-teal-300'}`}
              >
                {isCorrect && <Check className="h-3 w-3" aria-hidden />}
              </button>
              <Input
                value={o.text}
                onChange={(e) => setOptionText(o.id, e.target.value)}
                placeholder={`Вариант ${i + 1}`}
                aria-label={`Вариант ${i + 1}`}
                className={`${GHOST} h-9 flex-1 text-sm font-bold text-gray-800`}
              />
              <button
                type="button"
                onClick={() => delOption(o.id)}
                aria-label="Удалить вариант"
                className="hidden h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-gray-300 transition hover:bg-red-50 hover:text-red-400 group-hover/opt:grid"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          )
        })}
      </div>
      <button
        type="button"
        onClick={addOption}
        className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-black text-teal-600 transition hover:bg-teal-100"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden /> вариант
      </button>
      <div className="mt-3 flex items-start gap-1.5 rounded-2xl bg-gray-50 px-2 py-1">
        <span className="pt-2 text-sm" aria-hidden>
          💡
        </span>
        <AutoTextarea
          value={block.explanation ?? ''}
          onChange={(v) => onPatch({ explanation: v })}
          placeholder="Пояснение после проверки (необязательно)"
          ariaLabel="Пояснение теста"
          className="text-sm font-semibold text-gray-600"
        />
      </div>
      {!valid && (
        <p className="mt-2 text-[11px] font-bold text-orange-400">
          Для показа ученикам нужны: вопрос, минимум 2 варианта с текстом и отмеченный правильный ответ
        </p>
      )}
    </div>
  )
}

// ── Оболочка блока: hover-меню (перетащить/дублировать/удалить/настройки) ─────

interface DragHandlers {
  onDragStart: (e: DragEvent<HTMLDivElement>) => void
  onDragOver: (e: DragEvent<HTMLDivElement>) => void
  onDrop: (e: DragEvent<HTMLDivElement>) => void
  onDragEnd: () => void
}

function BlockShell({
  children,
  bg,
  dragHandlers,
  indicator,
  controls,
}: {
  children: ReactNode
  bg: string
  dragHandlers: DragHandlers
  indicator: 'none' | 'before' | 'after'
  controls: ReactNode
}) {
  return (
    <div {...dragHandlers} data-block-drag className="group relative">
      {indicator === 'before' && <div className="my-1 h-0.5 rounded-full bg-teal-400" aria-hidden />}
      <div className="relative py-0.5">
        <div className="mb-0.5 flex items-center gap-0.5 opacity-70 transition lg:absolute lg:-left-11 lg:top-1 lg:mb-0 lg:flex-col lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
          {controls}
        </div>
        <div className={bg}>{children}</div>
      </div>
      {indicator === 'after' && <div className="my-1 h-0.5 rounded-full bg-teal-400" aria-hidden />}
    </div>
  )
}

// ── Канвас блоков выбранного шага ─────────────────────────────────────────────

function BlockCanvas({
  blocks,
  langName,
  justAddedId,
  onChange,
}: {
  blocks: ContentBlock[]
  langName: string
  justAddedId: string | null
  onChange: (blocks: ContentBlock[]) => void
}) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [dragArm, setDragArm] = useState<string | null>(null)
  const [dropPos, setDropPos] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)

  const moveBlock = (fromId: string, toId: string, pos: 'before' | 'after') => {
    const fromIdx = blocks.findIndex((b) => b.id === fromId)
    if (fromIdx < 0) return
    const next = [...blocks]
    const [item] = next.splice(fromIdx, 1)
    const toIdx = next.findIndex((b) => b.id === toId)
    const insertAt = toIdx < 0 ? next.length : pos === 'before' ? toIdx : toIdx + 1
    next.splice(insertAt, 0, item)
    onChange(next)
  }

  const patchBlock = (id: string, patch: Record<string, unknown>) =>
    onChange(blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as ContentBlock) : b)))

  const makeDrag = (id: string): DragHandlers => ({
    onDragStart: (e) => {
      // draggable ставится синхронно в mousedown ручки (native DOM), поэтому
      // dragstart здесь значит, что ручку реально взяли — React-стейт не нужен
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', id)
      setDragId(id)
    },
    onDragOver: (e) => {
      if (!dragId || dragId === id) return
      e.preventDefault()
      const rect = e.currentTarget.getBoundingClientRect()
      const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      setDropPos((prev) => (prev && prev.id === id && prev.pos === pos ? prev : { id, pos }))
    },
    onDrop: (e) => {
      e.preventDefault()
      if (dragId && dragId !== id) moveBlock(dragId, id, dropPos?.id === id ? dropPos.pos : 'after')
      setDragId(null)
      setDropPos(null)
      setDragArm(null)
    },
    onDragEnd: () => {
      setDragId(null)
      setDropPos(null)
      setDragArm(null)
    },
  })

  const supportsColor = (t: BlockType) => t === 'callout' || t === 'table' || t === 'wordCard' || t === 'quiz'

  const renderBlock = (block: ContentBlock) => {
    switch (block.type) {
      case 'text':
        return <TextBlockEdit block={block as TextBlock} autoFocus={justAddedId === block.id} onPatch={(p) => patchBlock(block.id, p)} />
      case 'callout':
        return <CalloutBlockEdit block={block} onPatch={(p) => patchBlock(block.id, p)} />
      case 'table':
        return <TableBlockEdit block={block} onPatch={(p) => patchBlock(block.id, p)} />
      case 'example':
        return <ExampleBlockEdit block={block} onPatch={(p) => patchBlock(block.id, p)} />
      case 'wordCard':
        return <WordCardBlockEdit block={block} autoFocus={justAddedId === block.id} langName={langName} onPatch={(p) => patchBlock(block.id, p)} />
      case 'quiz':
        return <QuizBlockEdit block={block as QuizBlock} autoFocus={justAddedId === block.id} onPatch={(p) => patchBlock(block.id, p)} />
      default:
        return null
    }
  }

  if (!blocks.length) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/40 px-4 py-8 text-center">
        <p className="mb-3 text-sm font-bold text-gray-400">Пустая страница — добавьте первый блок</p>
        <div className="mx-auto max-w-xs">
          <AddBlockMenu big onAdd={(t) => onChange([createBlock(t)])} />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1">
      {blocks.map((block) => (
        <BlockShell
          key={block.id}
          bg={blockBgClass(block.color)}
          dragHandlers={makeDrag(block.id)}
          indicator={dropPos?.id === block.id ? dropPos.pos : 'none'}
          controls={
            <>
              <button
                type="button"
                aria-label="Перетащить блок"
                title="Перетащить"
                className={`${ctrlBtn} cursor-grab active:cursor-grabbing`}
                onMouseDown={(e) => {
                  // draggable включаем НАПРЯМУЮ в DOM — синхронно до возможного dragstart,
                  // иначе React-стейт не успевает и перетаскивание не стартует
                  const wrapper = e.currentTarget.closest('[data-block-drag]') as HTMLElement | null
                  wrapper?.setAttribute('draggable', 'true')
                  setDragArm(block.id)
                }}
                onMouseUp={(e) => {
                  const wrapper = e.currentTarget.closest('[data-block-drag]') as HTMLElement | null
                  wrapper?.setAttribute('draggable', 'false')
                  setDragArm((a) => (a === block.id ? null : a))
                }}
              >
                <GripVertical className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Дублировать блок"
                title="Дублировать"
                className={ctrlBtn}
                onClick={() => {
                  const idx = blocks.findIndex((b) => b.id === block.id)
                  const clone = jsonClone(block)
                  clone.id = newBlockId()
                  if (block.type === 'quiz' && clone.type === 'quiz') {
                    // Дубликат теста: новые id вариантов + перенос отметок «правильный»
                    const quizClone = clone as QuizBlock
                    quizClone.options = quizClone.options.map((o) => ({ ...o, id: newOptionId() }))
                    const map = new Map<string, string>()
                    block.options.forEach((o, i) => map.set(o.id, quizClone.options[i]?.id ?? newOptionId()))
                    quizClone.correctIds = block.correctIds.map((cid) => map.get(cid) ?? cid).filter((cid) => quizClone.options.some((o) => o.id === cid))
                  }
                  const next = [...blocks]
                  next.splice(idx + 1, 0, clone)
                  onChange(next)
                }}
              >
                <Copy className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Удалить блок"
                title="Удалить"
                className={delBtn}
                onClick={() => onChange(blocks.filter((b) => b.id !== block.id))}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
              {supportsColor(block.type) && (
                <ColorPicker value={block.color ?? ''} onChange={(c) => patchBlock(block.id, { color: c })} />
              )}
            </>
          }
        >
          {renderBlock(block)}
        </BlockShell>
      ))}
      <AddBlockMenu onAdd={(t) => onChange([...blocks, createBlock(t)])} />
    </div>
  )
}

// ── Грамматика: страница правки правил ───────────────────────────────────────

function GrammarPage({
  items,
  onPatch,
  onDelete,
  onAdd,
}: {
  items: DraftGrammar[]
  onPatch: (id: string, patch: Partial<DraftGrammar>) => void
  onDelete: (id: string) => void
  onAdd: () => void
}) {
  if (!items.filter((g) => !g.deleted).length) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/40 px-4 py-8 text-center">
        <p className="mb-3 text-sm font-bold text-gray-400">Правил грамматики пока нет</p>
        <Button onClick={onAdd} className="h-10 cursor-pointer rounded-2xl bg-teal-500 px-4 font-black text-white hover:bg-teal-600">
          <Plus className="mr-1 h-4 w-4" aria-hidden /> Добавить правило
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-3">
      {items
        .filter((g) => !g.deleted)
        .map((g) => (
          <div key={g.id} className="rounded-3xl border border-orange-100 bg-white p-4">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  value={g.title}
                  onChange={(e) => onPatch(g.id, { title: e.target.value })}
                  placeholder="Название правила"
                  aria-label="Название правила"
                  className={`${GHOST} h-10 font-black text-gray-900`}
                />
                <AutoTextarea
                  value={g.explanation}
                  onChange={(v) => onPatch(g.id, { explanation: v })}
                  placeholder="Объяснение правила (**жирный** — двойные звёздочки)"
                  ariaLabel="Объяснение правила"
                  className="text-sm font-medium leading-relaxed text-gray-700"
                />
              </div>
              <button type="button" onClick={() => onDelete(g.id)} aria-label="Удалить правило" className={delBtn}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="mt-2 space-y-1 pl-2">
              {g.examples.map((ex, i) => (
                <div key={i} className="group/ex flex items-center gap-1.5">
                  <span className="w-1 self-stretch rounded-full bg-teal-200" aria-hidden />
                  <Input
                    value={ex.text}
                    onChange={(e) => onPatch(g.id, { examples: g.examples.map((x, xi) => (xi === i ? { ...x, text: e.target.value } : x)) })}
                    placeholder="Пример"
                    aria-label={`Пример ${i + 1}`}
                    className={`${GHOST} h-9 flex-[2] text-sm font-black text-gray-800`}
                  />
                  <Input
                    value={ex.translation}
                    onChange={(e) => onPatch(g.id, { examples: g.examples.map((x, xi) => (xi === i ? { ...x, translation: e.target.value } : x)) })}
                    placeholder="Перевод"
                    aria-label={`Перевод примера ${i + 1}`}
                    className={`${GHOST} h-9 flex-1 text-sm font-semibold text-gray-400`}
                  />
                  <button
                    type="button"
                    onClick={() => onPatch(g.id, { examples: g.examples.filter((_, xi) => xi !== i) })}
                    aria-label="Удалить пример"
                    className="hidden h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-gray-300 transition hover:bg-red-50 hover:text-red-400 group-hover/ex:grid"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => onPatch(g.id, { examples: [...g.examples, { text: '', translation: '' }] })}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-black text-teal-600 transition hover:bg-teal-100"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden /> пример
              </button>
            </div>
          </div>
        ))}
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-teal-50 px-4 py-2 text-sm font-black text-teal-600 transition hover:bg-teal-100"
      >
        <Plus className="h-4 w-4" aria-hidden /> Добавить правило
      </button>
    </div>
  )
}

// ── Слова юнита: страница правки словаря ──────────────────────────────────────

function WordsPage({
  items,
  onPatch,
  onDelete,
  onAdd,
}: {
  items: DraftWord[]
  onPatch: (id: string, patch: Partial<DraftWord>) => void
  onDelete: (id: string) => void
  onAdd: () => void
}) {
  const alive = items.filter((w) => !w.deleted)
  return (
    <div className="space-y-2">
      <p className="rounded-2xl bg-teal-50/70 px-4 py-2.5 text-xs font-semibold text-teal-800">
        Карточки слов в страницах урока автоматически попадают в этот список при сохранении. Здесь можно поправить любые слова юнита.
      </p>
      {alive.map((w) => (
        <div key={w.id} className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-orange-100 bg-white px-2 py-1.5">
          <Input
            value={w.term}
            onChange={(e) => onPatch(w.id, { term: e.target.value })}
            placeholder="Слово"
            aria-label="Слово"
            className={`${GHOST} h-10 min-w-[120px] flex-[2] font-black text-gray-900`}
          />
          <Input
            value={w.translation}
            onChange={(e) => onPatch(w.id, { translation: e.target.value })}
            placeholder="Перевод"
            aria-label="Перевод слова"
            className={`${GHOST} h-10 min-w-[120px] flex-[2] text-sm font-semibold text-gray-600`}
          />
          <Input
            value={w.transcription}
            onChange={(e) => onPatch(w.id, { transcription: e.target.value })}
            placeholder="транскр."
            aria-label="Транскрипция"
            className={`${GHOST} hidden h-10 min-w-[80px] flex-1 text-xs font-bold text-gray-400 md:block`}
          />
          <AudioUrlField value={w.audioUrl} onChange={(v) => onPatch(w.id, { audioUrl: v })} compact />
          <button type="button" onClick={() => onDelete(w.id)} aria-label="Удалить слово" className={delBtn}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-teal-50 px-4 py-2 text-sm font-black text-teal-600 transition hover:bg-teal-100"
      >
        <Plus className="h-4 w-4" aria-hidden /> Добавить слово
      </button>
      {!alive.length && <p className="text-sm font-bold text-gray-400">Список пуст — добавьте слова или карточки в страницах урока.</p>}
    </div>
  )
}

// ── Уведомление о шаге старого формата + преобразование в блоки ───────────────

function LegacyStepNotice({ step, onConvert }: { step: DraftStep; onConvert: () => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const meta = LEGACY_META[step.kind as Exclude<LessonStepKind, 'BLOCKS'>]
  const convertible = step.kind === 'THEORY' || step.kind === 'INTRO' || step.kind === 'QUIZ'

  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-orange-50 text-xl" aria-hidden>
          {meta?.icon ?? '📄'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-black text-gray-900">
            Шаг в старом формате: {meta?.label ?? step.kind}
          </p>
          {convertible ? (
            <>
              <p className="mt-1 text-sm font-semibold text-gray-500">
                Этот шаг редактировался старым мастером. Преобразуйте его в блоки — содержимое превратится в текст, врезки, таблицы, примеры и тесты нового редактора.
              </p>
              <Button
                onClick={() => setConfirmOpen(true)}
                className="mt-3 h-10 cursor-pointer rounded-2xl bg-teal-500 px-4 font-black text-white hover:bg-teal-600"
              >
                Преобразовать в блоки
              </Button>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold text-gray-500">
              Шаг «{meta?.label}» управляется списком слов юнита — правьте слова на странице «Слова юнита» в панели структуры. Удалять и перемещать шаг можно здесь.
            </p>
          )}
        </div>
      </div>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Преобразовать шаг в блоки?</AlertDialogTitle>
            <AlertDialogDescription>
              Содержимое шага «{step.title}» станет блоками нового редактора (текст, врезки, таблицы, примеры, тесты). Правка сохранится по кнопке «Сохранить» внизу.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={onConvert}
              className="cursor-pointer rounded-full bg-teal-500 font-black text-white hover:bg-teal-600"
            >
              Преобразовать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ── Сайдбар структуры юнита ───────────────────────────────────────────────────

function StructureSidebar({
  steps,
  grammarCount,
  wordsCount,
  questionsCount,
  selectedId,
  onSelect,
  onReorder,
  onAddStep,
}: {
  steps: DraftStep[]
  grammarCount: number
  wordsCount: number
  questionsCount: number
  selectedId: string | null
  onSelect: (id: string) => void
  onReorder: (from: number, to: number) => void
  onAddStep: (kind: LessonStepKind) => void
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const addBtnRef = useRef<HTMLButtonElement>(null)
  const addFlip = useFlipUp<HTMLButtonElement>()

  const rowBase =
    'group w-full shrink-0 cursor-pointer rounded-2xl border px-3 py-2 text-left transition lg:w-full'

  return (
    <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
      <p className="hidden px-2 pb-1 pt-2 text-[11px] font-black uppercase tracking-wide text-gray-400 lg:block">Структура юнита</p>
      {steps.map((s, i) => {
        const isBlocks = s.kind === 'BLOCKS'
        const meta = isBlocks ? null : LEGACY_META[s.kind as Exclude<LessonStepKind, 'BLOCKS'>]
        const selected = selectedId === s.id
        const summary = isBlocks ? blocksSummary(s.body) : `${meta?.label ?? s.kind} · старый формат`
        return (
          <div
            key={s.id}
            draggable
            onDragStart={(e) => {
              setDragIdx(i)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', String(i))
            }}
            onDragOver={(e) => {
              if (dragIdx === null || dragIdx === i) return
              e.preventDefault()
              setOverIdx(i)
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dragIdx !== null && dragIdx !== i) onReorder(dragIdx, i)
              setDragIdx(null)
              setOverIdx(null)
            }}
            onDragEnd={() => {
              setDragIdx(null)
              setOverIdx(null)
            }}
            className={`${rowBase} ${
              selected
                ? 'border-teal-200 bg-teal-50 shadow-sm'
                : overIdx === i
                  ? 'border-dashed border-teal-300 bg-teal-50/50'
                  : 'border-transparent bg-white/70 hover:bg-white hover:shadow-sm'
            } ${dragIdx === i ? 'opacity-40' : ''}`}
            onClick={() => onSelect(s.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(s.id)
              }
            }}
            aria-current={selected ? 'true' : undefined}
          >
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white text-base shadow-sm" aria-hidden>
                {isBlocks ? '📄' : meta?.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-black ${selected ? 'text-teal-800' : 'text-gray-800'}`}>
                  Шаг {i + 1}: {s.title || (isBlocks ? 'Без названия' : meta?.label)}
                </p>
                <p className="truncate text-[11px] font-semibold text-gray-400">{summary}</p>
              </div>
              <div className="flex shrink-0 flex-col opacity-0 transition group-hover:opacity-100">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (i > 0) onReorder(i, i - 1)
                  }}
                  disabled={i === 0}
                  aria-label="Переместить шаг выше"
                  className="grid h-4 w-6 cursor-pointer place-items-center text-gray-300 hover:text-teal-600 disabled:opacity-30"
                >
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (i < steps.length - 1) onReorder(i, i + 1)
                  }}
                  disabled={i === steps.length - 1}
                  aria-label="Переместить шаг ниже"
                  className="grid h-4 w-6 cursor-pointer place-items-center text-gray-300 hover:text-teal-600 disabled:opacity-30"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </div>
          </div>
        )
      })}

      {/* + Добавить шаг */}
      <div className="relative shrink-0 lg:w-full">
        <button
          ref={addBtnRef}
          type="button"
          onClick={() => {
            addFlip.onToggle(addBtnRef.current)
            setAddOpen((o) => !o)
          }}
          className="flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-orange-200 bg-white/50 px-3 py-2 text-xs font-black text-orange-400 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-600 lg:justify-start"
        >
          <Plus className="h-4 w-4" aria-hidden /> Добавить шаг
        </button>
        {addOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setAddOpen(false)} aria-hidden />
            <div className={`absolute right-0 z-30 mt-1 w-60 rounded-3xl border border-orange-100 bg-white p-2 shadow-xl lg:left-0 ${addFlip.up ? 'bottom-full mb-1' : 'top-full'}`}>
              {(
                [
                  { kind: 'BLOCKS' as const, icon: '📄', label: 'Страница (блоки)', hint: 'Теория и тесты в любом порядке' },
                  { kind: 'VOCAB_TEST' as const, icon: '🔤', label: 'Тест слов', hint: 'Проверка слов юнита' },
                  { kind: 'VOCABULARY' as const, icon: '📖', label: 'Вокабуляр', hint: 'Карточки всех слов юнита' },
                ]
              ).map((m) => (
                <button
                  key={m.kind}
                  type="button"
                  onClick={() => {
                    setAddOpen(false)
                    onAddStep(m.kind)
                  }}
                  className="flex w-full cursor-pointer items-start gap-2 rounded-2xl p-2 text-left transition hover:bg-teal-50"
                >
                  <span className="text-lg leading-none" aria-hidden>
                    {m.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-gray-800">{m.label}</span>
                    <span className="block text-[11px] font-semibold leading-tight text-gray-400">{m.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Отдельные страницы юнита */}
      <div className="hidden px-2 pb-1 pt-3 text-[11px] font-black uppercase tracking-wide text-gray-400 lg:block">Материалы юнита</div>
      {(
        [
          { id: PAGE_GRAMMAR, icon: '🧩', label: 'Грамматика', sub: `${grammarCount} прав.` },
          { id: PAGE_WORDS, icon: '🗂', label: 'Слова юнита', sub: `${wordsCount} слов` },
          { id: PAGE_QUESTIONS, icon: '❓', label: 'Вопросы', sub: `${questionsCount} для практики` },
        ]
      ).map((p) => {
        const selected = selectedId === p.id
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelect(p.id)}
            className={`${rowBase} ${
              selected ? 'border-teal-200 bg-teal-50 shadow-sm' : 'border-transparent bg-white/70 hover:bg-white hover:shadow-sm'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white text-base shadow-sm" aria-hidden>
                {p.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-black ${selected ? 'text-teal-800' : 'text-gray-800'}`}>{p.label}</p>
                <p className="truncate text-[11px] font-semibold text-gray-400">{p.sub}</p>
              </div>
            </div>
          </button>
        )
      })}
    </div>
  )
}

// ── Корневой компонент редактора ──────────────────────────────────────────────

export function UnitBlockEditor({ unitId, onExit }: { unitId: string; onExit: () => void }) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [steps, setSteps] = useState<DraftStep[]>([])
  const [deletedStepIds, setDeletedStepIds] = useState<string[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [meta, setMeta] = useState({ title: '', subtitle: '' })
  const [metaDirty, setMetaDirty] = useState(false)
  const [grammar, setGrammar] = useState<DraftGrammar[]>([])
  const [words, setWords] = useState<DraftWord[]>([])
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [justAddedId, setJustAddedId] = useState<string | null>(null)
  const [exitOpen, setExitOpen] = useState(false)
  const [stepDeleteId, setStepDeleteId] = useState<string | null>(null)
  const dirtyRef = useRef(false)

  const touch = useCallback(() => {
    setDirty(true)
    dirtyRef.current = true
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.getUnit(unitId)
      const u = res.unit
      setUnit(u)
      setMeta({ title: u.title, subtitle: u.subtitle })
      setSteps(
        u.steps.map((s) => ({
          id: s.id,
          title: s.title,
          subtitle: s.subtitle,
          kind: s.kind,
          body: jsonClone(s.body) as Record<string, unknown>,
          isNew: false,
        })),
      )
      setGrammar(
        u.grammar.map((g: GrammarItem) => ({
          id: g.id,
          title: g.title,
          explanation: g.explanation,
          examples: jsonClone(g.examples ?? []),
          isNew: false,
          deleted: false,
          orig: JSON.stringify({ title: g.title, explanation: g.explanation, examples: g.examples ?? [] }),
        })),
      )
      setWords(
        u.words.map((w) => ({
          id: w.id,
          term: w.term,
          translation: w.translation,
          transcription: w.transcription,
          example: w.example,
          audioUrl: w.audioUrl,
          isNew: false,
          deleted: false,
          orig: JSON.stringify({ term: w.term, translation: w.translation, transcription: w.transcription, audioUrl: w.audioUrl }),
        })),
      )
      setDeletedStepIds([])
      setSelectedId((prev) => {
        if (prev && (prev === PAGE_GRAMMAR || prev === PAGE_WORDS || prev === PAGE_QUESTIONS || u.steps.some((s) => s.id === prev))) return prev
        return u.steps[0]?.id ?? PAGE_GRAMMAR
      })
      setDirty(false)
      dirtyRef.current = false
      setMetaDirty(false)
    } catch {
      toast({ title: 'Не удалось загрузить юнит', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [unitId])

  useEffect(() => {
    void load()
  }, [load])

  // Обновляет ТОЛЬКО список вопросов (страница «Вопросы» сохраняет их на сервер
  // сразу): черновики шагов/слов/грамматики не трогаем
  const reloadQuestions = useCallback(async () => {
    try {
      const res = await api.getUnit(unitId)
      setUnit(res.unit)
    } catch {
      /* тихо: список вопросов обновится при следующем успешном запросе */
    }
  }, [unitId])

  // ── Правки шагов ──
  const patchStep = useCallback(
    (id: string, patch: Partial<DraftStep>) => {
      setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
      touch()
    },
    [touch],
  )

  const setBlocks = useCallback(
    (id: string, fn: (blocks: ContentBlock[]) => ContentBlock[]) => {
      setSteps((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s
          return { ...s, body: { blocks: fn(blocksOfBody(s.body)) } }
        }),
      )
      touch()
    },
    [touch],
  )

  const addBlock = (stepId: string, type: BlockType) => {
    const block = createBlock(type)
    setBlocks(stepId, (b) => [...b, block])
    setJustAddedId(block.id)
    window.setTimeout(() => setJustAddedId(null), 300)
  }

  const convertStep = (s: DraftStep) => {
    let blocks: ContentBlock[] = []
    let skipped = 0
    if (s.kind === 'THEORY') blocks = theoryToBlocks(s.body as unknown as TheoryBody)
    else if (s.kind === 'INTRO') blocks = introToBlocks(s.body as unknown as IntroBody)
    else if (s.kind === 'QUIZ') {
      const byId = new Map(unit?.questions.map((q) => [q.id, q]) ?? [])
      const res = quizStepToBlocks(s.body as unknown as QuizBody, byId)
      blocks = res.blocks
      skipped = res.skipped
    }
    patchStep(s.id, { kind: 'BLOCKS', body: { blocks } })
    if (skipped > 0) {
      toast({ title: `Преобразовано с пропусками`, description: `${skipped} вопрос(ов) без вариантов превращены в текстовые заметки.` })
    } else {
      toast({ title: 'Шаг преобразован в блоки', description: 'Не забудьте нажать «Сохранить» внизу.' })
    }
  }

  // ── Шаги: добавить / удалить / дублировать / переставить ──
  const addStep = (kind: LessonStepKind) => {
    const defaults: Record<string, { title: string; body: Record<string, unknown> }> = {
      BLOCKS: { title: 'Новая страница', body: { blocks: [] } },
      VOCAB_TEST: { title: 'Тест слов', body: { words: [] } },
      VOCABULARY: { title: 'Слова юнита', body: {} },
    }
    const d = defaults[kind] ?? { title: 'Новый шаг', body: {} }
    const id = `tmp-${newBlockId()}`
    const newStep: DraftStep = { id, title: d.title, subtitle: '', kind, body: d.body, isNew: true }
    setSteps((prev) => {
      const idx = prev.findIndex((s) => s.id === selectedId)
      const at = idx >= 0 ? idx + 1 : prev.length
      const next = [...prev]
      next.splice(at, 0, newStep)
      return next
    })
    setSelectedId(id)
    touch()
  }

  const duplicateStep = (s: DraftStep) => {
    const id = `tmp-${newBlockId()}`
    setSteps((prev) => {
      const idx = prev.findIndex((x) => x.id === s.id)
      const clone: DraftStep = { ...jsonClone(s), id, isNew: true, title: `${s.title} (копия)` }
      const next = [...prev]
      next.splice(idx + 1, 0, clone)
      return next
    })
    setSelectedId(id)
    touch()
  }

  const confirmDeleteStep = () => {
    if (!stepDeleteId) return
    const id = stepDeleteId
    setStepDeleteId(null)
    setSteps((prev) => {
      const idx = prev.findIndex((s) => s.id === id)
      const next = prev.filter((s) => s.id !== id)
      if (selectedId === id) {
        const fallback = next[Math.min(idx, next.length - 1)]
        setSelectedId(fallback?.id ?? PAGE_GRAMMAR)
      }
      return next
    })
    setDeletedStepIds((prev) => {
      const step = steps.find((s) => s.id === id)
      if (step && !step.isNew) return [...prev, id]
      return prev
    })
    touch()
  }

  const reorderStepsLocal = (from: number, to: number) => {
    setSteps((prev) => {
      const next = [...prev]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
    touch()
  }

  // ── Грамматика / слова (черновики) ──
  const patchGrammar = (id: string, patch: Partial<DraftGrammar>) => {
    setGrammar((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))
    touch()
  }
  const addGrammarLocal = () => {
    setGrammar((prev) => [
      ...prev,
      { id: `tmp-g${newBlockId()}`, title: '', explanation: '', examples: [{ text: '', translation: '' }], isNew: true, deleted: false, orig: '' },
    ])
    touch()
  }
  const patchWord = (id: string, patch: Partial<DraftWord>) => {
    setWords((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)))
    touch()
  }
  const addWordLocal = () => {
    setWords((prev) => [
      ...prev,
      { id: `tmp-w${newBlockId()}`, term: '', translation: '', transcription: '', example: '', audioUrl: '', isNew: true, deleted: false, orig: '' },
    ])
    touch()
  }

  // ── Сохранение ──
  const save = useCallback(async (): Promise<boolean> => {
    if (!unit) return false
    setSaving(true)
    try {
      // 1. Мета юнита
      if (metaDirty) {
        const title = meta.title.trim()
        if (!title) throw new Error('Название юнита не может быть пустым')
        await api.updateUnitMeta(unitId, { title, subtitle: meta.subtitle.trim() })
      }
      // 2. Удалённые шаги
      for (const id of deletedStepIds) await api.deleteStep(id)
      // 3. Шаги: новые создаём, старые патчим
      const finalIds: string[] = []
      for (const s of steps) {
        const title = s.title.trim() || (s.kind === 'BLOCKS' ? 'Страница' : 'Шаг')
        if (s.isNew) {
          const res = await api.createStep(unitId, { kind: s.kind, title, subtitle: s.subtitle.trim(), body: s.body })
          finalIds.push(res.step.id)
        } else {
          await api.updateStep(s.id, { kind: s.kind, title, subtitle: s.subtitle.trim(), body: s.body })
          finalIds.push(s.id)
        }
      }
      // 4. Порядок шагов
      if (finalIds.length) await api.reorderSteps(unitId, finalIds)
      // 5. Грамматика
      for (const g of grammar) {
        if (g.deleted) {
          if (!g.isNew) await api.deleteGrammar(g.id)
          continue
        }
        const payload = {
          title: g.title.trim() || 'Правило',
          explanation: g.explanation,
          examples: g.examples.filter((e) => e.text.trim() || e.translation.trim()),
        }
        if (g.isNew) await api.addGrammar(unitId, payload)
        else if (JSON.stringify(payload) !== g.orig) await api.updateGrammar(g.id, payload)
      }
      // 6. Слова: правки и удаления
      for (const w of words) {
        if (w.deleted) {
          if (!w.isNew) await api.deleteWord(w.id)
          continue
        }
        if (w.isNew) continue // новые слова уходят пачкой ниже
        const payload = { term: w.term.trim(), translation: w.translation.trim(), transcription: w.transcription.trim(), audioUrl: w.audioUrl }
        if (payload.term && payload.translation && JSON.stringify(payload) !== w.orig) await api.updateWord(w.id, payload)
      }
      const newWords = words
        .filter((w) => w.isNew && !w.deleted && w.term.trim() && w.translation.trim())
        .map((w) => ({ term: w.term.trim(), translation: w.translation.trim(), transcription: w.transcription.trim(), audioUrl: w.audioUrl, kind: 'WORD' }))
      if (newWords.length) await api.addWords(unitId, newWords)
      // 7. Карточки слов из страниц-блоков → словарь юнита (upsert по слову)
      const cards = steps
        .filter((s) => s.kind === 'BLOCKS')
        .flatMap((s) => blocksOfBody(s.body).filter((b): b is WordCardBlock => b.type === 'wordCard'))
        .filter((c) => c.word.trim() && c.translation.trim())
      const syncNew: { term: string; translation: string; transcription: string; audioUrl: string; kind: string }[] = []
      for (const card of cards) {
        const term = card.word.trim()
        const existing = words.find((w) => !w.deleted && w.term.trim().toLowerCase() === term.toLowerCase())
        if (!existing) {
          syncNew.push({ term, translation: card.translation.trim(), transcription: (card.transcription ?? '').trim(), audioUrl: card.audioUrl ?? '', kind: 'WORD' })
        } else if (existing.translation.trim() !== card.translation.trim() && !existing.isNew) {
          await api.updateWord(existing.id, { translation: card.translation.trim() })
        }
      }
      const uniqueNew = syncNew.filter((w, i) => syncNew.findIndex((x) => x.term.toLowerCase() === w.term.toLowerCase()) === i)
      if (uniqueNew.length) await api.addWords(unitId, uniqueNew)

      // Предупреждение о неполных тестах
      const badQuizzes = steps.filter(
        (s) => s.kind === 'BLOCKS' && blocksOfBody(s.body).some((b) => b.type === 'quiz' && (b.options.length < 2 || b.correctIds.length === 0)),
      )
      if (badQuizzes.length) {
        toast({
          title: 'Сохранено, но есть замечания',
          description: `В шаге(ах) «${badQuizzes.map((s) => s.title).join('», «')}» есть тесты без вариантов или правильного ответа — ученики их не увидят.`,
        })
      } else {
        toast({ title: 'Юнит сохранён' })
      }
      await load()
      return true
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить юнит', variant: 'destructive' })
      return false
    } finally {
      setSaving(false)
    }
  }, [unit, unitId, meta, metaDirty, steps, deletedStepIds, grammar, words, toast, load])

  // Ctrl+S / Cmd+S
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveRef.current()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  // Предупреждение при закрытии вкладки с несохранёнными правками
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [])

  const requestExit = () => {
    if (dirtyRef.current) setExitOpen(true)
    else onExit()
  }

  const selectedStep = steps.find((s) => s.id === selectedId) ?? null
  const langName = langAdj(unit?.course.name ?? '')

  if (loading) {
    return (
      <div className="grid place-items-center py-24 text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" aria-label="Загрузка редактора" />
      </div>
    )
  }
  if (!unit) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="font-bold text-red-500">Юнит не найден</p>
        <Button onClick={onExit} variant="outline" className="mt-3 rounded-full">
          Выйти
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-32 pt-2">
      {/* Верхняя панель */}
      <div className="mb-4 flex items-center gap-3">
        <Button onClick={requestExit} variant="outline" className="h-10 cursor-pointer rounded-full px-4 font-black">
          <ArrowLeft className="mr-1 h-4 w-4" aria-hidden /> Выйти
        </Button>
        <span className="text-xs font-black text-gray-400">
          Редактор юнита · {unit.course.emoji} {unit.course.name}
        </span>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* Структура юнита (на узких экранах список шагов скроллится внутри колонки,
            чтобы нижние пункты не уходили под нижнюю навигацию) */}
        <aside className="order-1 lg:sticky lg:top-2 lg:max-h-[calc(100vh-9rem)] lg:w-72 lg:shrink-0 lg:overflow-y-auto lg:pb-2">
          <StructureSidebar
            steps={steps}
            grammarCount={grammar.filter((g) => !g.deleted).length}
            wordsCount={words.filter((w) => !w.deleted).length}
            questionsCount={unit.questions.length}
            selectedId={selectedId}
            onSelect={(id) => setSelectedId(id)}
            onReorder={reorderStepsLocal}
            onAddStep={addStep}
          />
        </aside>

        {/* Канвас */}
        <main className="order-2 min-w-0 flex-1">
          {/* Название юнита */}
          <div className="mb-5 rounded-3xl bg-white/60 px-3 py-3">
            <Input
              value={meta.title}
              onChange={(e) => {
                setMeta((m) => ({ ...m, title: e.target.value }))
                setMetaDirty(true)
                touch()
              }}
              placeholder="Название юнита"
              aria-label="Название юнита"
              className="h-12 border-0 bg-transparent px-1 text-2xl font-black text-gray-900 shadow-none focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-teal-200"
            />
            <Input
              value={meta.subtitle}
              onChange={(e) => {
                setMeta((m) => ({ ...m, subtitle: e.target.value }))
                setMetaDirty(true)
                touch()
              }}
              placeholder="подзаголовок (на изучаемом языке)"
              aria-label="Подзаголовок юнита"
              className="h-9 border-0 bg-transparent px-1 text-sm font-semibold text-gray-400 shadow-none focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-teal-200"
            />
          </div>

          {/* Контент выбранной страницы */}
          {selectedStep ? (
            <div className="space-y-3">
              <div className="rounded-3xl bg-white/60 px-3 py-2">
                <Input
                  value={selectedStep.title}
                  onChange={(e) => patchStep(selectedStep.id, { title: e.target.value })}
                  placeholder="Название шага"
                  aria-label="Название шага"
                  className="h-11 border-0 bg-transparent px-1 text-xl font-black text-gray-900 shadow-none focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-teal-200"
                />
                <Input
                  value={selectedStep.subtitle}
                  onChange={(e) => patchStep(selectedStep.id, { subtitle: e.target.value })}
                  placeholder="подзаголовок шага (необязательно)"
                  aria-label="Подзаголовок шага"
                  className="h-9 border-0 bg-transparent px-1 text-xs font-semibold text-gray-400 shadow-none focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-teal-200"
                />
              </div>

              {selectedStep.kind === 'BLOCKS' ? (
                <BlockCanvas
                  blocks={blocksOfBody(selectedStep.body)}
                  langName={langName}
                  justAddedId={justAddedId}
                  onChange={(blocks) => setBlocks(selectedStep.id, () => blocks)}
                />
              ) : (
                <LegacyStepNotice step={selectedStep} onConvert={() => convertStep(selectedStep)} />
              )}
            </div>
          ) : selectedId === PAGE_GRAMMAR ? (
            <GrammarPage items={grammar} onPatch={patchGrammar} onDelete={(id) => patchGrammar(id, { deleted: true })} onAdd={addGrammarLocal} />
          ) : selectedId === PAGE_WORDS ? (
            <WordsPage items={words} onPatch={patchWord} onDelete={(id) => patchWord(id, { deleted: true })} onAdd={addWordLocal} />
          ) : selectedId === PAGE_QUESTIONS ? (
            <QuestionBankEditor unitId={unitId} questions={unit.questions} speechLang={unit.course.speechLang} onChanged={() => void reloadQuestions()} />
          ) : (
            <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/40 px-4 py-10 text-center text-sm font-bold text-gray-400">
              Выберите шаг слева или добавьте новый
            </div>
          )}

          {/* Панель сохранения: липнет к низу экрана ВНУТРИ колонки канваса —
              не накрывает сайдбар и нижнюю навигацию, уезжает с контентом в конце */}
          <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mt-6">
            <div className="flex items-center justify-between gap-3 rounded-3xl border border-orange-100 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur">
              <span className={`text-xs font-black ${saving ? 'text-gray-400' : dirty ? 'text-orange-500' : 'text-teal-600'}`}>
                {saving ? 'Сохраняем…' : dirty ? '● Есть несохранённые правки' : '✓ Всё сохранено'}
              </span>
              <Button
                onClick={() => void save()}
                disabled={saving || !dirty}
                className="h-10 cursor-pointer rounded-2xl bg-teal-500 px-5 font-black text-white hover:bg-teal-600 disabled:opacity-40"
              >
                {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-1 h-4 w-4" aria-hidden />} Сохранить
              </Button>
            </div>
          </div>
        </main>
      </div>

      {/* Выход с несохранёнными правками */}
      <AlertDialog open={exitOpen} onOpenChange={setExitOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Есть несохранённые правки</AlertDialogTitle>
            <AlertDialogDescription>Сохранить изменения юнита перед выходом?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel className="cursor-pointer rounded-full">Остаться</AlertDialogCancel>
            <Button
              onClick={() => {
                setExitOpen(false)
                onExit()
              }}
              variant="outline"
              className="cursor-pointer rounded-full font-black"
            >
              Выйти без сохранения
            </Button>
            <AlertDialogAction
              onClick={() => {
                setExitOpen(false)
                void save().then((ok) => {
                  if (ok) onExit()
                })
              }}
              className="cursor-pointer rounded-full bg-teal-500 font-black text-white hover:bg-teal-600"
            >
              Сохранить и выйти
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Удаление шага */}
      <AlertDialog open={Boolean(stepDeleteId)} onOpenChange={(open) => !open && setStepDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить шаг?</AlertDialogTitle>
            <AlertDialogDescription>
              Шаг «{steps.find((s) => s.id === stepDeleteId)?.title ?? ''}» и весь его контент будут удалены после сохранения. Отменить удаление будет нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteStep}
              className="cursor-pointer rounded-full bg-red-500 font-black text-white hover:bg-red-600"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
