'use client'

// ─── Рендер блочного шага урока (kind = 'BLOCKS', Notion-стиль) ────────────────
// Показывает массив блоков из body.blocks: текст, врезка, таблица, пример,
// карточка слова и интерактивный тест-блок (вопрос с вариантами и пояснением).
// Шаг с тестами нельзя пропустить: «Дальше» активируется, когда все тест-блоки
// решены верно (onComplete), каждая ошибка уходит в прогресс юнита (onWrong).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Link2, Loader2, Mic, Play, RotateCcw, Shuffle, Square, Volume2, X } from 'lucide-react'
import { playQuestionAudio } from '@/lib/question-audio'
import { useMounted } from '@/lib/use-mounted'
import { useEnterAction } from '@/hooks/use-enter-action'
import { useSyncedRef } from '@/hooks/use-synced-ref'
import { usePlayer } from '@/lib/player'
import { sfx } from '@/lib/sound'
import { updateBugContext } from '@/lib/bug-context'
import { cjkNoWrapHtml, splitCjkGroups } from '@/lib/cjk-wrap'
import {
  dictationIsCorrect,
  drillItemAnswerable,
  drillTopics,
  inlineQuestionAnswerable,
  interactiveBlockTasks,
  isPenaltyLessonBlock,
  isTaskLessonBlock,
  looseEquals,
  matchingAnswerable,
  quizAcceptedAnswers,
  quizInputIsCorrect,
  quizOptionIsCorrect,
  typingAcceptedAnswers,
  typingAnswerable,
  typingIsCorrect,
  type AssignmentBlock,
  type DictationBlock,
  type DrillItem,
  type GalinkiBlock,
  type InfiniteDrillBlock,
  type InlineQuizQuestion,
  type MatchPair,
  type MatchingBlock,
  type PronunciationBlock,
  type TypingBlock,
  type WordAssemblyBlock,
} from '@/lib/lesson-content'
import { AssignmentBlockView, GalinkiBlockView } from './lesson-extra-blocks'
import type { LessonProgressStore, PenaltyQueueItem, StoredStepProgress } from '@/lib/lesson-progress'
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

// Фрагменты в **двойных звёздочках** → жирный текст.
// Плюс склейка «кана + романдзи»: японская буква со своим чтением
// («あ (a)», «う — u») не разрывается переносом строки — на телефоне
// буква и чтение всегда остаются вместе (см. src/lib/cjk-wrap.ts)
export function RichSpan({ text }: { text: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-black text-gray-900">
            <CjkSpan text={p} />
          </strong>
        ) : (
          <span key={i}>
            <CjkSpan text={p} />
          </span>
        ),
      )}
    </>
  )
}

