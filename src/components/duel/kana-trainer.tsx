'use client'

// ─── Тренажёр японской каны (хирагана/катакана) ──────────────────────────────
// Как на референсе: выбираем РЯДЫ таблицы галочками (あa, かka, …, дакутэн),
// алфавит (хирагана / катакана / обе) — и вперёд. Символ крупно, ученик вводит
// ромадзи латиницей; ответ засчитывается АВТОМАТИЧЕСКИ без Enter (верно — сразу
// новый символ, задержек нет), пробел подсказывает ответ. Ошибки копятся в
// статистике: символы с ошибками выпадают чаще, безошибочные — реже.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { KANA_ROWS, isKanaCorrect, kanaItemsOf, type KanaAlphabet, type KanaItem } from '@/lib/kana'
import { pickTrainerItem, type TrainerStatLike } from '@/lib/trainer-pick'
import { sfx } from '@/lib/sound'
import { Check, Eye, EyeOff, RotateCcw } from 'lucide-react'

interface Settings {
  rows: string[] // id выбранных рядов
  alphabet: KanaAlphabet
  open: boolean // панель настроек скрыта/показана
}

const LS_KEY = 'trainers-kana-settings-v1'

const DEFAULT_SETTINGS: Settings = {
  rows: ['a'],
  alphabet: 'hiragana',
  open: true,
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const p = JSON.parse(raw) as Partial<Settings>
    return {
      rows: Array.isArray(p.rows) && p.rows.length > 0 ? (p.rows as string[]) : DEFAULT_SETTINGS.rows,
      alphabet: p.alphabet === 'katakana' || p.alphabet === 'both' ? p.alphabet : 'hiragana',
      open: p.open !== false,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function KanaTrainer({ playerId }: { playerId: string }) {
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [items, setItems] = useState<KanaItem[]>([])
  const [statsMap, setStatsMap] = useState<Map<string, TrainerStatLike>>(new Map())
  const [current, setCurrent] = useState<KanaItem | null>(null)
  const [typed, setTyped] = useState('')
  const [flash, setFlash] = useState<'good' | 'bad' | null>(null)
  const [hintShown, setHintShown] = useState(false)
  const [session, setSession] = useState({ key: '', answered: 0, correct: 0, streak: 0, best: 0 })
  const recentRef = useRef<string[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(settings))
    } catch {
      // ignore
    }
  }, [settings])

  // Статистика (для весов) — один раз
  useEffect(() => {
    api
      .getTrainerStats(playerId, 'kana')
      .then((res) => {
        const map = new Map<string, TrainerStatLike>()
        for (const s of res.stats) map.set(s.key, { wrong: s.wrong, correct: s.correct, lastWrongAt: s.lastWrongAt })
        setStatsMap(map)
      })
      .catch(() => undefined)
  }, [playerId])

  // Пул символов из выбранных рядов + алфавита
  const pool = useMemo(() => {
    const rows = KANA_ROWS.filter((r) => settings.rows.includes(r.id))
    return kanaItemsOf(rows, settings.alphabet)
  }, [settings.rows, settings.alphabet])

  const nextItem = useCallback(
    (poolItems: KanaItem[], stats: Map<string, TrainerStatLike>) => {
      const item = pickTrainerItem(poolItems, stats, recentRef.current)
      recentRef.current = [...recentRef.current, item?.key ?? ''].slice(-6)
      setCurrent(item)
      setTyped('')
      setFlash(null)
      setHintShown(false)
    },
    [],
  )

  // Смена настроек/пула — новый символ; сессия сбрасывается ниже (при рендере,
  // паттерн React «derive state from props»), эффект только выбирает символ
  const resetForPool = useCallback(
    (poolItems: KanaItem[], stats: Map<string, TrainerStatLike>) => {
      nextItem(poolItems, stats)
      inputRef.current?.focus()
    },
    [nextItem],
  )
  const poolKey = pool.map((x) => x.key).join(',')
  if (session.key !== poolKey) {
    // Производный сброс: сменился пул — счёт сессии начинается заново
    setSession({ key: poolKey, answered: 0, correct: 0, streak: 0, best: 0 })
  }
  useEffect(() => {
    if (pool.length === 0) return
    resetForPool(pool, statsMap)
  }, [poolKey])

  // Записать ответ: оптимистично локально + на сервер (fire-and-forget)
  const recordStat = useCallback(
    (item: KanaItem, correct: boolean) => {
      setStatsMap((prev) => {
        const cur = prev.get(item.key) ?? { wrong: 0, correct: 0, lastWrongAt: null }
        return new Map(prev).set(item.key, {
          ...cur,
          wrong: cur.wrong + (correct ? 0 : 1),
          correct: cur.correct + (correct ? 1 : 0),
          lastWrongAt: correct ? cur.lastWrongAt : new Date().toISOString(),
        })
      })
      void api.recordTrainerAnswer({ playerId, kind: 'kana', key: item.key, correct }).catch(() => undefined)
    },
    [playerId],
  )

  // МГНОВЕННАЯ автопроверка на каждый ввод (без Enter) — как на референсе
  const onType = useCallback(
    (value: string) => {
      if (!current || hintShown) return
      setTyped(value)
      if (isKanaCorrect(value, current)) {
        // Верно: зелёная вспышка + сразу следующий символ (без задержек)
        recordStat(current, true)
        sfx.correct()
        setFlash('good')
        setSession((s) => {
          const streak = s.streak + 1
          return { ...s, answered: s.answered + 1, correct: s.correct + 1, streak, best: Math.max(s.best, streak) }
        })
        window.setTimeout(() => nextItem(pool, statsMap), 300)
      } else if (value.trim().length > 0) {
        // Пока не совпало — красная подсветка поля (можно исправить не отрываясь)
        setFlash('bad')
      } else {
        setFlash(null)
      }
    },
    [current, hintShown, recordStat, pool, statsMap, nextItem],
  )

  // Пробел — подсказать ответ: заполняем ромадзи и переходим дальше
  const hint = useCallback(() => {
    if (!current) return
    setHintShown(true)
    setTyped(current.romaji)
    setFlash('bad')
    recordStat(current, false)
    setSession((s) => ({ ...s, answered: s.answered + 1, streak: 0 }))
    window.setTimeout(() => nextItem(pool, statsMap), 700)
  }, [current, recordStat, pool, statsMap, nextItem])

  const toggleRow = (id: string) => {
    setSettings((s) => ({
      ...s,
      rows: s.rows.includes(id) ? s.rows.filter((x) => x !== id) : [...s.rows, id],
    }))
  }

  return (
    <div className="space-y-3">
      {/* Заголовок + скрытие настроек */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-black text-gray-900">🈁 Канна: хирагана и катакана</h2>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSettings((s) => ({ ...s, open: !s.open }))}
          className="h-8 rounded-full border-orange-200 font-bold text-gray-500"
        >
          {settings.open ? <><EyeOff className="mr-1 h-3.5 w-3.5" /> Скрыть настройки</> : <><Eye className="mr-1 h-3.5 w-3.5" /> Настройки</>}
        </Button>
      </div>

      {/* Панель настроек: ряды + алфавит */}
      {settings.open && (
        <div className="rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
          <p className="mb-1.5 text-[11px] font-bold text-gray-400">Выберите ряды для тренировки:</p>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {KANA_ROWS.map((row) => {
              const on = settings.rows.includes(row.id)
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => toggleRow(row.id)}
                  aria-pressed={on}
                  className={`flex flex-col items-center rounded-xl border px-1 py-1.5 transition ${
                    on ? 'border-teal-400 bg-teal-50' : 'border-gray-200 bg-white hover:bg-gray-50'
                  }`}
                >
                  <span className="text-lg leading-none font-black text-gray-800">{row.label.split(' · ')[0]}</span>
                  <span className={`text-[9px] font-black ${on ? 'text-teal-700' : 'text-gray-400'}`}>{row.ru}</span>
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-orange-50 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSettings((s) => ({ ...s, rows: KANA_ROWS.map((r) => r.id) }))}
              className="h-7 rounded-full text-[11px] font-bold text-gray-500"
            >
              Выбрать все
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSettings((s) => ({ ...s, rows: [] }))}
              className="h-7 rounded-full text-[11px] font-bold text-gray-500"
            >
              Снять выбор
            </Button>
            <div className="ml-auto flex items-center gap-1">
              {(
                [
                  { key: 'hiragana', label: 'Хирагана' },
                  { key: 'katakana', label: 'Катакана' },
                  { key: 'both', label: 'Обе' },
                ] as { key: KanaAlphabet; label: string }[]
              ).map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, alphabet: a.key }))}
                  aria-pressed={settings.alphabet === a.key}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-black transition ${
                    settings.alphabet === a.key ? 'bg-blue-500 text-white' : 'bg-gray-100 text-gray-400'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-1.5 text-[11px] font-semibold text-gray-400">
            Символов выбрано: {pool.length}. Ответ засчитывается автоматически, без Enter. Пробел — подсказать ответ.
          </p>
        </div>
      )}

      {/* Практика */}
      {pool.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-center text-sm text-gray-500">
          Выберите хотя бы один ряд в настройках.
        </div>
      ) : current ? (
        <div className="rounded-2xl border border-orange-100 bg-white p-4 text-center shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-black text-gray-500">
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-blue-700">
              {current.alphabet === 'hiragana' ? 'ひらがな' : 'カタカナ'}
            </span>
            <span>Серия {session.streak} · верно {session.correct}/{session.answered}</span>
          </div>

          {/* Символ крупно */}
          <div
            className={`frog-timer-glow mt-3 select-none font-black leading-none transition-colors ${
              flash === 'good' ? 'text-emerald-500' : flash === 'bad' ? 'text-red-500' : 'text-gray-900'
            } text-7xl sm:text-8xl`}
            aria-label="Символ каны"
          >
            {current.char}
          </div>

          {/* Ввод ромадзи: автопроверка без Enter */}
          <Input
            ref={inputRef}
            value={typed}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === ' ') {
                e.preventDefault()
                hint()
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (typed.trim() && !isKanaCorrect(typed, current)) {
                  // Enter при ошибке: показать верный ответ и идти дальше
                  setHintShown(true)
                  setTyped(current.romaji)
                  recordStat(current, false)
                  setSession((s) => ({ ...s, answered: s.answered + 1, streak: 0 }))
                  window.setTimeout(() => nextItem(pool, statsMap), 700)
                }
              }
            }}
            placeholder="ромадзи, напр. e"
            aria-label="Ромадзи ответ"
            className={`mx-auto mt-4 h-12 w-full max-w-xs rounded-2xl border-2 text-center text-xl font-black ${
              flash === 'good'
                ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                : flash === 'bad'
                  ? 'border-red-400 bg-red-50 text-red-900'
                  : 'border-orange-200'
            }`}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />

          {/* Подсказка/ошибка */}
          {hintShown && current && (
            <p className="mt-2 text-sm font-black text-red-500">
              Верно: {current.romaji}
              {current.alt.length > 0 ? ` (${current.alt.join(', ')})` : ''}
            </p>
          )}
          {!hintShown && (
            <p className="mt-2 text-[11px] font-bold text-gray-400">
              Вводите ромадзи — проверка сама. Ошибся — подсветится красным, исправь не спеша.
            </p>
          )}

          <div className="mt-3 flex items-center justify-center gap-2">
            <Button variant="outline" onClick={() => nextItem(pool, statsMap)} className="h-9 rounded-xl text-xs font-bold text-gray-500">
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Другой символ
            </Button>
            {flash === 'bad' && !hintShown && (
              <Button variant="outline" onClick={hint} className="h-9 rounded-xl text-xs font-bold text-gray-500">
                <Check className="mr-1 h-3.5 w-3.5" /> Показать ответ (Space)
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
