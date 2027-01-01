'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { applyServerStats, pluralRu, usePlayer } from '@/lib/player'
import {
  FROG_EVOLUTION_STEPS,
  FROG_XP_PER_REPEAT,
  FROG_XP_PER_WORD,
  frogEvolutionProgress,
  frogLocalDayKey,
  frogStageOf,
  type FrogCheckDto,
  type FrogFedWord,
  type FrogRitualStatus,
  type FrogStateDto,
  type FrogSummary,
} from '@/lib/frog'
import { FROG_COLORS, FROG_EMOJIS, FROG_LANGS, frogIconColor, frogLangByCode } from '@/lib/frog-lang'
import { FrogDeathScene, FrogScene, OlyaPeek } from './frog-scene'
import { getActiveFrogId, setActiveFrogId, useFrogStatus } from '@/lib/frog-status'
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
import { sfx } from '@/lib/sound'
import { useActivity } from '@/lib/use-activity' // Task 2-b: активность для списка друзей
import { useAuthState } from '@/lib/account'
import { isGodAccount, useGodMode } from '@/lib/god-mode'
import { BookOpen, Check, Dices, Flame, Loader2, Lock, Pencil, Plus, RotateCcw, SkipForward, Sparkles, Trash2, Unlock, X } from 'lucide-react'

// ─── «Побег от Оли»: самостоятельное вспоминание слов ────────────────────────
// Игрок сам вспоминает пары и кормит ими лягушку, чтобы та набрала сил сбежать
// от Оли до её прихода (локальная полночь игрока). Выполненный рацион дня =
// побег, проваленный = «Лягушка погибла от кринжа». Рацион — ДВЕ ЧАСТИ (обе
// настраиваются игроком в карандаше переключателя): ПОВТОРЫ — лягушка сама
// предлагает слова из списка (проблемные — чаще: ошибка возвращает слово уже
// завтра, серия верных растягивает интервал 1→2→4→8→16 дней как в ГалИНКЕ;
// ошибся — сразу ДРУГОЕ слово) и НОВЫЕ — игрок сам вводит пары.
//
// КОРМЛЕНИЕ ЧЕРЕЗ ОЧЕРЕДЬ: пара сдаётся мгновенно (без ожидания проверки) и
// встаёт в список «проверяется…». Пока сервер проверяет слова (батчами, в фоне)
// — игрок продолжает вводить новые пары. Правильные сами докармливают лягушку
// (+2 XP), неправильные висят в списке с ошибкой и кнопкой «повторить».
// Стороны пары в ЛЮБОМ порядке: «книга — book» или «book — книга» — раскладку
// менять не нужно, сервер сам различает русский и изучаемый языки.
//
// ЛЯГУШКИ: у игрока их НЕСКОЛЬКО (по одной на язык) — переключатель в правом
// верхнем углу, у каждой свой эмодзи/цвет иконки и флаг языка. Новая лягушка
// заводится с выбором языка (английский/испанский/японский/немецкий/французский).

// 'ritual' — обряд воскрешения: духи предлагают слова погибшего забега по одному.
type Phase = 'loading' | 'error' | 'new' | 'game' | 'dead' | 'ritual'

interface Bubble {
  text: string
  tone: 'info' | 'good' | 'warn'
}

// Милые имена для кубика
const NAME_IDEAS = [
  'Ква', 'Пузырик', 'Балбес', 'Лягушонок Пётр', 'Кваня', 'Болотник', 'Прыгун',
  'Зелёный Шустрик', 'Тофик', 'Жабандрос', 'Квакер', 'Моська', 'Квакуша',
  'Гоша', 'Аля', 'Лимфа', 'Шлёпа', 'Тумба', 'Йося', 'Багс',
]

const WORD_ICONS = ['🐸', '📕', '📗', '📘', '📙', '📖', '🍁', '🌿', '✨', '🍀']

function iconForWord(index: number): string {
  return WORD_ICONS[index % WORD_ICONS.length]
}

// Миллисекунды до ближайшей локальной полуночи игрока (приход Оли)
function msUntilMidnight(now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0)
  return Math.max(0, midnight.getTime() - now.getTime())
}