// Кнопка-нота: mp3 автора, если есть, иначе синтез речи по тексту.
// Пока файл пользователя загружается/играет — вместо динамика спиннер:
// учитель видит, что звучит ИМЕННО его файл, а не мгновенный синтез.
// onFileError — файл не заиграл (не скачался/формат не поддержан):
// редактор показывает честное предупреждение (у ученика тихий фолбэк на синтез).
export function AudioChip({
  audioUrl,
  text,
  lang,
  rate = 0.85,
  big = false,
  onFileError,
}: {
  audioUrl?: string
  text: string
  lang: string
  rate?: number
  big?: boolean
  onFileError?: () => void
}) {
  const [busyFile, setBusyFile] = useState(false)
  return (
    <button
      type="button"
      aria-label="Прослушать"
      onClick={() =>
        playQuestionAudio({ audioUrl, audioText: text }, lang, rate, {
          onFileStart: () => setBusyFile(true),
          onFileEnd: () => setBusyFile(false),
          onFileError: () => {
            setBusyFile(false)
            onFileError?.()
          },
        })
      }
      className={`grid shrink-0 cursor-pointer place-items-center rounded-full bg-teal-50 font-black text-teal-600 transition hover:bg-teal-100 hover:text-teal-700 ${
        big ? 'h-11 w-11' : 'h-8 w-8'
      }`}
    >
      {busyFile ? <Loader2 className={`animate-spin ${big ? 'h-5 w-5' : 'h-4 w-4'}`} aria-hidden /> : <Volume2 className={big ? 'h-5 w-5' : 'h-4 w-4'} aria-hidden />}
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

// Куски текста с неразрывными парами «кана + чтение»
function CjkSpan({ text }: { text: string }) {
  const segments = splitCjkGroups(text)
  return (
    <>
      {segments.map((s, i) =>
        s.nowrap ? (
          <span key={i} style={{ whiteSpace: 'nowrap' }}>
            {s.text}
          </span>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  )
}

function ExampleView({ block, lang, rate }: { block: ExampleBlock; lang: string; rate: number }) {
  return (
    <div className="flex items-start gap-2.5 border-l-4 border-teal-300 pl-3">
      <div className="min-w-0 flex-1">
        <p className="font-black leading-snug text-gray-900">
          <CjkSpan text={block.text} />
        </p>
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

// ═════════════════════════════════════════════════════════════════════════════
// ── Рендер блочного контента «эталона Gemini» (Unit.content JSONB) ───────────
// Шаги нового блочного редактора (unit-content-editor.tsx) сохраняются целиком
// в Unit.content; их блоки (text | badge_rule | vocabulary | quiz | table |
// media) рендерятся ниже: спойлеры переводов, подсказка-спойлер у теста,
// картинки и mp3 из Supabase Storage.
// ═════════════════════════════════════════════════════════════════════════════

import {
  normalizeLessonBlock,
  type BadgeRuleBlock,
  type LessonBlock,
  type LessonBlockType,
  type MediaLessonBlock,
  type QuizLessonBlock,
  type TableLessonBlock,
  type TextLessonBlock,
  type VocabularyBlock,
} from '@/lib/lesson-content'

/** Тап-спойлер: текст скрыт плашкой, открывается кликом (перевод/подсказка) */
function SpoilerText({ text, title }: { text: string; title?: string }) {
  const [shown, setShown] = useState(false)
  if (!text.trim()) return null
  if (shown) {
    return (
      <button
        type="button"
        onClick={() => setShown(false)}
        title={title ? 'Скрыть' : undefined}
        className="cursor-pointer rounded-lg bg-transparent text-left font-semibold text-gray-700"
      >
        {text}
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={() => setShown(true)}
      title={title || 'Нажмите, чтобы показать'}
      className="cursor-pointer select-none rounded-lg bg-gray-200/80 px-2 py-0.5 text-transparent transition hover:bg-gray-300"
    >
      {text}
    </button>
  )
}

function ContentTextView({ block, lang, rate }: { block: TextLessonBlock; lang: string; rate: number }) {
  if (block.variant === 'callout') {
    return (
      <div className="flex items-start gap-3 rounded-2xl border-l-4 border-orange-400 bg-orange-50 px-4 py-3">
        <div className="min-w-0 flex-1 space-y-1">
          {block.calloutTitle.trim() && <div className="font-black text-orange-600">{block.calloutTitle}</div>}
          {/* cjkNoWrapHtml: «кана + романдзи» не разрываются переносом строки */}
          <p className="rich-html whitespace-pre-wrap text-[15px] font-medium leading-relaxed text-gray-700" dangerouslySetInnerHTML={{ __html: cjkNoWrapHtml(block.html) }} />
        </div>
        {(block.audioText.trim() || block.audioUrl) && (
          <AudioChip audioUrl={block.audioUrl} text={block.audioText} lang={lang} rate={rate} />
        )}
      </div>
    )
  }
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="rich-html space-y-2 text-[15.5px] leading-relaxed text-gray-800" dangerouslySetInnerHTML={{ __html: cjkNoWrapHtml(block.html) }} />
      {(block.audioText.trim() || block.audioUrl) && (
        <AudioChip audioUrl={block.audioUrl} text={block.audioText} lang={lang} rate={rate} />
      )}
    </div>
  )
}

function ContentBadgeView({ block, lang, rate }: { block: BadgeRuleBlock; lang: string; rate: number }) {
  return (
    <div className="space-y-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
      {block.items.map((item) => (
        <div key={item.id} className="space-y-2.5 rounded-2xl bg-orange-50/60 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center justify-center rounded-full bg-teal-500 px-3.5 py-1 text-sm font-black text-white shadow-sm">
              {item.badge}
            </span>
            <span className="text-[15px] font-semibold text-gray-800">{item.description}</span>
          </div>
          <div className="space-y-1.5">
            {item.examples
              .filter((ex) => ex.en.trim())
              .map((ex) => (
                <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <AudioChip audioUrl={ex.audioUrl} text={ex.en} lang={lang} rate={rate} />
                    {/* Картинка-подсказка из словаря (если слово выбиралось с фото) */}
                    {ex.imageUrl.trim() && (
                      <img
                        src={ex.imageUrl}
                        alt={ex.en}
                        className="h-9 w-9 rounded-lg border border-[#EFECE6] object-cover"
                        loading="lazy"
                      />
                    )}
                    <span className="font-black text-gray-900">{ex.en}</span>
                    {ex.transcription.trim() && <span className="font-mono text-xs text-gray-400">[{ex.transcription}]</span>}
                    <span className="text-gray-300">—</span>
                    {/* Перевод показываем СРАЗУ: примеры — наглядный словарь урока,
                        спойлер здесь мешал ученику видеть слово и перевод вместе */}
                    {ex.ru.trim() && <span className="text-sm font-semibold text-gray-600">{ex.ru}</span>}
                  </div>
                </div>
              ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function ContentVocabularyView({ block, lang, rate }: { block: VocabularyBlock; lang: string; rate: number }) {
  return (
    <div className="space-y-3.5 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
      {block.title.trim() && (
        <div className="flex items-center gap-2 font-black text-gray-800">
          <span aria-hidden>📖</span>
          <h3>{block.title}</h3>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {block.words.map((w) => (
          <div key={w.id} className="flex flex-col justify-between overflow-hidden rounded-2xl border border-orange-100 bg-orange-50/40 hover:border-teal-300">
            {w.imageUrl?.trim() && (
              // Картинка — прямая ссылка Supabase Storage (публичный URL)
              <img src={w.imageUrl} alt={w.word || 'Слово'} className="h-32 w-full border-b border-orange-100 object-cover" />
            )}
            <div className="flex flex-1 flex-col justify-between gap-2.5 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-lg font-black leading-tight text-gray-900">{w.word}</div>
                  {w.transcription.trim() && <div className="font-mono text-xs text-gray-400">[{w.transcription}]</div>}
                </div>
                {(w.word.trim() || w.audioUrl) && (
                  <AudioChip audioUrl={w.audioUrl} text={w.word} lang={lang} rate={rate} />
                )}
              </div>
              {w.example.trim() && <p className="text-xs font-medium italic text-gray-500">{w.example}</p>}
              {/* Два вида блока: 'spoiler' — классический клик-спойлер,
                  'visible' — второй вид «перевод виден сразу»: ученик смотрит
                  перевод без кликов (удобно для быстрого повторения слов) */}
              {block.reveal === 'visible' ? (
                w.translation.trim() ? (
                  <p className="text-sm font-bold text-teal-700">{w.translation}</p>
                ) : (
                  <span className="text-sm italic text-gray-300">перевод не указан</span>
                )
              ) : (
                <SpoilerText text={w.translation} title="Нажмите, чтобы показать перевод" />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Карточка вопроса инлайн-теста: «Выбор варианта» или «Ввод текста» ──────────
// Вопросы хранятся прямо в JSONB блока quiz (questions[]) — без банка вопросов.

// Карточка-владелец цифровой клавиатуры (1–9): на шаге может быть несколько
// тест-блоков, и цифра должна отвечать только в одной карточке (последней
// зарегистрированной), иначе «1» нажала бы сразу во всех тестах шага.
let activeKeypadCard: string | null = null

function ContentQuizQuestionCard({
  question,
  lang,
  rate,
  solved,
  isPenalty,
  onSolved,
  onWrong,
}: {
  question: InlineQuizQuestion
  lang: string
  rate: number
  solved: boolean
  /** Штрафной вопрос — показан после ошибки в обычном (иная плашка в шапке) */
  isPenalty: boolean
  onSolved: () => void
  /** Неверный ответ ученика — уходит в «Работу над ошибками» */
  onWrong: (your: string) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [wrongFlash, setWrongFlash] = useState(false)
  const [hintShown, setHintShown] = useState(false)

  // Контекст баг-репорта: игрок репортит конкретный вопрос без отрыва от урока —
  // на кнопке «🐞» уже будет этот вопрос
  useEffect(() => {
    updateBugContext({ taskTitle: isPenalty ? 'Штрафной вопрос' : 'Задание урока', prompt: question.text })
  }, [question.text, isPenalty])

  // Варианты без пустых (учитель ещё не заполнил) — вопрос решается сразу при клике
  const options = question.options.filter((o) => o.trim())
  const done = solved

  const pickMc = (opt: string) => {
    if (done) return
    setSelected(opt)
    // Регистр/пунктуация не важны: эталон мог храниться в другом регистре
    // («СОК» из словаря против «сок» в вариантах) — верный ответ больше
    // не считается неправильным
    if (quizOptionIsCorrect(question, opt)) onSolved()
    else {
      setWrongFlash(true)
      onWrong(opt)
    }
  }

  // Выбор варианта клавишами 1–9 (как в тесте слов и практике — запрос игрока).
  // Работает, пока вопрос не отвечен и ни одно поле ввода не в фокусе.
  // Без массива зависимостей: карточка перерегистрируется на каждом рендере —
  // актуальный вопрос каждого тест-блока всегда готов принимать цифры.
  useEffect(() => {
    if (done || question.type !== 'multiple_choice' || options.length === 0) return
    activeKeypadCard = question.id
    const handler = (e: KeyboardEvent) => {
      if (activeKeypadCard !== question.id) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const num = Number(e.key)
      if (!Number.isInteger(num) || num < 1 || num > options.length) return
      const opt = options[num - 1]
      if (!opt) return
      e.preventDefault()
      pickMc(opt)
    }
    window.addEventListener('keydown', handler)
    return () => {
      window.removeEventListener('keydown', handler)
      if (activeKeypadCard === question.id) activeKeypadCard = null
    }
  })

  const checkInput = () => {
    if (done || !typed.trim()) return
    if (quizInputIsCorrect(question, typed)) {
      setWrongFlash(false)
      onSolved()
    } else {
      setWrongFlash(true)
      onWrong(typed)
    }
  }

  const answered = done || (question.type === 'multiple_choice' && selected !== null) || (question.type === 'input' && done)

  return (
    <div className={`space-y-3 rounded-3xl border-2 p-4 shadow-sm transition ${done ? 'border-teal-300 bg-teal-50/40' : wrongFlash ? 'border-red-200 bg-red-50/30' : 'border-orange-100 bg-white'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          {/* Плашка «Мини-проверка · вопрос 1 из 7» убрана: прогресс теста уже виден
              на шкале сверху (N/M) — дублирование только занимало место.
              «Штрафной вопрос» оставлен — это важный сигнал для ученика */}
          {isPenalty && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-rose-700">
              <span aria-hidden>⚠️</span> Штрафной вопрос — дополнительный за ошибку
            </span>
          )}
          <h3 className="pt-0.5 font-black leading-snug text-gray-900">
            <RichSpan text={question.text} />
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {(question.audioText.trim() || question.audioUrl) && (
            <AudioChip audioUrl={question.audioUrl} text={question.audioText} lang={lang} rate={rate} />
          )}
          {question.hint.trim() && (
            <button
              type="button"
              onClick={() => setHintShown(!hintShown)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-black transition ${
                hintShown ? 'border-amber-300 bg-amber-100 text-amber-900' : 'border-orange-100 bg-orange-50 text-gray-600 hover:text-amber-700'
              }`}
            >
              <span aria-hidden>💡</span> {hintShown ? 'Скрыть подсказку' : 'Подсказка'}
            </button>
          )}
        </div>
      </div>

      {hintShown && question.hint.trim() && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <span aria-hidden className="mt-0.5">💡</span>
          <div>{question.hint}</div>
        </div>
      )}

      {question.imageUrl?.trim() && (
        // Картинка вопроса — прямая ссылка Supabase Storage (публичный URL)
        <img src={question.imageUrl} alt="Иллюстрация вопроса" className="max-h-56 w-full rounded-2xl border border-orange-100 object-cover" />
      )}

      {/* Тип «Выбор варианта»: сетка в 2 КОЛОНКИ — по 2 варианта на строку (как раньше),
          проверка сразу при клике. Кружок с цифрой — вариант выбирается и клавишей 1–9.
          Результат виден мгновенно: правильный — заливка зелёным, ошибка — красным. */}
      {question.type === 'multiple_choice' && options.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Варианты ответа">
          {options.map((opt, optIdx) => {
            const isPicked = selected === opt
            const isRight = quizOptionIsCorrect(question, opt)
            const answeredNow = answered || done
            let style = 'border-orange-100 bg-orange-50/60 text-gray-800 hover:border-teal-300 hover:bg-teal-50'
            let chipCls = 'bg-white text-gray-400 ring-1 ring-orange-100'
            if (answeredNow) {
              if (isRight) {
                style = 'border-teal-500 bg-teal-500 font-black text-white shadow-md'
                chipCls = 'bg-white/25 text-white'
              } else if (isPicked) {
                style = 'border-red-500 bg-red-500 font-black text-white shadow-md'
                chipCls = 'bg-white/25 text-white'
              } else {
                style = 'border-gray-100 bg-gray-50 text-gray-400 opacity-70'
              }
            }
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={isPicked}
                disabled={answered}
                onClick={() => pickMc(opt)}
                className={`flex cursor-pointer items-center gap-2 rounded-2xl border-2 p-3 text-left text-[15px] font-bold transition disabled:cursor-default ${style}`}
              >
                <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${chipCls}`}>
                  {optIdx + 1}
                </span>
                <span className="min-w-0 flex-1">{opt}</span>
                {answeredNow && isRight && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                {answeredNow && isPicked && !isRight && <X className="h-4 w-4 shrink-0" aria-hidden />}
              </button>
            )
          })}
        </div>
      )}

      {/* Тип «Ввод текста»: поле перевода + кнопка «Проверить» */}
      {question.type === 'input' && !done && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setWrongFlash(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') checkInput()
            }}
            placeholder="Введите перевод…"
            aria-label="Ответ"
            className="h-12 flex-1 rounded-2xl border-2 border-orange-100 bg-white px-4 text-[15px] font-bold text-gray-800 outline-none transition focus:border-teal-300"
          />
          <button
            type="button"
            onClick={checkInput}
            disabled={!typed.trim()}
            className="h-12 shrink-0 cursor-pointer rounded-2xl bg-teal-500 px-6 text-sm font-black text-white transition hover:bg-teal-600 disabled:opacity-40"
          >
            Проверить
          </button>
        </div>
      )}

      {/* Верно: показываем введённый ответ зелёным */}
      {done && question.type === 'input' && (
        <div className="flex items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-sm font-black text-teal-900">
          <Check className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{typed.trim() || question.correctAnswer}</span>
        </div>
      )}

      {/* Статус ответа: яркое уведомление — правильно/неправильно видно МГНОВЕННО.
          Ошибка — красная плашка (правильный вариант горит зелёным в сетке);
          для «ввода текста» answered не наступает — ориентируемся на wrongFlash. */}
      {!done && (answered || wrongFlash) && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-red-300 bg-red-100 px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-black text-red-800">
            <X className="h-4 w-4 shrink-0" aria-hidden />
            {question.type === 'input' ? 'Пока не то — попробуй ещё раз!' : 'Неверно — правильный ответ подсвечен зелёным'}
          </span>
          <button
            type="button"
            onClick={() => {
              setSelected(null)
              setTyped('')
              setWrongFlash(false)
            }}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-black text-gray-600 hover:bg-white/70"
          >
            ↺ Заново
          </button>
        </div>
      )}
      {done && question.type === 'multiple_choice' && (
        <div className="flex items-center gap-2 rounded-2xl border-2 border-teal-300 bg-teal-100 px-4 py-3 text-sm font-black text-teal-900">
          <Check className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />
          Верно!
        </div>
      )}

      {done && question.explanation.trim() && (
        <div className="flex items-start gap-2 rounded-2xl border border-teal-200 bg-teal-50/60 p-4 text-teal-950">
          <span aria-hidden>💡</span>
          <div className="text-sm leading-relaxed">
            <RichSpan text={question.explanation} />
          </div>
        </div>
      )}
      {answered && !done && question.explanation.trim() && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-950">
          <span aria-hidden>💡</span>
          <div className="text-sm leading-relaxed">
            <RichSpan text={question.explanation} />
          </div>
        </div>
      )}

      {!answered && !done && question.type === 'multiple_choice' && (
        <p className="text-xs font-semibold text-gray-400">
          Выберите вариант мышкой или клавишами 1–{options.length} — проверка произойдёт сразу
        </p>
      )}
      {!done && question.type === 'input' && (
        <p className="text-xs font-semibold text-gray-400">Регистр и пунктуация не важны{quizAcceptedAnswers(question).length > 1 ? ' — примется любой из вариантов учителя' : ''}</p>
      )}
    </div>
  )
}

// ── Блок «Тест»: вопросы идут ОДИН ЗА ДРУГИМ (не стопкой на одной странице) ────
// Ученик отвечает на текущий вопрос → «Дальше» (или Enter — как в сборке слов)
// → следующий. При ОШИБКЕ в обычном вопросе в очередь вставляются штрафные
// вопросы блока (penaltyQuestions): их нужно пройти, прежде чем тест продолжится.
// Когда свои штрафные кончились (или их не было) — ученик просто исправляет
// ответ в самой карточке («Заново»/перевыбор варианта): никаких мгновенных
// повторов пройденного и 30-секундных обратных отсчётов (запрос игрока).
function ContentQuizView({
  block,
  lang,
  rate,
  solvedIds,
  onQuestionSolved,
  onWrong,
}: {
  block: QuizLessonBlock
  lang: string
  rate: number
  solvedIds: Set<string>
  onQuestionSolved: (qId: string) => void
  /** Ошибочный вопрос + ответ ученика — шаг знает, какой штрафной/повтор запустить,
   *  а «Работа над ошибками» получает запись об ошибке */
  onWrong: (info?: { qId?: string; your?: string }) => void
}) {
  // Незаполненные вопросы (учитель ещё не готовил) ученику не показываем
  const normal = useMemo(() => block.questions.filter(inlineQuestionAnswerable), [block.questions])
  const penalties = useMemo(() => block.penaltyQuestions.filter(inlineQuestionAnswerable), [block.penaltyQuestions])
  const byId = useMemo(() => {
    const map = new Map<string, InlineQuizQuestion>()
    // Обычные вопросы важнее: при коллизии id (дубликат вопроса в questions и
    // penaltyQuestions) карточка показывает ОБЫЧНУЮ версию — иначе решаемый
    // вопрос очереди рендерится штрафной копией с пустым эталоном и ВЕРНЫЙ
    // ответ всегда горит красным («СОК» при отмеченном правильном варианте)
    for (const q of block.penaltyQuestions) map.set(q.id, q)
    for (const q of block.questions) map.set(q.id, q)
    return map
  }, [block])
  const penaltyIdSet = useMemo(() => new Set(penalties.map((p) => p.id)), [penalties])

  // Очередь показа: обычные вопросы; штрафные вставляются на место ошибки.
  // Возврат к тесту с уже решёнными вопросами (перезагрузка страницы, возврат
  // из штрафной страницы) — стартуем с первого НЕрешённого вопроса: перечитывать
  // решённые заново не приходится (прогресс шага живёт на сервере).
  const [queue, setQueue] = useState<string[]>(() => normal.map((q) => q.id))
  const [idx, setIdx] = useState(() => {
    const first = normal.findIndex((q) => !solvedIds.has(q.id))
    return first < 0 ? 0 : first
  })
  // Каждый штрафной показывается максимум один раз: повторные ошибки не плодят копии
  const insertedRef = useRef<Set<string>>(new Set())
  const wrapRef = useRef<HTMLDivElement>(null)

  // ── Enter как кнопка «Дальше» (как в сборке слов): текущий вопрос решён →
  // нажатие Enter листает к следующему вопросу. Хук стоит ДО ранних return'ов —
  // активность считается из тех же данных, что и карточка ниже.
  const solvedCountPre = queue.filter((id) => solvedIds.has(id)).length
  const enterId = queue[Math.min(idx, Math.max(0, queue.length - 1))]
  const enterReady = Boolean(enterId) && solvedIds.has(enterId) && solvedCountPre < queue.length
  useEnterAction(enterReady, () => {
    setIdx((prev) => Math.min(prev + 1, queue.length - 1))
    wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })

  if (normal.length === 0) return null

  const safeIdx = Math.min(idx, queue.length - 1)
  const currentId = queue[safeIdx]
  const current = currentId ? byId.get(currentId) : undefined
  if (!current) return null

  const currentSolved = solvedIds.has(currentId)
  const solvedCount = queue.filter((id) => solvedIds.has(id)).length
  const queueDone = solvedCount >= queue.length

  // Повторное прохождение решённого вопроса («revisit» за ошибку): решённость
  // снятого вопроса может оказаться РАНЬШЕ текущей позиции — отматываем к первому
  // нерешённому, пока текущая карточка уже решена (иначе застряли бы на зелёном
  // вопросе без кнопки «Дальше»). Шаблон React «регулировка состояния при смене
  // пропсов» (без эффекта). Обычный ход не трогаем: после верного ответа первый
  // нерешённый — ещё не показанный штрафной, его вводит «Дальше».
  const firstUnsolvedIdx = queue.findIndex((id) => !solvedIds.has(id))
  if (firstUnsolvedIdx >= 0 && firstUnsolvedIdx < safeIdx && currentSolved) {
    setIdx(firstUnsolvedIdx)
  }

  // Ошибка в обычном вопросе → вставляем ещё не показанные штрафные сразу после него.
  // Ошибка в самом штрафном новых штрафных не порождает.
  const handleWrong = (qId: string, your: string) => {
    onWrong({ qId, your })
    if (penalties.length === 0 || penaltyIdSet.has(qId)) return
    const fresh = penalties.map((p) => p.id).filter((id) => !insertedRef.current.has(id))
    if (!fresh.length) return
    fresh.forEach((id) => insertedRef.current.add(id))
    setQueue((prev) => {
      const pos = prev.indexOf(qId)
      if (pos < 0) return prev
      const next = [...prev]
      next.splice(pos + 1, 0, ...fresh)
      return next
    })
  }

  const goNext = () => {
    setIdx((prev) => Math.min(prev + 1, queue.length - 1))
    wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div ref={wrapRef} className="scroll-mt-24 space-y-3 rounded-3xl border border-amber-200/80 bg-gradient-to-b from-amber-50/80 to-white p-4 shadow-sm sm:p-5">
      {/* Прогресс теста: шкала + счётчик N/M — без словесных подписей
          («Тест», «вопрос 1 из 7»), они дублировали шкалу и съедали место */}
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white">
          <div className="h-full rounded-full bg-teal-500 transition-all duration-300" style={{ width: `${Math.round((solvedCount / queue.length) * 100)}%` }} />
        </div>
        <span className="shrink-0 text-xs font-black text-gray-500">
          {solvedCount}/{queue.length}
        </span>
      </div>

      <ContentQuizQuestionCard
        key={currentId}
        question={current}
        lang={lang}
        rate={rate}
        solved={currentSolved}
        isPenalty={penaltyIdSet.has(currentId)}
        onSolved={() => onQuestionSolved(currentId)}
        onWrong={() => handleWrong(currentId)}
      />

      {/* Дальше — только когда текущий вопрос решён: штрафные нельзя обойти */}
      {currentSolved && !queueDone && (
        <button
          type="button"
          onClick={goNext}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-teal-500 py-3.5 text-sm font-black text-white transition hover:bg-teal-600"
        >
          Дальше →
        </button>
      )}
      {queueDone && (
        <div className="flex items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-black text-teal-800">
          <Check className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />
          Тест пройден — все вопросы верны!
        </div>
      )}
    </div>
  )
}

function ContentTableView({ block }: { block: TableLessonBlock }) {
  if (!block.headers.length && !block.rows.length) return null
  return (
    <div className="overflow-x-auto rounded-3xl border border-orange-100 bg-white shadow-sm">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="bg-teal-50 text-xs font-black uppercase tracking-wider text-teal-700">
            {block.headers.map((h, i) => (
              <th key={i} className="px-4 py-3">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-orange-100">
          {block.rows.map((row, ri) => (
            <tr key={ri} className="transition hover:bg-orange-50/50">
              {row.map((cell, ci) => (
                <td key={ci} className={`px-4 py-3 ${ci === 0 ? 'font-black text-gray-900' : 'font-semibold text-gray-700'}`}>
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

function ContentMediaView({ block, lang, rate }: { block: MediaLessonBlock; lang: string; rate: number }) {
  return (
    <div className="space-y-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
      {block.imageUrl?.trim() && (
        // Картинка — прямая ссылка Supabase Storage (публичный URL)
        <img src={block.imageUrl} alt={block.caption || 'Иллюстрация урока'} className="max-h-80 w-full rounded-2xl border border-orange-100 object-cover" />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm font-bold text-gray-700">{block.caption}</div>
        {(block.audioText.trim() || block.audioUrl) && (
          <AudioChip audioUrl={block.audioUrl} text={block.audioText} lang={lang} rate={rate} big />
        )}
      </div>
    </div>
  )
}

// ── Блок «Сборка слова из букв»: пул перемешанных букв, сборка кликами ─────────
// Без drag-and-drop — работает и на мобильных: клик по букве в пуле ставит её
// в следующую пустую клеточку, клик по букве в слове возвращает её в пул.
// Все буквы поставлены — мгновенная проверка: верно → зелёная подсветка +
// озвучка слова; неверно → слово «загорается» красным, трясётся и «Дальше»
// заблокирован, пока ученик не исправит (вернуть букву — клик или Backspace).
// Ещё и с клавиатуры: буква ставится по нажатию, Backspace стирает последнюю,
// пробел ставит пробел (для фраз из двух слов).
// Пул ВЫВОДИТСЯ из placedIds (никаких setState в эффектах): все плитки
// детерминированы для SSR, перемешивание включается только после гидратации.

interface LetterTile {
  id: string
  ch: string
}

/** Плитки слова: до гидратации — детерминированный порядок, после — перемешанный */
function tilesFor(letters: string[], seed: number, shuffled: boolean): LetterTile[] {
  const tiles = letters.map((ch, i) => ({ id: `${seed}:${i}:${ch}`, ch }))
  if (!shuffled) return tiles
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = tiles[i]
    tiles[i] = tiles[j]
    tiles[j] = tmp
  }
  return tiles
}

/** Пробел в плитках рисуем видимым символом ␣, иначе клетка выглядит пустой */
function tileLabel(ch: string): string {
  return ch === ' ' ? '␣' : ch
}

// ── Минимальные типы SpeechRecognition (не во всех TS-либах, и не во всех браузерах) ──
interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}
interface SpeechRecognitionResultLike {
  readonly length: number
  [index: number]: SpeechRecognitionAlternativeLike
  isFinal: boolean
}
interface SpeechRecognitionEventLike {
  readonly resultIndex: number
  readonly results: { readonly length: number; [index: number]: SpeechRecognitionResultLike }
}
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  continuous: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: unknown) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

/** Web Speech API поддерживается этим браузером? (Chrome/Edge/Safari 14.1+) */
function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

// ── Блок «Произношение»: слушай эталон → говори сам → мягкий вердикт ──────────
// Поток ученика: «Послушать» (mp3 автора или синтез речи) → «Говорить»
// (MediaRecorder, старт по клику, авто-стоп через 7 секунд) → «Послушать себя»
// (сравнить с эталоном на слух) → мягкая проверка через /api/pronunciation/check
// (транскрипт SpeechRecognition против эталона): «Отлично» / «Почти попал» /
// «Попробуй ещё раз». Жёстких нулей за акцент НЕТ: решение ученика — «Повторить»
// или «Дальше» (засчитывает блок). Браузер без распознавания → мягкий фолбэк
// на самопроверку. Сырые записи в базу НЕ сохраняются (blob-URL только в памяти).
const PRONUNCIATION_MAX_MS = 7000 // авто-стоп записи (3–7 секунд по запросу)

function PronunciationBlockView({
  block,
  rate,
  initialSolved = false,
  onSolvedChange,
}: {
  block: PronunciationBlock
  rate: number
  /** Страница уже пройдена (ученик вернулся) — сразу показываем успех */
  initialSolved?: boolean
  /** Сообщаем наверх: блок засчитан / сброшен — это блокирует «Дальше» страницы */
  onSolvedChange?: (solved: boolean) => void
}) {
  const target = block.targetText.trim()
  const [solvedBefore, setSolvedBefore] = useState(initialSolved)
  // idle → recording → recorded → verdict
  type Phase = 'idle' | 'recording' | 'recorded' | 'verdict'
  const [phase, setPhase] = useState<Phase>('idle')
  const [micError, setMicError] = useState('')
  const [recordedUrl, setRecordedUrl] = useState('')
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [checking, setChecking] = useState(false)
  const [verdict, setVerdict] = useState<{ status: 'great' | 'close' | 'retry'; message: string } | null>(null)
  const [noRecognition, setNoRecognition] = useState(false) // браузер без SpeechRecognition — самопроверка

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const altTranscriptsRef = useRef<string[]>([])
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const blobUrlRef = useRef('')

  const reportSolvedRef = useSyncedRef(onSolvedChange)
  useEffect(() => {
    reportSolvedRef.current?.(solvedBefore)
  }, [solvedBefore, reportSolvedRef])

  // Уборка blob-URL и таймеров при размонтировании
  useEffect(() => {
    return () => {
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current)
      if (tickTimerRef.current) clearInterval(tickTimerRef.current)
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      recognitionRef.current?.abort()
    }
  }, [])

  if (!target) return null

  // «Послушать»: mp3 автора, если есть, иначе синтез речи по целевому тексту
  const listen = () => {
    void playQuestionAudio({ audioUrl: block.audioUrl, audioText: target }, block.lang, rate)
  }

  const resetRecording = () => {
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
    blobUrlRef.current = ''
    setRecordedUrl('')
    setVerdict(null)
    setMicError('')
    setNoRecognition(false)
  }

  const startRecording = async () => {
    if (phase === 'recording' || !target) return
    resetRecording()
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Браузер не даёт доступ к микрофону (нужен HTTPS и современный браузер)')
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      // Формат: Chrome/Firefox — webm/opus, Safari — mp4; берём первый поддержанный
      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
      const mimeType = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
        ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m))
        : undefined
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorderRef.current = recorder
      chunksRef.current = []
      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        blobUrlRef.current = URL.createObjectURL(blob)
        setRecordedUrl(blobUrlRef.current)
        streamRef.current?.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        setPhase((p) => (p === 'recording' ? 'recorded' : p))
      }
      // Параллельно — распознавание речи (если браузер умеет): собираем альтернативы
      const SR = speechRecognitionCtor()
      altTranscriptsRef.current = []
      setNoRecognition(!SR)
      if (SR) {
        try {
          const sr = new SR()
          sr.lang = block.lang === 'es-ES' ? 'es-ES' : 'en-US'
          sr.interimResults = false
          sr.maxAlternatives = 5
          sr.continuous = false
          sr.onresult = (e) => {
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const result = e.results[i]
              for (let j = 0; j < result.length; j++) {
                const t = result[j]?.transcript?.trim()
                if (t && !altTranscriptsRef.current.includes(t)) altTranscriptsRef.current.push(t)
              }
            }
          }
          sr.onerror = () => {
            /* нет результата — ниже честный фолбэк */
          }
          recognitionRef.current = sr
          sr.start()
        } catch {
          setNoRecognition(true)
        }
      }
      recorder.start()
      setPhase('recording')
      setRecordSeconds(0)
      // Живой счётчик секунд + авто-стоп через 7 секунд
      if (tickTimerRef.current) clearInterval(tickTimerRef.current)
      tickTimerRef.current = setInterval(() => setRecordSeconds((s) => s + 1), 1000)
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current)
      stopTimerRef.current = setTimeout(() => stopRecording(), PRONUNCIATION_MAX_MS)
    } catch (e) {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      setMicError(e instanceof Error ? e.message : 'Микрофон недоступен')
      setPhase('idle')
    }
  }

  const stopRecording = () => {
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current)
      stopTimerRef.current = null
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current)
      tickTimerRef.current = null
    }
    try {
      recognitionRef.current?.stop()
    } catch {
      /* уже остановлено */
    }
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop()
    } else {
      setPhase((p) => (p === 'recording' ? 'recorded' : p))
    }
  }

  // Проверка записи: транскрипты SpeechRecognition → /api/pronunciation/check
  // → мягкий вердикт. Без распознавания — самопроверка («было похоже» / «ещё раз»).
  const checkRecording = async () => {
    if (checking) return
    const alts = altTranscriptsRef.current
    if (speechRecognitionCtor() && alts.length === 0) {
      // Распознавание есть, но ничего не услышало — не гоняем запрос впустую
      setVerdict({ status: 'retry', message: 'Тебя не услышали. Проверь микрофон, говори чуть ближе — и попробуй ещё раз.' })
      setPhase('verdict')
      return
    }
    if (!speechRecognitionCtor()) {
      setNoRecognition(true)
      setVerdict(null)
      setPhase('verdict')
      return
    }
    setChecking(true)
    try {
      const res = await fetch('/api/pronunciation/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetText: target, transcripts: alts, lang: block.lang, mode: block.mode }),
      })
      const data = (await res.json()) as { ok?: boolean; status?: 'great' | 'close' | 'retry'; message?: string }
      setVerdict({
        status: data.status ?? 'retry',
        message: data.message ?? 'Пока не похоже — послушай эталон и повтори ещё раз.',
      })
      setPhase('verdict')
    } catch {
      setVerdict({ status: 'retry', message: 'Проверка не удалась — но запись на месте: сравни с эталоном на слух.' })
      setPhase('verdict')
    } finally {
      setChecking(false)
    }
  }

  const resetAll = () => {
    resetRecording()
    altTranscriptsRef.current = []
    setPhase('idle')
  }

  // «Дальше»: ученик доволен — блок засчитан («Дальше» страницы откроется)
  const acceptSolved = () => {
    setSolvedBefore(true)
    setPhase('idle')
    resetRecording()
    altTranscriptsRef.current = []
  }

  const retryAgain = () => {
    setSolvedBefore(false)
    setPhase('idle')
    resetRecording()
    altTranscriptsRef.current = []
  }

  const verdictTone = verdict
    ? verdict.status === 'great'
      ? 'border-teal-200 bg-teal-50'
      : verdict.status === 'close'
        ? 'border-amber-200 bg-amber-50'
        : 'border-rose-200 bg-rose-50'
    : ''
  const verdictText = verdict ? (verdict.status === 'great' ? 'text-teal-900' : verdict.status === 'close' ? 'text-amber-900' : 'text-rose-900') : ''

  if (solvedBefore) {
    // Возврат на пройденную страницу: успех + возможность потренироваться заново
    return (
      <div className="space-y-4 rounded-3xl border-2 border-teal-300 bg-teal-50/30 p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-3 py-1 text-xs font-black uppercase tracking-wider text-teal-700">
            <span aria-hidden>🎙️</span> Произношение
          </span>
          <button
            type="button"
            onClick={retryAgain}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-cyan-200 bg-white px-3 py-1.5 text-xs font-black text-cyan-700 transition hover:bg-cyan-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Потренироваться снова
          </button>
        </div>
        <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3">
          <Check className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-teal-900">Произношение отработано!</div>
            <div className="text-xs font-semibold text-teal-700">
              {target}
              {block.translation.trim() ? ` — ${block.translation}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={listen}
            aria-label="Прослушать эталон"
            className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-teal-100 font-black text-teal-600 transition hover:bg-teal-200"
          >
            <Volume2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`space-y-4 rounded-3xl border-2 bg-white p-4 shadow-sm transition sm:p-5 ${
        verdict?.status === 'great' ? 'border-teal-300 bg-teal-50/30' : 'border-cyan-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-100 px-3 py-1 text-xs font-black uppercase tracking-wider text-cyan-700">
          <span aria-hidden>🎙️</span> Произношение · {block.mode === 'phrase' ? 'фраза' : 'слово'}
        </span>
      </div>

      {/* Эталон: картинка, текст, перевод, транскрипция, подсказка по артикуляции */}
      <div className="flex flex-wrap items-start gap-3">
        {block.imageUrl?.trim() && (
          <img src={block.imageUrl} alt={block.translation || target} className="h-24 w-24 shrink-0 rounded-2xl border border-cyan-100 bg-cyan-50 object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Повтори вслух</div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xl font-black leading-snug text-gray-900">{target}</span>
            <button
              type="button"
              onClick={listen}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-teal-500 px-3.5 py-2 text-xs font-black text-white shadow-sm transition hover:bg-teal-600"
              title="Послушать эталон"
            >
              <Volume2 className="h-4 w-4" aria-hidden /> Послушать
            </button>
          </div>
          {block.translation.trim() && <div className="mt-0.5 text-sm font-bold text-gray-600">{block.translation}</div>}
          {block.ipa.trim() && <div className="mt-0.5 text-sm font-semibold text-cyan-700">[{block.ipa.replace(/^\[+|\]+$/g, '')}]</div>}
          {block.hint.trim() && (
            <div className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">💡 {block.hint}</div>
          )}
        </div>
      </div>

      {/* Действия: Говорить (запись) / Остановить / Послушать себя / Проверить */}
      {phase !== 'recording' && (
        <div className="flex flex-wrap items-center gap-2">
          {(phase === 'idle' || phase === 'recorded' || phase === 'verdict') && (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-cyan-500 px-5 py-3 text-sm font-black text-white shadow-md shadow-cyan-200/60 transition hover:bg-cyan-600"
            >
              <Mic className="h-4 w-4" aria-hidden /> {phase === 'idle' ? 'Говорить' : 'Записать заново'}
            </button>
          )}
          {phase === 'recorded' && (
            <>
              {recordedUrl && (
                <button
                  type="button"
                  onClick={() => {
                    const audio = new Audio(recordedUrl)
                    void audio.play().catch(() => setMicError('Запись не заиграла — попробуй перезаписать'))
                  }}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-sm font-black text-cyan-700 transition hover:bg-cyan-100"
                >
                  <Play className="h-4 w-4" aria-hidden /> Послушать себя
                </button>
              )}
              {!noRecognition && (
                <button
                  type="button"
                  onClick={() => void checkRecording()}
                  disabled={checking}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#00B49D] px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-[#009682] disabled:opacity-60"
                >
                  {checking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                  Проверить
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Запись идёт: живой таймер + остановка */}
      {phase === 'recording' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-cyan-300 bg-cyan-50/70 px-4 py-3" role="status">
          <span className="relative grid h-9 w-9 place-items-center rounded-full bg-cyan-500 text-white" aria-hidden>
            <Mic className="h-4 w-4" />
            <span className="absolute inset-0 animate-ping rounded-full bg-cyan-400/60" />
          </span>
          <span className="text-sm font-black text-cyan-800">Говори! {recordSeconds} с…</span>
          <button
            type="button"
            onClick={stopRecording}
            className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-full bg-cyan-600 px-4 py-2 text-xs font-black text-white transition hover:bg-cyan-700"
          >
            <Square className="h-3.5 w-3.5" aria-hidden /> Остановить
          </button>
        </div>
      )}

      {/* Ошибка микрофона: честно объясняем и предлагаем самопроверку */}
      {micError && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3" role="alert">
          <span aria-hidden>🎤</span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-amber-900">Микрофон недоступен</div>
            <div className="text-xs font-semibold text-amber-800">{micError} Произнеси эталон вслух и оцени себя сам — это тоже тренировка.</div>
          </div>
        </div>
      )}

      {/* Самопроверка (браузер без распознавания речи): мягкий фолбэк */}
      {phase === 'verdict' && noRecognition && !verdict && (
        <div className="space-y-2.5 rounded-2xl border border-cyan-200 bg-cyan-50/60 px-4 py-3">
          <div className="text-sm font-black text-cyan-900">Сравни на слух</div>
          <div className="text-xs font-semibold text-cyan-800">
            Этот браузер не распознаёт речь — нажми «Послушать себя», потом «Послушать» эталон и сравни. Считаешь, что похоже? Засчитывай!
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={acceptSolved}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-teal-500 px-4 py-2 text-xs font-black text-white transition hover:bg-teal-600"
            >
              <Check className="h-3.5 w-3.5" aria-hidden /> Похоже — засчитать
            </button>
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-cyan-200 bg-white px-4 py-2 text-xs font-black text-cyan-700 transition hover:bg-cyan-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Записать заново
            </button>
          </div>
        </div>
      )}

      {/* Мягкий вердикт: Отлично / Почти попал / Попробуй ещё раз + Повторить и Дальше */}
      {phase === 'verdict' && verdict && (
        <div className={`space-y-2.5 rounded-2xl border px-4 py-3 ${verdictTone}`} role="status">
          <div className={`text-sm font-black ${verdictText}`}>
            {verdict.status === 'great' ? '🎉 Отлично!' : verdict.status === 'close' ? '👏 Почти попал!' : '💪 Попробуй ещё раз!'}
          </div>
          <div className={`text-xs font-semibold ${verdictText}`}>{verdict.message}</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-cyan-200 bg-white px-4 py-2 text-xs font-black text-cyan-700 transition hover:bg-cyan-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Повторить
            </button>
            <button
              type="button"
              onClick={acceptSolved}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-teal-500 px-4 py-2 text-xs font-black text-white transition hover:bg-teal-600"
            >
              <Check className="h-3.5 w-3.5" aria-hidden /> Дальше
            </button>
          </div>
        </div>
      )}

      <p className="text-xs font-semibold text-gray-400">
        Нажми «Говорить» и произнеси — запись длится до 7 секунд. «Послушать себя» сравнит твой голос с эталоном. Никаких нулей за акцент — решаешь сам: «Повторить» или «Дальше».
      </p>
    </div>
  )
}

function WordAssemblyView({
  block,
  lang,
  rate,
  initialSolved = false,
  onSolvedChange,
  onWrong,
}: {
  block: WordAssemblyBlock
  lang: string
  rate: number
  /** Страница уже пройдена (ученик вернулся к решённой сборке) — сразу показываем успех */
  initialSolved?: boolean
  /** Сообщаем наверх: слово собрано верно / сброшено — это блокирует «Дальше» страницы */
  onSolvedChange?: (solved: boolean) => void
  /** Полная неверная сборка — ошибка уходит в прогресс юнита */
  onWrong?: () => void
}) {
  const mounted = useMounted()
  const soundOn = usePlayer((s) => s.settings.sound)
  const word = block.word.trim()
  const targetLetters = useMemo(() => word.split(''), [word])

  // seed — «Собрать заново»: новая генерация плиток с новыми id (старые
  // placedIds не совпадут и автоматически очистятся)
  const [seed, setSeed] = useState(0)
  const allTiles = useMemo(() => tilesFor(targetLetters, seed, mounted), [targetLetters, seed, mounted])
  const [placedIds, setPlacedIds] = useState<string[]>([])
  // Возвращение на уже пройденную страницу: стартуем сразу в состоянии «успех»
  const [solvedBefore, setSolvedBefore] = useState(initialSolved)
  // Слово набрано целиком, но неверно: красное состояние висит, пока ученик не исправит
  const [wrongState, setWrongState] = useState(false)
  // Счётчик неудачных попыток — перезапускает анимацию тряски
  const [wrongTick, setWrongTick] = useState(0)

  const placed = placedIds.flatMap((id) => {
    const t = allTiles.find((x) => x.id === id)
    return t ? [t] : []
  })
  const pool = allTiles.filter((t) => !placedIds.includes(t.id))

  const solved =
    solvedBefore ||
    (targetLetters.length > 0 && placed.length === targetLetters.length && placed.map((t) => t.ch).join('') === word)

  // Сообщаем наверх о смене состояния (реф — чтобы не пересоздавать эффект)
  const reportSolvedRef = useSyncedRef(onSolvedChange)
  useEffect(() => {
    reportSolvedRef.current?.(solved)
  }, [solved, reportSolvedRef])

  const pickFromPool = (tile: LetterTile) => {
    if (solved) return
    const nextIds = [...placedIds, tile.id]
    const nextPlaced = nextIds.flatMap((id) => {
      const t = allTiles.find((x) => x.id === id)
      return t ? [t] : []
    })
    setPlacedIds(nextIds)
    if (nextPlaced.length === targetLetters.length) {
      const guess = nextPlaced.map((t) => t.ch).join('')
      if (guess === word) {
        setWrongState(false)
        setSolvedBefore(true)
        playQuestionAudio({ audioUrl: block.audioUrl, audioText: word }, lang, rate)
      } else {
        setWrongState(true)
        setWrongTick((n) => n + 1)
        if (soundOn) sfx.wrong()
        onWrong?.()
      }
    } else {
      setWrongState(false)
    }
  }

  const putBack = (idx: number) => {
    if (solved) return
    const tile = placed[idx]
    if (!tile) return
    setWrongState(false)
    setPlacedIds(placedIds.filter((id) => id !== tile.id))
  }

  // Backspace: убрать последнюю поставленную букву
  const putBackLast = () => {
    if (placedIds.length > 0) putBack(placedIds.length - 1)
  }

  const reset = () => {
    setWrongState(false)
    setSolvedBefore(false)
    setSeed((s) => s + 1)
    setPlacedIds([])
  }

  // ── Клавиатура: буква — поставить из пула, Backspace — стереть последнюю,
  // пробел — поставить пробел (в словах-фразах). Слушаем window: реф держит
  // свежие обработчики, сам слушатель навешивается один раз на весь монтаж.
  const actionsRef = useSyncedRef({ solved, pool, pickFromPool, putBackLast })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = actionsRef.current
      if (a.solved) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Backspace') {
        e.preventDefault()
        a.putBackLast()
        return
      }
      if (e.key === ' ' || e.code === 'Space') {
        const spaceTile = a.pool.find((t) => t.ch === ' ')
        if (!spaceTile) return // пробелов в слове нет — оставляем прокрутку страницы
        e.preventDefault()
        a.pickFromPool(spaceTile)
        return
      }
      if (e.key.length === 1) {
        const ch = e.key.toLowerCase()
        const tile = a.pool.find((t) => t.ch.toLowerCase() === ch)
        if (tile) {
          e.preventDefault()
          a.pickFromPool(tile)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [actionsRef])

  if (!word) return null

  const nextSlot = placed.length
  const filledWrong = wrongState && !solved
  const hasSpace = targetLetters.includes(' ')

  return (
    <div
      className={`space-y-4 rounded-3xl border-2 bg-white p-4 shadow-sm transition sm:p-5 ${
        solved ? 'border-teal-300 bg-teal-50/30' : filledWrong ? 'border-red-300 bg-red-50/40' : 'border-violet-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider ${
            solved ? 'bg-teal-100 text-teal-700' : filledWrong ? 'bg-red-100 text-red-700' : 'bg-violet-100 text-violet-700'
          }`}
        >
          <span aria-hidden>🧩</span> Сборка слова
        </span>
        {solved && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-violet-200 bg-white px-3 py-1.5 text-xs font-black text-violet-700 transition hover:bg-violet-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Собрать заново
          </button>
        )}
      </div>

      {/* Подсказка: картинка + перевод (спойлеров нет — это подсказка к сборке) */}
      <div className="flex flex-wrap items-center gap-3">
        {block.imageUrl?.trim() && (
          <img src={block.imageUrl} alt={block.hint || word} className="h-24 w-24 shrink-0 rounded-2xl border border-violet-100 bg-violet-50 object-cover" />
        )}
        {block.hint.trim() && (
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Соберите слово</div>
            <div className="text-lg font-black leading-snug text-gray-900">{block.hint}</div>
          </div>
        )}
      </div>

      {/* Клеточки слова: клик по установленной букве возвращает её в пул.
          При неверной сборке клетки краснеют и трясутся (key по wrongTick) */}
      <div
        key={filledWrong ? `slots-w${wrongTick}` : 'slots'}
        className={`flex flex-wrap gap-2 ${filledWrong ? 'broccoli-shake' : ''}`}
        role="group"
        aria-label="Клеточки слова"
      >
        {targetLetters.map((_, i) => {
          // Вернулись на пройденную страницу (placedIds пуст) — показываем слово сразу
          const tile = i < nextSlot ? placed[i] : solved ? { id: `auto-${i}`, ch: targetLetters[i] } : null
          const isNext = i === nextSlot && !solved
          if (tile) {
            return (
              <button
                key={`slot-${i}`}
                type="button"
                onClick={() => putBack(i)}
                disabled={solved}
                title="Кликните, чтобы вернуть букву в пул"
                aria-label={tile.ch === ' ' ? 'Пробел — вернуть в пул' : `Буква ${tile.ch} — вернуть в пул`}
                className={`grid h-12 w-11 place-items-center rounded-xl border-2 text-xl font-black uppercase transition ${
                  solved
                    ? 'cursor-default border-teal-300 bg-teal-500 text-white'
                    : filledWrong
                      ? 'cursor-pointer border-red-300 bg-red-50 text-gray-900 hover:border-red-400 hover:bg-red-100'
                      : 'cursor-pointer border-teal-200 bg-teal-50 text-gray-900 hover:border-red-300 hover:bg-red-50'
                }`}
              >
                {tileLabel(tile.ch)}
              </button>
            )
          }
          return (
            <div
              key={`slot-${i}`}
              aria-hidden
              className={`grid h-12 w-11 place-items-center rounded-xl border-2 border-dashed text-xl font-black ${
                isNext && !filledWrong ? 'border-teal-300 bg-teal-50/60 text-teal-400' : 'border-gray-200 bg-gray-50/60 text-gray-300'
              }`}
            >
              ?
            </div>
          )
        })}
      </div>

      {/* Пул перемешанных букв (в решённой сборке не нужен) */}
      {!solved && (
        <div className="flex min-h-[3.5rem] flex-wrap items-center gap-2 rounded-2xl bg-violet-50/70 p-3" aria-label="Пул букв">
          {pool.length === 0 && (
            <span className={`text-xs font-semibold ${filledWrong ? 'text-red-500' : 'text-gray-400'}`}>
              {filledWrong ? 'Не то слово — верните буквы и попробуйте ещё!' : 'Буквы закончились — проверьте порядок'}
            </span>
          )}
          {pool.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => pickFromPool(tile)}
              title={tile.ch === ' ' ? 'Пробел (или клавиша пробела)' : `Буква ${tile.ch.toUpperCase()} (или клавиша на клавиатуре)`}
              aria-label={tile.ch === ' ' ? 'Пробел' : `Буква ${tile.ch}`}
              className="grid h-12 w-11 cursor-pointer place-items-center rounded-xl border-2 border-violet-200 bg-white text-xl font-black uppercase text-gray-900 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-400 hover:bg-violet-50"
            >
              {tileLabel(tile.ch)}
            </button>
          ))}
        </div>
      )}

      {/* Ошибка: красный баннер висит, пока слово не исправят */}
      {filledWrong && (
        <div
          key={`wrong-b${wrongTick}`}
          className="broccoli-shake flex items-center gap-2.5 rounded-2xl border border-red-300 bg-red-50 px-4 py-3"
          role="alert"
        >
          <X className="h-5 w-5 shrink-0 text-red-500" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-red-700">Слово собрано неверно!</div>
            <div className="text-xs font-semibold text-red-600">Верните буквы (клик или Backspace) и попробуйте ещё раз — «Дальше» откроется, когда слово будет верным.</div>
          </div>
        </div>
      )}

      {/* Успех: зелёная галочка + озвучка */}
      {solved && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3">
          <Check className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-teal-900">Слово собрано верно!</div>
            <div className="text-xs font-semibold text-teal-700">
              {word}{block.hint.trim() ? ` — ${block.hint}` : ''}
            </div>
          </div>
          <AudioChip audioUrl={block.audioUrl} text={word} lang={lang} rate={rate} />
        </div>
      )}

      {!solved && (
        <p className="text-xs font-semibold text-gray-400">
          Кликните буквы в нужном порядке или наберите их на клавиатуре{hasSpace ? ' (пробел — клавиша пробела)' : ''}. Backspace стирает букву. Ошиблись — кликните букву в слове, чтобы вернуть её.
        </p>
      )}
    </div>
  )
}

// ── Блок «Ввод слова вручную»: ученик печатает ответ ЦЕЛИКОМ на клавиатуре ────
// Засчитывается любой из принятых вариантов (эталон word + variants) без учёта
// регистра/пунктуации: «run» и «to run» оба верны. Верно → зелёная подсветка +
// озвучка; неверно → красная плашка и «Дальше» заблокирован, пока не исправит.
function TypingView({
  block,
  lang,
  rate,
  initialSolved = false,
  onSolvedChange,
  onWrong,
}: {
  block: TypingBlock
  lang: string
  rate: number
  /** Страница уже пройдена (ученик вернулся к решённому вводу) — сразу успех */
  initialSolved?: boolean
  /** Сообщаем наверх: слово введено верно / сброшено — это блокирует «Дальше» страницы */
  onSolvedChange?: (solved: boolean) => void
  /** Неверный ввод — ошибка уходит в прогресс юнита и в очередь штрафных */
  onWrong?: () => void
}) {
  const soundOn = usePlayer((s) => s.settings.sound)
  // Эталон для озвучки: слово, а если пусто — первый принятый вариант
  const word = block.word.trim() || block.variants.find((v) => v.trim())?.trim() || ''
  const [typed, setTyped] = useState('')
  const [solvedBefore, setSolvedBefore] = useState(initialSolved)
  const [wrongState, setWrongState] = useState(false)

  const solved = solvedBefore

  const reportRef = useSyncedRef(onSolvedChange)
  useEffect(() => {
    reportRef.current?.(solved)
  }, [solved, reportRef])

  const check = () => {
    if (solved || !typed.trim()) return
    if (typingIsCorrect(block, typed)) {
      setWrongState(false)
      setSolvedBefore(true)
      playQuestionAudio({ audioUrl: block.audioUrl, audioText: word }, lang, rate)
    } else {
      setWrongState(true)
      if (soundOn) sfx.wrong()
      onWrong?.()
    }
  }

  if (!word) return null
  const acceptedCount = typingAcceptedAnswers(block).length

  return (
    <div
      className={`space-y-4 rounded-3xl border-2 bg-white p-4 shadow-sm transition sm:p-5 ${
        solved ? 'border-teal-300 bg-teal-50/30' : wrongState ? 'border-red-300 bg-red-50/40' : 'border-emerald-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider ${
            solved ? 'bg-teal-100 text-teal-700' : wrongState ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
          }`}
        >
          <span aria-hidden>⌨️</span> Введите слово
        </span>
      </div>

      {/* Подсказка: картинка + перевод */}
      <div className="flex flex-wrap items-center gap-3">
        {block.imageUrl?.trim() && (
          <img src={block.imageUrl} alt={block.hint || word} className="h-24 w-24 shrink-0 rounded-2xl border border-emerald-100 bg-emerald-50 object-cover" />
        )}
        {block.hint.trim() && (
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Напишите на изучаемом языке</div>
            <div className="text-lg font-black leading-snug text-gray-900">{block.hint}</div>
          </div>
        )}
      </div>

      {!solved && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setWrongState(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                check()
              }
            }}
            placeholder="Введите слово целиком…"
            aria-label="Ответ"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="h-12 flex-1 rounded-2xl border-2 border-emerald-200 bg-white px-4 text-[15px] font-black tracking-wide text-gray-800 outline-none transition focus:border-teal-400"
          />
          <button
            type="button"
            onClick={check}
            disabled={!typed.trim()}
            className="h-12 shrink-0 cursor-pointer rounded-2xl bg-teal-500 px-6 text-sm font-black text-white transition hover:bg-teal-600 disabled:opacity-40"
          >
            Проверить
          </button>
        </div>
      )}

      {/* Верно: зелёная плашка + озвучка */}
      {solved && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3">
          <Check className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-teal-900">Верно!</div>
            <div className="text-xs font-semibold text-teal-700">{word}</div>
          </div>
          <AudioChip audioUrl={block.audioUrl} text={word} lang={lang} rate={rate} />
        </div>
      )}

      {/* Ошибка: красная плашка висит, пока не исправят */}
      {wrongState && !solved && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-red-300 bg-red-50 px-4 py-3" role="alert">
          <X className="h-5 w-5 shrink-0 text-red-500" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-red-700">Пока не то — попробуйте ещё раз!</div>
            <div className="text-xs font-semibold text-red-600">Регистр и пунктуация не важны. «Дальше» откроется, когда слово будет введено верно.</div>
          </div>
        </div>
      )}

      {!solved && (
        <p className="text-xs font-semibold text-gray-400">
          Регистр и пунктуация не важны{acceptedCount > 1 ? ' — примется любой из вариантов учителя' : ''}.
        </p>
      )}
    </div>
  )
}

// ── Блок «Диктант»: слушай и пиши ─────────────────────────────────────────────
// Ученик слушает аудио (mp3 автора или синтез речи по тексту эталона) столько
// раз, сколько нужно, и записывает услышанное. Проверка МЯГКАЯ (dictationIsCorrect):
// регистр/пунктуация не важны, сокращения равны полным формам (i'm = i am), одна
// опечатка в длинном слове прощается. Верно — зелёная плашка + эталон; неверно —
// красная (ученик слушает ещё и исправляет; «Дальше» откроется верным ответом).
function DictationView({
  block,
  lang,
  rate,
  initialSolved = false,
  onSolvedChange,
  onWrong,
}: {
  block: DictationBlock
  lang: string
  rate: number
  /** Страница уже пройдена (ученик вернулся к решённому диктанту) — сразу успех */
  initialSolved?: boolean
  /** Сообщаем наверх: диктант записан верно / сброшен — это блокирует «Дальше» страницы */
  onSolvedChange?: (solved: boolean) => void
  /** Неверная запись — ошибка уходит в прогресс юнита и в очередь штрафных */
  onWrong?: () => void
}) {
  const soundOn = usePlayer((s) => s.settings.sound)
  const [typed, setTyped] = useState('')
  const [solvedBefore, setSolvedBefore] = useState(initialSolved)
  const [wrongState, setWrongState] = useState(false)
  const [revealed, setRevealed] = useState(false) // «Показать эталон» после нескольких неудач не блокируем — но честно помечаем

  const solved = solvedBefore
  const text = block.text.trim()

  const reportRef = useSyncedRef(onSolvedChange)
  useEffect(() => {
    reportRef.current?.(solved)
  }, [solved, reportRef])

  const listen = () => {
    // mp3 автора или синтез речи по эталону (язык блока важнее языка курса)
    playQuestionAudio({ audioUrl: block.audioUrl, audioText: text }, block.lang.trim() || lang, rate)
  }

  const check = () => {
    if (solved || !typed.trim()) return
    if (dictationIsCorrect(block, typed)) {
      setWrongState(false)
      setSolvedBefore(true)
    } else {
      setWrongState(true)
      if (soundOn) sfx.wrong()
      onWrong?.()
    }
  }

  if (!text) return null

  return (
    <div
      className={`space-y-4 rounded-3xl border-2 bg-white p-4 shadow-sm transition sm:p-5 ${
        solved ? 'border-teal-300 bg-teal-50/30' : wrongState ? 'border-red-300 bg-red-50/40' : 'border-emerald-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider ${
            solved ? 'bg-teal-100 text-teal-700' : wrongState ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
          }`}
        >
          <span aria-hidden>🎧</span> Диктант — слушай и пиши
        </span>
        <AudioChip audioUrl={block.audioUrl} text={text} lang={block.lang.trim() || lang} rate={rate} />
      </div>

      {/* Картинка-контекст + подсказка */}
      <div className="flex flex-wrap items-center gap-3">
        {block.imageUrl?.trim() && (
          <img src={block.imageUrl} alt={block.hint || 'Диктант'} className="h-24 w-24 shrink-0 rounded-2xl border border-emerald-100 bg-emerald-50 object-cover" />
        )}
        {block.hint.trim() && (
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Подсказка</div>
            <div className="text-lg font-black leading-snug text-gray-900">{block.hint}</div>
          </div>
        )}
      </div>

      {/* Большая кнопка «Прослушать»: основной режим диктанта — слушать снова и снова */}
      {!solved && (
        <button
          type="button"
          onClick={listen}
          className="mx-auto flex h-14 w-full max-w-sm cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-emerald-500 px-6 text-sm font-black text-white shadow-md shadow-emerald-200/60 transition hover:bg-emerald-600"
        >
          <Volume2 className="h-5 w-5" aria-hidden />
          Прослушать{wrongState ? ' ещё раз' : ''}
        </button>
      )}

      {!solved && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <textarea
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setWrongState(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                check()
              }
            }}
            placeholder="Запиши то, что услышал…"
            aria-label="Твой диктант"
            rows={2}
            className="min-h-12 flex-1 resize-y rounded-2xl border-2 border-emerald-200 bg-white px-4 py-3 text-[15px] font-bold text-gray-800 outline-none transition focus:border-teal-400"
          />
          <button
            type="button"
            onClick={check}
            disabled={!typed.trim()}
            className="h-12 shrink-0 cursor-pointer rounded-2xl bg-teal-500 px-6 text-sm font-black text-white transition hover:bg-teal-600 disabled:opacity-40 sm:mt-0"
          >
            Проверить
          </button>
        </div>
      )}

      {/* Верно: зелёная плашка + эталон + озвучка */}
      {solved && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3">
          <Check className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-teal-900">Верно записано!</div>
            <div className="text-xs font-semibold text-teal-700">{text}</div>
          </div>
          <AudioChip audioUrl={block.audioUrl} text={text} lang={block.lang.trim() || lang} rate={rate} />
        </div>
      )}

      {/* Ошибка: красная плашка висит, пока не исправят */}
      {wrongState && !solved && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-red-300 bg-red-50 px-4 py-3" role="alert">
          <X className="h-5 w-5 shrink-0 text-red-500" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-black text-red-700">Пока не то — послушай ещё раз и исправь!</div>
            <div className="text-xs font-semibold text-red-600">Регистр, пунктуация и форма не важны: «i’m» и «i am» — одинаково верно. Одна опечатка в длинном слове простится.</div>
          </div>
        </div>
      )}

      {!solved && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-gray-400">
            Слушай столько раз, сколько нужно. Сокращения можно писать и полностью: «i’m» = «i am».
          </p>
          {wrongState && (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="text-xs font-bold text-gray-400 underline-offset-2 transition hover:text-gray-600 hover:underline"
            >
              Показать эталон
            </button>
          )}
        </div>
      )}
      {revealed && !solved && (
        <p className="rounded-2xl bg-gray-50 px-4 py-2.5 text-sm font-bold text-gray-600">
          Эталон: <span className="font-black text-gray-900">{text}</span> — исправь запись и проверь ещё раз.
        </p>
      )}
    </div>
  )
}

// ── Блок «Сопоставление»: соединить пары ────────────────────────────────────
// Слева — пары в порядке учителя, справа — те же варианты ПЕРЕМЕШАНЫ.
// Тап слева выбирает вариант, тап справа проверяет пару: верная — зелёная и
// блокируется, неверная — красная вспышка (ошибка → очередь штрафных).
// Все пары соединены — задание решено.
function MatchingView({
  block,
  initialSolved = false,
  onSolvedChange,
  onWrong,
}: {
  block: MatchingBlock
  initialSolved?: boolean
  onSolvedChange?: (solved: boolean) => void
  onWrong?: () => void
}) {
  const soundOn = usePlayer((s) => s.settings.sound)
  const pairs = useMemo(() => block.pairs.filter((p) => p.left.trim() && p.right.trim()), [block.pairs])

  // Перемешанная правая колонка — ЧИСТАЯ производная, зависящая от СОДЕРЖАНИЯ
  // пар (строковый ключ), а не от ссылки на объект: раньше родитель пересоздавал
  // объект блока на каждый рендер, ключ useMemo менялся и правая колонка
  // «прыгала» при каждом клике (запрос: «зачем ты прогаешь туда сюда — пусть
  // будет перемешано случайно и стоит на месте»). Теперь перемешано ОДИН раз;
  // новый порядок только по кнопке «Заново» (nonce) или смене пар учителем.
  const [shuffleNonce, setShuffleNonce] = useState(0)
  const pairsKey = useMemo(() => pairs.map((p) => `${p.id}:${p.left}:${p.right}`).join('|'), [pairs])
  const shuffledRight = useMemo(() => {
    const arr = [...pairs]
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairsKey, shuffleNonce])
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null)
  const [matched, setMatched] = useState<Set<string>>(new Set()) // id пары (left id)
  const [wrongFlash, setWrongFlash] = useState<{ left: string | null; right: string | null } | null>(null)
  const [solvedBefore, setSolvedBefore] = useState(initialSolved)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  // «Заново»: перемешать правую колонку заново и сбросить ход (клик-обработчик,
  // не эффект — setState здесь разрешён)
  const reshuffle = () => {
    setShuffleNonce((n) => n + 1)
    setSelectedLeft(null)
    setMatched(new Set())
    setWrongFlash(null)
  }

  // Решено: учитель пометил ранее ИЛИ все пары соединены (every — чтобы
  // несуществующие id удалённых пар не считались за решённые)
  const solved = solvedBefore || (pairs.length >= 2 && pairs.every((p) => matched.has(p.id)))

  const reportRef = useSyncedRef(onSolvedChange)
  useEffect(() => {
    reportRef.current?.(solved)
  }, [solved, reportRef])

  const tryMatch = (rightId: string) => {
    if (!selectedLeft || solved) return
    if (rightId === selectedLeft) {
      // Верная пара: блокируем зелёным
      const nextMatched = new Set(matched)
      nextMatched.add(rightId)
      setMatched(nextMatched)
      setSelectedLeft(null)
      setWrongFlash(null)
      if (soundOn) sfx.correct()
      if (nextMatched.size === pairs.length) setSolvedBefore(true)
    } else {
      // Неверная пара: красная вспышка на обоих вариантах
      setWrongFlash({ left: selectedLeft, right: rightId })
      if (soundOn) sfx.wrong()
      onWrong?.()
      if (flashTimer.current) clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => {
        setWrongFlash(null)
        setSelectedLeft(null)
      }, 700)
    }
  }

  if (pairs.length < 2) return null

  const cellCls = (id: string, side: 'left' | 'right') => {
    const isMatched = matched.has(id)
    const isWrong = wrongFlash && (side === 'left' ? wrongFlash.left === id : wrongFlash.right === id)
    const isSelected = side === 'left' && selectedLeft === id
    if (isWrong) return 'border-red-400 bg-red-500 text-white shadow-md'
    if (isMatched) return 'border-emerald-300 bg-emerald-50 text-emerald-700'
    if (isSelected) return 'border-teal-400 bg-teal-500 text-white shadow-md'
    return 'border-[#EFECE6] bg-white text-gray-800 hover:border-teal-300 hover:bg-[#FAF6EC]/60'
  }

  return (
    <div
      className={`space-y-4 rounded-3xl border-2 bg-white p-4 shadow-sm transition sm:p-5 ${
        solved ? 'border-teal-300 bg-teal-50/30' : 'border-fuchsia-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wider ${
            solved ? 'bg-teal-100 text-teal-700' : 'bg-fuchsia-100 text-fuchsia-700'
          }`}
        >
          <Link2 className="h-3.5 w-3.5" aria-hidden /> Сопоставление
        </span>
        {!solved && (
          <button
            type="button"
            onClick={reshuffle}
            className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-500 transition hover:bg-gray-200"
            title="Перемешать правую колонку и начать заново"
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden /> Заново
          </button>
        )}
      </div>

      {block.hint.trim() && !solved && (
        <div className="rounded-2xl bg-fuchsia-50/60 px-4 py-2.5 text-sm font-black text-fuchsia-900">{block.hint}</div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {/* Левая колонка: в порядке учителя */}
        <div className="space-y-2 sm:space-y-3" role="group" aria-label="Левая колонка">
          {pairs.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                if (matched.has(p.id) || solved) return
                setSelectedLeft(p.id)
                setWrongFlash(null)
              }}
              disabled={solved || matched.has(p.id)}
              aria-pressed={selectedLeft === p.id}
              className={`flex min-h-14 w-full items-center gap-2 rounded-2xl border-2 px-3 py-2.5 text-left text-[14px] font-bold transition-all duration-150 disabled:cursor-default ${cellCls(p.id, 'left')}`}
            >
              <span className="min-w-0 flex-1 break-words">{p.left}</span>
              {matched.has(p.id) && <Check className="h-4 w-4 shrink-0" aria-hidden />}
            </button>
          ))}
        </div>
        {/* Правая колонка: перемешана */}
        <div className="space-y-2 sm:space-y-3" role="group" aria-label="Правая колонка (перемешана)">
          {shuffledRight.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => tryMatch(p.id)}
              disabled={solved || matched.has(p.id)}
              className={`flex min-h-14 w-full items-center gap-2 rounded-2xl border-2 px-3 py-2.5 text-left text-[14px] font-bold transition-all duration-150 disabled:cursor-default ${cellCls(p.id, 'right')}`}
            >
              <span className="min-w-0 flex-1 break-words">{p.right}</span>
              {matched.has(p.id) && <Check className="h-4 w-4 shrink-0" aria-hidden />}
            </button>
          ))}
        </div>
      </div>

      {solved ? (
        <div className="flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3">
          <Check className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
          <div className="text-sm font-black text-teal-900">Все пары соединены верно!</div>
        </div>
      ) : (
        <p className="text-xs font-semibold text-gray-400">
          Тапни вариант слева, затем его пару справа. Неверная пара мигнёт красным — попробуй другую.
        </p>
      )}
    </div>
  )
}

// ── Блок «Бесконечный тренажер»: выбор тем → бесконечный цикл вопросов ─────────
// Клик по варианту — мгновенная проверка (без «Проверить»/«Далее»), через
// 0.6–1 с автоматически показывается следующий вопрос; вопросы кончились —
// массив перемешивается заново. Внизу экрана — фиксированная статистика,
// кнопка «Завершить тренировку» возвращает ученика к обычному виду урока.

function shuffleItems(items: DrillItem[]): DrillItem[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

const DRILL_BLANK_RE = /_{2,}|\.{3}|…/

function InfiniteDrillView({ block }: { block: InfiniteDrillBlock; lang: string; rate: number }) {
  const answerable = useMemo(() => block.items.filter(drillItemAnswerable), [block.items])
  const topics = useMemo(() => drillTopics(answerable), [answerable])

  const [stage, setStage] = useState<'setup' | 'drill'>('setup')
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(new Set())
  const [queue, setQueue] = useState<DrillItem[]>([])
  const [qIdx, setQIdx] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)
  const [stats, setStats] = useState({ right: 0, wrong: 0 })
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  if (answerable.length === 0) return null

  const toggleTopic = (t: string) => {
    setSelectedTopics((prev) => {
      const next = new Set(prev)
      if (next.has(t)) next.delete(t)
      else next.add(t)
      return next
    })
  }

  const startDrill = () => {
    const chosen = topics.length === 0 ? answerable : answerable.filter((it) => selectedTopics.has(it.topic.trim()))
    setQueue(shuffleItems(chosen))
    setQIdx(0)
    setPicked(null)
    setStats({ right: 0, wrong: 0 })
    setStage('drill')
  }

  const finishDrill = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    setStage('setup')
    setPicked(null)
    setQIdx(0)
  }

  if (stage === 'setup') {
    return (
      <div className="space-y-3 rounded-3xl border-2 border-yellow-200 bg-gradient-to-b from-yellow-50/80 to-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-yellow-100 px-3 py-1 text-xs font-black uppercase tracking-wider text-yellow-800">
            <span aria-hidden>⚡</span> Тренажер
          </span>
          <h3 className="font-black text-gray-900">{block.title.trim() || 'Бесконечный тренажер'}</h3>
        </div>
        <p className="text-sm font-semibold text-gray-500">
          {topics.length > 0
            ? 'Выберите одну или несколько тем — вопросы пойдут бесконечным циклом, пока вы не нажмёте «Завершить тренировку».'
            : 'Темы не заданы — вопросы пойдут бесконечным циклом по всем карточкам, пока вы не нажмёте «Завершить тренировку».'}
        </p>

        {topics.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Темы тренировки">
            {topics.map((t) => {
              const on = selectedTopics.has(t)
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTopic(t)}
                  className={`cursor-pointer rounded-full border-2 px-4 py-2 text-sm font-bold transition ${
                    on ? 'border-teal-400 bg-teal-500 text-white shadow-sm' : 'border-[#EFECE6] bg-white text-gray-700 hover:border-teal-300 hover:bg-teal-50'
                  }`}
                >
                  {t}
                </button>
              )
            })}
          </div>
        )}

        <button
          type="button"
          onClick={startDrill}
          disabled={topics.length > 0 && selectedTopics.size === 0}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-teal-500 py-3.5 text-sm font-black text-white transition hover:bg-teal-600 disabled:cursor-default disabled:opacity-40"
        >
          ⚡ Начать тренировку
        </button>
        {topics.length > 0 && selectedTopics.size === 0 && <p className="text-xs font-semibold text-gray-400">Выберите хотя бы одну тему</p>}
      </div>
    )
  }

  // ── Этап 2: бесконечный цикл вопросов ──
  const safeIdx = Math.min(qIdx, Math.max(0, queue.length - 1))
  const current = queue[safeIdx]
  if (!current) {
    // Страховка: очередь пуста — возвращаемся к выбору тем
    return null
  }

  const answered = picked !== null
  const pickedIsRight = picked !== null && looseEquals(picked, current.correct)
  const options = current.options.map((o) => o.trim()).filter(Boolean)

  const advance = () => {
    setPicked(null)
    if (safeIdx + 1 >= queue.length) {
      // Вопросы кончились — перемешиваем заново (бесконечный цикл);
      // стараемся не показывать только что отвеченный вопрос первым
      let next = shuffleItems(queue)
      if (queue.length > 1 && next[0].id === current.id) next = shuffleItems(queue)
      setQueue(next)
      setQIdx(0)
    } else {
      setQIdx(safeIdx + 1)
    }
  }

  const pick = (opt: string) => {
    if (answered) return
    setPicked(opt)
    const right = looseEquals(opt, current.correct)
    setStats((s) => (right ? { ...s, right: s.right + 1 } : { ...s, wrong: s.wrong + 1 }))
    // Никаких «Проверить»/«Далее»: через мгновение — следующий вопрос
    timerRef.current = setTimeout(advance, right ? 650 : 1000)
  }

  // Предложение с пропуском: части до и после «___»
  const parts = DRILL_BLANK_RE.test(current.sentence) ? current.sentence.split(DRILL_BLANK_RE) : [current.sentence, '']
  const before = (parts[0] ?? '').trim()
  const after = (parts.slice(1).join(' ') ?? '').trim()

  return (
    <>
      <div className="space-y-4 rounded-3xl border-2 border-yellow-200 bg-gradient-to-b from-yellow-50/80 to-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-yellow-100 px-3 py-1 text-xs font-black uppercase tracking-wider text-yellow-800">
            <span aria-hidden>⚡</span> {block.title.trim() || 'Тренажер'} · вопрос {safeIdx + 1}
          </span>
          {current.topic.trim() && <span className="rounded-full border border-[#EFECE6] bg-white px-3 py-1 text-xs font-bold text-teal-700">{current.topic}</span>}
        </div>

        {/* Предложение с пропуском + вставленный ответ */}
        <p className="text-lg font-black leading-relaxed text-gray-900">
          {before}{' '}
          <span
            className={`inline-block min-w-[64px] rounded-lg border-2 px-2 py-0.5 text-center align-baseline ${
              answered ? (pickedIsRight ? 'border-teal-300 bg-teal-50 text-teal-700' : 'border-teal-300 bg-teal-50 text-teal-700') : 'border-yellow-300 bg-white text-yellow-500'
            }`}
          >
            {answered ? current.correct : '?'}
          </span>{' '}
          {after}
        </p>

        {/* Варианты ответа: клик — мгновенная проверка */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="group" aria-label="Варианты ответа">
          {options.map((opt) => {
            const isCorrect = looseEquals(opt, current.correct)
            const isPicked = picked === opt
            let style = 'border-orange-100 bg-white text-gray-800 hover:border-teal-300 hover:bg-teal-50'
            if (answered) {
              if (isCorrect) style = 'border-teal-400 bg-teal-500 text-white font-black shadow-sm'
              else if (isPicked) style = 'border-red-400 bg-red-500 text-white shadow-sm'
              else style = 'border-gray-100 bg-gray-50 text-gray-400 opacity-70'
            }
            return (
              <button
                key={opt}
                type="button"
                disabled={answered}
                onClick={() => pick(opt)}
                className={`cursor-pointer rounded-2xl border-2 px-4 py-3.5 text-center text-[15px] font-bold transition disabled:cursor-default ${style}`}
              >
                {opt}
              </button>
            )
          })}
        </div>

        <p className="text-xs font-semibold text-gray-400">{answered ? (pickedIsRight ? 'Верно! Следующий вопрос…' : 'Ошибка — правильный ответ подсвечен. Следующий…') : 'Кликните вариант — проверка произойдёт сразу'}</p>
      </div>

      {/* Фиксированная панель статистики внизу экрана (только во время тренировки).
          z-[45]: выше нижней навигации приложения (z-40) — на время тренировки
          панель перекрывает её, «Завершить тренировку» возвращает обычный вид. */}
      <div className="fixed inset-x-0 bottom-0 z-[45] border-t border-[#EFECE6] bg-white/95 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-4 text-sm font-black">
            <span className="text-teal-600" aria-live="polite">
              Правильно: {stats.right}
            </span>
            <span className="text-red-500">Неправильно: {stats.wrong}</span>
          </div>
          <button
            type="button"
            onClick={finishDrill}
            className="cursor-pointer rounded-full bg-gray-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-gray-800"
          >
            Завершить тренировку
          </button>
        </div>
      </div>
    </>
  )
}

// ── Пагинация блоков шага + очередь штрафных заданий ──────────────────────────
// Несколько тестов в одном шаге (учитель собрал цепочку «тест → сборка слова →
// тест») идут по одному на странице, друг за другом: неинтерактивные блоки
// (текст, врезка, словарь, таблица, медиа) группируются в «теоретические»
// страницы между заданиями. Один интерактивный блок — пагинация не включается.
//
// ШТРАФНЫЕ ЗАДАНИЯ (блоки с penalty: true — «+ Штрафное задание» в редакторе):
//   • ошибка в обычном задании → в голову очереди встают СРАЗУ штрафная
//     страница и возврат к ошибочному заданию (перепроход);
//   • ШТРАФНЫЕ КОНЧИЛИСЬ ИЛИ ИХ НЕ БЫЛО → никакой дополнительной работы: ученик
//     просто исправляет ответ в самой карточке (запрос игрока — никаких
//     мгновенных повторов пройденного и 30-секундных обратных отсчётов);
//   • очередь разбирается строго по порядку («в порядке очереди»);
//   • КОГДА ВСЕ ОБЫЧНЫЕ ЗАДАНИЯ РЕШЕНЫ — шаг завершён: невостребованные штрафные
//     блоки НЕ показываются сами («если вопросы кончились, штрафные выдаются
//     сразу — так не должно быть»), хвост очереди сбрасывается.
//
// ПРОГРЕСС ШАГА живёт на сервере (LessonProgress, привязка progress-пропом):
// решёнными считаются только ПОЛНОСТЬЮ завершённые задания, и после
// перезагрузки страницы ученик продолжает ровно с того же места.

const INTERACTIVE_PAGE_TYPES = new Set(['quiz', 'word_assembly', 'typing', 'dictation', 'matching', 'pronunciation', 'infinite_drill', 'galinki', 'assignment'])

function paginateLessonBlocks(blocks: LessonBlock[]): LessonBlock[][] {
  const interactiveCount = blocks.filter((b) => INTERACTIVE_PAGE_TYPES.has(b.type)).length
  if (interactiveCount < 2) return [blocks]
  const pages: LessonBlock[][] = []
  let theory: LessonBlock[] = []
  for (const b of blocks) {
    if (INTERACTIVE_PAGE_TYPES.has(b.type)) {
      if (theory.length) pages.push(theory)
      theory = []
      pages.push([b])
    } else {
      theory.push(b)
    }
  }
  if (theory.length) pages.push(theory)
  return pages
}

/** Штрафной блок уровня шага (quiz / word_assembly / typing с флагом penalty) */
const isPenaltyTaskBlock = isPenaltyLessonBlock

// ── Привязка персистентного прогресса шага ────────────────────────────────────
export interface StepProgressBinding {
  store: LessonProgressStore
  stepId: string
  /** Сохранить состояние шага: localStorage-зеркало + сервер (fire-and-forget) */
  persist: (data: StoredStepProgress) => void
}

/** Эмодзи-иконка типа задания (под-тема на странице ученика) */
function TaskTypeIcon({ type }: { type: LessonBlockType }) {
  const glyph =
    type === 'quiz'
      ? '🎯'
      : type === 'word_assembly'
        ? '🧩'
        : type === 'dictation'
          ? '🎧'
          : type === 'matching'
            ? '🔗'
            : type === 'pronunciation'
              ? '🎙️'
              : '⌨️'
  return <span aria-hidden>{glyph}</span>
}

/** Плашка «штрафной страницы»: почему ученик видит это задание прямо сейчас */
function PenaltyPageBanner({ variant = 'penalty' }: { variant?: 'penalty' | 'retry' }) {
  const text =
    variant === 'retry'
      ? 'Повторите задание — в нём была ошибка'
      : 'Штрафное задание — дополнительное за ошибку'
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3" role="status">
      <span aria-hidden>⚠️</span>
      <div className="min-w-0 flex-1 text-sm font-black text-rose-700">{text}</div>
    </div>
  )
}

/** Рендер массива блоков «эталона Gemini»: пагинация, штрафная очередь, прогресс */
export function LessonContentView({
  blocks,
  speechLang,
  speechRate,
  onComplete,
  onWrong,
  progress,
  unitMeta,
  onTrainerAnswer,
  onAnswer,
}: {
  blocks: LessonBlock[]
  speechLang: string
  speechRate: number
  onComplete?: () => void
  onWrong?: () => void
  /** Персистентный прогресс шага (в превью редактора не передаётся) */
  progress?: StepProgressBinding
  /** Юнит-владелец шага: ошибки заданий уходят в «Работу над ошибками» с его id */
  unitMeta?: { id: string; title: string }
  /** Ответ в тренажёре «ГалИНКИ» — для сводки тренажёров в конце юнита */
  onTrainerAnswer?: (block: { id: string; title: string }, correct: boolean) => void
  /** Живой ответ ученика в задании шага (диктант, ввод, сборка, тест, пары):
   *  true — верный ответ, false — ошибка. Восстановленные с сервера решённые
   *  задания НЕ считаются — только ответы, данные в этой сессии. Статистика
   *  попытки юнита собирается из этих событий. */
  onAnswer?: (correct: boolean) => void
}) {
  const onAnswerRef = useSyncedRef(onAnswer)
  const addWordMistake = usePlayer((s) => s.addWordMistake)
  const markWordCorrect = usePlayer((s) => s.markWordCorrect)
  const addQuizMistake = usePlayer((s) => s.addQuizMistake)
  const markQuizCorrect = usePlayer((s) => s.markQuizCorrect)
  // ── Задания шага: обычные (базовый минимум) и штрафные (пул) ──
  const allTaskRefs = useMemo(() => interactiveBlockTasks(blocks), [blocks])
  const regularRefs = useMemo(() => allTaskRefs.filter((t) => !t.penalty), [allTaskRefs])
  const penaltyRefs = useMemo(() => allTaskRefs.filter((t) => t.penalty), [allTaskRefs])

  // ── Состояние, восстановимое с сервера при монтировании ──
  const storedInit = progress?.store.getStep(progress.stepId) ?? {}
  const [taskDone, setTaskDone] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {}
    for (const id of storedInit.solvedTasks ?? []) out[id] = true
    return out
  })
  // Потреблённые штрафные читаются из хранилища при монтировании; всё остальное
  // (включая только что отработанные) — производная penaltyDoneSet ниже
  const [penaltyDone] = useState<string[]>(() => storedInit.penaltyDone ?? [])
  const [queue, setQueue] = useState<PenaltyQueueItem[]>(() => storedInit.queue ?? [])
  const [pageIndex, setPageIndex] = useState(() => Math.max(0, storedInit.pageIndex ?? 0))
  const wrapRef = useRef<HTMLDivElement>(null)

  // ── Обычные страницы шага (штрафные блоки в пагинации не участвуют) ──
  const regularBlocks = useMemo(() => blocks.filter((b) => !isPenaltyTaskBlock(b)), [blocks])
  const pages = useMemo(() => paginateLessonBlocks(regularBlocks), [regularBlocks])
  const safePage = Math.min(pageIndex, Math.max(0, pages.length - 1))
  const pageBlocks = pages[safePage] ?? []

  const taskIdsOfPage = useCallback(
    (pg: LessonBlock[]) => {
      const ids = new Set(pg.map((b) => b.id))
      return allTaskRefs.filter((t) => ids.has(t.blockId)).flatMap((t) => t.taskIds)
    },
    [allTaskRefs],
  )

  // ── Гейты завершения: базовый минимум (обычные задания) ──
  const regularTaskIds = useMemo(() => regularRefs.flatMap((t) => t.taskIds), [regularRefs])
  const allRegularDone = regularTaskIds.every((id) => taskDone[id])
  const hasTasks = allTaskRefs.length > 0
  // Шаг завершён, когда решены ВСЕ ОБЫЧНЫЕ задания: невостребованные штрафные
  // блоки не выдаются сами («если вопросы кончились, штрафные выдаются сразу —
  // так не должно быть»), хвост очереди перепроходов не мешает завершению
  const stepDone = hasTasks && allRegularDone

  // Очередь штрафных страниц/перепроходов РАЗРЕШАЕТСЯ на лету: элемент с головы
  // считается отработанным, когда его задания уже решены (или блок удалён
  // учителем) — производная величина без эффектов и каскадных перерендеров.
  // FIFO: пока голова не отработана, остальные элементы ждут своей очереди.
  // Когда все обычные задания уже решены — очередь очищается целиком:
  // доводить шаг после финального верного ответа нечем.
  const resolvedPrefix = useMemo(() => {
    let i = 0
    while (i < queue.length) {
      const item = queue[i]
      if (item.kind === 'penalty') {
        const ref = penaltyRefs.find((p) => p.blockId === item.blockId)
        if (!ref || ref.taskIds.every((id) => taskDone[id])) {
          i += 1 // блок удалён учителем или уже решён — элемент отработан
          continue
        }
        break
      }
      const pageIdx = pages.findIndex((pg) => pg.some((b) => b.id === item.blockId))
      if (pageIdx < 0) {
        i += 1 // задание удалено — выбрасываем
        continue
      }
      const ids = taskIdsOfPage(pages[pageIdx])
      if (ids.length === 0 || ids.every((id) => taskDone[id])) {
        i += 1
        continue
      }
      break
    }
    return i
  }, [queue, penaltyRefs, pages, taskDone, taskIdsOfPage])

  const activeQueue = useMemo(
    () => (allRegularDone ? [] : queue.slice(resolvedPrefix)),
    [allRegularDone, queue, resolvedPrefix],
  )

  // Потреблённые штрафные: сохранённые + решённые (любой штрафной, чьи задания
  // решены — неважно, попал он в очередь за ошибкой или показался в конце
  // шага из пула) + отработанные с головы очереди
  const penaltyDoneSet = useMemo(() => {
    const set = new Set(penaltyDone)
    for (const p of penaltyRefs) {
      if (p.taskIds.every((id) => taskDone[id])) set.add(p.blockId)
    }
    for (let i = 0; i < resolvedPrefix; i++) {
      const item = queue[i]
      if (item.kind === 'penalty') set.add(item.blockId)
    }
    return set
  }, [penaltyDone, penaltyRefs, taskDone, resolvedPrefix, queue])

  const head = activeQueue[0]

  // ── Enter как кнопка «Дальше» на обычных страницах (как в сборке слов):
  // задание страницы решено → Enter листает к следующей странице. Хук стоит ДО
  // ранних return'ов; активность — нет активной штрафной/повторной страницы,
  // страниц больше одной, задание текущей страницы решено.
  const enterPageIds = taskIdsOfPage(pages[safePage] ?? [])
  const enterReady =
    !head &&
    pages.length > 1 &&
    safePage < pages.length - 1 &&
    enterPageIds.length > 0 &&
    enterPageIds.every((id) => taskDone[id])
  useEnterAction(enterReady, () => {
    setPageIndex(safePage + 1)
    wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })

  // ── Завершение шага: сообщаем наверх один раз ──
  const reportedRef = useRef(false)
  useEffect(() => {
    if (stepDone && !reportedRef.current) {
      reportedRef.current = true
      onComplete?.()
    }
  }, [stepDone, onComplete])

  // ── Ошибка в задании → штрафная страница / возврат к ошибочному ────────────────
  // СХЕМА (запрос игрока): ошибка → СРАЗУ другой вопрос из списка (свободный
  // штрафной блок), затем ошибочное задание возвращается (его всё равно нужно
  // исправить). ШТРАФНЫХ НЕТ ИЛИ ОНИ КОНЧИЛИСЬ — ничего дополнительного: ученик
  // исправляет ответ в самой карточке (никаких повторов пройденного и отсчётов).
  // Ошибка в самом штрафном — та же схема.
  const handleWrong = useCallback(
    (block: LessonBlock, failedQuestionId?: string, yourAnswer?: string) => {
      onWrong?.()
      // Ошибка идёт и в статистику попытки юнита (правильно/неправильно/%) —
      // иначе урок из диктантов/вводов заканчивался с нулями в сводке
      onAnswerRef.current?.(false)
      // ── «Работа над ошибками»: ошибка задания юнита попадает в список сразу.
      // Дедуп на стороне store: 10 одинаковых ошибок — одна запись со счётчиком.
      // Запись висит, пока ученик не ответит верно 3 раза подряд — тогда она
      // уходит и из списка, и со счётчика ошибок юнита.
      if (block.type === 'quiz') {
        const pool = [...block.questions, ...block.penaltyQuestions]
        const q = failedQuestionId ? pool.find((x) => x.id === failedQuestionId) : undefined
        if (q && q.text.trim()) {
          addQuizMistake({
            prompt: q.text,
            correct: q.correctAnswer,
            your: yourAnswer,
            topic: q.type === 'input' ? 'Перевод' : 'Выбор варианта',
            unitId: unitMeta?.id,
            unitTitle: unitMeta?.title,
          })
        }
      } else if (block.type === 'word_assembly' || block.type === 'typing') {
        // Сборка/ввод слова — это ошибка СЛОВА: та же запись, что и в тесте слов
        if (block.word.trim()) {
          addWordMistake({
            term: block.word,
            translation: block.hint,
            unitId: unitMeta?.id,
            unitTitle: unitMeta?.title,
          })
        }
      }
      const ref = allTaskRefs.find((t) => t.blockId === block.id)
      if (!ref) return // задание удалено учителем — реагировать не на что
      // Инлайн-штрафные вопросы блока (block.penaltyQuestions) разбирает сам блок:
      //   • ошибка в самом штрафном вопросе — его ученик повторяет кнопкой «Заново»
      //     в карточке, навигацию шага не трогаем;
      //   • есть непройденные штрафные — блок вставит их после текущего вопроса.
      if (block.type === 'quiz') {
        if (failedQuestionId && block.penaltyQuestions.some((p) => p.id === failedQuestionId)) return
        const freshInline = block.penaltyQuestions.filter((p) => inlineQuestionAnswerable(p) && !taskDone[p.id])
        if (freshInline.length > 0) return
      }
      const busy = new Set([...penaltyDoneSet, ...activeQueue.map((q) => q.blockId)])
      const nextPenalty = penaltyRefs.find((p) => !busy.has(p.blockId) && p.blockId !== block.id)
      if (!nextPenalty) return // штрафных нет/кончились — ученик просто исправляет ответ
      // Штрафной сразу на экран, следом возврат к ошибочному заданию
      setQueue((q) => [
        { kind: 'penalty', blockId: nextPenalty.blockId, dueAt: null },
        { kind: 'retry', blockId: block.id, dueAt: null },
        ...q,
      ])
    },
    [allTaskRefs, penaltyRefs, penaltyDoneSet, activeQueue, taskDone, onWrong, addQuizMistake, addWordMistake, markQuizCorrect, markWordCorrect, unitMeta],
  )

  // ── Персистентность: после каждого события шаг уезжает на сервер ──
  // Хранится УЖЕ разрешённое состояние: очередь без отработанных голов,
  // штрафные с учётом только что потреблённых
  const progressRef = useSyncedRef(progress)
  useEffect(() => {
    const p = progressRef.current
    if (!p) return
    p.persist({
      completed: stepDone,
      solvedTasks: Object.keys(taskDone).filter((k) => taskDone[k]),
      penaltyDone: [...penaltyDoneSet],
      queue: activeQueue,
      pageIndex: safePage,
    })
  }, [taskDone, penaltyDoneSet, activeQueue, safePage, stepDone, progressRef])

  const renderBlock = (block: LessonBlock) => {
    const view = renderBlockInner(block)
    // Под-тема задания: имя, заданное учителем в редакторе («Тест на сбор буквами»),
    // показывается ученику заголовком над заданием — топик шага + под-темы
    if (isTaskLessonBlock(block) && !isPenaltyLessonBlock(block) && (block as { taskTitle?: string }).taskTitle?.trim()) {
      return (
        <div key={block.id} className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-black text-teal-700">
              <TaskTypeIcon type={block.type} />
              {(block as { taskTitle?: string }).taskTitle?.trim()}
            </span>
          </div>
          {view}
        </div>
      )
    }
    return view
  }

  function renderBlockInner(block: LessonBlock) {
    switch (block.type) {
      case 'quiz':
        return (
          <ContentQuizView
            key={block.id}
            block={block as QuizLessonBlock}
            lang={speechLang}
            rate={speechRate}
            solvedIds={new Set(
              [...(block as QuizLessonBlock).questions, ...(block as QuizLessonBlock).penaltyQuestions]
                .filter((q) => taskDone[q.id])
                .map((q) => q.id),
            )}
            onQuestionSolved={(qId) => {
              // Считаем ТОЛЬКО живой верный ответ: onQuestionSolved не может
              // сработать по уже решённому вопросу (карточка заблокирована),
              // так что дублирования при возврате к шагу не бывает
              onAnswerRef.current?.(true)
              setTaskDone((prev) => ({ ...prev, [qId]: true }))
              // Верный ответ — стрик «работы над ошибками» +1 (3 подряд → вопрос исправлен)
              const q = [...(block as QuizLessonBlock).questions, ...(block as QuizLessonBlock).penaltyQuestions].find((x) => x.id === qId)
              if (q?.text.trim()) markQuizCorrect(q.text)
            }}
            onWrong={({ qId, your }) => handleWrong(block, qId, your)}
          />
        )
      case 'text':
        return <ContentTextView key={block.id} block={block as TextLessonBlock} lang={speechLang} rate={speechRate} />
      case 'badge_rule':
        return <ContentBadgeView key={block.id} block={block as BadgeRuleBlock} lang={speechLang} rate={speechRate} />
      case 'vocabulary':
        return <ContentVocabularyView key={block.id} block={block as VocabularyBlock} lang={speechLang} rate={speechRate} />
      case 'table':
        return <ContentTableView key={block.id} block={block as TableLessonBlock} />
      case 'media':
        return <ContentMediaView key={block.id} block={block as MediaLessonBlock} lang={speechLang} rate={speechRate} />
      case 'word_assembly':
        return (
          <WordAssemblyView
            key={block.id}
            block={block as WordAssemblyBlock}
            lang={speechLang}
            rate={speechRate}
            initialSolved={Boolean(taskDone[block.id])}
            onSolvedChange={(value) => {
              // Живое решение сборки (не восстановленное с сервера) — в статистику
              if (value && !taskDone[block.id]) onAnswerRef.current?.(true)
              setTaskDone((prev) => (prev[block.id] === value ? prev : { ...prev, [block.id]: value }))
              // Слово собрано верно — стрик «работы над ошибками» +1
              if (value && (block as WordAssemblyBlock).word.trim()) markWordCorrect((block as WordAssemblyBlock).word)
            }}
            onWrong={() => handleWrong(block)}
          />
        )
      case 'typing':
        return (
          <TypingView
            key={block.id}
            block={block as TypingBlock}
            lang={speechLang}
            rate={speechRate}
            initialSolved={Boolean(taskDone[block.id])}
            onSolvedChange={(value) => {
              // Живое решение ввода — в статистику попытки
              if (value && !taskDone[block.id]) onAnswerRef.current?.(true)
              setTaskDone((prev) => (prev[block.id] === value ? prev : { ...prev, [block.id]: value }))
              // Слово введено верно — стрик «работы над ошибками» +1
              if (value && (block as TypingBlock).word.trim()) markWordCorrect((block as TypingBlock).word)
            }}
            onWrong={() => handleWrong(block)}
          />
        )
      case 'dictation':
        return (
          <DictationView
            key={block.id}
            block={block as DictationBlock}
            lang={speechLang}
            rate={speechRate}
            initialSolved={Boolean(taskDone[block.id])}
            onSolvedChange={(value) => {
              // Живое решение диктанта — в статистику попытки
              if (value && !taskDone[block.id]) onAnswerRef.current?.(true)
              setTaskDone((prev) => (prev[block.id] === value ? prev : { ...prev, [block.id]: value }))
            }}
            onWrong={() => handleWrong(block)}
          />
        )
      case 'matching':
        return (
          <MatchingView
            key={block.id}
            block={block as MatchingBlock}
            initialSolved={Boolean(taskDone[block.id])}
            onSolvedChange={(value) => {
              // Все пары соединены в этой сессии — в статистику попытки
              if (value && !taskDone[block.id]) onAnswerRef.current?.(true)
              setTaskDone((prev) => (prev[block.id] === value ? prev : { ...prev, [block.id]: value }))
            }}
            onWrong={() => handleWrong(block)}
          />
        )
      case 'pronunciation':
        return (
          <PronunciationBlockView
            key={block.id}
            block={block as PronunciationBlock}
            rate={speechRate}
            initialSolved={Boolean(taskDone[block.id])}
            onSolvedChange={(value) => {
              // Произнесено в этой сессии — в статистику попытки
              if (value && !taskDone[block.id]) onAnswerRef.current?.(true)
              setTaskDone((prev) => (prev[block.id] === value ? prev : { ...prev, [block.id]: value }))
            }}
          />
        )
      case 'infinite_drill':
        return <InfiniteDrillView key={block.id} block={block as InfiniteDrillBlock} lang={speechLang} rate={speechRate} />
      case 'galinki':
        return (
          <GalinkiBlockView
            key={block.id}
            block={block as GalinkiBlock}
            lang={speechLang}
            unitMeta={unitMeta}
            // Тренажёр-задание (с целью): цель достигнута — страница решена
            onSolvedChange={(value) => {
              setTaskDone((prev) => (prev[block.id] === value ? prev : { ...prev, [block.id]: value }))
            }}
            onTrainerAnswer={onTrainerAnswer}
          />
        )
      case 'assignment':
        return <AssignmentBlockView key={block.id} block={block as AssignmentBlock} unitMeta={unitMeta} />
      default:
        return null
    }
  }

  if (!blocks.length) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
        Этот шаг пока пуст — учитель ещё готовит его.
      </div>
    )
  }

  const paginated = pages.length > 1

  // ── Что показываем прямо сейчас ──
  const retryPageIdx =
    head && (head.kind === 'retry' || head.kind === 'revisit') // revisit — только старые сохранённые очереди
      ? pages.findIndex((pg) => pg.some((b) => b.id === head.blockId))
      : -1
  const headPenaltyBlock = head?.kind === 'penalty' ? blocks.find((b) => b.id === head.blockId) : undefined

  type ViewMode = 'queue-penalty' | 'queue-retry' | 'regular'
  const viewMode: ViewMode = (() => {
    if (head) {
      if (head.kind === 'penalty' && headPenaltyBlock) return 'queue-penalty'
      if ((head.kind === 'retry' || head.kind === 'revisit') && retryPageIdx >= 0) return 'queue-retry'
      return 'regular' // потерянная цель/штрафной — обычный вид (очередь самоочистится)
    }
    // Невостребованные штрафные блоки НЕ показываются после всех обычных заданий
    return 'regular'
  })()

  const pageTaskIds = taskIdsOfPage(pageBlocks)
  const pageDone = pageTaskIds.every((id) => taskDone[id])

  // ── Шкала заполнения: только ПОЛНОСТЬЮ завершённые обычные задания ──
  // (штрафные — необязательная реакция на ошибки, в шкале не участвуют)
  const doneRegularPages = pages.filter((pg) => {
    const ids = taskIdsOfPage(pg)
    return ids.length > 0 && ids.every((id) => taskDone[id])
  }).length
  const totalTaskPages = pages.filter((pg) => taskIdsOfPage(pg).length > 0).length
  const doneTaskPages = doneRegularPages

  const goPage = (next: number) => {
    setPageIndex(Math.max(0, Math.min(next, pages.length - 1)))
    // Листаем страницу задания — поднимаемся к её началу (шапка липкая, reserve под неё)
    wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div ref={wrapRef} className="scroll-mt-20 space-y-4">
      {/* Шкала заполнения шага: решённые задания (частично пройденный тест не считается) */}
      {totalTaskPages > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border border-[#EFECE6] bg-white px-4 py-2.5 shadow-sm">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-orange-50">
            <div
              className="h-full rounded-full bg-teal-500 transition-all duration-300"
              style={{ width: `${Math.round((doneTaskPages / totalTaskPages) * 100)}%` }}
            />
          </div>
          <span className="shrink-0 text-xs font-black text-gray-500">
            {doneTaskPages}/{totalTaskPages}
          </span>
        </div>
      )}

      {/* ── ШТРАФНАЯ СТРАНИЦА из очереди (за последнюю ошибку) ── */}
      {viewMode === 'queue-penalty' && headPenaltyBlock && (
        <>
          <PenaltyPageBanner />
          {renderBlock(headPenaltyBlock)}
        </>
      )}

      {/* ── Возврат к ошибочному заданию (после штрафной страницы) ── */}
      {viewMode === 'queue-retry' && retryPageIdx >= 0 && (
        <>
          <PenaltyPageBanner variant="retry" />
          {(pages[retryPageIdx] ?? []).map((block) => renderBlock(block))}
        </>
      )}

      {/* ── Обычная страница шага ── */}
      {viewMode === 'regular' && (
        <>
          {pageBlocks.map((block) => renderBlock(block))}
          {!pageBlocks.length && (
            <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
              Этот шаг пока пуст — учитель ещё готовит его.
            </div>
          )}
        </>
      )}

      {/* ── Навигация по обычным страницам: на штрафных видах её нет — не убежать ── */}
      {viewMode === 'regular' && paginated && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => goPage(safePage - 1)}
            disabled={safePage === 0}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#EFECE6] bg-white px-5 py-3 text-sm font-bold text-gray-600 transition hover:border-teal-300 hover:text-teal-700 disabled:cursor-default disabled:opacity-40"
          >
            ← Назад
          </button>
          {safePage < pages.length - 1 ? (
            <button
              type="button"
              onClick={() => goPage(safePage + 1)}
              disabled={!pageDone}
              title={pageDone ? 'Следующее задание' : 'Сначала завершите задание на этой странице'}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-teal-500 px-6 py-3 text-sm font-black text-white shadow-md shadow-teal-200/60 transition hover:bg-teal-600 disabled:cursor-default disabled:opacity-40 disabled:shadow-none"
            >
              Дальше →
            </button>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-5 py-2.5 text-sm font-black text-teal-700">
              <Check className="h-4 w-4 shrink-0 text-teal-600" aria-hidden />
              {stepDone ? 'Все задания шага решены!' : 'Последнее задание шага'}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Роутер вида блочного шага: если body помечен format:'gemini' (контент нового
 * редактора в Unit.content) — рендерим LessonContentView, иначе legacy BlocksView.
 */
export function StepBlocksView(props: {
  body: unknown
  speechLang: string
  speechRate: number
  onComplete?: () => void
  onWrong?: () => void
  /** Персистентный прогресс шага (только для формата «эталона Gemini») */
  progress?: StepProgressBinding
  /** Юнит-владелец шага: ошибки заданий уходят в «Работу над ошибками» */
  unitMeta?: { id: string; title: string }
  /** Ответ в тренажёре «ГалИНКИ» — для сводки тренажёров в конце юнита */
  onTrainerAnswer?: (block: { id: string; title: string }, correct: boolean) => void
  /** Живой ответ ученика в задании шага — для статистики попытки юнита */
  onAnswer?: (correct: boolean) => void
}) {
  const isGemini =
    Boolean(props.body) &&
    typeof props.body === 'object' &&
    (props.body as { format?: string }).format === 'gemini'

  if (isGemini) {
    const blocks = normalizeLessonBlocks(props.body)
    return (
      <LessonContentView
        blocks={blocks}
        speechLang={props.speechLang}
        speechRate={props.speechRate}
        onComplete={props.onComplete}
        onWrong={props.onWrong}
        progress={props.progress}
        unitMeta={props.unitMeta}
        onTrainerAnswer={props.onTrainerAnswer}
        onAnswer={props.onAnswer}
      />
    )
  }
  return <BlocksView body={props.body} speechLang={props.speechLang} speechRate={props.speechRate} onComplete={props.onComplete} onWrong={props.onWrong} />
}

/** Достаёт и санитизирует массив блоков «эталона Gemini» из body шага */
function normalizeLessonBlocks(body: unknown): LessonBlock[] {
  const blocks = (body as { blocks?: unknown[] } | null)?.blocks ?? []
  return blocks
    .map((b) => normalizeLessonBlock(b))
    .filter((b): b is LessonBlock => Boolean(b))
}
