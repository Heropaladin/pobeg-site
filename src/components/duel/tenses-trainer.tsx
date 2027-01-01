'use client'

// ─── Тренажёр времён английского ─────────────────────────────────────────────
// Скрытая панель настроек: 12 времён галочками (Present/Past/Future), типы
// предложений (+/−/?), режим формулы. Практика: сверху время, ниже русское
// предложение — ученик вводит перевод и жмёт Enter: проверка МГНОВЕННАЯ
// (без задержек), верно → сразу следующее, ошибка → красная подсветка и верный
// ответ. Проверка снисходительная: регистр не важен, краткие формы (i'm/am),
// слова-маячки (now, сейчас) — не ошибка; при включённой формуле проверяется
// и формула времени (S + am/is/are + V-ing…). Пул предложений ОТКРЫТ КАЖДОМУ
// (запрос игроков): приложение само подсказывает перевод, свои карточки можно
// править и удалять; god правит любые.
// Выбор следующего предложения — интервальное повторение (SRS,
// src/lib/trainer-srs.ts): уровни 0–4 задают вес и кулдаун, новичков
// одновременно не больше 5; ошибка (красная подсветка) или подсказка
// переводит карточку на уровень ниже. Подсказка формулы (Пробел) — только
// напоминание, ответ ученик вводит сам, поэтому ошибкой не считается.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { useAuthState } from '@/lib/account'
import { isGodAccount, useGodMode } from '@/lib/god-mode'
import { sfx } from '@/lib/sound'
import {
  SENTENCE_TYPES,
  TENSES,
  tenseMeta,
  type SentenceType,
  type TenseKey,
} from '@/lib/tenses'
import { guessEnglish } from '@/lib/tense-guess'
import { evaluateTextAnswerWithRequirements } from '@/lib/answer-match'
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
import {
  BarChart3, Eye, EyeOff, Loader2, Pencil, Plus, Sparkles, Trash2, X,
} from 'lucide-react'

interface TenseCard {
  id: string
  tense: string
  sentenceType: string
  ru: string
  en: string
  authorId: string | null
  authorName: string | null
}

interface Settings {
  tenses: TenseKey[]
  types: SentenceType[]
  formula: boolean
  /** Режим: 'translate' — вводишь перевод; 'formula' — выбираешь формулу времени из 4 похожих */
  mode: 'translate' | 'formula'
  open: boolean // панель настроек скрыта/показана
}

const LS_KEY = 'trainers-tenses-settings-v1'

