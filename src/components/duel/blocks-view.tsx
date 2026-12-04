'use client'

// ─── Рендер блочного шага урока (kind = 'BLOCKS', Notion-стиль) ────────────────
// Показывает массив блоков из body.blocks: текст, врезка, таблица, пример,
// карточка слова и интерактивный тест-блок (вопрос с вариантами и пояснением).
// Шаг с тестами нельзя пропустить: «Дальше» активируется, когда все тест-блоки
// решены верно (onComplete), каждая ошибка уходит в прогресс юнита (onWrong).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Volume2, X } from 'lucide-react'
import { playQuestionAudio } from '@/lib/question-audio'
import {
  blockBgClass,
  blocksOfBody,
  type CalloutBlock,
  type ExampleBlock,
  type QuizBlock,
  type TableBlock,
  type TextBlock,
  type WordCardBlock,
} from '@/lib/blocks'

// Фрагменты в **двойных звёздочках** → жирный текст
export function RichSpan({ text }: { text: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-black text-gray-900">
            {p}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

// Кнопка-нота: mp3 автора, если есть, иначе синтез речи по тексту
export function AudioChip({
  audioUrl,
  text,
  lang,
  rate = 0.85,
  big = false,
}: {
  audioUrl?: string
  text: string
  lang: string
  rate?: number
  big?: boolean
}) {
  return (
    <button
      type="button"
      aria-label="Прослушать"
      onClick={() => playQuestionAudio({ audioUrl, audioText: text }, lang, rate)}
      className={`grid shrink-0 cursor-pointer place-items-center rounded-full bg-teal-50 font-black text-teal-600 transition hover:bg-teal-100 hover:text-teal-700 ${
        big ? 'h-11 w-11' : 'h-8 w-8'
      }`}
    >
      <Volume2 className={big ? 'h-5 w-5' : 'h-4 w-4'} aria-hidden />
    </button>
  )
}

// ── Простые блоки ───────────────────────────────────────────────────────────────

function TextView({ block }: { block: TextBlock }) {
  if (block.variant === 'h1') {
    return (
      <h1 className="text-2xl font-black leading-snug text-gray-900">
        <RichSpan text={block.content} />
      </h1>
    )
  }
  if (block.variant === 'h2') {
    return (
      <h2 className="text-lg font-black leading-snug text-gray-900">
        <RichSpan text={block.content} />
      </h2>
    )
  }
  return (
    <p className="whitespace-pre-wrap text-[15px] font-medium leading-relaxed text-gray-700">
      <RichSpan text={block.content} />
    </p>
  )
}

function CalloutView({ block }: { block: CalloutBlock }) {
  return (
    <div className={`flex gap-3 rounded-2xl px-4 py-3 ${blockBgClass(block.color) || 'bg-orange-100'}`}>
      <span className="text-xl leading-none" aria-hidden>
        {block.icon}
      </span>
      <p className="whitespace-pre-wrap text-sm font-semibold leading-relaxed text-gray-800">
        <RichSpan text={block.content} />
      </p>
    </div>
  )
}

function TableView({ block }: { block: TableBlock }) {
  if (!block.headers.length && !block.rows.length) return null
  return (
    <div className="overflow-x-auto rounded-2xl border border-orange-100 bg-white">
      <table className="w-full text-sm">
        {block.headers.some((h) => h.trim()) && (
          <thead>
            <tr className={blockBgClass(block.color) || 'bg-orange-50'}>
              {block.headers.map((h, i) => (
                <th key={i} className="border-b border-orange-100 px-3 py-2 text-left font-black text-gray-800">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {block.rows.map((row, ri) => (
            <tr key={ri} className="odd:bg-orange-50/30">
              {row.map((cell, ci) => (
                <td key={ci} className="border-b border-orange-50 px-3 py-2 font-semibold text-gray-700 last:border-0">
                  <RichSpan text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ExampleView({ block, lang, rate }: { block: ExampleBlock; lang: string; rate: number }) {
  return (
    <div className="flex items-start gap-2.5 border-l-4 border-teal-300 pl-3">
      <div className="min-w-0 flex-1">
        <p className="font-black leading-snug text-gray-900">{block.text}</p>
        {block.translation.trim() && <p className="mt-0.5 text-sm font-semibold text-gray-500">{block.translation}</p>}
      </div>
      {block.text.trim() && <AudioChip audioUrl={block.audioUrl} text={block.text} lang={lang} rate={rate} />}
    </div>
  )
}

function WordCardView({ block, lang, rate }: { block: WordCardBlock; lang: string; rate: number }) {
  return (
    <div className={`flex items-center gap-4 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm ${blockBgClass(block.color)}`}>
      {block.imageUrl?.trim() && (
        // Картинки карточек приходят из public/images или внешних ссылок
        <img
          src={block.imageUrl}
          alt={block.word || 'Карточка слова'}
          className="h-24 w-24 shrink-0 rounded-2xl border border-orange-100 bg-orange-50 object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xl font-black leading-tight text-gray-900">{block.word}</p>
        {block.transcription?.trim() && <p className="text-xs font-bold text-gray-400">[{block.transcription}]</p>}
        {block.translation.trim() && <p className="mt-1 text-sm font-semibold text-gray-600">{block.translation}</p>}
      </div>
      {block.word.trim() && <AudioChip audioUrl={block.audioUrl} text={block.word} lang={lang} rate={rate} big />}
    </div>
  )
}

// ── Интерактивный тест-блок ────────────────────────────────────────────────────

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|')
}

function QuizCard({
  block,
  lang,
  rate,
  solved,
  onSolved,
  onWrong,
}: {
  block: QuizBlock
  lang: string
  rate: number
  solved: boolean
  onSolved: () => void
  onWrong: () => void
}) {
  const [selected, setSelected] = useState<string[]>([])
  const [state, setState] = useState<'idle' | 'correct' | 'wrong'>('idle')
  // Пустые варианты (учитель ещё не заполнил) не показываем
  const options = block.options.filter((o) => o.text.trim())

  const toggle = (id: string) => {
    if (solved || state === 'correct') return
    setState('idle')
    setSelected((prev) =>
      block.multiple ? (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]) : [id],
    )
  }

  const check = () => {
    if (sameSet(selected, block.correctIds)) {
      setState('correct')
      onSolved()
    } else {
      setState('wrong')
      onWrong()
    }
  }

  const done = solved || state === 'correct'
  const ring = done ? 'border-teal-300 bg-teal-50/50' : state === 'wrong' ? 'border-red-200 bg-red-50/40' : 'border-orange-100 bg-white'

  return (
    <div className={`rounded-3xl border-2 p-4 shadow-sm transition ${ring}`}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-black leading-snug text-gray-900">
          <RichSpan text={block.question} />
        </p>
        {block.question.trim() && <AudioChip text={block.question} lang={lang} rate={rate} />}
      </div>

      <div className="mt-3 space-y-1.5" role={block.multiple ? 'group' : 'radiogroup'} aria-label="Варианты ответа">
        {options.map((opt) => {
          const isPicked = selected.includes(opt.id)
          const isRight = block.correctIds.includes(opt.id)
          return (
            <button
              key={opt.id}
              type="button"
              role={block.multiple ? 'checkbox' : 'radio'}
              aria-checked={isPicked}
              disabled={done}
              onClick={() => toggle(opt.id)}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2 text-left text-sm font-bold transition disabled:cursor-default ${
                done && isRight
                  ? 'border-teal-300 bg-teal-50 text-teal-800'
                  : isPicked
                    ? 'border-teal-300 bg-teal-50 text-gray-900'
                    : 'border-gray-100 bg-white text-gray-700 hover:border-orange-200 hover:bg-orange-50'
              }`}
            >
              <span
                aria-hidden
                className={`grid h-5 w-5 shrink-0 place-items-center border-2 transition ${
                  block.multiple ? 'rounded-md' : 'rounded-full'
                } ${isPicked || (done && isRight) ? 'border-teal-500 bg-teal-500 text-white' : 'border-gray-300 bg-white'}`}
              >
                {(isPicked || (done && isRight)) && (block.multiple ? <Check className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full bg-white" />)}
              </span>
              <span className="min-w-0 flex-1">{opt.text}</span>
              {done && isRight && <Check className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />}
              {done && !isRight && isPicked && <X className="h-4 w-4 shrink-0 text-red-400" aria-hidden />}
            </button>
          )
        })}
      </div>

      {!done && (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={check}
            disabled={!selected.length}
            className="h-10 cursor-pointer rounded-2xl bg-teal-500 px-5 text-sm font-black text-white transition hover:bg-teal-600 disabled:opacity-40"
          >
            Проверить
          </button>
          {state === 'wrong' && (
            <button
              type="button"
              onClick={() => {
                setState('idle')
                setSelected([])
              }}
              className="h-10 cursor-pointer rounded-2xl border-2 border-orange-100 px-4 text-sm font-black text-gray-500 transition hover:bg-orange-50"
            >
              Попробовать ещё
            </button>
          )}
        </div>
      )}

      {done && block.explanation?.trim() && (
        <div className="mt-3 flex gap-2 rounded-2xl bg-white px-3 py-2.5 ring-1 ring-teal-100">
          <span aria-hidden>💡</span>
          <p className="whitespace-pre-wrap text-sm font-semibold leading-relaxed text-gray-700">
            <RichSpan text={block.explanation} />
          </p>
        </div>
      )}
      {state === 'wrong' && block.explanation?.trim() && (
        <div className="mt-3 flex gap-2 rounded-2xl bg-white px-3 py-2.5 ring-1 ring-red-100">
          <span aria-hidden>🤔</span>
          <p className="whitespace-pre-wrap text-sm font-semibold leading-relaxed text-gray-700">
            <RichSpan text={block.explanation} />
          </p>
        </div>
      )}
    </div>
  )
}

// ── Корневой вид блочного шага ─────────────────────────────────────────────────

export function BlocksView({
  body,
  speechLang,
  speechRate,
  onComplete,
  onWrong,
}: {
  body: unknown
  speechLang: string
  speechRate: number
  onComplete?: () => void
  onWrong?: () => void
}) {
  const blocks = useMemo(() => blocksOfBody(body), [body])
  const [solved, setSolved] = useState<Record<string, boolean>>({})
  const reportedRef = useRef(false)

  // Тест-блоки, которые реально нужно решить: есть непустой вариант,
  // помеченный правильным (пустые варианты учитель ещё не заполнил)
  const quizzes = useMemo(
    () =>
      blocks.filter(
        (b): b is QuizBlock =>
          b.type === 'quiz' &&
          b.options.some((o) => o.text.trim() && b.correctIds.includes(o.id)),
      ),
    [blocks],
  )
  const allDone = quizzes.length > 0 && quizzes.every((q) => solved[q.id])

  useEffect(() => {
    if (allDone && !reportedRef.current) {
      reportedRef.current = true
      onComplete?.()
    }
  }, [allDone, onComplete])

  if (!blocks.length) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
        Этот шаг пока пуст — учитель ещё готовит его.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {blocks.map((block) => {
        if (block.type === 'quiz') {
          const q = block as QuizBlock
          const visible = q.options.filter((o) => o.text.trim())
          const answerable = visible.length > 0 && visible.some((o) => q.correctIds.includes(o.id))
          if (!answerable) return null
          return (
            <QuizCard
              key={block.id}
              block={q}
              lang={speechLang}
              rate={speechRate}
              solved={Boolean(solved[block.id])}
              onSolved={() => setSolved((prev) => ({ ...prev, [block.id]: true }))}
              onWrong={() => onWrong?.()}
            />
          )
        }
        switch (block.type) {
          case 'text':
            return <TextView key={block.id} block={block as TextBlock} />
          case 'callout':
            return <CalloutView key={block.id} block={block as CalloutBlock} />
          case 'table':
            return <TableView key={block.id} block={block as TableBlock} />
          case 'example':
            return <ExampleView key={block.id} block={block as ExampleBlock} lang={speechLang} rate={speechRate} />
          case 'wordCard':
            return <WordCardView key={block.id} block={block as WordCardBlock} lang={speechLang} rate={speechRate} />
          default:
            return null
        }
      })}
    </div>
  )
}
