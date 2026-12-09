'use client'

// ─── Word-подобный редактор текста шага ───────────────────────────────────────
// contentEditable + document.execCommand: жирный, курсив, подчёркивание,
// зачёркнутый, заливка цветом, цвет текста, списки, отмена/повтор, сброс формата.
// Кнопки панели не крадут выделение (onMouseDown preventDefault) — можно
// выделять текст мышью и сразу применять формат одним кликом.
// Результат — очищенный HTML (см. lib/rich-text.ts).

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bold,
  ChevronDown,
  Eraser,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Palette,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react'
import { sanitizeRichHtml } from '@/lib/rich-text'

// Палитры: цвет текста и заливка — приближены к палитре приложения
const TEXT_COLORS = ['#1f2937', '#dc2626', '#ea580c', '#16a34a', '#0d9488', '#7c3aed', '#db2777', '#2563eb']
const HIGHLIGHT_COLORS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#ddd6fe', '#a7f3d0', '#e5e7eb']

const toolBtn =
  'grid h-9 w-9 place-items-center rounded-xl text-gray-600 transition hover:bg-orange-100 hover:text-orange-600 aria-[pressed=true]:bg-orange-500 aria-[pressed=true]:text-white'

// Выпадающая палитра: закрывается по клику вне
function ColorPopover({
  icon,
  label,
  colors,
  onPick,
}: {
  icon: React.ReactNode
  label: string
  colors: string[]
  onPick: (color: string) => void
}) {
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
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={label}
        title={label}
        className={toolBtn}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
        <ChevronDown className="absolute bottom-0.5 right-0.5 h-2.5 w-2.5" aria-hidden />
      </button>
      {open && (
        <div className="absolute left-1/2 top-full z-30 mt-1 flex -translate-x-1/2 gap-1 rounded-2xl border border-orange-100 bg-white p-2 shadow-lg">
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${label}: ${c}`}
              title={c}
              className="h-6 w-6 rounded-full border border-gray-200 transition hover:scale-110"
              style={{ backgroundColor: c }}
              onMouseDown={(e) => {
                e.preventDefault()
                onPick(c)
                setOpen(false)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

interface RichTextEditorProps {
  value: string
  onChange: (html: string) => void
  placeholder?: string
  minHeight?: number
}

export function RichTextEditor({ value, onChange, placeholder, minHeight = 180 }: RichTextEditorProps) {
  const areaRef = useRef<HTMLDivElement>(null)
  // HTML, который мы сами отдали наверх: если value не менялся извне — не
  // перезаписываем innerHTML (курсор не прыгает во время набора)
  const lastEmittedRef = useRef(value)
  const [states, setStates] = useState({ bold: false, italic: false, underline: false, strike: false, ul: false, ol: false })

  // Внешняя синхронизация (переключение шага, правка с сервера, ПРЕДЗАПОЛНЕНИЕ
  // при монтировании — ревью домашки открывается с текстом ученика). Свой emit
  // не перезаписываем: value === lastEmittedRef и DOM не пустой — иначе сбросили
  // бы курсор во время набора.
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    if (el.innerHTML === value) {
      lastEmittedRef.current = value
      return
    }
    if (value === lastEmittedRef.current && el.innerHTML !== '') return
    el.innerHTML = value
    lastEmittedRef.current = value
  }, [value])

  const refreshStates = useCallback(() => {
    try {
      setStates({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
      })
    } catch {
      // queryCommandState может кинуть в редких состояниях выделения — игнорируем
    }
  }, [])

  // Активные кнопки обновляются при смене выделения
  useEffect(() => {
    document.addEventListener('selectionchange', refreshStates)
    return () => document.removeEventListener('selectionchange', refreshStates)
  }, [refreshStates])

  const emit = useCallback(() => {
    const html = sanitizeRichHtml(areaRef.current?.innerHTML ?? '')
    lastEmittedRef.current = html
    onChange(html)
  }, [onChange])

  const exec = useCallback(
    (cmd: string, arg?: string) => {
      const el = areaRef.current
      if (!el) return
      // Выделение должно жить внутри редактора даже после клика по панели
      el.focus({ preventScroll: true })
      try {
        document.execCommand('styleWithCSS', false, 'true')
        document.execCommand(cmd, false, arg)
      } catch {
        // старые браузеры могут не знать команду — молча пропускаем
      }
      refreshStates()
      emit()
    },
    [emit, refreshStates],
  )

  return (
    <div className="overflow-hidden rounded-2xl border-2 border-orange-100 bg-white focus-within:border-orange-300">
      {/* ── Панель инструментов (Word-стиль) ── */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-orange-100 bg-orange-50/60 px-2 py-1.5" role="toolbar" aria-label="Форматирование текста">
        <button type="button" aria-label="Жирный" aria-pressed={states.bold} title="Жирный (Ctrl+B)" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')}>
          <Bold className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Курсив" aria-pressed={states.italic} title="Курсив (Ctrl+I)" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')}>
          <Italic className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Подчёркнутый" aria-pressed={states.underline} title="Подчёркнутый (Ctrl+U)" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('underline')}>
          <Underline className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Зачёркнутый" aria-pressed={states.strike} title="Зачёркнутый" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('strikeThrough')}>
          <Strikethrough className="h-4 w-4" />
        </button>

        <span className="mx-1 h-6 w-px bg-orange-200" aria-hidden />

        <ColorPopover icon={<Highlighter className="h-4 w-4" />} label="Заливка текста цветом" colors={HIGHLIGHT_COLORS} onPick={(c) => exec('hiliteColor', c)} />
        <ColorPopover icon={<Palette className="h-4 w-4" />} label="Цвет текста" colors={TEXT_COLORS} onPick={(c) => exec('foreColor', c)} />

        <span className="mx-1 h-6 w-px bg-orange-200" aria-hidden />

        <button type="button" aria-label="Список с точками" aria-pressed={states.ul} title="Список с точками" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertUnorderedList')}>
          <List className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Нумерованный список" aria-pressed={states.ol} title="Нумерованный список" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('insertOrderedList')}>
          <ListOrdered className="h-4 w-4" />
        </button>

        <span className="mx-1 h-6 w-px bg-orange-200" aria-hidden />

        <button type="button" aria-label="Отменить" title="Отменить" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('undo')}>
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Повторить" title="Повторить" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('redo')}>
          <Redo2 className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Сбросить форматирование" title="Сбросить форматирование" className={toolBtn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('removeFormat')}>
          <Eraser className="h-4 w-4" />
        </button>
      </div>

      {/* ── Поле ввода ── */}
      <div
        ref={areaRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Текст шага"
        data-placeholder={placeholder}
        spellCheck={false}
        className="rich-editor nice-scroll w-full overflow-y-auto px-4 py-3 text-[15px] leading-relaxed text-gray-800 outline-none"
        style={{ minHeight }}
        onInput={emit}
        onBlur={emit}
        onKeyUp={refreshStates}
        onMouseUp={refreshStates}
      />
    </div>
  )
}