function formatCountdown(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function pickName(): string {
  return NAME_IDEAS[Math.floor(Math.random() * NAME_IDEAS.length)]
}

// ─── Браузерная проверка «недоступных» пар через Викисловарь ─────────────────
// Когда сервер не смог проверить пару (LLM без токена + Викисловарь с сервера
// недоступен), строка очереди получает статус DOWN. Тогда БРАУЗЕР сам достаёт
// до открытого API Викисловаря (origin=*) и присылает вердикт на сервер.
// Как и на сервере: варианты регистра/ё (страницы «monday» нет, «Monday» есть).
const CLIENT_WIKI_TIMEOUT_MS = 8_000

async function browserWikiHasPage(host: string, title: string): Promise<boolean | null> {
  try {
    const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
    const variants = new Set<string>([title, cap(title)])
    if (title.includes('е')) variants.add(cap(title.replaceAll('е', 'ё')))
    const results = await Promise.all(
      [...variants].slice(0, 4).map(async (v) => {
        try {
          const url = `https://${host}/w/api.php?action=query&format=json&origin=*&redirects=1&titles=${encodeURIComponent(v)}`
          const res = await fetch(url, { signal: AbortSignal.timeout(CLIENT_WIKI_TIMEOUT_MS) })
          if (!res.ok) return null
          const data = (await res.json()) as { query?: { pages?: Record<string, { missing?: string; pageid?: number }> } }
          const pages = Object.values(data.query?.pages ?? {})
          if (pages.length === 0) return null
          return pages.every((p) => !p.missing && (p.pageid ?? 0) > 0)
        } catch {
          return null
        }
      }),
    )
    if (results.some((r) => r === true)) return true
    if (results.some((r) => r === null)) return null
    return false
  } catch {
    return null
  }
}

// Слово или словосочетание: страница целиком или все слова по отдельности
async function browserWikiHasWord(host: string, text: string): Promise<boolean | null> {
  const whole = await browserWikiHasPage(host, text)
  if (whole !== null && whole) return true
  if (whole === null) return null
  const parts = text.split(/[ -]+/).filter((w) => w.length > 1)
  if (parts.length <= 1) return whole
  const checks = await Promise.all(parts.map((p) => browserWikiHasPage(host, p)))
  if (checks.some((c) => c === null)) return null
  return checks.every(Boolean)
}

// Проверка пары глазами браузера: true/false — вердикт, null — сеть моргнула
async function browserValidatePair(ru: string, word: string, lang: string): Promise<boolean | null> {
  const [ruOk, wordOk] = await Promise.all([
    browserWikiHasWord('ru.wiktionary.org', ru),
    browserWikiHasWord(`${lang}.wiktionary.org`, word),
  ])
  if (ruOk === null || wordOk === null) return null
  return ruOk && wordOk
}

// Тёмная «панельная» тема референса: тёмно-синие панели со светлым контуром
const PANEL = 'border bg-[#0a1523]/92 shadow-2xl backdrop-blur-md'

// ─── Иконка лягушки: цветной кружок + эмодзи (кастомизация быстрого выбора) ──
function FrogIcon({ emoji, color, size = 40, flag }: { emoji: string; color: string; size?: number; flag?: string }) {
  return (
    <span className="relative inline-grid shrink-0 place-items-center rounded-full border border-white/25 shadow-inner" style={{ backgroundColor: frogIconColor(color), width: size, height: size, fontSize: size * 0.55 }} aria-hidden>
      {emoji}
      {flag && (
        <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full border border-white/40 bg-[#0a1523] text-[9px] leading-none">
          {flag}
        </span>
      )}
    </span>
  )
}

// ─── Полный экран: каркас тёмной болотной темы ──────────────────────────────

function FullScreen({ children, scene }: { children: React.ReactNode; scene?: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-30 overflow-hidden bg-[#041c19] text-white">{scene}{children}</div>
  )
}

// ─── Панель «Словарный запас» (сайдбар на lg, дровер на мобиле) ───────────────

function VocabPanel({
  vocab,
  totalWords,
  bestTotalWords,
  escapes,
  onClose,
}: {
  vocab: FrogFedWord[]
  totalWords: number
  bestTotalWords: number
  escapes: number
  onClose?: () => void
}) {
  const vocabNewestFirst = useMemo(() => [...vocab].reverse(), [vocab])
  return (
    <>
      <div className="shrink-0 border-b border-slate-400/20 px-4 pb-2 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-black text-white">Словарный запас</h2>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">{vocab.length}</span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть словарный запас"
                className="grid h-8 w-8 place-items-center rounded-lg border border-slate-400/30 text-slate-300 hover:bg-slate-700/60"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {/* орнаментальный разделитель в стиле референса */}
        <div className="mt-2 flex items-center gap-1.5" aria-hidden="true">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent via-purple-300/50 to-transparent" />
          <span className="h-1.5 w-1.5 rotate-45 bg-purple-300/80" />
          <span className="h-px flex-1 bg-gradient-to-l from-transparent via-purple-300/50 to-transparent" />
        </div>
      </div>

      <div className="nice-scroll frog-dict-scroll flex-1 overflow-y-auto p-2" role="list" aria-label="Съеденные слова">
        {vocabNewestFirst.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-400">
            Лягушка пока не попробовала ни одного слова. Скорми первую пару!
          </p>
        ) : (
          vocabNewestFirst.map((w: FrogFedWord, i) => (
            <div
              key={`${w.ru}-${w.en}`}
              role="listitem"
              className="mb-1 flex items-center gap-2 rounded-lg border border-slate-400/15 bg-slate-800/70 px-2.5 py-1.5 text-sm"
            >
              <span aria-hidden className="text-base">{iconForWord(vocabNewestFirst.length - 1 - i)}</span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-bold capitalize text-slate-100">{w.ru}</span>
                <span className="text-slate-500"> — </span>
                <span className="text-slate-300">{w.en}</span>
              </span>
              <span className="text-[10px] font-bold text-slate-500">д.{w.day}</span>
            </div>
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-slate-400/20 px-4 py-2.5 text-[11px] leading-relaxed text-slate-300">
        Съедено за забег: <span className="font-bold text-white">{totalWords}</span> · Рекорд:{' '}
        <span className="font-bold text-white">{bestTotalWords}</span> · Побегов:{' '}
        <span className="font-bold text-white">{escapes}</span>
      </div>
    </>
  )
}

// ─── Диалог «завести лягушку / настроить лягушку» ────────────────────────────
// Один диалог на два режима: manageFrog=null — создание (имя + язык + эмодзи +
// цвет), иначе — кастомизация существующей лягушки. Флаг языка и цвет кружка
// позволяют с одного взгляда различать лягушек разных языков.

function FrogManageDialog({
  open,
  frog, // null — создаем новую лягушку
  busy,
  name,
  onName,
  lang,
  onLang,
  emoji,
  onEmoji,
  color,
  onColor,
  repeatGoal,
  onRepeatGoal,
  newWordsGoal,
  onNewWordsGoal,
  onSubmit,
  onCancel,
}: {
  open: boolean
  frog: FrogSummary | null
  busy: boolean
  name: string
  onName: (v: string) => void
  lang: string
  onLang: (v: string) => void
  emoji: string
  onEmoji: (v: string) => void
  color: string
  onColor: (v: string) => void
  repeatGoal: number
  onRepeatGoal: (v: number) => void
  newWordsGoal: number
  onNewWordsGoal: (v: number) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  const target = frogLangByCode(lang)
  return (
    <AlertDialog open={open} onOpenChange={(v) => !v && onCancel()}>
      <AlertDialogContent className="max-h-[90vh] max-w-md overflow-y-auto rounded-2xl border-slate-400/30 bg-[#0a1523] text-white">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-amber-300">
            <FrogIcon emoji={emoji} color={color} size={34} flag={target.flag} />
            {frog ? `Настроить «${frog.frogName}»` : 'Завести новую лягушку'}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-slate-300">
            {frog
              ? 'Имя, иконка и цвет — на твой вкус: так лягушек разных языков легко различать.'
              : 'У тебя может быть несколько лягушек — по одной на язык. Каждая учит свой язык в своём темпе.'}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {/* Имя */}
        <div className="space-y-1.5">
          <label htmlFor="manage-frog-name" className="block text-[11px] font-bold uppercase tracking-wide text-slate-300">
            Имя лягушки
          </label>
          <div className="flex gap-2">
            <Input
              id="manage-frog-name"
              value={name}
              onChange={(e) => onName(e.target.value)}
              maxLength={60}
              placeholder="Например, Ква"
              className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => onName(pickName())}
              className="h-11 shrink-0 border-slate-500/50 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80"
              aria-label="Случайное имя"
              title="Случайное имя"
            >
              <Dices className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Язык изучения */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-300">Язык изучения</span>
          <div className="grid grid-cols-3 gap-1.5">
            {FROG_LANGS.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => onLang(l.code)}
                aria-pressed={lang === l.code}
                title={l.name}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-black transition ${
                  lang === l.code
                    ? 'border-amber-300/70 bg-amber-400/15 text-amber-200'
                    : 'border-slate-500/40 bg-slate-800/70 text-slate-300 hover:bg-slate-700/70'
                }`}
              >
                <span aria-hidden className="text-base leading-none">{l.flag}</span>
                {l.name}
              </button>
            ))}
          </div>
        </div>

        {/* Эмодзи иконки */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-300">Эмодзи на иконке</span>
          <div className="flex flex-wrap gap-1.5">
            {FROG_EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => onEmoji(e)}
                aria-pressed={emoji === e}
                aria-label={`Эмодзи ${e}`}
                className={`grid h-9 w-9 place-items-center rounded-xl border text-lg transition ${
                  emoji === e ? 'border-amber-300/70 bg-amber-400/15' : 'border-slate-500/40 bg-slate-800/70 hover:bg-slate-700/70'
                }`}
              >
                {e}
              </button>
            ))}
          </div>
        </div>

        {/* Цвет кружка */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-300">Цвет иконки</span>
          <div className="flex flex-wrap gap-1.5">
            {FROG_COLORS.map((c) => (
              <button
                key={c.value || 'default'}
                type="button"
                onClick={() => onColor(c.value)}
                aria-pressed={color === c.value}
                title={c.label}
                className={`h-9 w-9 rounded-xl border-2 transition ${color === c.value ? 'border-amber-300' : 'border-white/20 hover:border-white/50'}`}
                style={{ backgroundColor: frogIconColor(c.value) }}
              >
                {color === c.value && <Check className="mx-auto h-4 w-4 text-white drop-shadow" aria-hidden />}
              </button>
            ))}
          </div>
        </div>

        {/* Рацион дня — игрок вводит сам: сколько повторных и сколько новых слов */}
        <div className="space-y-1.5 rounded-xl border border-sky-400/30 bg-sky-500/5 p-3">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-sky-200">Рацион дня — сам вводишь числа</span>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="manage-repeat-goal" className="mb-1 block text-[11px] font-bold text-slate-300">
                🔄 Повторных в день
              </label>
              <Input
                id="manage-repeat-goal"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={repeatGoal}
                onChange={(e) => onRepeatGoal(Math.max(0, Math.min(100, Math.floor(Number(e.target.value) || 0))))}
                className="h-10 border-slate-500/50 bg-slate-800/80 text-center text-white"
              />
            </div>
            <div>
              <label htmlFor="manage-new-goal" className="mb-1 block text-[11px] font-bold text-slate-300">
                ✨ Новых слов в день
              </label>
              <Input
                id="manage-new-goal"
                type="number"
                inputMode="numeric"
                min={0}
                max={50}
                value={newWordsGoal}
                onChange={(e) => onNewWordsGoal(Math.max(0, Math.min(50, Math.floor(Number(e.target.value) || 0))))}
                className="h-10 border-slate-500/50 bg-slate-800/80 text-center text-white"
              />
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-slate-400">
            Лягушка сама предложит слова из твоего списка для повторения (проблемные — чаще). Ошибся — даст другое слово, а это вернётся завтра.
          </p>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={busy}
            className="rounded-xl border-slate-500/50 bg-slate-800/80 font-bold text-slate-200 hover:bg-slate-700/80"
          >
            Отмена
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault() // диалог закрываем сами — после ответа сервера
              onSubmit()
            }}
            disabled={busy || !name.trim()}
            className="rounded-xl bg-gradient-to-b from-sky-400 to-cyan-600 font-black tracking-wide text-white hover:from-sky-300 hover:to-cyan-500"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : frog ? 'Сохранить' : 'Завести лягушку'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function FrogView({ onExitMenu }: { onExitMenu?: () => void }) {
  const profile = usePlayer((s) => s.profile)
  // God-режим: владелец (Li) может снять дневной лимит ПРЯМО ЗДЕСЬ — раньше кнопка
  // жила только в god-панели профиля, и «снять блокировку по дням» казалось сломанным
  const auth = useAuthState((s) => s.auth)
  const godEnabled = useGodMode((s) => s.enabled)
  const godActive = godEnabled && isGodAccount(auth?.username)
  const [godBusy, setGodBusy] = useState(false)
  // Task 2-b: пока открыт «Побег», друзья видят активность «играет в Побег»
  useActivity('frog', 'играет в Побег')
  const mountedRef = useRef(true)
  const [phase, setPhase] = useState<Phase>('loading')
  const [state, setState] = useState<FrogStateDto | null>(null)
  const [errorText, setErrorText] = useState('')
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [busy, setBusy] = useState(false)
  const [ru, setRu] = useState('')
  const [en, setEn] = useState('')
  const [newName, setNewName] = useState(() => pickName())
  // Язык и кастомизация лягушки на экране заведения (фаза new)
  const [newLang, setNewLang] = useState('en')
  const [newEmoji, setNewEmoji] = useState('🐸')
  const [newColor, setNewColor] = useState('')
  // Оверлей успешного побега / нового дня (закрывается кнопкой)
  const [celebrate, setCelebrate] = useState<{ title: string; text: string } | null>(null)
  const [xpFloat, setXpFloat] = useState(0) // счётчик для анимации «+2 XP»
  const [countdown, setCountdown] = useState<number | null>(null)
  const [dictOpen, setDictOpen] = useState(false)
  const [runError, setRunError] = useState('') // ошибка старта забега (экран new/dead)
  // ── Лягушки (переключатель + создание + кастомизация) ──
  const [frogs, setFrogs] = useState<FrogSummary[] | null>(null)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const [manageFrog, setManageFrog] = useState<FrogSummary | null>(null) // null — создание
  const [manageName, setManageName] = useState(() => pickName())
  const [manageLang, setManageLang] = useState('en')
  const [manageEmoji, setManageEmoji] = useState('🐸')
  const [manageColor, setManageColor] = useState('')
  const [manageBusy, setManageBusy] = useState(false)
  // Рестарт погибшей лягушки: новое имя (спросим в диалоге)
  const [restartOpen, setRestartOpen] = useState(false)
  const [restartName, setRestartName] = useState(() => pickName())
  // ── Удаление ненужной лягушки (подтверждение в диалоге) ──
  const [deleteFrogTarget, setDeleteFrogTarget] = useState<FrogSummary | null>(null)
  const [deleteFrogBusy, setDeleteFrogBusy] = useState(false)
  // ── Очередь проверки слов ──
  const [checks, setChecks] = useState<FrogCheckDto[]>([])
  const hiddenCheckIdsRef = useRef<Set<string>>(new Set())
  const celebratedRef = useRef<Set<string>>(new Set())
  // ── Обряд воскрешения ──
  const [ritualBusy, setRitualBusy] = useState(false)
  const [ritualAnswer, setRitualAnswer] = useState('')
  const [ritualNote, setRitualNote] = useState<{ tone: 'good' | 'warn' | 'info'; text: string } | null>(null)
  const ritualInputRef = useRef<HTMLInputElement | null>(null)
  // ── Ежедневное повторение слов из списка (лгушка предлагает сама) ──
  const [repeatAnswer, setRepeatAnswer] = useState('')
  const [repeatBusy, setRepeatBusy] = useState(false)
  const [repeatNote, setRepeatNote] = useState<{ tone: 'good' | 'warn' | 'info'; text: string } | null>(null)
  const repeatInputRef = useRef<HTMLInputElement | null>(null)
  const repeatAskedRef = useRef('') // «уже просили слово для этой лягушки/дня» — защита от цикла
  const repeatLastFedCountRef = useRef(-1) // размер списка при прошлом запросе слова (пополнение сбрасывает «уже спрашивали»)
  // Цели рациона в диалоге настройки (игрок сам вводит «10 повторных + 3 новых»)
  const [manageRepeatGoal, setManageRepeatGoal] = useState(10)
  const [manageNewWordsGoal, setManageNewWordsGoal] = useState(3)
  const enRef = useRef<HTMLInputElement | null>(null)
  const ruRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const tzOffset = useMemo(() => (typeof window === 'undefined' ? 0 : new Date().getTimezoneOffset()), [])

  // ── Список лягушек (переключатель) ─────────────────────────────────────────
  const loadFrogs = useCallback(async (): Promise<FrogSummary[] | null> => {
    try {
      const res = await api.getFrogList(profile.id)
      if (!mountedRef.current) return null
      setFrogs(res.frogs)
      return res.frogs
    } catch {
      return null
    }
  }, [profile.id])

  // ── Загрузка состояния (активная лягушка — из localStorage) ────────────────
  const loadState = useCallback(async (forceFrogId?: string): Promise<'ok' | 'fail'> => {
    try {
      const res = await api.getFrogState({
        playerId: profile.id,
        frogId: forceFrogId ?? getActiveFrogId(profile.id),
        name: profile.name,
        avatar: profile.avatar,
        tzOffset,
      })
      if (!mountedRef.current) return 'ok'
      applyServerStats(res.stats)
      setState(res.state)
      // Запоминаем активную лягушку: сервер мог откатиться на первую (frogId устарел)
      if (res.state.exists) setActiveFrogId(profile.id, res.state.frogId)
      // Глобальный статус лягушки (значок «Побега» на панели задач) обновляется из игры мгновенно
      useFrogStatus.getState().setState(res.state)
      if (!res.state.exists) {
        setPhase('new')
        setBubble(null)
      } else if (!res.state.alive) {
        // Лягушка погибла: если обряд воскрешения уже идёт — сразу в него
        setPhase(res.state.ritual?.active ? 'ritual' : 'dead')
        setBubble(null)
      } else {
        setPhase('game')
        if (res.rollover.kind === 'escaped') {
          setCelebrate({
            title: 'Новый день!',
            text: `${res.state.frogName} успешно сбежала вчера. Рацион на сегодня: ${res.state.repeatGoal} ${pluralRu(res.state.repeatGoal, ['повтор', 'повтора', 'повторов'])} из списка + ${res.state.newWordsGoal} ${pluralRu(res.state.newWordsGoal, ['новое слово', 'новых слова', 'новых слов'])}.`,
          })
          setBubble(null)
        } else if (res.state.rationDone) {
          // Без реплики: в панели ввода и так есть зелёная пометка «Рацион выполнен…» —
          // две одинаковые надписи друг над другом выглядели как перекрытие/мусор
          setBubble(null)
        } else {
          setBubble((b) =>
            b ?? {
              text: 'Покормите лягушку, чтобы у неё были силы сбежать от Оли!',
              tone: 'info',
            },
          )
        }
      }
      return 'ok'
    } catch (e) {
      if (!mountedRef.current) return 'fail'
      setErrorText(e instanceof Error ? e.message : 'Не удалось загрузить лягушку')
      setPhase((p) => (p === 'loading' ? 'error' : p))
      return 'fail'
    }
  }, [profile.id, profile.name, profile.avatar, tzOffset])

  useEffect(() => {
    void loadState()
    void loadFrogs()
  }, [loadState, loadFrogs])

  // ── Переключение лягушки ───────────────────────────────────────────────────
  const switchFrog = useCallback(async (frogId: string) => {
    setSwitcherOpen(false)
    setChecks([]) // очередь у каждой лягушки своя
    hiddenCheckIdsRef.current = new Set()
    celebratedRef.current = new Set()
    setBubble({ text: 'Прыг-скок… лягушка пробирается сквозь болота…', tone: 'info' })
    await loadState(frogId)
  }, [loadState])

  // ── God: снять/вернуть дневной лимит своей лягушки прямо из игры ───────────
  const godUnlock = async (): Promise<void> => {
    if (!state?.exists || godBusy) return
    setGodBusy(true)
    const unlocking = !state.godUnlocked
    try {
      const res = await api.godFrogAction({ targetPlayerId: profile.id, action: unlocking ? 'unlock' : 'lock', frogId: state.frogId })
      if (!mountedRef.current) return
      setState(res.state)
      useFrogStatus.getState().setState(res.state)
      setBubble({
        text: unlocking
          ? 'Дневной лимит снят: выполненные дни засчитываются сразу — кормите 10, потом 11, 12 и т.д. без ожидания полуночи.'
          : 'Дневной лимит возвращён: один день в сутки, как у всех.',
        tone: 'good',
      })
    } catch (e) {
      if (!mountedRef.current) return
      setBubble({ text: e instanceof Error ? e.message : 'God-действие не удалось', tone: 'warn' })
    } finally {
      if (mountedRef.current) setGodBusy(false)
    }
  }

  // ── Таймер до прихода Оли ──────────────────────────────────────────────────
  // Отсрочка (+1 час) сдвигает судный день: сервер судит по «сейчас − extendMinutes»,
  // значит реальный дедлайн — локальная полночь + extendMinutes. Без учёта отсрочки
  // таймер показал бы 00:00, а день бы закрывался только в 01:00.
  const extendMin = Math.max(0, Math.min(1440, state?.extendMinutes ?? 0))
  useEffect(() => {
    if (phase !== 'game') return
    const tick = () => setCountdown(msUntilMidnight() + extendMin * 60_000)
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [phase, extendMin])

  // Полночь наступила: сервер должен закрыть день (побег или смерть).
  useEffect(() => {
    if (phase !== 'game' || countdown === null || countdown > 0) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void loadState()
    }, 5000)
    return () => window.clearInterval(timer)
  }, [phase, countdown, loadState, state?.lastDayKey])

  // Возврат на вкладку: свежее состояние (за ночь лягушка могла сбежать или погибнуть)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && phase !== 'loading') {
        void loadState()
        void loadFrogs()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [loadState, loadFrogs, phase])

  // ── Очередь проверки слов: слияние статусов полла ──────────────────────────
  // Ключ пары для сверки «оптимистичная строка ↔ серверная»: порядок сторон
  // не важен (сервер сам ставит русский первым), регистр/пробелы не важны
  const pairKeyOf = useCallback(
    (c: { ru: string; word: string }) =>
      [c.ru, c.word]
        .map((s) => s.toLowerCase().replace(/[^a-zа-яё0-9-]/gi, ''))
        .sort()
        .join('|'),
    [],
  )
  const mergeChecks = useCallback(
    (incoming: FrogCheckDto[]) => {
      for (const c of incoming) {
        if (c.status === 'VALID' && !celebratedRef.current.has(c.id)) {
          // Слово принято: лягушка сыта, XP начислен сервером — празднуем
          celebratedRef.current.add(c.id)
          sfx.correct()
          setXpFloat((v) => v + 1)
          // Через пару секунд строка «✓ съедено» исчезает из списка очереди
          window.setTimeout(() => {
            hiddenCheckIdsRef.current.add(c.id)
            setChecks((cur) => cur.filter((x) => x.id !== c.id))
          }, 2500)
        }
      }
      setChecks((cur) => {
        // Оптимистичные строки (tmp-…) живут до ответа сервера: если сервер
        // уже знает эту пару — временная строка больше не нужна, иначе
        // дублируем показ до ближайшего полла.
        // ФИНАЛЬНЫЕ строки (ошибки) живут до крестика/повтора, а не до конца
        // 60-секундного окна полла: раньше сервер переставал их возвращать,
        // и ошибка «пропадала» у игрока под нос, не успев быть прочитанной.
        const serverKeys = new Set(incoming.map(pairKeyOf))
        const temps = cur.filter((c) => c.id.startsWith('tmp-') && !serverKeys.has(pairKeyOf(c)))
        const byId = new Map<string, FrogCheckDto>()
        for (const c of cur) {
          if (!c.id.startsWith('tmp-')) byId.set(c.id, c) // локальные живут до крестика
        }
        for (const c of incoming) byId.set(c.id, c) // серверная правда поверх
        const merged = [...temps, ...byId.values()].filter((c) => !hiddenCheckIdsRef.current.has(c.id))
        // Список не разрастается: держим последние 12 строк
        return merged.slice(-12)
      })
    },
    [pairKeyOf],
  )

  const dismissCheck = useCallback((id: string) => {
    hiddenCheckIdsRef.current.add(id)
    setChecks((cur) => cur.filter((c) => c.id !== id))
  }, [])

  // Верификация «DOWN»-пар глазами браузера: сервер не смог (нет LLM/сети с
  // сервера) — браузер проверяет Викисловарь сам и присылает вердикт.
  const clientVerifiedRef = useRef<Set<string>>(new Set())
  const verifyDownChecks = useCallback(async (list: FrogCheckDto[]) => {
    const down = list.filter((c) => c.status === 'DOWN' && !clientVerifiedRef.current.has(c.id))
    if (down.length === 0) return
    for (const c of down) {
      clientVerifiedRef.current.add(c.id)
      try {
        const verdict = await browserValidatePair(c.ru, c.word, frogLangByCode(state?.lang ?? 'en').code)
        if (verdict === null) {
          // Сеть моргнула — оставляем шанс следующей попытке
          clientVerifiedRef.current.delete(c.id)
          continue
        }
        const res = await api.frogCheckVerdict({ playerId: profile.id, checkId: c.id, exists: verdict })
        if (res.status === 'VALID') {
          sfx.correct()
          setXpFloat((v) => v + 1)
          window.setTimeout(() => {
            hiddenCheckIdsRef.current.add(c.id)
            setChecks((cur) => cur.filter((x) => x.id !== c.id))
          }, 2500)
        }
      } catch {
        // сервер не принял вердикт — строка останется с ошибкой
      }
    }
  }, [profile.id, state?.lang])

  // Как только в очереди появился DOWN — проверяем его браузером
  useEffect(() => {
    if (checks.some((c) => c.status === 'DOWN')) void verifyDownChecks(checks)
  }, [checks, verifyDownChecks])

  // ── Сдача пар в очередь: МГНОВЕННО, без блокировки ввода ────────────────────
  // Пары рисуются в списке очереди СРАЗУ (оптимистичные строки PENDING), поля
  // ввода и кнопка освобождаются немедленно — новые пары вводятся, пока сервер
  // принимает предыдущие. Ответ сервера в фоне подменяет временные строки
  // настоящими (с серверными id и вердиктами); повторы и мусор всплывают репликой.
  const submitPairs = useCallback(
    (pairs: { a: string; b: string }[], opts?: { keepFields?: boolean }) => {
      if (!state?.frogId) return
      const submitted = pairs
        .map((p) => ({ a: String(p.a ?? ''), b: String(p.b ?? '') }))
        .filter((p) => p.a.trim() || p.b.trim())
      if (submitted.length === 0) return
      const tempPrefix = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-`
      const tempRows: FrogCheckDto[] = submitted.map((p, i) => ({
        id: `${tempPrefix}${i}`,
        ru: p.a,
        word: p.b,
        status: 'PENDING',
        note: '',
        createdAt: new Date().toISOString(),
      }))
      setChecks((cur) => [...cur, ...tempRows])
      setBubble({ text: 'Слова в очереди — лягушка попробует их сейчас…', tone: 'info' })
      if (opts?.keepFields !== true) {
        setRu('')
        setEn('')
        window.setTimeout(() => ruRef.current?.focus(), 30)
      }
      // Сервер принимает сдачу в фоне: ввод не ждёт его ни секунды
      void (async () => {
        try {
          const res = await api.submitFrogFeed({
            playerId: profile.id,
            frogId: state.frogId,
            pairs: submitted,
            tzOffset,
            name: profile.name,
            avatar: profile.avatar,
          })
          if (!mountedRef.current) return
          setChecks((cur) => cur.filter((c) => !c.id.startsWith(tempPrefix)))
          if (res.stats) applyServerStats(res.stats)
          if (res.state) {
            setState(res.state)
            useFrogStatus.getState().setState(res.state)
          }
          mergeChecks(res.queued)
          if (res.rejected.length > 0) {
            sfx.wrong()
            setBubble({ text: res.rejected[0].message, tone: 'warn' })
          }
          // Реплику «В очереди N пар…» НЕ показываем: счётчик очереди теперь
          // живой (баннер считается из статусов и исчезает сам, когда очередь
          // проверена). Раньше липкая реплика висела, когда очередь уже пуста —
          // «в очереди что-то есть, но не показывает ничего».
        } catch (e) {
          if (!mountedRef.current) return
          // Сдача не долетела до сервера — временные строки убираем
          setChecks((cur) => cur.filter((c) => !c.id.startsWith(tempPrefix)))
          setBubble({
            text: e instanceof Error ? e.message : 'Не получилось скормить слова. Попробуй ещё раз.',
            tone: 'warn',
          })
        }
      })()
    },
    [mergeChecks, profile.avatar, profile.id, profile.name, state?.frogId, tzOffset],
  )

  // Полл очереди: пока есть непроверенные пары — каждые 2 секунды статусы +
  // свежее состояние (воркер докармливает лягушку, счётчики растут сами).
  const pendingCount = checks.filter((c) => c.status === 'PENDING' || c.status === 'CHECKING').length
  // Очередь опустела — реплика «Слова в очереди…» больше не враль: она висела,
  // пока игрок не сделал следующее действие, и пугала «застрявшей» очередью.
  useEffect(() => {
    if (pendingCount === 0) {
      setBubble((b) => (b?.text === 'Слова в очереди — лягушка попробует их сейчас…' ? null : b))
    }
  }, [pendingCount])
  useEffect(() => {
    if (phase !== 'game' || pendingCount === 0 || !state?.frogId) return
    let alive = true
    const poll = async () => {
      try {
        const res = await api.pollFrogFeed(profile.id, state.frogId, tzOffset)
        if (!alive || !mountedRef.current) return
        if (res.stats) applyServerStats(res.stats)
        if (res.state) {
          setState(res.state)
          useFrogStatus.getState().setState(res.state)
          if (!res.state.alive) {
            // Лягушка погибла, пока слова лежали в очереди — вернёмся на экран смерти
            setPhase('dead')
            setChecks([])
            return
          }
        }
        mergeChecks(res.checks)
      } catch {
        // сеть моргнула — следующий тик повторит
      }
    }
    const timer = window.setInterval(() => void poll(), 2000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [phase, pendingCount, state?.frogId, profile.id, tzOffset, mergeChecks])

  // Повторить отклонённую пару (слово не существует / проверка недоступна / …)
  const retryCheck = useCallback((c: FrogCheckDto) => {
    hiddenCheckIdsRef.current.add(c.id)
    setChecks((cur) => cur.filter((x) => x.id !== c.id))
    submitPairs([{ a: c.ru, b: c.word }])
  }, [submitPairs])

  // ── Обряд воскрешения: результат (звуки, переходы фаз, реплика духов) ──────
  const applyRitualResult = useCallback(
    (action: 'start' | 'answer' | 'cancel', status: FrogRitualStatus, message: string, nextState: FrogStateDto | null) => {
      if (action === 'cancel') {
        setRitualNote(null)
        setPhase('dead')
        return
      }
      if (action === 'start') {
        sfx.start()
        setRitualNote({ tone: 'info', text: message })
        setPhase('ritual')
        window.setTimeout(() => ritualInputRef.current?.focus(), 50)
        return
      }
      // action === 'answer'
      if (status === 'SAVED') {
        sfx.correct()
        setRitualNote({ tone: 'good', text: message })
        setRitualAnswer('')
        window.setTimeout(() => ritualInputRef.current?.focus(), 50)
      } else if (status === 'BURNED') {
        sfx.wrong()
        setRitualNote({ tone: 'warn', text: message })
        setRitualAnswer('')
        window.setTimeout(() => ritualInputRef.current?.focus(), 50)
      } else if (status === 'VALIDATION_DOWN') {
        setRitualNote({ tone: 'info', text: message }) // слово НЕ горит — можно повторить
      } else {
        setRitualNote({ tone: 'info', text: message })
      }
      if (status === 'RESURRECTED' && nextState) {
        // Обряд завершён: лягушка снова жива — продолжаем забег с нового дня
        setPhase('game')
        setRitualNote(null)
        setRitualAnswer('')
        sfx.finish()
        setCelebrate({
          title: `${nextState.frogName} воскрешена!`,
          text: `Обряд завершён: в словаре ${nextState.totalWords} ${pluralRu(nextState.totalWords, ['слово', 'слова', 'слов'])}. Рацион на сегодня: ${nextState.repeatGoal} ${pluralRu(nextState.repeatGoal, ['повтор', 'повтора', 'повторов'])} из списка + ${nextState.newWordsGoal} ${pluralRu(nextState.newWordsGoal, ['новое слово', 'новых слова', 'новых слов'])}.`,
        })
      }
    },
    [],
  )

  // action 'start' — духи предлагают слова погибшего забега; 'answer' — ответ на
  // текущее слово (верный — спасено, ошибочный — сгорело); 'cancel' — прервать.
  // Обряд завершается воскрешением: сервер сам считает день из оставшихся слов.
  const ritualAct = useCallback(
    async (action: 'start' | 'answer' | 'cancel', answer?: string) => {
      if (ritualBusy) return
      setRitualBusy(true)
      try {
        const res = await api.frogRitual({
          playerId: profile.id,
          frogId: state?.frogId,
          action,
          answer,
          tzOffset,
          name: profile.name,
          avatar: profile.avatar,
        })
        if (!mountedRef.current) return
        if (res.stats) applyServerStats(res.stats)
        if (res.state) {
          setState(res.state)
          useFrogStatus.getState().setState(res.state)
        }
        applyRitualResult(action, res.status, res.message, res.state)
      } catch (e) {
        if (mountedRef.current) {
          setRitualNote({ tone: 'warn', text: e instanceof Error ? e.message : 'Обряд прервался — попробуй ещё раз' })
        }
      } finally {
        if (mountedRef.current) setRitualBusy(false)
      }
    },
    [ritualBusy, profile.id, profile.name, profile.avatar, tzOffset, applyRitualResult, state?.frogId],
  )

  // Страховка: фаза «ritual» без активного обряда на сервере — вернуться к экрану смерти
  useEffect(() => {
    if (phase === 'ritual' && state && !state.ritual?.active) setPhase('dead')
  }, [phase, state])

  // ── Повторение слов из списка: ответ/пропуск/предъявить следующее ──────────
  const frogRepeat = useCallback(
    async (op: 'answer' | 'skip' | 'next', answer?: string) => {
      if (!state?.frogId || repeatBusy) return
      setRepeatBusy(true)
      try {
        const res = await api.submitFrogRepeat({
          playerId: profile.id,
          frogId: state.frogId,
          op,
          answer,
          tzOffset,
          name: profile.name,
          avatar: profile.avatar,
        })
        if (!mountedRef.current) return
        if (res.stats) applyServerStats(res.stats)
        if (res.state) {
          setState(res.state)
          useFrogStatus.getState().setState(res.state)
          if (!res.state.alive) {
            setPhase('dead')
            return
          }
        }
        if (op === 'answer') {
          if (res.wasCorrect === true) {
            sfx.correct()
            setXpFloat((v) => v + 1)
          } else if (res.wasCorrect === false) {
            sfx.wrong()
          }
        }
        setRepeatNote({
          tone: res.wasCorrect === false ? 'warn' : res.status === 'DONE' ? 'good' : res.wasCorrect === true ? 'good' : 'info',
          text: res.message,
        })
        setRepeatAnswer('')
        window.setTimeout(() => repeatInputRef.current?.focus(), 50)
      } catch (e) {
        if (mountedRef.current) {
          setRepeatNote({ tone: 'warn', text: e instanceof Error ? e.message : 'Повтор не прошёл — попробуй ещё раз' })
        }
      } finally {
        if (mountedRef.current) setRepeatBusy(false)
      }
    },
    [state?.frogId, repeatBusy, profile.id, profile.name, profile.avatar, tzOffset],
  )

  // Слово предъявляется само: зашли в игру, сменился день или ответили — а
  // предъявленного слова нет (и повторять есть что) — просим у лягушки следующее.
  // repeatAskedRef защищает от цикла: «EMPTY»-ответы не перезапрашиваем в тот же день,
  // НО пополнение списка новыми словами сбрасывает защиту — повторять уже есть что.
  useEffect(() => {
    if (phase !== 'game' || !state?.exists || !state.alive) return
    if (state.rationDone || state.godUnlocked || state.repeatsDone) return
    const fedCount = state.fedWords?.length ?? 0
    if (fedCount === 0) return
    if (repeatLastFedCountRef.current !== fedCount) {
      repeatLastFedCountRef.current = fedCount
      repeatAskedRef.current = ''
    }
    if (state.repeatNow) {
      repeatAskedRef.current = ''
      return
    }
    const askedKey = `${state.frogId}:${state.dayNumber}`
    if (repeatAskedRef.current === askedKey) return
    repeatAskedRef.current = askedKey
    void frogRepeat('next')
  }, [phase, state, frogRepeat])

  // ── Создание лягушки (новая или рестарт погибшей) ──────────────────────────
  const createFrog = useCallback(async (opts: {
    frogId?: string // рестарт конкретной лягушки (после смерти)
    force?: boolean
    frogName: string
    lang: string
    emoji: string
    color: string
  }) => {
    setManageBusy(true)
    setRunError('')
    try {
      const res = await api.createFrogRun({
        playerId: profile.id,
        frogName: opts.frogName,
        lang: opts.lang,
        emoji: opts.emoji,
        color: opts.color,
        frogId: opts.frogId,
        force: opts.force,
        tzOffset,
        name: profile.name,
        avatar: profile.avatar,
      })
      if (!mountedRef.current) return
      applyServerStats(res.stats)
      setState(res.state)
      setActiveFrogId(profile.id, res.state.frogId)
      useFrogStatus.getState().setState(res.state)
      setPhase('game')
      setCelebrate(null)
      setManageOpen(false)
      setRestartOpen(false)
      setChecks([])
      hiddenCheckIdsRef.current = new Set()
      celebratedRef.current = new Set()
      sfx.start()
      setBubble({
        text: opts.frogId
          ? `Привет! Я снова — ${res.state.frogName}. Новый забег — новые слова! Покормите меня, и я сбегу от Оли.`
          : `Привет! Я — ${res.state.frogName}. Покормите меня словами, и я сбегу от Оли!`,
        tone: 'info',
      })
      void loadFrogs()
    } catch (e) {
      if (mountedRef.current) {
        setRunError(e instanceof Error ? e.message : 'Не удалось начать забег')
      }
    } finally {
      if (mountedRef.current) setManageBusy(false)
    }
  }, [profile.id, profile.name, profile.avatar, tzOffset, loadFrogs])

  // Кастомизация существующей лягушки (из переключателя): имя/иконка + цели рациона
  const customizeFrog = useCallback(async () => {
    if (!manageFrog) return
    setManageBusy(true)
    try {
      const res = await api.customizeFrog({
        playerId: profile.id,
        frogId: manageFrog.frogId,
        frogName: manageName,
        emoji: manageEmoji,
        color: manageColor,
        // Игрок сам задаёт, сколько повторных и новых слов в день
        repeatGoal: manageRepeatGoal,
        newWordsGoal: manageNewWordsGoal,
      })
      if (!mountedRef.current) return
      setManageOpen(false)
      setFrogs((cur) => (cur ? cur.map((f) => (f.frogId === res.frog.frogId ? { ...f, ...res.frog } : f)) : cur))
      // Если настроили активную лягушку — обновим её в текущем состоянии (цели
      // рациона влияют на панель повторений — перезагружаем состояние целиком)
      if (state && state.frogId === res.frog.frogId) {
        void loadState(res.frog.frogId)
      }
      const statusCur = useFrogStatus.getState().state
      if (statusCur && statusCur.frogId === res.frog.frogId) {
        useFrogStatus.getState().setState({
          ...statusCur,
          frogName: res.frog.frogName,
          emoji: res.frog.emoji,
          color: res.frog.color,
          lang: res.frog.lang,
        })
      }
      sfx.correct()
    } catch (e) {
      if (mountedRef.current) {
        setBubble({ text: e instanceof Error ? e.message : 'Не удалось настроить лягушку', tone: 'warn' })
      }
    } finally {
      if (mountedRef.current) setManageBusy(false)
    }
  }, [manageFrog, manageName, manageEmoji, manageColor, manageRepeatGoal, manageNewWordsGoal, profile.id, state, loadState])

  // ── Кормление: ввод пары (стороны в любом порядке) ─────────────────────────
  const feed = useCallback(() => {
    const a = ru.trim()
    const b = en.trim()
    if (!a || !b) {
      setBubble({ text: 'Напиши оба слова: русское и на языке лягушки.', tone: 'warn' })
      return
    }
    submitPairs([{ a, b }])
  }, [ru, en, submitPairs])

  // ── Эволюция и производные значения ────────────────────────────────────────
  const stageInfo = state ? frogStageOf(state.totalWords) : null
  const evo = state ? frogEvolutionProgress(state.totalWords) : null
  const maxStep = FROG_EVOLUTION_STEPS[FROG_EVOLUTION_STEPS.length - 1]
  const vocab = state?.fedWords ?? []
  const activeLang = frogLangByCode(state?.lang ?? newLang)

  // ── Удаление лягушки: подтверждение «уверены ли вы, что хотите избавиться
  // от бедной лягушки» — после него забег, слова и очередь проверок исчезают навсегда.
  // useCallback стоит ДО ранних возвратов (rules-of-hooks): хук не может быть
  // после условного рендера обряда/экранов.
  const confirmDeleteFrog = useCallback(async () => {
    if (!deleteFrogTarget || deleteFrogBusy) return
    const target = deleteFrogTarget
    const wasActive = target.frogId === state?.frogId
    setDeleteFrogBusy(true)
    try {
      await api.deleteFrog({ playerId: profile.id, frogId: target.frogId })
      if (!mountedRef.current) return
      setDeleteFrogTarget(null)
      await loadFrogs()
      if (wasActive) {
        // Удалили активную лягушку: сервер откатится на другую (или пустое состояние)
        setChecks([])
        hiddenCheckIdsRef.current = new Set()
        celebratedRef.current = new Set()
        await loadState()
      }
      if (mountedRef.current) {
        setBubble({ text: `Лягушка «${target.frogName}» отпущена на волю — её забег удалён.`, tone: 'info' })
      }
    } catch (e) {
      if (mountedRef.current) {
        setBubble({ text: e instanceof Error ? e.message : 'Не удалось удалить лягушку', tone: 'warn' })
      }
    } finally {
      if (mountedRef.current) setDeleteFrogBusy(false)
    }
  }, [deleteFrogTarget, deleteFrogBusy, profile.id, loadFrogs, loadState, state?.frogId])

  // ── Экран ошибки ───────────────────────────────────────────────────────────
  if (phase === 'loading') {
    return (
      <FullScreen>
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-2 font-black text-teal-300">
            <Loader2 className="h-5 w-5 animate-spin" /> Лягушка пробирается сквозь болота…
          </div>
        </div>
      </FullScreen>
    )
  }

  if (phase === 'error') {
    return (
      <FullScreen>
        <div className="absolute inset-0 grid place-items-center p-4">
          <div className={`w-full max-w-sm rounded-2xl border-slate-400/30 p-5 text-center ${PANEL}`}>
            <p className="mb-4 font-bold text-red-300">{errorText || 'Болото затопило соединение.'}</p>
            <Button onClick={() => void loadState()} className="h-11 w-full bg-teal-600 font-black text-white hover:bg-teal-500">
              Попробовать снова
            </Button>
          </div>
        </div>
      </FullScreen>
    )
  }

  // ── Экран обряда воскрешения (духи предлагают слова погибшего забега) ──
  if (phase === 'ritual' && state?.ritual?.active) {
    const ritual = state.ritual
    const current = ritual.current
    const remaining = Math.max(0, ritual.total - ritual.asked)
    const ruToTarget = current?.dir !== 'EN2RU'
    return (
      <FullScreen
        scene={
          <>
            <FrogDeathScene className="absolute inset-0 h-full w-full" frogName={state.frogName} />
            <div className="pointer-events-none absolute inset-0 bg-[#02110f]/55" />
          </>
        }
      >
        <div className="absolute inset-0 grid place-items-center overflow-y-auto p-3 sm:p-4">
          <div className={`frog-panel-in w-full max-w-md rounded-2xl border-slate-400/30 p-4 sm:p-5 ${PANEL}`}>
            <h1 className="text-center text-2xl font-black tracking-wide text-purple-300 sm:text-3xl">
              ОБРЯД ВОСКРЕШЕНИЯ
            </h1>
            <p className="mt-1.5 text-center text-xs leading-relaxed text-slate-300 sm:text-sm">
              Духи болота предлагают слова, которые ела «{state.frogName}». Верный перевод — слово спасено, ошибка —
              слово <span className="font-bold text-red-300">сгорает навсегда</span>. Когда все слова кончатся — лягушка воскреснет.
            </p>

            {/* Счёт обряда: спасено / сгорело / осталось */}
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2 py-2">
                <div className="text-lg font-black text-emerald-300">{ritual.kept}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-200/80">Спасено</div>
              </div>
              <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-2 py-2">
                <div className="text-lg font-black text-red-300">{ritual.burned}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-red-200/80">Сгорело</div>
              </div>
              <div className="rounded-xl border border-slate-400/30 bg-slate-800/70 px-2 py-2">
                <div className="text-lg font-black text-slate-200">{remaining}</div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-slate-300">Осталось</div>
              </div>
            </div>

            {current ? (
              <>
                {/* Текущее слово: то русское (вводим перевод), то иностранное (вводим русский) */}
                <div className="mt-4 rounded-xl border border-purple-300/30 bg-purple-500/10 px-4 py-3 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-purple-200/90">
                    {ruToTarget ? `Переведи ${activeLang.nameIn}:` : 'Переведи на русский:'}
                  </p>
                  <p className="frog-timer-glow mt-1 break-words text-2xl font-black text-white sm:text-3xl">
                    {ruToTarget ? current.ru : current.en}
                  </p>
                </div>
                <div className="mt-3">
                  <label htmlFor="ritual-answer" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-300">
                    Твой перевод
                  </label>
                  <Input
                    id="ritual-answer"
                    ref={ritualInputRef}
                    value={ritualAnswer}
                    disabled={ritualBusy}
                    onChange={(e) => setRitualAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && ritualAnswer.trim()) void ritualAct('answer', ritualAnswer.trim())
                    }}
                    placeholder={ruToTarget ? `перевод ${activeLang.nameIn}` : 'русский перевод'}
                    className="h-12 border-purple-300/40 bg-slate-800/80 text-lg text-white placeholder:text-slate-500"
                    autoComplete="off"
                  />
                  <Button
                    onClick={() => void ritualAct('answer', ritualAnswer.trim())}
                    disabled={ritualBusy || !ritualAnswer.trim()}
                    className="mt-2.5 h-12 w-full bg-gradient-to-b from-purple-500 to-purple-700 text-base font-black tracking-wide text-white shadow-[0_0_24px_rgba(168,85,247,0.35)] hover:from-purple-400 hover:to-purple-600 disabled:opacity-50"
                  >
                    {ritualBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flame className="mr-1.5 h-4 w-4" />}
                    Ответить духам
                  </Button>
                </div>
                {ritualNote && (
                  <p
                    aria-live="polite"
                    className={`mt-2.5 text-center text-sm font-bold ${
                      ritualNote.tone === 'good' ? 'text-emerald-300' : ritualNote.tone === 'warn' ? 'text-red-300' : 'text-sky-200'
                    }`}
                  >
                    {ritualNote.text}
                  </p>
                )}
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  Слово {Math.min(ritual.asked + 1, ritual.total)} из {ritual.total} · подсказки перевода не будет — вспоминай сам
                </p>
              </>
            ) : (
              <div className="mt-4 flex items-center justify-center gap-2 text-sm font-bold text-purple-200">
                <Loader2 className="h-4 w-4 animate-spin" /> Завершаем обряд…
              </div>
            )}

            <Button
              variant="outline"
              onClick={() => void ritualAct('cancel')}
              disabled={ritualBusy}
              className="mt-4 h-10 w-full border-slate-500/50 bg-slate-800/60 font-bold text-slate-300 hover:bg-slate-700/70"
            >
              Прервать обряд (спасённое уже учтено)
            </Button>
          </div>
        </div>
      </FullScreen>
    )
  }

  // ── Диалог рестарта (рендерится и на экране смерти, и в игре) ──────────────
  // Раньше диалог был только в основной ветке рендера, а экран смерти — ранний
  // return: на dead-фазе диалога не было в DOM, и «НАЧАТЬ ЗАНОВО» выглядело как
  // «ничего не происходит». Теперь одна переменная вставляется в обе ветки.
  const restartDialog = (
    <AlertDialog open={restartOpen} onOpenChange={setRestartOpen}>
      <AlertDialogContent className="max-w-md rounded-2xl border-slate-400/30 bg-[#0a1523] text-white">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-amber-300">Начать забег заново?</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-300">
            Слова, дни и норма «{state?.frogName}» сбросятся. Рекорд слов и побеги останутся. Язык и иконка сохранятся.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="restart-frog-name" className="block text-[11px] font-bold uppercase tracking-wide text-slate-300">
            Имя лягушки
          </label>
          <div className="flex gap-2">
            <Input
              id="restart-frog-name"
              value={restartName}
              onChange={(e) => setRestartName(e.target.value)}
              maxLength={60}
              placeholder="Например, Ква"
              className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && restartName.trim() && state) {
                  void createFrog({ frogId: state.frogId, frogName: restartName, lang: state.lang, emoji: state.emoji, color: state.color })
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setRestartName(pickName())}
              className="h-11 shrink-0 border-slate-500/50 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80"
              aria-label="Случайное имя"
              title="Случайное имя"
            >
              <Dices className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {/* Ошибка рестарта — прямо в диалоге: раньше текст был виден только на
            экране смерти позади модалки, и «начать заново» выглядело как «ничего не происходит» */}
        {runError && (
          <p role="alert" className="text-sm font-bold text-red-300">
            {runError}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={busy}
            className="rounded-xl border-slate-500/50 bg-slate-800/80 font-bold text-slate-200 hover:bg-slate-700/80"
          >
            Отмена
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault()
              if (state) void createFrog({ frogId: state.frogId, frogName: restartName, lang: state.lang, emoji: state.emoji, color: state.color })
            }}
            disabled={busy || !restartName.trim()}
            className="rounded-xl bg-gradient-to-b from-sky-400 to-cyan-600 font-black tracking-wide text-white hover:from-sky-300 hover:to-cyan-500"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Начать заново'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )


  const deleteFrogDialog = (
    <AlertDialog open={Boolean(deleteFrogTarget)} onOpenChange={(v) => !v && setDeleteFrogTarget(null)}>
      <AlertDialogContent className="max-w-md rounded-2xl border-slate-400/30 bg-[#0a1523] text-white">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-red-300">Избавиться от бедной лягушки?</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-300">
            «{deleteFrogTarget?.frogName}» ({deleteFrogTarget ? frogLangByCode(deleteFrogTarget.lang).name : ''}, день{' '}
            {deleteFrogTarget?.dayNumber}, {deleteFrogTarget?.totalWords} слов) исчезнет навсегда вместе со своим забегом:
            слова, дни и рекорды не восстановить. Уверены?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={deleteFrogBusy}
            className="rounded-xl border-slate-500/50 bg-slate-800/80 font-bold text-slate-200 hover:bg-slate-700/80"
          >
            Оставить лягушку
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault()
              void confirmDeleteFrog()
            }}
            disabled={deleteFrogBusy}
            className="rounded-xl bg-gradient-to-b from-red-500 to-red-700 font-black tracking-wide text-white hover:from-red-400 hover:to-red-600"
          >
            {deleteFrogBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="mr-1 h-4 w-4" />}
            Избавиться
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  // ── Диалог создания/кастомизации лягушки — общая переменная manageDialog ──
  // Рендерится В ОБОИХ ветках: в игре и на экране смерти/заведения (раньше был
  // только в игровой ветке после раннего return — на экране смерти не было
  // способа завести НОВУЮ лягушку, не трогая погибшую/текущую).
  const manageDialog = (
    <FrogManageDialog
      open={manageOpen}
      frog={manageFrog}
      busy={manageBusy}
      name={manageName}
      onName={setManageName}
      lang={manageLang}
      onLang={setManageLang}
      emoji={manageEmoji}
      onEmoji={setManageEmoji}
      color={manageColor}
      onColor={setManageColor}
      repeatGoal={manageRepeatGoal}
      onRepeatGoal={setManageRepeatGoal}
      newWordsGoal={manageNewWordsGoal}
      onNewWordsGoal={setManageNewWordsGoal}
      onSubmit={() => {
        if (manageFrog) void customizeFrog()
        else void createFrog({ frogName: manageName, lang: manageLang, emoji: manageEmoji, color: manageColor })
      }}
      onCancel={() => setManageOpen(false)}
    />
  )

  // ── Экран заведения лягушки / экран смерти ─────────────────────────────────
  if (phase === 'new' || phase === 'dead') {
    const dead = phase === 'dead'
    const nextEvoAt = dead && state ? frogEvolutionProgress(state.totalWords).nextAt : null
    const evoLeft = dead && state && nextEvoAt ? nextEvoAt - state.totalWords : 0
    const otherFrogs = (frogs ?? []).filter((f) => !dead || f.frogId !== state?.frogId)
    return (
      <FullScreen
        scene={
          dead ? (
            <>
              <FrogDeathScene className="absolute inset-0 h-full w-full" frogName={state?.frogName} />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#02110f] via-[#02110f]/35 to-transparent" />
            </>
          ) : (
            <>
              <FrogScene stageIndex={0} />
              <div className="pointer-events-none absolute inset-0 bg-[#02110f]/45" />
            </>
          )
        }
      >
        {/* Панель слева на планшетах/десктопе: надгробие с именем питомца остаётся видно
            справа — раньше центральное меню перекрывало весь фон с могилой */}
        <div className="absolute inset-0 grid place-items-center overflow-y-auto p-3 sm:p-4 md:justify-items-start md:pl-6">
          <div className={`frog-panel-in w-full max-w-md rounded-2xl border-slate-400/30 p-4 sm:p-5 ${PANEL}`}>
            {dead && state ? (
              <>
                <h1 className="frog-timer-glow text-center text-3xl font-black tracking-wide text-cyan-300 sm:text-4xl">
                  ИГРА ОКОНЧЕНА!
                </h1>
                <p className="mt-2 text-center text-sm font-bold text-amber-200 sm:text-base">
                  Оля настигла и съела «{state.frogName}»! Она погибла от кринжа…
                </p>
                {/* Надгробие на фоне, но имя читается и в панели: R.I.P. + имя питомца */}
                <p className="mt-2 text-center text-xs font-black uppercase tracking-[0.2em] text-slate-400">
                  🕯 R.I.P. — <span className="normal-case tracking-normal">{state.frogName}</span>
                </p>
                {/* Реплика Ольги у надгробия (как на референсе) */}
                <div className="relative mx-auto mt-3 max-w-[95%] rounded-2xl border-2 border-amber-200/70 bg-[#f7f1df] px-4 py-2.5 text-center shadow-[0_6px_20px_rgba(0,0,0,0.45)]">
                  <span className="absolute -bottom-2 left-8 h-4 w-4 rotate-45 border-b-2 border-r-2 border-amber-200/70 bg-[#f7f1df]" aria-hidden />
                  <p className="text-sm font-black text-[#5a4632] sm:text-base">«Я всегда мечтала о такой лягушке!»</p>
                  <p className="mt-0.5 text-[11px] font-bold text-[#8a7358]">— Оля, забирая лягушку себе</p>
                </div>
                <div className="mt-4 space-y-1.5 rounded-xl border border-slate-400/20 bg-slate-800/60 p-3.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-300">Прожито дней:</span>
                    <span className="font-black text-amber-300">{state.dayNumber}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-300">Скормлено слов:</span>
                    <span className="font-black text-amber-300">{state.totalWords}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-300">До эволюции оставалось:</span>
                    <span className="font-black text-amber-300">
                      {evoLeft} {pluralRu(evoLeft, ['слово', 'слова', 'слов'])}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 border-t border-slate-400/20 pt-1.5">
                    <span className="text-slate-300">Рекорд слов за забег:</span>
                    <span className="font-black text-amber-300">{state.bestTotalWords}</span>
                  </div>
                </div>
                <p className="mt-3 text-center text-xs text-slate-400">
                  {state.totalWords > 0
                    ? 'Или проведи обряд воскрешения: вспомни скормленные слова — верные спасут лягушку, ошибочные сгорят.'
                    : 'Весь прогресс забега сброшен — новый питомец ждёт имени!'}
                </p>
                {state.totalWords > 0 && (
                  <Button
                    onClick={() => void ritualAct('start')}
                    disabled={ritualBusy}
                    className="mt-3 h-12 w-full bg-gradient-to-b from-purple-500 to-purple-700 text-base font-black tracking-wide text-white shadow-[0_0_24px_rgba(168,85,247,0.3)] hover:from-purple-400 hover:to-purple-600"
                  >
                    {ritualBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="mr-1.5 h-5 w-5" />}
                    ОБРЯД ВОСКРЕШЕНИЯ
                  </Button>
                )}
                {/* Рестарт этой лягушки: новое имя в диалоге */}
                <Button
                  onClick={() => {
                    setRestartName(pickName())
                    setRestartOpen(true)
                  }}
                  disabled={busy || ritualBusy}
                  className="mt-2 h-12 w-full bg-gradient-to-b from-sky-400 to-cyan-600 text-base font-black tracking-wide text-white shadow-[0_0_24px_rgba(34,211,238,0.35)] hover:from-sky-300 hover:to-cyan-500 disabled:opacity-50"
                >
                  НАЧАТЬ ЗАНОВО
                </Button>
                {runError && <p className="mt-2 text-center text-sm font-bold text-red-300">{runError}</p>}
                {/* Другие лягушки: переключиться, не рестартуя эту */}
                {otherFrogs.length > 0 && (
                  <div className="mt-3 border-t border-slate-400/20 pt-3">
                    <p className="mb-1.5 text-center text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Или прыгни к другой лягушке
                    </p>
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {otherFrogs.map((f) => (
                        <button
                          key={f.frogId}
                          type="button"
                          onClick={() => void switchFrog(f.frogId)}
                          className="flex items-center gap-1.5 rounded-full border border-slate-500/40 bg-slate-800/70 px-2.5 py-1 text-xs font-bold text-slate-200 transition hover:bg-slate-700/70"
                          title={`${f.frogName} · ${frogLangByCode(f.lang).name}${f.alive ? '' : ' · погибла'}`}
                        >
                          <FrogIcon emoji={f.emoji} color={f.color} size={22} />
                          <span className="max-w-[120px] truncate">{f.frogName}</span>
                          <span aria-hidden>{frogLangByCode(f.lang).flag}</span>
                          {!f.alive && <span aria-hidden>⚰️</span>}
                        </button>
                      ))}
                      {/* Новая лягушка: создаётся ОТДЕЛЬНОЙ записью — забег, слова и
                          дни погибшей остаются нетронутыми (можно вернуться чипом ⚰️) */}
                      <button
                        type="button"
                        onClick={() => {
                          setManageFrog(null)
                          setManageName(pickName())
                          setManageLang('en')
                          setManageEmoji('🐸')
                          setManageColor('')
                          setManageRepeatGoal(10)
                          setManageNewWordsGoal(3)
                          setManageOpen(true)
                        }}
                        className="flex items-center gap-1.5 rounded-full border border-emerald-500/50 bg-emerald-900/40 px-2.5 py-1 text-xs font-bold text-emerald-200 transition hover:bg-emerald-800/60"
                        title="Завести новую лягушку — прогресс погибшей сохранится"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden /> Новая лягушка
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <h1 className="text-center text-2xl font-black text-amber-300 sm:text-3xl">🐸 Заведи лягушку</h1>
                <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-slate-300">
                  <li>🐸 Ты сам вспоминаешь пару: слово на русском и его перевод {activeLang.nameIn}.</li>
                  <li>🔤 Порядок не важен: «книга — book» или «book — книга» — раскладку менять не нужно.</li>
                  <li>⏰ Один таймер — до прихода Оли (полночь по твоим часам). Думай в своём темпе.</li>
                  <li>📈 Рацион дня: 10 повторов слов из списка + 3 новых слова — по умолчанию; числа меняются в настройках лягушки (карандаш в переключателе). Первый день забега — 10 новых слов без повторений, дальше — по схеме.</li>
                  <li>🔄 Повторение: лягушка сама предлагает слова из списка (проблемные — чаще). Верно — слово показывается реже, ошибка — даст другое слово, а это вернётся уже завтра.</li>
                  <li>💀 Не успеешь до прихода Оли — лягушка погибнет от кринжа, и всё начнётся заново.</li>
                  <li>✨ За новое слово +{FROG_XP_PER_WORD} XP, за верный повтор +{FROG_XP_PER_REPEAT} XP. На брейкпоинтах лягушка эволюционирует.</li>
                  <li>🌍 Лягушек может быть несколько — по одной на язык (переключатель в игре).</li>
                </ul>
              </>
            )}

            {!dead && (
              <>
                {/* Выбор языка (только при заведении новой лягушки) */}
                <div className="mt-4">
                  <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-400">
                    Язык изучения
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                    {FROG_LANGS.map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setNewLang(l.code)}
                        aria-pressed={newLang === l.code}
                        title={l.name}
                        className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-2 text-[11px] font-black transition ${
                          newLang === l.code
                            ? 'border-amber-300/70 bg-amber-400/15 text-amber-200'
                            : 'border-slate-500/40 bg-slate-800/70 text-slate-300 hover:bg-slate-700/70'
                        }`}
                      >
                        <span aria-hidden className="text-lg leading-none">{l.flag}</span>
                        {l.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3">
                  <label htmlFor="frog-name" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-400">
                    Имя лягушки
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="frog-name"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      maxLength={60}
                      placeholder="Например, Ква"
                      className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !busy) void createFrog({ frogName: newName, lang: newLang, emoji: newEmoji, color: newColor })
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setNewName(pickName())}
                      className="h-11 shrink-0 border-slate-500/50 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80"
                      aria-label="Случайное имя"
                      title="Случайное имя"
                    >
                      <Dices className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {/* Кастомизация: эмодзи + цвет (в свернутых рядах) */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {FROG_EMOJIS.slice(0, 6).map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => setNewEmoji(e)}
                      aria-pressed={newEmoji === e}
                      aria-label={`Эмодзи ${e}`}
                      className={`grid h-8 w-8 place-items-center rounded-lg border text-base transition ${
                        newEmoji === e ? 'border-amber-300/70 bg-amber-400/15' : 'border-slate-500/40 bg-slate-800/70 hover:bg-slate-700/70'
                      }`}
                    >
                      {e}
                    </button>
                  ))}
                  <span className="mx-1 h-6 w-px bg-slate-500/40" aria-hidden />
                  {FROG_COLORS.map((c) => (
                    <button
                      key={c.value || 'default'}
                      type="button"
                      onClick={() => setNewColor(c.value)}
                      aria-pressed={newColor === c.value}
                      title={c.label}
                      className={`h-7 w-7 rounded-lg border-2 transition ${newColor === c.value ? 'border-amber-300' : 'border-white/20 hover:border-white/50'}`}
                      style={{ backgroundColor: frogIconColor(c.value) }}
                    />
                  ))}
                </div>
                <Button
                  onClick={() => void createFrog({ frogName: newName, lang: newLang, emoji: newEmoji, color: newColor })}
                  disabled={busy || !newName.trim()}
                  className="mt-4 h-12 w-full bg-gradient-to-b from-sky-400 to-cyan-600 text-lg font-black tracking-wide text-white shadow-[0_0_24px_rgba(34,211,238,0.35)] hover:from-sky-300 hover:to-cyan-500"
                >
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Начать забег'}
                </Button>
                {runError && <p className="mt-2 text-center text-sm font-bold text-red-300">{runError}</p>}
              </>
            )}
            {dead && onExitMenu && (
              <Button
                variant="outline"
                onClick={onExitMenu}
                className="mt-2 h-11 w-full border-slate-500/50 bg-slate-800/60 font-bold text-slate-200 hover:bg-slate-700/70"
              >
                В меню
              </Button>
            )}
          </div>
        </div>
        {restartDialog}
        {manageDialog}
        {deleteFrogDialog}
      </FullScreen>
    )
  }

  // ── Игровая сцена (fullscreen) ─────────────────────────────────────────────
  if (!state || !stageInfo || !evo) return null
  const rationDone = state.rationDone
  // Бипка за сегодня получена? Сервер хранит последний учебный день (lastStudyDay),
  // сравниваем с локальным календарным днём устройства игрока.
  const bipToday = profile.lastStudyDay === frogLocalDayKey(Date.now(), tzOffset)
  // Новая часть рациона закрыта? Повторная — отдельная панель (лгушка предлагает слова)
  const newWordsDone = !state.godUnlocked && state.fedToday >= state.newWordsGoal
  const repeatActive =
    state.alive && !rationDone && !state.repeatsDone && !state.godUnlocked && ((state.fedWords?.length ?? 0) > 0 || Boolean(state.repeatNow))

  const bubbleTone =
    bubble?.tone === 'good'
      ? 'border-emerald-400/50 bg-[#06231b]/92 text-emerald-100'
      : bubble?.tone === 'warn'
        ? 'border-red-400/60 bg-[#260c0c]/92 text-red-100'
        : 'border-amber-300/50 bg-[#1d1505]/92 text-amber-100'

  return (
    <FullScreen scene={<FrogScene stageIndex={stageInfo.index} />}>
      {/* Оля подсматривает из-за панели словаря (на мобиле — из правого края) */}
      <OlyaPeek className="pointer-events-none absolute bottom-[34%] right-0 z-10 hidden h-[36%] w-auto sm:block lg:bottom-[24%] lg:h-[48%] lg:right-[302px]" />

      {/* ── Верхние панели: таймер + прогресс ── */}
      <div className="absolute left-0 right-0 top-0 z-20 flex flex-wrap items-start gap-2 p-3 sm:gap-3 sm:p-4 lg:right-[324px]">
        {/* Таймер: до прихода Оли, а после выполненного рациона — до следующего дня
            (лягушка уже сбежала, Оля не придёт — осталось дождаться новой нормы) */}
        <div
          className={`shrink-0 rounded-xl border-sky-400/40 px-3 py-1.5 sm:px-4 sm:py-2 ${PANEL}`}
          style={{ boxShadow: 'inset 0 0 0 2px rgba(56,189,248,0.14), 0 8px 24px rgba(0,0,0,0.5)' }}
        >
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wide text-sky-200/90 sm:text-[11px]">
              {rationDone ? 'До следующего дня' : 'До прихода Оли'}
            </span>
            <span className="rounded-full bg-sky-500/25 px-2 py-0.5 text-[10px] font-black text-sky-100">День {state.dayNumber}</span>
            {extendMin > 0 && (
              <span
                className="rounded-full bg-amber-400/25 px-2 py-0.5 text-[10px] font-black text-amber-100"
                title={`God-отсрочка: сегодня судный день на ${extendMin} минут позже (в ${String(Math.floor(extendMin / 60)).padStart(2, '0')}:${String(extendMin % 60).padStart(2, '0')})`}
              >
                ⏳ +{extendMin} мин
              </span>
            )}
          </div>
          <div className="frog-timer-glow font-mono text-2xl font-black tabular-nums text-cyan-300 sm:text-3xl">
            {countdown === null ? '--:--:--' : formatCountdown(countdown)}
          </div>
        </div>

        {/* Кнопка словаря (мобильная): в одной строке с таймером, на sm+ — в конце ряда */}
        <button
          type="button"
          onClick={() => setDictOpen(true)}
          aria-label="Открыть словарный запас"
          className={`relative ml-auto grid h-12 w-12 shrink-0 place-items-center rounded-xl border-slate-400/30 text-slate-200 hover:bg-slate-700/50 sm:order-last sm:ml-0 ${PANEL} lg:hidden`}
        >
          <BookOpen className="h-5 w-5" />
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-emerald-500 px-1 text-[10px] font-black text-white">
            {vocab.length}
          </span>
        </button>

        {/* Переключатель лягушек: эмодзи активной лягушки на её цвете + флаг языка */}
        <button
          type="button"
          onClick={() => {
            setSwitcherOpen((v) => !v)
            void loadFrogs()
          }}
          aria-label="Переключить лягушку"
          title={`Лягушки (${frogs?.length ?? 1}) — переключить или завести новую`}
          className={`relative grid h-12 w-12 shrink-0 place-items-center rounded-xl border-slate-400/30 sm:order-last ${PANEL}`}
        >
          <span className="grid place-items-center rounded-full text-lg" style={{ backgroundColor: frogIconColor(state.color), width: 30, height: 30 }}>
            {state.emoji}
          </span>
          <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border border-white/30 bg-[#0a1523] text-[10px]">
            {activeLang.flag}
          </span>
          {(frogs?.length ?? 0) > 1 && (
            <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-500 px-1 text-[9px] font-black text-white">
              {frogs!.length}
            </span>
          )}
        </button>

        {/* God-режим: снять/вернуть дневной лимит своей лягушки — кнопка прямо в игре,
            чтобы владельцу не приходилось искать её в god-панели профиля */}
        {godActive && state.alive && (
          <button
            type="button"
            onClick={() => void godUnlock()}
            aria-label={state.godUnlocked ? 'Вернуть дневной лимит' : 'Снять дневной лимит'}
            title={state.godUnlocked ? 'God: вернуть дневной лимит' : 'God: снять дневной лимит (дни идут подряд без ожидания полуночи)'}
            className={`relative grid h-12 w-12 shrink-0 place-items-center rounded-xl border-purple-400/40 text-purple-200 hover:bg-purple-900/40 sm:order-last ${PANEL}`}
          >
            {godBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : state.godUnlocked ? <Lock className="h-5 w-5" /> : <Unlock className="h-5 w-5" />}
            {state.godUnlocked && <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-purple-500 text-[9px] font-black text-white">∞</span>}
          </button>
        )}

        {/* Прогресс дня + эволюция. На узких экранах уходит второй строкой на всю ширину */}
        <div className={`relative w-full min-w-0 rounded-xl border-slate-400/30 px-3 py-2 sm:w-auto sm:max-w-xl sm:flex-1 sm:px-4 sm:py-2.5 ${PANEL}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-black text-white sm:text-base">
              🔄 Повторы: <span className="text-sky-300">{state.repeatedToday}</span>
              <span className="text-slate-400">/{state.repeatGoal}</span>
              <span className="mx-1.5 text-slate-500" aria-hidden>
                ·
              </span>
              ✨ Новые: <span className="text-emerald-400">{state.fedToday}</span>
              {state.fedToday > state.newWordsGoal ? (
                <span className="text-slate-400"> · норма {state.newWordsGoal}</span>
              ) : (
                <span className="text-slate-400">/{state.newWordsGoal}</span>
              )}
            </span>
            {/* Индикатор «бипка за сегодня получена?» — рядом с рационом дня:
                две ежедневные обязанности видно одним взглядом */}
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black sm:text-[11px] ${
                bipToday ? 'bg-amber-400/90 text-slate-950' : 'bg-slate-700/80 text-slate-300'
              }`}
              title={bipToday ? 'Бипка за сегодня получена (юнит пройден)' : 'Бипка за сегодня ещё не получена — пройдите юнит'}
            >
              ⚡ бипка: {bipToday ? 'есть' : 'нет'}
            </span>
            <span className="hidden shrink-0 rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-black text-slate-950 sm:inline">
              +{FROG_XP_PER_WORD} XP слово · +{FROG_XP_PER_REPEAT} повтор
            </span>
            {xpFloat > 0 && (
              <span key={xpFloat} className="frog-xp-float pointer-events-none absolute right-3 top-1 text-sm font-black text-amber-300">
                +XP
              </span>
            )}
          </div>
          {/* Шкала эволюции с брейкпоинтами. Метки разнесены по двум рядам:
              соседние точки (10 и 50) на узкой панели сливаются в одно пятно */}
          <div className="relative mt-1.5 pb-6">
            <div className="h-2.5 overflow-hidden rounded-full border border-slate-600/60 bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 transition-[width] duration-500"
                style={{ width: `${Math.round(evo.progress * 100)}%` }}
              />
            </div>
            {FROG_EVOLUTION_STEPS.map((step, i) => {
              const reached = state.totalWords >= step
              const left = (step / maxStep) * 100
              return (
                <div key={step} className="absolute top-0 -translate-x-1/2" style={{ left: `${left}%` }}>
                  <span
                    className={`mx-auto -mt-0.5 block h-3.5 w-3.5 rounded-full ring-2 ring-[#0a1523] ${reached ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]' : 'bg-slate-500'}`}
                  />
                  <span
                    className={`hidden text-center text-[9px] font-bold sm:block ${i % 2 === 1 ? 'sm:mt-3.5' : 'mt-0.5'} ${reached ? 'text-amber-300' : 'text-slate-400'}`}
                  >
                    {step}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="text-[10px] font-bold text-slate-300 sm:text-[11px]">
            {evo.nextAt === null
              ? 'Максимальная стадия — легенда болот!'
              : `Эволюция: ${stageInfo.stage.title} → следующая на ${evo.nextAt} словах`}
          </div>
        </div>
      </div>

      {/* ── Панель переключения лягушек ── */}
      {switcherOpen && (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Закрыть выбор лягушки"
            className="absolute inset-0 h-full w-full cursor-default bg-black/50"
            onClick={() => setSwitcherOpen(false)}
          />
          <div
            role="dialog"
            aria-label="Мои лягушки"
            className={`frog-panel-in absolute right-3 top-16 z-10 w-[92vw] max-w-sm rounded-2xl border-slate-400/30 p-3 sm:right-4 sm:top-20 ${PANEL}`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-black text-white">
                🐸 Мои лягушки
                <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold">{frogs?.length ?? 1}</span>
              </h2>
              <button
                type="button"
                onClick={() => setSwitcherOpen(false)}
                aria-label="Закрыть"
                className="grid h-7 w-7 place-items-center rounded-lg border border-slate-400/30 text-slate-300 hover:bg-slate-700/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="nice-scroll max-h-[46vh] overflow-y-auto pr-1">
              {(frogs ?? []).map((f) => {
                const fl = frogLangByCode(f.lang)
                const isActive = f.frogId === state.frogId
                return (
                  <div
                    key={f.frogId}
                    className={`mb-1.5 flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${
                      isActive ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-slate-400/15 bg-slate-800/70 hover:bg-slate-700/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void switchFrog(f.frogId)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      aria-label={`Переключиться на ${f.frogName}`}
                    >
                      <FrogIcon emoji={f.emoji} color={f.color} size={36} flag={fl.flag} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-black text-white">{f.frogName}</span>
                          {isActive && <span className="shrink-0 rounded-full bg-emerald-500 px-1.5 text-[9px] font-black text-white">здесь</span>}
                          {!f.alive && <span className="shrink-0 text-[10px]" title="Погибла — нужен рестарт или обряд">⚰️</span>}
                        </span>
                        <span className="block truncate text-[11px] font-bold text-slate-400">
                          {fl.flag} {fl.name} · день {f.dayNumber} · {f.totalWords} слов
                        </span>
                      </span>
                    </button>
                    {/* Кастомизация: имя/эмодзи/цвет/цели рациона */}
                    <button
                      type="button"
                      onClick={() => {
                        setManageFrog(f)
                        setManageName(f.frogName)
                        setManageLang(f.lang)
                        setManageEmoji(f.emoji)
                        setManageColor(f.color)
                        setManageRepeatGoal(f.repeatGoal > 0 ? f.repeatGoal : 10)
                        setManageNewWordsGoal(f.newWordsGoal >= 0 ? f.newWordsGoal : 3)
                        setSwitcherOpen(false)
                        setManageOpen(true)
                      }}
                      aria-label={`Настроить ${f.frogName}`}
                      title="Имя, эмодзи, цвет и рацион дня"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-400/30 text-slate-300 transition hover:bg-slate-600/60"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {/* Удалить ненужную лягушку — с подтверждением «уверены ли вы» */}
                    <button
                      type="button"
                      onClick={() => setDeleteFrogTarget(f)}
                      aria-label={`Удалить ${f.frogName}`}
                      title="Удалить лягушку (необратимо)"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-red-500/30 text-red-300/80 transition hover:bg-red-900/40 hover:text-red-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
            {/* Новая лягушка: свой язык + своя иконка */}
            <Button
              onClick={() => {
                setManageFrog(null)
                setManageName(pickName())
                setManageLang('en')
                setManageEmoji('🐸')
                setManageColor('')
                setManageRepeatGoal(10)
                setManageNewWordsGoal(3)
                setSwitcherOpen(false)
                setManageOpen(true)
              }}
              className="mt-2 h-10 w-full bg-gradient-to-b from-emerald-500 to-emerald-700 font-black text-white hover:from-emerald-400 hover:to-emerald-600"
            >
              <Plus className="mr-1.5 h-4 w-4" /> Новая лягушка (свой язык)
            </Button>
            <p className="mt-1.5 text-center text-[10px] leading-relaxed text-slate-400">
              У каждой лягушки свой язык и свой забег: слова, дни и нормы не смешиваются.
            </p>
          </div>
        </div>
      )}

      {/* ── Словарный запас: сайдбар (lg) ── */}
      <aside
        aria-label="Словарный запас"
        className={`absolute bottom-4 right-4 top-4 z-20 hidden w-[300px] flex-col overflow-hidden rounded-2xl border-slate-400/30 lg:flex ${PANEL}`}
      >
        <VocabPanel vocab={vocab} totalWords={state.totalWords} bestTotalWords={state.bestTotalWords} escapes={state.escapes} />
      </aside>

      {/* ── Низ: реплика лягушки + очередь проверки + ввод пары ── */}
      <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 px-3 pb-[calc(64px+env(safe-area-inset-bottom))] sm:px-4 lg:right-[324px]">
        <div aria-live="polite" className="w-full max-w-2xl">
          {bubble && (
            <div className={`inline-block max-w-full rounded-xl border px-4 py-2 text-sm font-bold shadow-xl ${bubbleTone}`}>
              {bubble.text}
            </div>
          )}
        </div>

        <div className={`w-full max-w-2xl rounded-2xl border-slate-400/30 p-3 ${PANEL}`}>
          {/* ── Панель повторения: лгушка предлагает слово из списка — игрок вводит перевод ── */}
          {repeatActive && (
            <div className="mb-2.5 rounded-xl border border-sky-400/40 bg-sky-500/10 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wide text-sky-200">
                  🔄 Повторение — {state.repeatedToday} из {state.repeatGoal}
                </span>
                {state.repeatNow && (
                  <button
                    type="button"
                    onClick={() => void frogRepeat('skip')}
                    disabled={repeatBusy}
                    aria-label="Пропустить слово без штрафа"
                    title="Пропустить — слово вернётся позже, штрафа нет"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-500/50 px-2.5 py-1 text-[11px] font-bold text-slate-300 transition hover:bg-slate-700/60 disabled:opacity-50"
                  >
                    <SkipForward className="h-3 w-3" aria-hidden /> Пропустить
                  </button>
                )}
              </div>
              {state.repeatNow ? (
                <>
                  <div className="text-center">
                    <div className="break-words text-2xl font-black text-white">
                      {state.repeatNow.dir === 'EN2RU' ? state.repeatNow.en : state.repeatNow.ru}
                    </div>
                    <div className="mt-0.5 text-[11px] font-bold text-sky-300/90">
                      {state.repeatNow.dir === 'EN2RU' ? 'Как это будет по-русски?' : `Как это будет ${activeLang.nameIn}?`}
                    </div>
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    <Input
                      ref={repeatInputRef}
                      value={repeatAnswer}
                      disabled={repeatBusy}
                      onChange={(e) => setRepeatAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && repeatAnswer.trim()) void frogRepeat('answer', repeatAnswer)
                      }}
                      placeholder="Перевод…"
                      aria-label="Перевод предложенного слова"
                      className="h-11 flex-1 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
                    />
                    <Button
                      onClick={() => void frogRepeat('answer', repeatAnswer)}
                      disabled={repeatBusy || !repeatAnswer.trim()}
                      className="h-11 shrink-0 bg-sky-500 font-black text-white hover:bg-sky-400"
                    >
                      {repeatBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Ответить'}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="py-1 text-center text-sm font-bold text-slate-300">
                  {repeatNote?.text ?? 'Готовим слово…'}
                </p>
              )}
              {state.repeatNow && repeatNote && (
                <p
                  className={`mt-2 text-center text-xs font-bold ${
                    repeatNote.tone === 'warn' ? 'text-red-300' : repeatNote.tone === 'good' ? 'text-emerald-300' : 'text-sky-200'
                  }`}
                  aria-live="polite"
                >
                  {repeatNote.text}
                </p>
              )}
            </div>
          )}

          {/* Живой счётчик очереди: считается из статусов и исчезает сам,
              когда все пары проверены (реплика больше не «липнет» навечно) */}
          {pendingCount > 0 && (
            <div
              className="mb-2 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-200"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
              <span>
                В очереди {pendingCount} {pluralRu(pendingCount, ['пара', 'пары', 'пар'])} — проверяем, лягушка скоро попробует.
              </span>
            </div>
          )}
          {/* Очередь проверки слов: ждуны + ошибки (появляются сразу после отправки) */}
          {checks.length > 0 && (
            <div className="nice-scroll mb-2.5 max-h-36 overflow-y-auto rounded-xl border border-slate-500/30 bg-slate-900/60 p-1.5" aria-live="polite" aria-label="Очередь проверки слов">
              {checks.map((c) => {
                const pending = c.status === 'PENDING' || c.status === 'CHECKING'
                const failed = c.status === 'DUPLICATE' || c.status === 'INVALID' || c.status === 'BAD_PAIR' || c.status === 'JUNK' || c.status === 'DOWN'
                return (
                  <div
                    key={c.id}
                    className={`mb-1 flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                      c.status === 'VALID'
                        ? 'border-emerald-400/40 bg-emerald-500/10'
                        : failed
                          ? 'border-red-400/40 bg-red-500/10'
                          : 'border-slate-400/20 bg-slate-800/70'
                    }`}
                  >
                    {pending && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-300" aria-hidden />}
                    {c.status === 'VALID' && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden />}
                    {failed && <X className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden />}
                    <span className="min-w-0 flex-1 truncate font-bold text-slate-100">
                      {c.ru} <span className="text-slate-500">—</span> {c.word}
                    </span>
                    <span
                      className={`shrink-0 font-bold ${
                        c.status === 'VALID' ? 'text-emerald-300' : failed ? 'text-red-300' : 'text-amber-200/90'
                      }`}
                      title={c.note || undefined}
                    >
                      {c.status === 'PENDING' && 'в очереди…'}
                      {c.status === 'CHECKING' && 'проверяем…'}
                      {c.status === 'VALID' && `✓ съедено +${FROG_XP_PER_WORD} XP`}
                      {failed && (c.note || 'не подошло')}
                    </span>
                    {failed && (
                      <>
                        <button
                          type="button"
                          onClick={() => retryCheck(c)}
                          aria-label={`Повторить пару ${c.ru} — ${c.word}`}
                          title="Повторить"
                          className="shrink-0 rounded-md p-1 text-slate-300 transition hover:bg-slate-600/60 hover:text-white"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissCheck(c.id)}
                          aria-label={`Скрыть пару ${c.ru} — ${c.word}`}
                          title="Скрыть"
                          className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-600/60 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Стороны пары в ЛЮБОМ порядке: сервер сам видит, где русский, где язык лягушки */}
          <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
            <div>
              <label htmlFor="frog-ru" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-300">
                Слово
              </label>
              <Input
                id="frog-ru"
                ref={ruRef}
                value={ru}
                onChange={(e) => setRu(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (en.trim()) feed()
                    else enRef.current?.focus()
                  }
                }}
                placeholder={`книга или ${activeLang.exampleWord}`}
                className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
              />
            </div>
            <div>
              <label htmlFor="frog-en" className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-300">
                Перевод
              </label>
              <Input
                id="frog-en"
                ref={enRef}
                value={en}
                onChange={(e) => setEn(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') feed()
                }}
                placeholder={`${activeLang.exampleWord} или книга`}
                className="h-11 border-slate-500/50 bg-slate-800/80 text-white placeholder:text-slate-500"
              />
            </div>
          </div>
          <p className="mt-1.5 text-center text-[10px] font-bold text-slate-400">
            Порядок не важен: «книга — {activeLang.exampleWord}» или «{activeLang.exampleWord} — книга» — раскладку менять не нужно.
            Проверка идёт в фоне: слова сами долетят до лягушки.
          </p>
          <div className="mt-2.5 flex justify-center">
            <Button
              onClick={feed}
              disabled={!ru.trim() || !en.trim()}
              className="h-11 w-full bg-amber-400 text-base font-black tracking-wide text-slate-950 shadow-[0_6px_20px_rgba(251,191,36,0.3)] hover:bg-amber-300 disabled:opacity-50 sm:w-64"
            >
              Покормить
            </Button>
          </div>
          {/* Норма — минимум, а не потолок: после рациона кормить МОЖНО (баг-репорты
              1 янв: «поле ввода не протыкается» — форма выглядела живой, но после
              рациона блокировалась, и игрок считал приложение сломанным) */}
          {rationDone && (
            <p className="mt-2 text-center text-xs font-bold text-emerald-300">
              🍽️ Рацион выполнен — {state.frogName} ждёт прихода Оли. Покормить ещё можно: каждое слово — +XP и повтор на завтра!
            </p>
          )}
          {!rationDone && newWordsDone && (
            <p className="mt-2 text-center text-xs font-bold text-sky-300">
              ✨ Норма новых слов закрыта ({state.fedToday} при цели {state.newWordsGoal}) — остались повторы из списка. Кормить ещё можно!
            </p>
          )}
        </div>
      </div>

      {/* ── Словарный запас: дровер (мобильный) ── */}
      {dictOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Закрыть словарный запас"
            className="absolute inset-0 h-full w-full cursor-default bg-black/60"
            onClick={() => setDictOpen(false)}
          />
          <aside
            role="dialog"
            aria-label="Словарный запас"
            className={`frog-panel-in absolute inset-y-0 right-0 flex w-[86%] max-w-[340px] flex-col overflow-hidden rounded-l-2xl border-slate-400/30 ${PANEL}`}
          >
            <VocabPanel
              vocab={vocab}
              totalWords={state.totalWords}
              bestTotalWords={state.bestTotalWords}
              escapes={state.escapes}
              onClose={() => setDictOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* Диалог создания/кастомизации лягушки — общая переменная manageDialog (обе ветки) */}
      {manageDialog}

      {/* Диалог рестарта — общая переменная restartDialog (рендерится и на экране смерти) */}
      {restartDialog}

      {/* Диалог удаления лягушки — общая переменная deleteFrogDialog (обе ветки) */}
      {deleteFrogDialog}

      {/* ── Оверлей празднования побега ── */}
      {celebrate && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-[#02110f]/75 p-4 backdrop-blur-sm">
          <div className={`frog-panel-in w-full max-w-sm rounded-2xl border-slate-400/30 p-6 text-center ${PANEL}`}>
            <div className="mb-2 text-5xl" aria-hidden>🎉🐸</div>
            <h2 className="mb-1.5 text-xl font-black text-amber-300">{celebrate.title}</h2>
            <p className="mb-4 text-sm text-slate-300">{celebrate.text}</p>
            <Button
              onClick={() => setCelebrate(null)}
              className="h-11 w-full bg-gradient-to-b from-sky-400 to-cyan-600 font-black tracking-wide text-white hover:from-sky-300 hover:to-cyan-500"
            >
              Отлично!
            </Button>
          </div>
        </div>
      )}
    </FullScreen>
  )
}