const DEFAULT_SETTINGS: Settings = {
  tenses: ['present_simple', 'present_continuous'],
  types: ['affirmative', 'negative', 'question'],
  formula: false,
  mode: 'translate',
  open: true,
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const p = JSON.parse(raw) as Partial<Settings>
    return {
      tenses: Array.isArray(p.tenses) && p.tenses.length > 0 ? (p.tenses as TenseKey[]) : DEFAULT_SETTINGS.tenses,
      types: Array.isArray(p.types) && p.types.length > 0 ? (p.types as SentenceType[]) : DEFAULT_SETTINGS.types,
      formula: p.formula === true,
      mode: p.mode === 'formula' ? 'formula' : 'translate',
      open: p.open !== false,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

// ─── Режим «Формулы»: вопрос-выбор из 4 похожих вариантов ───────────────────────
// Вопрос: имя времени (+/−/?) — ответ: его формула (S + am/is/are + V-ing…).
// Дистракторы — формулы ДРУГИХ времён ТОГО ЖЕ типа предложения, в первую очередь
// той же группы (Present/Past/Future): варианты похожи, чтобы нужно было подумать
// (запрос игрока). Веса SRS уже дают «лёгким — реже попадаться»: чем выше уровень
// (меньше ошибок), тем реже карточка выбирается (trainer-srs.ts).
interface FormulaItem {
  key: string
  tenseKey: TenseKey
  st: SentenceType
}

function shuffleLocal<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 4 варианта формулы: верная + 3 похожих неверных (та же группа → затем другие) */
function formulaOptionsFor(correctTense: TenseKey, st: SentenceType): string[] {
  const meta = tenseMeta(correctTense)
  if (!meta) return []
  const correct = meta.formula[st]
  const seen = new Set<string>([correct])
  const sameGroup: string[] = []
  const otherGroup: string[] = []
  for (const t of TENSES) {
    if (t.key === correctTense) continue
    const f = t.formula[st]
    if (seen.has(f)) continue // одинаковая формула у двух времён — не дистрактор
    seen.add(f)
    ;(t.group === meta.group ? sameGroup : otherGroup).push(f)
  }
  return [correct, ...[...sameGroup, ...otherGroup].slice(0, 3)]
}

/** Элемент пула SRS: карточка перевода или формула-вопрос (tenseKey/st заполняются в режиме формул) */
type KeyedItem = TenseCard & { key: string; tenseKey?: TenseKey; st?: SentenceType }

export function TensesTrainer({ playerId }: { playerId: string }) {
  return <TensesTrainerInner playerId={playerId} />
}

function TensesTrainerInner({ playerId }: { playerId: string }) {
  const auth = useAuthState((s) => s.auth)
  const god = useGodMode((s) => s.enabled) && isGodAccount(auth?.username)
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [cards, setCards] = useState<TenseCard[] | null>(null)
  const [statsMap, setStatsMap] = useState<Map<string, TrainerStatLike>>(new Map())
  const [current, setCurrent] = useState<TenseCard | null>(null)
  // Текущий вопрос режима «Формулы» (варианты фиксируются на показ — не перетасовываются при ререндере)
  const [formulaQ, setFormulaQ] = useState<(FormulaItem & { options: string[] }) | null>(null)
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<{ correct: boolean; hint?: string; answer?: string; chosen?: string } | null>(null)
  const [showFormula, setShowFormula] = useState(false)
  const [session, setSession] = useState({ answered: 0, correct: 0, streak: 0, best: 0 })
  const [statsOpen, setStatsOpen] = useState(false)
  // SRS-прогресс: уровни/кулдауны/разблокировка — единый словарь в localStorage
  const [srs, setSrs] = useState<SrsProgress>(() => loadSrsProgress())
  const srsRef = useRef(srs)
  const lastKeyRef = useRef<string | null>(null)

  const commitSrs = useCallback((p: SrsProgress) => {
    srsRef.current = p
    setSrs(p)
    saveSrsProgress(p)
  }, [])

  // Настройки — в localStorage (панель скрыта/показана, выбор времён/типов/формулы)
  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(settings))
    } catch {
      // ignore
    }
  }, [settings])

  // ── Загрузка пула и статистики ──
  const reload = useCallback(async () => {
    try {
      const res = await api.listTenseCards()
      setCards(res.cards)
    } catch {
      setCards([])
    }
    try {
      const res = await api.getTrainerStats(playerId, 'tense')
      const map = new Map<string, TrainerStatLike>()
      for (const s of res.stats) map.set(s.key, { wrong: s.wrong, correct: s.correct, lastWrongAt: s.lastWrongAt })
      setStatsMap(map)
    } catch {
      // статистика не критична — вес по умолчанию
    }
  }, [playerId])

  // ── Загрузка пула и статистики (отложенный запуск — без синхронного setState в эффекте) ──
  useEffect(() => {
    const t = window.setTimeout(() => void reload(), 0)
    return () => window.clearTimeout(t)
  }, [reload])

  // ── Выбор следующего задания (SRS: интервальное повторение с весами) ──
  const pool = useMemo(() => {
    if (!cards) return []
    return cards.filter(
      (c) => settings.tenses.includes(c.tense as TenseKey) && settings.types.includes(c.sentenceType as SentenceType),
    )
  }, [cards, settings.tenses, settings.types])

  // Карточки с ключом SRS: режим «перевод» — предложения (ключ = id карточки),
  // режим «формулы» — пары время × тип (ключ = f:tense:type). Прогресс SRS общий.
  const keyedPool = useMemo<KeyedItem[]>(() => {
    if (settings.mode === 'formula') {
      return settings.tenses.flatMap((t) =>
        settings.types.map((st) => ({ key: `f:${t}:${st}`, tenseKey: t, st, id: '', tense: t, sentenceType: st, ru: '', en: '', authorId: null, authorName: null })),
      )
    }
    return pool.map((c) => ({ ...c, key: c.id }))
  }, [settings.mode, settings.tenses, settings.types, pool])

  // ── Ход тренировки: кулдауны пула −1, добор новичков до лимита 5,
  // взвешенный выбор следующего задания по уровню (лёгким — реже попадаться) ──
  const advance = useCallback(() => {
    const keys = keyedPool.map((x) => x.key)
    let p = srsRef.current
    p = tickSrsCooldowns(p, keys)
    p = syncSrsUnlocks(p, keys)
    const item = pickSrsItem(keyedPool, p, lastKeyRef.current)
    lastKeyRef.current = item?.key ?? null
    commitSrs(p)
    if (settings.mode === 'formula') {
      setCurrent(null)
      setFormulaQ(
        item && item.tenseKey && item.st
          ? { key: item.key, tenseKey: item.tenseKey, st: item.st, options: shuffleLocal(formulaOptionsFor(item.tenseKey, item.st)) }
          : null,
      )
    } else {
      setFormulaQ(null)
      setCurrent(item)
    }
    setTyped('')
    setResult(null)
    setShowFormula(false)
  }, [keyedPool, commitSrs, settings.mode])

  // Первый выбор после загрузки пула / смены настроек (в любом режиме). Пустой
  // пул не трогаем: рендер и так показывает заглушку
  const poolKey = keyedPool.map((c) => c.key).join(',')
  useEffect(() => {
    if (keyedPool.length === 0) return
    advance()
  }, [poolKey])

  const recordStat = useCallback(
    (key: string, correct: boolean) => {
      // Оптимистично локально + на сервер (fire-and-forget). Ключ — id карточки
      // перевода или «f:tense:type» (режим формул) — один и тот же счётчик ответов
      setStatsMap((prev) => {
        const cur = prev.get(key) ?? { wrong: 0, correct: 0, lastWrongAt: null }
        return new Map(prev).set(key, {
          ...cur,
          wrong: cur.wrong + (correct ? 0 : 1),
          correct: cur.correct + (correct ? 1 : 0),
          lastWrongAt: correct ? cur.lastWrongAt : new Date().toISOString(),
        })
      })
      void api.recordTrainerAnswer({ playerId, kind: 'tense', key, correct }).catch(() => undefined)
    },
    [playerId],
  )

  // Учесть раунд в SRS: успех (верно с первой попытки) / ошибка
  const registerRound = useCallback(
    (key: string, outcome: SrsOutcome) => {
      const p = srsRef.current
      const next =
        outcome === 'correct'
          ? applySrsSuccess(p, key)
          : outcome === 'mistake'
            ? applySrsMistake(p, key)
            : applySrsSkip(p, key)
      commitSrs(next)
    },
    [commitSrs],
  )

  // Очки сессии (+серия): одинаковы для обоих режимов
  const bumpSession = useCallback((ok: boolean) => {
    setSession((s) => {
      const streak = ok ? s.streak + 1 : 0
      return {
        answered: s.answered + 1,
        correct: s.correct + (ok ? 1 : 0),
        streak,
        best: Math.max(s.best, streak),
      }
    })
  }, [])

  // ── Проверка ответа (мгновенная, Enter) — режим «перевод» ──
  const check = useCallback(() => {
    if (!current || result) return
    const meta = tenseMeta(current.tense)
    const req = settings.formula
      ? { requiredTokens: meta?.requiredTokens?.[current.sentenceType as SentenceType] }
      : undefined
    const ev = evaluateTextAnswerWithRequirements(typed, current.en, req)
    const ok = ev.correct && ev.requirementsMet
    setResult({ correct: ok, hint: ok ? undefined : ev.requirementHint, answer: current.en })
    bumpSession(ok)
    recordStat(current.id, ok)
    registerRound(current.id, ok ? 'correct' : 'mistake')
    if (ok) sfx.correct()
    else sfx.wrong()
  }, [current, result, typed, settings.formula, recordStat, registerRound, bumpSession])

  // ── Выбор варианта формулы (режим «формулы») — проверка мгновенная ──
  const checkFormula = useCallback(
    (chosen: string) => {
      if (!formulaQ || result) return
      const correctFormula = tenseMeta(formulaQ.tenseKey)?.formula[formulaQ.st] ?? ''
      const ok = chosen === correctFormula
      setResult({ correct: ok, answer: correctFormula, chosen })
      bumpSession(ok)
      recordStat(formulaQ.key, ok)
      registerRound(formulaQ.key, ok ? 'correct' : 'mistake')
      if (ok) sfx.correct()
      else sfx.wrong()
    },
    [formulaQ, result, recordStat, registerRound, bumpSession],
  )

  // ── Клавиатура режима «Формулы»: Пробел — подсказка (русское название времени),
  // 1–4 — выбор варианта. Ввода нет, поэтому слушаем window ──
  const formulaOptionsRef = useRef<string[]>([])
  useEffect(() => {
    formulaOptionsRef.current = formulaQ?.options ?? []
  }, [formulaQ])
  useEffect(() => {
    if (settings.mode !== 'formula') return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.code === 'Space') {
        e.preventDefault()
        setShowFormula((v) => !v)
        return
      }
      if (!formulaQ || result) return
      const num = Number(e.key)
      if (Number.isInteger(num) && num >= 1 && num <= formulaOptionsRef.current.length) {
        e.preventDefault()
        checkFormula(formulaOptionsRef.current[num - 1])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settings.mode, formulaQ, result, checkFormula])

  // Верно → следующее сразу (без задержек); ошибка → ждём Enter/кнопку
  useEffect(() => {
    if (result?.correct) {
      const t = window.setTimeout(() => advance(), 350)
      return () => window.clearTimeout(t)
    }
  }, [result, advance])

  // Сколько заданий пула уже в активной тренировке (для подписи в настройках)
  const unlockedCount = useMemo(
    () => keyedPool.reduce((acc, c) => acc + (srsEntryOf(srs, c.key).isUnlocked ? 1 : 0), 0),
    [keyedPool, srs],
  )

  // Данные для менюшки статистики: вопрос + верный ответ
  const srsStatItems: TrainerSrsRow[] = useMemo(() => {
    if (settings.mode === 'formula') {
      return keyedPool.map((c) => {
        const m = tenseMeta(c.tenseKey ?? '')
        const st = c.st ?? 'affirmative'
        const sign = st === 'negative' ? ' (−)' : st === 'question' ? ' (?)' : ' (+)'
        return { key: c.key, label: `${m?.label ?? c.tense}${sign}`, sublabel: m?.formula[st] ?? '' }
      })
    }
    return keyedPool.map((c) => ({ key: c.key, label: c.ru, sublabel: c.en }))
  }, [keyedPool, settings.mode])

  // Сброс SRS-прогресса выбранных заданий (уровни и кулдауны обнуляются)
  const resetSrsPool = useCallback(() => {
    if (!confirm('Сбросить прогресс SRS для выбранных заданий? Уровни и кулдауны обнулятся.')) return
    const p = { ...srsRef.current }
    for (const c of keyedPool) delete p[c.key]
    commitSrs(syncSrsUnlocks(p, keyedPool.map((c) => c.key)))
  }, [keyedPool, commitSrs])

  if (cards === null) {
    return (
      <div className="grid place-items-center py-10 text-teal-600">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )
  }

  const meta = current ? tenseMeta(current.tense) : undefined

  return (
    <div className="space-y-3">
      {/* ── Заголовок + статистика + скрытие настроек ── */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-black text-gray-900">⏱️ Тренажёр времён</h2>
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

      {/* ── Панель настроек ── */}
      {settings.open && (
        <div className="rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
          <div className="space-y-2">
            {(['present', 'past', 'future'] as const).map((group) => (
              <div key={group} className="flex flex-wrap items-center gap-1.5">
                <span className="w-16 shrink-0 text-[10px] font-black uppercase tracking-wide text-gray-400">
                  {group === 'present' ? 'Present' : group === 'past' ? 'Past' : 'Future'}
                </span>
                {TENSES.filter((t) => t.group === group).map((t) => {
                  const on = settings.tenses.includes(t.key)
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          tenses: on ? s.tenses.filter((x) => x !== t.key) : [...s.tenses, t.key],
                        }))
                      }
                      aria-pressed={on}
                      className="rounded-full border px-2 py-1 text-[10px] font-black transition sm:text-[11px]"
                      style={
                        on
                          ? { backgroundColor: t.color, borderColor: t.color, color: '#fff' }
                          : { borderColor: '#e5e7eb', color: '#9ca3af' }
                      }
                    >
                      {t.label}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>

          {/* Режим: перевод текстом или выбор формулы из 4 похожих (запрос игрока) */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-orange-50 pt-2.5">
            <span className="text-[10px] font-black uppercase tracking-wide text-gray-400">Режим</span>
            {([['translate', '✍️ Перевод'], ['formula', '🧩 Формулы']] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setSettings((s) => ({ ...s, mode: m }))}
                aria-pressed={settings.mode === m}
                className={`rounded-full px-2.5 py-1 text-[11px] font-black transition ${
                  settings.mode === m ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Типы предложений */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-orange-50 pt-2.5">
            {SENTENCE_TYPES.map((t) => {
              const on = settings.types.includes(t.key)
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      types: on ? s.types.filter((x) => x !== t.key) : [...s.types, t.key],
                    }))
                  }
                  aria-pressed={on}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-black transition ${
                    on ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-400'
                  }`}
                >
                  {t.label}
                </button>
              )
            })}
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-[11px] font-bold text-gray-600">
              Формула (S + am/is/are + V-ing)
              <Switch
                checked={settings.formula}
                onCheckedChange={(v) => setSettings((s) => ({ ...s, formula: v }))}
                aria-label="Проверять формулу времени"
              />
            </label>
          </div>
          <p className="mt-2 text-[11px] font-semibold text-gray-400">
            {settings.mode === 'formula'
              ? `Вопросов в пуле: ${keyedPool.length} · в тренировке: ${unlockedCount} — верным и лёгким достаётся меньше повторов. Варианты — похожие формулы, нужно подумать; Пробел — подсказка, 1–4 — выбор варианта.`
              : `Выбрано ${pool.length} ${pool.length === 1 ? 'предложение' : pool.length % 10 === 1 && pool.length !== 11 ? 'предложение' : 'предложений'} из пула · в тренировке: ${unlockedCount} — новые открываются по мере запоминания. Пул общий — добавлять свои предложения может каждый (форма ниже).`}
          </p>
        </div>
      )}

      {/* Менюшка статистики SRS */}
      {statsOpen && <TrainerSrsStatsPanel items={srsStatItems} progress={srs} stats={statsMap} onReset={resetSrsPool} />}

      {/* ── Практика ── */}
      {keyedPool.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-center text-sm text-gray-500">
          {settings.mode === 'formula'
            ? 'Выберите хотя бы одно время и тип предложения в настройках.'
            : 'В пуле нет предложений для выбранных времён и типов. Добавьте свои в форме ниже — автоперевод подставится сам (или выберите другие времена).'}
        </div>
      ) : settings.mode === 'formula' && formulaQ ? (
        /* ── Режим «Формулы»: вопрос — время, ответ — формула из 4 похожих вариантов ── */
        <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-2.5 py-1 text-xs font-black text-white"
              style={{ backgroundColor: tenseMeta(formulaQ.tenseKey)?.color ?? '#6b7280' }}
            >
              {tenseMeta(formulaQ.tenseKey)?.label ?? formulaQ.tenseKey}
              {formulaQ.st === 'negative' ? ' (−)' : formulaQ.st === 'question' ? ' (?)' : ' (+)'}
            </span>
            <span className="text-[11px] font-bold text-gray-400">выбери правильную формулу</span>
            <span className="ml-auto text-[11px] font-black text-gray-500">
              Серия {session.streak} · верно {session.correct}/{session.answered}
            </span>
          </div>

          {/* Вопрос: имя времени крупно */}
          <p className="mt-3 text-center text-xl font-black text-gray-900 sm:text-2xl">
            {tenseMeta(formulaQ.tenseKey)?.label ?? formulaQ.tenseKey}
            <span className="ml-1.5 text-base text-gray-400">
              {formulaQ.st === 'negative' ? 'отрицание' : formulaQ.st === 'question' ? 'вопрос' : 'утверждение'}
            </span>
          </p>

          {/* Подсказка (Пробел): русское название времени — напоминание, не ошибка */}
          {showFormula && (
            <p className="mt-2 rounded-xl bg-teal-50/70 p-2 text-center text-sm font-bold text-teal-800">
              {tenseMeta(formulaQ.tenseKey)?.ruLabel}
            </p>
          )}

          {/* 4 похожих варианта: верная формула + формулы других времён того же типа */}
          <div className="mt-3 grid gap-2">
            {formulaQ.options.map((opt, i) => {
              const isRight = Boolean(result) && opt === result?.answer
              const isPickedWrong = Boolean(result && !result.correct && result.chosen === opt)
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => checkFormula(opt)}
                  disabled={Boolean(result)}
                  aria-label={`Вариант ${i + 1}`}
                  className={`flex cursor-pointer items-center gap-2 rounded-2xl border-2 p-3 text-left text-sm font-bold transition disabled:cursor-default ${
                    result
                      ? isRight
                        ? 'border-emerald-500 bg-emerald-500 font-black text-white shadow-md'
                        : isPickedWrong
                          ? 'border-red-500 bg-red-500 font-black text-white shadow-md'
                          : 'border-gray-100 bg-gray-50 text-gray-400 opacity-70'
                      : 'border-orange-100 bg-orange-50/60 text-gray-800 hover:border-teal-300 hover:bg-teal-50'
                  }`}
                >
                  <span
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${
                      result && (isRight || isPickedWrong) ? 'bg-white/25 text-white' : 'bg-white text-gray-400 ring-1 ring-orange-100'
                    }`}
                    aria-hidden
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 font-mono text-[13px] leading-snug sm:text-sm">{opt}</span>
                </button>
              )
            })}
          </div>

          {/* Результат + Дальше после ошибки */}
          {result && !result.correct && (
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-sm font-black text-red-600" aria-live="polite">
                Верно: <span className="font-mono">{result.answer}</span>
              </p>
              <Button onClick={advance} className="h-11 shrink-0 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600">
                Дальше →
              </Button>
            </div>
          )}
        </div>
      ) : current && meta ? (
        <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
          {/* Время + тип */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-2.5 py-1 text-xs font-black text-white"
              style={{ backgroundColor: meta.color }}
            >
              {meta.label}
              {current.sentenceType === 'negative' ? ' (−)' : current.sentenceType === 'question' ? ' (?)' : ' (+)'}
            </span>
            <span className="text-[11px] font-bold text-gray-400">
              {settings.formula ? 'формула проверяется' : 'формула не проверяется'}
            </span>
            <span className="ml-auto text-[11px] font-black text-gray-500">
              Серия {session.streak} · верно {session.correct}/{session.answered}
            </span>
          </div>

          {/* Русское предложение */}
          <p className="mt-3 text-center text-xl font-black text-gray-900 sm:text-2xl">{current.ru}</p>

          {/* Подсказка формулы */}
          {(showFormula || settings.formula) && (
            <p className="mt-2 rounded-xl bg-teal-50/70 p-2 text-center text-sm font-bold text-teal-800">
              {meta.formula[current.sentenceType as SentenceType] ?? meta.formula.affirmative}
            </p>
          )}

          {/* Ввод + проверка */}
          <div className="mt-3 flex gap-2">
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (result && !result.correct) advance()
                  else check()
                } else if (e.key === ' ' && typed.trim() === '' && !result) {
                  // Пробел в пустом поле — подсказка формулы (как в референсе).
                  // Это напоминание, а не ответ — на SRS-прогресс не влияет
                  e.preventDefault()
                  setShowFormula((v) => !v)
                }
              }}
              disabled={Boolean(result)}
              placeholder="Перевод на английском…"
              aria-label="Перевод предложения"
              className={`h-12 flex-1 rounded-2xl border-2 text-base font-bold ${
                result
                  ? result.correct
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                    : 'border-red-400 bg-red-50 text-red-900'
                  : 'border-orange-200 focus-visible:ring-teal-400'
              }`}
            />
            {result && !result.correct ? (
              <Button onClick={advance} className="h-12 shrink-0 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600">
                Дальше →
              </Button>
            ) : (
              <Button
                onClick={check}
                disabled={!typed.trim() || Boolean(result)}
                className="h-12 shrink-0 rounded-2xl bg-orange-500 font-black text-white hover:bg-orange-600"
              >
                Проверить (Enter)
              </Button>
            )}
          </div>

          {/* Результат: верно → галочка, ошибка → верный ответ красным */}
          {result && (
            <div className="mt-2" aria-live="polite">
              {result.correct ? (
                <p className="text-center text-sm font-black text-emerald-600">✓ Верно!</p>
              ) : (
                <div className="rounded-xl bg-red-50 p-2.5 text-center text-sm">
                  <p className="font-black text-red-600">✗ {result.hint ?? 'Ошибка'}</p>
                  <p className="mt-1 font-bold text-red-800">
                    Верно: <span className="font-black">{result.answer}</span>
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Кнопка подсказки формулы */}
          {!result && !settings.formula && (
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              className="mx-auto mt-2 block text-[11px] font-bold text-gray-400 underline decoration-dotted hover:text-gray-600"
            >
              {showFormula ? 'Скрыть формулу (Space)' : 'Подсказать формулу (Space)'}
            </button>
          )}
        </div>
      ) : null}

      {/* Пул предложений: открыт КАЖДОМУ (запрос игроков) — добавляй, правь, удаляй свои */}
      <TenseAdmin cards={cards} onChanged={reload} playerId={playerId} isGod={god} />
    </div>
  )
}

// ─── Пул предложений тренажёра (открыт всем) ──────────────────────────────────
function TenseAdmin({
  cards,
  onChanged,
  playerId,
  isGod,
}: {
  cards: TenseCard[]
  onChanged: () => Promise<void>
  playerId: string
  isGod: boolean
}) {
  const [tense, setTense] = useState<TenseKey>('present_simple')
  const [type, setType] = useState<SentenceType>('affirmative')
  const [ru, setRu] = useState('')
  const [en, setEn] = useState('')
  const [enEdited, setEnEdited] = useState(false) // учитель поправил подсказку вручную
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editEn, setEditEn] = useState('')

  // Автоподсказка перевода: на каждое изменение ru (если учитель не правил руками)
  useEffect(() => {
    if (enEdited) return
    const guess = guessEnglish(ru, tense, type)
    setEn(guess.ok ? guess.en : '')
  }, [ru, tense, type, enEdited])

  const add = async () => {
    if (!ru.trim() || !en.trim() || busy) return
    setBusy(true)
    try {
      await api.createTenseCard({ tense, sentenceType: type, ru: ru.trim(), en: en.trim(), playerId })
      setRu('')
      setEn('')
      setEnEdited(false)
      await onChanged()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось добавить')
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = async (id: string) => {
    if (!editEn.trim() || busy) return
    setBusy(true)
    try {
      await api.updateTenseCard(id, { en: editEn.trim() }, playerId)
      setEditingId(null)
      await onChanged()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    if (!confirm('Удалить это предложение из пула?')) return
    setBusy(true)
    try {
      await api.deleteTenseCard(id, playerId)
      await onChanged()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось удалить')
    } finally {
      setBusy(false)
    }
  }

  const meta = tenseMeta(tense)
  const grouped = useMemo(() => {
    const byTense = new Map<string, TenseCard[]>()
    for (const c of cards) {
      const list = byTense.get(c.tense) ?? []
      list.push(c)
      byTense.set(c.tense, list)
    }
    return [...byTense.entries()]
  }, [cards])

  return (
    <div className="rounded-2xl border-2 border-purple-200 bg-purple-50/40 p-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <div className="text-sm font-black text-purple-900">🧪 Пул предложений</div>
        <div className="text-[11px] font-semibold text-purple-400">
          {isGod ? 'god: можно править любые' : 'добавляйте свои — их можно править и удалять'}
        </div>
      </div>

      {/* Форма добавления */}
      <div className="mt-2 space-y-2 rounded-xl bg-white p-2.5">
        <div className="flex flex-wrap gap-1.5">
          <select
            value={tense}
            onChange={(e) => setTense(e.target.value as TenseKey)}
            className="h-9 rounded-xl border border-purple-200 bg-white px-2 text-xs font-bold text-gray-700"
            aria-label="Время"
          >
            {TENSES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as SentenceType)}
            className="h-9 rounded-xl border border-purple-200 bg-white px-2 text-xs font-bold text-gray-700"
            aria-label="Тип предложения"
          >
            {SENTENCE_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          {meta && (
            <span className="rounded-full px-2 py-1 text-[10px] font-black text-white" style={{ backgroundColor: meta.color }}>
              {meta.formula[type]}
            </span>
          )}
        </div>
        <Input
          value={ru}
          onChange={(e) => setRu(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Русское предложение, напр. «я работаю»"
          className="h-10 rounded-xl text-sm font-bold"
          aria-label="Русское предложение"
        />
        <div className="flex items-center gap-2">
          <Input
            value={en}
            onChange={(e) => {
              setEn(e.target.value)
              setEnEdited(true)
            }}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder={enEdited ? 'Перевод' : 'Перевод подставится сам — можно поправить'}
            className="h-10 flex-1 rounded-xl text-sm font-bold"
            aria-label="Английский перевод"
          />
          {!enEdited && (
            <Sparkles className="h-4 w-4 shrink-0 text-purple-400" aria-label="перевод подсказан автоматически" />
          )}
          <Button
            onClick={() => void add()}
            disabled={busy || !ru.trim() || !en.trim()}
            className="h-10 shrink-0 rounded-xl bg-purple-600 font-black text-white hover:bg-purple-700"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} В пул
          </Button>
        </div>
        {ru.trim() && !en && !enEdited && (
          <p className="text-[11px] font-semibold text-purple-500">
            Перевод не распознан автоматически — впишите его вручную (это нормально: словарь покрывает ходовые глаголы).
          </p>
        )}
      </div>

      {/* Список пула */}
      <div className="nice-scroll mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
        {grouped.length === 0 && <p className="py-2 text-center text-xs font-bold text-purple-400">Пул пока пуст — добавьте первое предложение.</p>}
        {grouped.map(([tKey, list]) => {
          const m = tenseMeta(tKey)
          return (
            <div key={tKey}>
              <div className="mb-1 flex items-center gap-1.5">
                <span className="rounded-full px-2 py-0.5 text-[10px] font-black text-white" style={{ backgroundColor: m?.color ?? '#6b7280' }}>
                  {m?.label ?? tKey}
                </span>
                <span className="text-[10px] font-bold text-gray-400">{list.length}</span>
              </div>
              {list.map((c) => {
                // Править/удалять можно свои карточки (или любые — god);
                // карточки без автора — старый учительский пул, правит только god
                const canEdit = isGod || (Boolean(c.authorId) && c.authorId === playerId)
                return (
                  <div key={c.id} className="mb-1 rounded-lg bg-white px-2 py-1.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-4 shrink-0 text-center font-black text-gray-400">
                        {c.sentenceType === 'negative' ? '−' : c.sentenceType === 'question' ? '?' : '+'}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-bold text-gray-800">{c.ru}</span>
                      {c.authorName && c.authorId !== playerId && (
                        <span className="shrink-0 text-[10px] font-semibold text-gray-300" title={`Добавил(а): ${c.authorName}`}>
                          {c.authorName}
                        </span>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(editingId === c.id ? null : c.id)
                            setEditEn(c.en)
                          }}
                          aria-label="Поправить перевод"
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-purple-600"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void remove(c.id)}
                          aria-label="Удалить из пула"
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    {editingId === c.id ? (
                      <div className="mt-1 flex items-center gap-1.5">
                        <Input
                          value={editEn}
                          onChange={(e) => setEditEn(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && void saveEdit(c.id)}
                          className="h-8 flex-1 rounded-lg text-xs"
                          aria-label="Перевод карточки"
                        />
                        <Button onClick={() => void saveEdit(c.id)} disabled={busy} className="h-8 rounded-lg bg-purple-600 px-2 text-[10px] font-black text-white hover:bg-purple-700">
                          Сохранить
                        </Button>
                        <Button onClick={() => setEditingId(null)} variant="outline" className="h-8 rounded-lg px-2 text-[10px] font-black text-gray-500">
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : (
                      <p className="ml-6 truncate font-bold text-teal-700">{c.en}</p>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
      <p className="mt-1.5 text-[10px] font-semibold text-purple-400">
        Подсказку перевода строит словарь (src/lib/tense-guess.ts) — её всегда можно поправить.
      </p>
    </div>
  )
}
