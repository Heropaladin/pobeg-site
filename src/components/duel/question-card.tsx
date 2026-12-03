'use client'

import { useEffect, useMemo, useRef } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { TOPIC_ICONS, TOPIC_LABELS, type QuizQuestion } from '@/lib/types'
import { Volume2 } from 'lucide-react'

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

// Fisher–Yates: перемешиваем варианты, чтобы правильный ответ не стоял всегда первым
function shuffleOptions(options: string[]): string[] {
  const arr = [...options]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

interface QuestionCardProps {
  q: QuizQuestion
  phase: 'answering' | 'revealed'
  selected: string | null
  typed: string
  revealedAnswer?: string
  disabled?: boolean
  onSelect: (option: string) => void
  onTypedChange: (v: string) => void
  onSubmitTyped: () => void
  onReplay: () => void
}

// Единая карточка вопроса: варианты / ввод ответа / аудирование
export function QuestionCard({
  q,
  phase,
  selected,
  typed,
  revealedAnswer,
  disabled,
  onSelect,
  onTypedChange,
  onSubmitTyped,
  onReplay,
}: QuestionCardProps) {
  const isListening = q.type === 'LISTENING'
  // Перемешанный порядок вариантов — один раз на каждый вопрос (при смене вопроса порядок новый)
  const options = useMemo(() => shuffleOptions(q.options ?? []), [q.id, q.options])

  // Автофокус поля ввода: новый вопрос появился — сразу можно печатать,
  // не кликая мышкой в графу (запрос из фидбека по концепт-арту)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (q.type === 'TEXT_INPUT' && phase === 'answering') {
      // Небольшая задержка: после ответа поле могло быть disabled — DOM ещё не обновился
      const t = setTimeout(() => inputRef.current?.focus(), 50)
      return () => clearTimeout(t)
    }
  }, [q.id, q.type, phase])

  // Выбор варианта клавишами 1–9: жмёшь «2» — выбирается B (запрос игрока).
  // Работает только когда поле ввода не в фокусе и фаза «отвечаем».
  useEffect(() => {
    if (q.type === 'TEXT_INPUT' || phase !== 'answering' || disabled) return
    const count = (q.options ?? []).length
    if (count === 0) return
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const num = Number(e.key)
      if (!Number.isInteger(num) || num < 1 || num > count) return
      const opt = options[num - 1]
      if (!opt) return
      e.preventDefault()
      onSelect(opt)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [q, phase, disabled, options, onSelect])

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-4 flex justify-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-teal-700">
          <span aria-hidden>{TOPIC_ICONS[q.topic]}</span> {TOPIC_LABELS[q.topic]}
        </span>
      </div>

      {isListening && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl border border-teal-100 bg-teal-50/70 p-3">
          <button
            type="button"
            onClick={onReplay}
            aria-label="Прослушать ещё раз"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-teal-500 text-white transition hover:bg-teal-600 active:scale-95"
          >
            <Volume2 className="h-6 w-6" />
          </button>
          <div className="flex h-8 items-end gap-1" aria-hidden>
            {[6, 12, 20, 14, 24, 10, 18, 8, 16, 12, 22, 9].map((h, i) => (
              <span key={i} className="w-1 rounded-full bg-teal-300" style={{ height: h }} />
            ))}
          </div>
          <div className="text-[11px] font-bold uppercase leading-tight text-teal-700">
            Аудирование
            <span className="block font-semibold normal-case text-teal-600">Нажмите 🔊, чтобы прослушать ещё раз</span>
          </div>
        </div>
      )}

      <h2 className="mb-5 text-center text-lg font-extrabold text-gray-900 sm:text-2xl">{q.prompt}</h2>

      {q.imageUrl && (
        <div className="mb-5 flex justify-center">
          <img
            src={q.imageUrl}
            alt=""
            className="max-h-56 max-w-full rounded-2xl border border-orange-100 bg-white object-contain shadow-sm sm:max-h-64"
          />
        </div>
      )}

      {q.type === 'TEXT_INPUT' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!disabled && phase === 'answering') onSubmitTyped()
          }}
          className="mx-auto flex max-w-md flex-col gap-2 sm:flex-row"
        >
          <Input
            ref={inputRef}
            value={typed}
            onChange={(e) => onTypedChange(e.target.value)}
            disabled={disabled || phase === 'revealed'}
            placeholder="Введите ответ…"
            autoComplete="off"
            className="h-12 rounded-full border-2 border-orange-200 text-center text-base focus-visible:ring-teal-400"
          />
          <Button
            type="submit"
            disabled={disabled || phase === 'revealed' || !typed.trim()}
            className="h-12 rounded-full bg-orange-500 px-7 font-black hover:bg-orange-600"
          >
            Ответить
          </Button>
        </form>
      ) : (
        <div className={`mx-auto grid max-w-2xl gap-2 sm:gap-3 ${options.length > 2 ? 'sm:grid-cols-2' : 'max-w-md'}`}>
          {options.map((opt, i) => {
            const isCorrect = phase === 'revealed' && Boolean(revealedAnswer) && opt === revealedAnswer
            const isWrongPick = phase === 'revealed' && selected === opt && opt !== revealedAnswer
            const base =
              'flex items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-semibold transition-all min-h-[48px]'
            const state = isCorrect
              ? 'border-teal-500 bg-teal-500 text-white shadow-lg scale-[1.02]'
              : isWrongPick
                ? 'border-orange-400 bg-orange-400 text-white'
                : phase === 'revealed'
                  ? 'border-gray-100 bg-white text-gray-400'
                  : 'border-gray-200 bg-white text-gray-900 hover:border-teal-400 hover:bg-teal-50/50 active:scale-[0.99]'
            return (
              <button
                key={i}
                type="button"
                disabled={disabled || phase === 'revealed'}
                onClick={() => onSelect(opt)}
                className={`${base} ${state}`}
              >
                <span
                  className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-black ${
                    isCorrect || isWrongPick ? 'bg-white/25 text-white' : 'bg-orange-100 text-orange-600'
                  }`}
                >
                  {LETTERS[i]}
                  {/* Подсказка: вариант можно выбрать клавишей с цифрой (1 = A, 2 = B…) */}
                  <span
                    aria-hidden
                    className="absolute -bottom-1 -right-1 hidden rounded-full bg-white px-1 text-[9px] font-black leading-3 text-gray-400 ring-1 ring-gray-200 sm:inline"
                  >
                    {i + 1}
                  </span>
                </span>
                <span className="text-sm sm:text-base">{opt}</span>
              </button>
            )
          })}
        </div>
      )}

      {phase === 'revealed' && isListening && q.audioText && (
        <p className="mt-4 text-center text-sm italic text-gray-500">🔊 «{q.audioText}»</p>
      )}
    </div>
  )
}
