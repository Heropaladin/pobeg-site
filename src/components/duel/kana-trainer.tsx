'use client'

// ─── Тренажёр японской каны (хирагана/катакана) ──────────────────────────────
// Как на референсе: выбираем РЯДЫ таблицы галочками (あa, かka, …, дакутэн),
// алфавит (хирагана / катакана / обе) — и вперёд. Символ крупно, ученик вводит
// ромадзи латиницей; ответ засчитывается АВТОМАТИЧЕСКИ без Enter (верно — сразу
// новый символ, задержек нет), пробел подсказывает ответ.
// Выбор следующего символа — интервальное повторение (SRS, src/lib/trainer-srs.ts):
// уровни 0–4 задают вес и кулдаун, новичков одновременно не больше 5; ошибка,
// подсказка (Пробел) и красная подсветка в раунде считаются ошибкой (уровень
// сбрасывается), пропуск «Другой символ» ставит кулдаун 2.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { KANA_ROWS, isKanaCorrect, kanaItemsOf, type KanaAlphabet, type KanaItem } from '@/lib/kana'
import {
  applySrsMistake,
  applySrsSkip,
  applySrsSuccess,
  loadSrsProgress,
  pickSrsItem,
  saveSrsProgress,
  srsEntryOf,
  syncSrsUnlocks,
  tickSrsCooldowns,
  type SrsOutcome,
  type SrsProgress,
  type TrainerStatLike,
} from '@/lib/trainer-srs'
import { TrainerSrsStatsPanel, type TrainerSrsRow } from './trainer-srs-stats'
import { sfx } from '@/lib/sound'
import { BarChart3, Check, Eye, EyeOff, RotateCcw } from 'lucide-react'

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
  const [statsMap, setStatsMap] = useState<Map<string, TrainerStatLike>>(new Map())
  const [current, setCurrent] = useState<KanaItem | null>(null)
  const [typed, setTyped] = useState('')
  const [flash, setFlash] = useState<'good' | 'bad' | null>(null)
  const [hintShown, setHintShown] = useState(false)
  const [session, setSession] = useState({ key: '', answered: 0, correct: 0, streak: 0, best: 0 })
  const [statsOpen, setStatsOpen] = useState(false)
  // SRS-прогресс: уровни/кулдауны/разблокировка — единый словарь в localStorage
  const [srs, setSrs] = useState<SrsProgress>(() => loadSrsProgress())
  const srsRef = useRef(srs)
  const lastKeyRef = useRef<string | null>(null)
  const hadErrorRef = useRef(false) // в этом раунде была ошибка (красная подсветка)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const commitSrs = useCallback((p: SrsProgress) => {
    srsRef.current = p
    setSrs(p)
    saveSrsProgress(p)
  }, [])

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

  // Ход тренировки: кулдауны пула −1, добор новичков до лимита 5,
  // взвешенный выбор следующего символа по уровню
  const advance = useCallback(
    (poolItems: KanaItem[]) => {
      const keys = poolItems.map((x) => x.key)
      let p = srsRef.current
      p = tickSrsCooldowns(p, keys)
      p = syncSrsUnlocks(p, keys)
      const item = pickSrsItem(poolItems, p, lastKeyRef.current)
      lastKeyRef.current = item?.key ?? null
      commitSrs(p)
      setCurrent(item)
      setTyped('')
      setFlash(null)
      setHintShown(false)
      hadErrorRef.current = false
    },
    [commitSrs],
  )

  // Смена настроек/пула — новый символ; сессия сбрасывается ниже (при рендере,
  // паттерн React «derive state from props»), эффект только выбирает символ
  const poolKey = pool.map((x) => x.key).join(',')
  if (session.key !== poolKey) {
    // Производный сброс: сменился пул — счёт сессии начинается заново
    setSession({ key: poolKey, answered: 0, correct: 0, streak: 0, best: 0 })
  }
  useEffect(() => {
    if (pool.length === 0) return
    advance(pool)
    inputRef.current?.focus()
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

  // Учесть раунд в SRS: успех / ошибка / пропуск
  const registerRound = useCallback(
    (item: KanaItem, outcome: SrsOutcome) => {
      const p = srsRef.current
      const next =
        outcome === 'correct'
          ? applySrsSuccess(p, item.key)
          : outcome === 'mistake'
            ? applySrsMistake(p, item.key)
            : applySrsSkip(p, item.key)
      commitSrs(next)
    },
    [commitSrs],
  )

  // МГНОВЕННАЯ автопроверка на каждый ввод (без Enter) — как на референсе
  const onType = useCallback(
    (value: string) => {
      if (!current || hintShown) return
      setTyped(value)
      if (isKanaCorrect(value, current)) {
        // Верно. Успех — только если в раунде не было красной подсветки;
        // иначе раунд считаем ошибочным для SRS (уровень сбросится)
        const clean = !hadErrorRef.current
        hadErrorRef.current = false
        recordStat(current, clean)
        registerRound(current, clean ? 'correct' : 'mistake')
        sfx.correct()
        setFlash('good')
        setSession((s) => {
          const streak = s.streak + 1
          return { ...s, answered: s.answered + 1, correct: s.correct + 1, streak, best: Math.max(s.best, streak) }
        })
        window.setTimeout(() => advance(pool), 300)
      } else if (value.trim().length > 0) {
        // Пока не совпало — красная подсветка поля (можно исправить не отрываясь)
        hadErrorRef.current = true
        setFlash('bad')
      } else {
        setFlash(null)
      }
    },
    [current, hintShown, recordStat, registerRound, advance, pool],
  )

  // Пробел — подсказать ответ: заполняем ромадзи и переходим дальше
  // (подсказка = раунд ошибочный: уровень элемента сбрасывается)
  const hint = useCallback(() => {
    if (!current) return
    setHintShown(true)
    setTyped(current.romaji)
    setFlash('bad')
    recordStat(current, false)
    registerRound(current, 'mistake')
    setSession((s) => ({ ...s, answered: s.answered + 1, streak: 0 }))
    window.setTimeout(() => advance(pool), 700)
  }, [current, recordStat, registerRound, advance, pool])

  // «Другой символ»: уровень не меняется, но элемент уходит на паузу (кулдаун 2)
  const skipCurrent = useCallback(() => {
    if (!current) return
    registerRound(current, 'skip')
    advance(pool)
  }, [current, registerRound, advance, pool])

  const toggleRow = (id: string) => {
    setSettings((s) => ({
      ...s,
      rows: s.rows.includes(id) ? s.rows.filter((x) => x !== id) : [...s.rows, id],
    }))
  }

  // Сколько элементов пула уже в активной тренировке (для подписи в настройках)
  const unlockedCount = useMemo(
    () => pool.reduce((acc, x) => acc + (srsEntryOf(srs, x.key).isUnlocked ? 1 : 0), 0),
    [pool, srs],
  )

  // Данные для менюшки статистики: символ + ромадзи
  const srsStatItems: TrainerSrsRow[] = useMemo(
    () => pool.map((x) => ({ key: x.key, label: x.char, sublabel: x.romaji })),
    [pool],
  )

  // Сброс SRS-прогресса выбранных символов (уровни и кулдауны обнуляются)
  const resetSrsPool = useCallback(() => {
    if (!confirm('Сбросить прогресс SRS для выбранных символов? Уровни и кулдауны обнулятся.')) return
    const p = { ...srsRef.current }
    for (const x of pool) delete p[x.key]
    commitSrs(syncSrsUnlocks(p, pool.map((x) => x.key)))
  }, [pool, commitSrs])

  return (
    <div className="space-y-3">
      {/* Заголовок + статистика + скрытие настроек */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-black text-gray-900">🈁 Канна: хирагана и катакана</h2>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setStatsOpen((v) => !v)}
            className="h-8 rounded-full border-orange-200 font-bold text-gray-500"
          >
            <BarChart3 className="mr-1 h-3.5 w-3.5" /> Статистика
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSettings((s) => ({ ...s, open: !s.open }))}
            className="h-8 rounded-full border-orange-200 font-bold text-gray-500"
          >
            {settings.open ? <><EyeOff className="mr-1 h-3.5 w-3.5" /> Скрыть настройки</> : <><Eye className="mr-1 h-3.5 w-3.5" /> Настройки</>}
          </Button>
        </div>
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
            Символов выбрано: {pool.length} · в тренировке: {unlockedCount} — новые открываются по мере запоминания.
            Ответ засчитывается автоматически, без Enter. Пробел — подсказать ответ.
          </p>
        </div>
      )}

      {/* Менюшка статистики SRS */}
      {statsOpen && <TrainerSrsStatsPanel items={srsStatItems} progress={srs} stats={statsMap} onReset={resetSrsPool} />}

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
                  // (раунд ошибочный: уровень элемента в SRS сбрасывается)
                  setHintShown(true)
                  setTyped(current.romaji)
                  recordStat(current, false)
                  registerRound(current, 'mistake')
                  setSession((s) => ({ ...s, answered: s.answered + 1, streak: 0 }))
                  window.setTimeout(() => advance(pool), 700)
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
            <Button variant="outline" onClick={skipCurrent} className="h-9 rounded-xl text-xs font-bold text-gray-500">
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
