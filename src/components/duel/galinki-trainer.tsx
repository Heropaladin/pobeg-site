'use client'

// ─── Тренажёр «ГалИНКИ» — карточки с 4 вариантами и SRS по времени ответа ───────
// Local-First: колода целиком (слова + SRS-параметры + пул дистракторов) снимается
// в IndexedDB, вся логика на клиенте — ответы мгновенные. Обновления SRS уходят на
// сервер в фоне (оптимистичные обновления, серверная запись — правда).
//
// Оценка автоматическая, по времени (см. src/lib/srs.ts):
//   Легко <2 с (+3 очка, ×1.5) · Нормально 2–5 с (+2, ×1.0) ·
//   Трудно 5–30 с (+1, ×0.8) · Опоздал >30 с — как «Не знаю» (прогресс в ноль).
// Над карточкой — ТАЙМЕР-ШКАЛА с цветными зонами: видно, в какую зону попал ответ.
// Панель таймера можно СКРЫТЬ (глазик справа от шкалы, запоминается) — без неё
// оценку всё равно видно бейджем после ответа.
// На 30-й секунде шкала кончается — слово засчитывается как «Опоздал» само.
//
// Картинка и озвучка показываются В КОНЦЕ (после ответа): вопрос — только слово,
// чтобы медиа не подсказывали ответ. Клик по варианту: вспышка зелёным/красным,
// картинка проявляется, аудио звучит — и авто-переход дальше, без кнопки «Далее».
//
// ИСКЛЮЧЕНИЕ — тишина дольше 30 секунд: человек мог отойти от компьютера.
// Тогда карточка НЕ листается сама: правильный ответ подсвечивается, картинка
// проявляется, слово звучит — можно запомнить в спокойном темпе; кнопка «Далее»
// под карточкой ждёт, пока игрок сам не решит продолжить (Enter/Space тоже работают).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type DeckTrainItemDto } from '@/lib/api'
import {
  RATING_POINTS,
  applySrs,
  dueLabel,
  isReview,
  levelLabel,
  masteryProgress,
  ratingFromLatency,
  type SrsRating,
} from '@/lib/srs'
import { loadDeckSnapshot, patchDeckSnapshotItem, saveDeckSnapshot, type DeckSnapshotItem } from '@/lib/decks-db'
import { langLabel, speechLangFor } from '@/lib/langs'
import { speak } from '@/lib/speech'
import { Button } from '@/components/ui/button'
import { ArrowLeft, Eye, EyeOff, Loader2, Volume2, Zap } from 'lucide-react'

type TrainItem = DeckTrainItemDto

interface Option {
  translation: string
  correct: boolean
}

const TIMEOUT_MS = 30_000 // вся шкала = 30 секунд (последняя графа «трудно» продлена), дальше «Опоздал»
const REVEAL_CORRECT_MS = 600 // вспышка и авто-переход: правильный ответ без медиа
const REVEAL_WRONG_MS = 1600 // ошибка/«Не знаю»: время увидеть правильный ответ
const REVEAL_MEDIA_MS = 2300 // есть картинка/аудио — даём увидеть и услышать
const TIMER_HIDDEN_KEY = 'galinki.timerHidden' // скрытие панели таймера запоминается между сессиями

/** 1 правильный перевод + 3 случайных дистрактора СТРОГО из слов того же языка */
function buildOptions(correct: string, pool: { id: string; translation: string }[], seed: number): Option[] {
  void seed // перегенерация на каждом показе карточки
  const norm = (s: string) => s.trim().toLowerCase()
  const seen = new Set<string>([norm(correct)])
  const candidates: string[] = []
  for (const p of pool) {
    const t = p.translation.trim()
    const key = norm(t)
    if (!t || seen.has(key)) continue
    seen.add(key)
    candidates.push(t)
  }
  // Фишер–Йетс по Math.random: 3 случайных перевода
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[candidates[i], candidates[j]] = [candidates[j], candidates[i]]
  }
  const distractors = candidates.slice(0, 3)
  const all: Option[] = [{ translation: correct, correct: true }, ...distractors.map((t) => ({ translation: t, correct: false }))]
  // Перемешать все 4 варианта
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all
}

/** Картинка-подсказка: ленивая загрузка и плавное проявление (в конце раунда).
 *  Показывается крупно (сжатый вариант ≤15 КБ грузится мгновенно) */
function FadeImg({ src, alt }: { src: string; alt: string }) {
  const [loaded, setLoaded] = useState(false)
  // ref-колбэк: закэшированная картинка (Cache-Control immutable) может завершить
  // загрузку ДО подписки onLoad — тогда она навсегда осталась бы прозрачной
  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) setLoaded(true)
  }, [])
  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading="lazy"
      onLoad={() => setLoaded(true)}
      className={`h-36 w-36 rounded-3xl border border-[#EFECE6] object-cover shadow-sm transition-opacity duration-500 sm:h-44 sm:w-44 ${
        loaded ? 'opacity-100' : 'opacity-0'
      }`}
    />
  )
}

/** Таймер-шкала с цветными зонами: до 2 с — легко, 2–5 с — нормально, 5–30 с — трудно.
 *  Первые две зоны — узкие доли шкалы (2/30 и 3/30), подписи не привязаны к ширине
 *  зон жёстко (текст не влезал бы в 6%), а располагаются слева/по центру/справа. */
function TimerBar({ elapsedMs, frozen, timedOut }: { elapsedMs: number; frozen: boolean; timedOut: boolean }) {
  const pct = Math.min(100, (elapsedMs / TIMEOUT_MS) * 100)
  return (
    <div className="mx-auto w-full max-w-sm" aria-hidden>
      <div className="relative h-2.5 w-full overflow-hidden rounded-full">
        {/* цветные зоны шкалы: 6.7% (2 с) / 10% (3 с) / 83.3% (25 с) от полных 30 секунд */}
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to right, #10B981 0%, #10B981 6.7%, #FBBF24 6.7%, #FBBF24 16.7%, #FB923C 16.7%, #FB923C 100%)' }}
        />
        {/* прошедшее время: ползёт слева направо, при ответе замирает на месте */}
        <div
          className={`absolute inset-y-0 left-0 ${timedOut ? 'bg-rose-600/40' : 'bg-gray-900/20'}`}
          style={{ width: `${timedOut ? 100 : pct}%`, transition: frozen ? 'none' : 'width 120ms linear' }}
        />
      </div>
      <div className="mt-1 flex text-[9px] font-bold leading-none">
        <span className="text-emerald-600">до 2 с · легко</span>
        <span className="flex-1 text-center text-amber-600">2–5 с · нормально</span>
        <span className="text-orange-600">5–30 с · трудно</span>
      </div>
    </div>
  )
}

/** Бейдж оценки в конце раунда: цвет зоны совпадает со шкалой таймера */
function ratingBadge(flash: NonNullable<FlashState>): { text: string; cls: string } {
  if (flash.timedOut) return { text: 'Время вышло — не спешите', cls: 'bg-rose-100 text-rose-600' }
  if (flash.rating === 'again') return { text: 'Не знаю', cls: 'bg-rose-100 text-rose-600' }
  if (flash.rating === 'easy') return { text: `Отлично! +${RATING_POINTS.easy}`, cls: 'bg-emerald-100 text-emerald-700' }
  if (flash.rating === 'good') return { text: `Нормально +${RATING_POINTS.good}`, cls: 'bg-amber-100 text-amber-700' }
  return { text: `Трудно +${RATING_POINTS.hard}`, cls: 'bg-orange-100 text-orange-700' }
}

interface FlashState {
  chosen: number
  correctIndex: number
  correct: boolean
  /** true — выбор не делался («Не знаю»/опоздание): красный не показываем */
  reveal: boolean
  rating: SrsRating
  levelUp: boolean
  graduated: boolean
  timedOut: boolean
}

export interface GalinkiInlineSource {
  name: string
  language: string
  items: DeckTrainItemDto[]
  /** Пул дистракторов (пусто — соберём из переводов items) */
  pool?: { id: string; translation: string }[]
}

export function GalinkiTrainer({
  deckId,
  playerId,
  onExit,
  inline,
  onWrongWord,
  onCorrectWord,
}: {
  deckId: string
  playerId: string
  onExit?: () => void
  /**
   * Встроенный режим (блок юнита): слова заданы списком, серверных колод нет.
   * SRS-прогресс хранится локально (IndexedDB по deckId) — слова тренажёра
   * помнят свои уровни между запусками урока.
   */
  inline?: GalinkiInlineSource
  /** Ошибённое слово (SRS «again») — в блоке юнита уходит в «Работу над ошибками» */
  onWrongWord?: (word: string, translation: string) => void
  /** Верно отвеченное слово — стрик «работы над ошибками» +1 */
  onCorrectWord?: (word: string) => void
}) {
  const [phase, setPhase] = useState<'loading' | 'playing' | 'error'>('loading')
  const [error, setError] = useState('')
  const [deckName, setDeckName] = useState('')
  const [language, setLanguage] = useState('')
  const [items, setItems] = useState<TrainItem[]>([])
  const [pool, setPool] = useState<{ id: string; translation: string }[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [cardNonce, setCardNonce] = useState(0)
  const [flash, setFlash] = useState<FlashState | null>(null)
  // Карточка, на которую только что ответили: держим её на экране всю паузу показа.
  // Без этого оптимистичное обновление сразу делало «current» следующую карточку —
  // вспышка от отвеченной рендерилась поверх следующей (чужой правильный ответ зелёным).
  const [flashCard, setFlashCard] = useState<{ item: TrainItem; options: Option[] } | null>(null)
  const [answered, setAnswered] = useState(0)
  const [againCount, setAgainCount] = useState(0)
  const [elapsed, setElapsed] = useState(0) // мс с показа карточки (шкала таймера)
  // Панель таймера скрыта по желанию игрока (глазик рядом со шкалой, запоминается)
  const [timerHidden, setTimerHidden] = useState(false)
  const shownAt = useRef(Date.now())
  const flashTimer = useRef<number | null>(null)
  const timeoutFiredRef = useRef(false)
  const audioCurrentRef = useRef<HTMLAudioElement | null>(null)

  // ── Загрузка колоды: сервер → IndexedDB; без сети играем из кэша ──
  // Встроенный режим (inline): слова приходят списком от блока юнита, сервер не
  // вызывается вовсе; SRS-поля дополняются из локального снапшота ( IndexedDB),
  // чтобы прогресс слов переживал перезагрузки урока.
  const inlineKey = inline ? inline.items.map((i) => i.id).join(',') : ''
  useEffect(() => {
    if (inline) {
      let alive = true
      void (async () => {
        const snap = await loadDeckSnapshot(deckId)
        const byId = new Map((snap?.items ?? []).map((i) => [i.id, i]))
        const now = Date.now()
        // Слова блока + сохранённые SRS-поля; слова, выпавшие из блока, дропаем
        const merged: TrainItem[] = inline.items.map((i) => {
          const old = byId.get(i.id)
          return old ? { ...i, masteryLevel: old.masteryLevel || 1, levelProgress: old.levelProgress || 0, srsInterval: old.srsInterval || 0, srsDue: old.srsDue || now } : i
        })
        if (!alive) return
        setDeckName(inline.name)
        setLanguage(inline.language)
        setItems(merged)
        setPool(inline.pool?.length ? inline.pool : merged.map((i) => ({ id: i.id, translation: i.translation })))
        await saveDeckSnapshot({ deckId, name: inline.name, language: inline.language, fetchedAt: Date.now(), items: merged, pool: inline.pool?.length ? inline.pool : merged.map((i) => ({ id: i.id, translation: i.translation })) })
        setPhase('playing')
      })()
      return () => {
        alive = false
      }
    }
    let alive = true
    void (async () => {
      try {
        const res = await api.trainDeck(deckId, playerId)
        if (!alive) return
        setDeckName(res.deck.name)
        setLanguage(res.deck.language)
        setItems(res.items)
        setPool(res.pool)
        await saveDeckSnapshot({
          deckId,
          name: res.deck.name,
          language: res.deck.language,
          fetchedAt: Date.now(),
          items: res.items,
          pool: res.pool,
        })
        setPhase('playing')
      } catch {
        const snap = await loadDeckSnapshot(deckId)
        if (!alive) return
        if (snap) {
          // старые снапшоты могут не иметь новых полей — нормализуем
          const norm = (arr: DeckSnapshotItem[]): TrainItem[] =>
            arr.map((i) => ({ ...i, masteryLevel: i.masteryLevel || 1, levelProgress: i.levelProgress || 0, srsInterval: i.srsInterval || 0 }))
          setDeckName(snap.name)
          setLanguage(snap.language)
          setItems(norm(snap.items))
          setPool(snap.pool)
          setPhase('playing')
        } else {
          setError('Не удалось загрузить колоду — проверьте связь и попробуйте ещё раз')
          setPhase('error')
        }
      }
    })()
    return () => {
      alive = false
    }
    // inlineKey вместо объекта inline: пересоздание списка слов на каждом рендере
    // не перезапускает загрузку (перегенерация snapshot'а блока — не повод)
  }, [deckId, playerId, inlineKey])

  // ── Тик 0.5 сек: слова с подошедшим сроком возвращаются в очередь ──
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [])

  // ── Скрытие панели таймера: читаем сохранённый выбор один раз при старте ──
  // (в useState-инициализаторе нельзя — SSR/гидратация: localStorage недоступен)
  useEffect(() => {
    try {
      if (window.localStorage.getItem(TIMER_HIDDEN_KEY) === '1') setTimerHidden(true)
    } catch {
      /* приватный режим — просто показываем таймер */
    }
  }, [])

  const toggleTimer = useCallback(() => {
    setTimerHidden((h) => {
      const next = !h
      try {
        window.localStorage.setItem(TIMER_HIDDEN_KEY, next ? '1' : '0')
      } catch {
        /* приватный режим — выбор живёт до перезагрузки */
      }
      return next
    })
  }, [])

  useEffect(
    () => () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current)
    },
    [],
  )

  const dueItems = useMemo(
    () => items.filter((i) => i.srsDue <= now).sort((a, b) => a.srsDue - b.srsDue || (a.id < b.id ? -1 : 1)),
    [items, now],
  )
  const current = dueItems[0] ?? null
  const nextItem = dueItems[1] ?? null

  // Варианты ответа: перегенерируются на каждом показе (cardNonce) — повторное
  // слово после «Again» приходит с новыми дистракторами
  const options = useMemo(() => (current ? buildOptions(current.translation, pool, cardNonce) : []), [current, pool, cardNonce])

  // Показанная карточка: во время вспышки — замороженная отвеченная, иначе — текущая.
  // SRS-поля берём из items (оптимистично обновлённые): индикатор уровня сразу
  // показывает новый прогресс, а слово/медиа — из замороженной карточки.
  const viewCardRaw = flashCard?.item ?? current
  const viewCard = viewCardRaw ? (items.find((i) => i.id === viewCardRaw.id) ?? viewCardRaw) : null
  const viewOptions = flashCard?.options ?? options

  // Начало отсчёта времени ответа — при показе каждой новой карточки
  // (после того как ушла вспышка предыдущей)
  useEffect(() => {
    shownAt.current = Date.now()
  }, [flashCard, cardNonce])

  // ── Единый обработчик ответа: SRS + вспышка + авто-переход ──
  const answerCard = useCallback(
    (rating: SrsRating, info: { chosen: number; timedOut: boolean }) => {
      if (flash || !current || phase !== 'playing') return
      const correctIndex = options.findIndex((o) => o.correct)
      const correct = info.chosen === correctIndex
      // Жребий понижения уровня при провале: монета бросается здесь и уезжает на
      // сервер — оптимистичный показ совпадает с серверной правдой
      const lapseDrop = rating === 'again' ? Math.random() < 0.5 : undefined
      // Замораживаем отвеченную карточку с её вариантами на паузу показа
      setFlashCard({ item: current, options })
      const updated = applySrs(
        {
          masteryLevel: current.masteryLevel,
          levelProgress: current.levelProgress,
          srsInterval: current.srsInterval,
          srsDue: current.srsDue,
        },
        rating,
        Date.now(),
        lapseDrop,
      )
      // Оптимистичное обновление локального состояния + кэш; сервер в фоне —
      // только в обычном режиме колод (встроенный тренажёр юнита живёт локально)
      setItems((prev) => prev.map((i) => (i.id === current.id ? { ...i, ...updated } : i)))
      void patchDeckSnapshotItem(deckId, current.id, updated)
      if (rating === 'again') onWrongWord?.(current.word, current.translation)
      else onCorrectWord?.(current.word)
      if (!inline) {
        api
          .answerDeckItem(deckId, playerId, current.id, rating, lapseDrop)
          .catch(() => {
            /* фон: сеть моргнула — серверная правда подтянется при следующем запуске */
          })
      }
      setAnswered((a) => a + 1)
      if (rating === 'again') setAgainCount((c) => c + 1)

      const levelUp = updated.masteryLevel > current.masteryLevel
      const graduated = !isReview(current) && isReview(updated)
      setFlash({ chosen: info.chosen, correctIndex, correct, reveal: info.chosen < 0, rating, levelUp, graduated, timedOut: info.timedOut })

      // Пауза показа: с медиа — дать увидеть картинку и услышать слово,
      // без медиа — короткая вспышка по ТЗ. НО если время истёкло само (человек
      // отошёл) — НЕ листаем дальше: пусть рассмотрит слово и нажмёт «Далее» сам.
      const hasMedia = Boolean(current.audioUrl || current.imageUrl)
      if (info.timedOut) return // карточка остаётся на экране до нажатия «Далее»
      const pause = hasMedia ? REVEAL_MEDIA_MS : correct ? REVEAL_CORRECT_MS : REVEAL_WRONG_MS
      flashTimer.current = window.setTimeout(() => {
        setFlash(null)
        setFlashCard(null)
        setCardNonce((n) => n + 1)
      }, pause)
    },
    [current, options, flash, phase, deckId, playerId],
  )

  // «Далее» после истёкшего времени: SRS «Опоздал» уже применён при заморозке —
  // просто убираем вспышку и показываем следующую карточку
  const advanceAfterTimeout = useCallback(() => {
    if (!flash?.timedOut) return
    setFlash(null)
    setFlashCard(null)
    setCardNonce((n) => n + 1)
  }, [flash])

  const clickOption = useCallback(
    (index: number) => {
      if (flash || !current || phase !== 'playing') return
      const latency = Date.now() - shownAt.current
      const rating = ratingFromLatency(latency, false)
      answerCard(rating, { chosen: index, timedOut: false })
    },
    [answerCard, current, flash, phase],
  )

  const dontKnow = useCallback(() => {
    if (flash || !current || phase !== 'playing') return
    answerCard('again', { chosen: -1, timedOut: false })
  }, [answerCard, current, flash, phase])

  // 30 секунд тишины — человек мог отойти: замораживаем карточку с подсвеченным
  // правильным ответом и медиа; «Опоздал» (Again) засчитываем сразу, но ДАЛЬШЕ
  // не листаем — игрок продолжит кнопкой «Далее» (или Enter/Space)
  const timedOutAnswer = useCallback(() => {
    answerCard('again', { chosen: -1, timedOut: true })
  }, [answerCard])

  // ── Таймер-шкала: тикает 100 мс, на 30-й секунде засчитывает «Опоздал» ──
  useEffect(() => {
    if (phase !== 'playing' || flash !== null) return // во время вспышки шкала заморожена
    if (!current) {
      setElapsed(0)
      return
    }
    timeoutFiredRef.current = false
    setElapsed(0)
    const started = performance.now()
    const t = window.setInterval(() => {
      const e = performance.now() - started
      if (e >= TIMEOUT_MS) {
        setElapsed(TIMEOUT_MS)
        if (!timeoutFiredRef.current) {
          timeoutFiredRef.current = true
          timedOutAnswer()
        }
      } else {
        setElapsed(e)
      }
    }, 100)
    return () => window.clearInterval(t)
  }, [phase, flash, current, timedOutAnswer])

  // ── Медиа в конце раунда: картинка проявляется, слово звучит ──
  useEffect(() => {
    if (!flashCard) return
    const item = flashCard.item
    if (item.audioUrl && audioCurrentRef.current) {
      const el = audioCurrentRef.current
      try {
        el.currentTime = 0
      } catch {
        // ещё не загрузился — просто играем с начала, как получится
      }
      el.play().catch(() => speak(item.word, speechLangFor(language), 0.85))
      return
    }
    speak(item.word, speechLangFor(language), 0.85)
  }, [flashCard, language])

  // Повтор аудио в состоянии «время вышло»: вернувшийся с работы/кухни может
  // пропустить автопроигрывание — пусть послушает ещё раз кнопкой
  const replayAudio = useCallback(() => {
    const el = audioCurrentRef.current
    if (!el) {
      if (flashCard) speak(flashCard.item.word, speechLangFor(language), 0.85)
      return
    }
    try {
      el.currentTime = 0
    } catch {
      // не загрузился — играем как получится
    }
    el.play().catch(() => {
      if (flashCard) speak(flashCard.item.word, speechLangFor(language), 0.85)
    })
  }, [flashCard, language])

  // Клавиши 1–4 — варианты, 5 — «Не знаю»; Enter/Space/→ — «Далее» после таймаута
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key)
      if (n >= 1 && n <= 4) {
        clickOption(n - 1)
        return
      }
      if (n === 5) {
        dontKnow()
        return
      }
      if (flash?.timedOut && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) {
        e.preventDefault()
        advanceAfterTimeout()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [clickOption, dontKnow, flash, advanceAfterTimeout])

  // ── Экраны ──
  if (phase === 'loading') {
    return (
      <div className="grid place-items-center py-24 text-[#00B49D]">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )
  }
  if (phase === 'error') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <p className="rounded-2xl bg-rose-50 p-4 text-sm font-bold text-rose-500">{error}</p>
        {onExit && (
          <Button onClick={onExit} variant="outline" className="mt-4 rounded-full">
            <ArrowLeft className="h-4 w-4" /> К колоде
          </Button>
        )}
      </div>
    )
  }

  const remaining = dueItems.length
  const nextPreload = flashCard ? (dueItems[0] ?? null) : nextItem
  const done = !viewCard
  const progressPct = remaining === 0 && !flashCard ? 100 : Math.min(100, Math.round((answered / (answered + remaining)) * 100))
  const nextDueMs = done ? items.reduce<number | null>((min, i) => (i.srsDue > now && (min === null || i.srsDue < min) ? i.srsDue : min), null) : null

  // Индикатор уровня: «Новое · Уровень 1» / «Уровень N» / «Повторение»
  const levelChip = viewCard
    ? isReview(viewCard)
      ? { text: 'Повторение', cls: 'bg-violet-100 text-violet-600' }
      : viewCard.masteryLevel === 1 && viewCard.levelProgress === 0 && viewCard.srsInterval === 0
        ? { text: 'Новое · Уровень 1', cls: 'bg-sky-100 text-sky-600' }
        : { text: levelLabel(viewCard), cls: 'bg-emerald-100 text-emerald-700' }
    : null
  const levelBar = viewCard ? masteryProgress(viewCard) : null
  const badge = flash ? ratingBadge(flash) : null

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col px-4 pb-8">
      {/* Шапка: выход, название, осталось (встроенный режим — без кнопки выхода) */}
      <header className="mb-3 flex items-center gap-3">
        {onExit && (
          <Button size="icon" variant="outline" onClick={onExit} aria-label="Выйти из тренировки" className="h-10 w-10 shrink-0 rounded-full">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-black text-gray-900">{deckName || 'ГалИНКИ'}</h1>
          <p className="truncate text-[11px] font-semibold text-gray-400">
            {language ? langLabel(language) : ''} {remaining > 0 ? `· осталось ${remaining}` : '· всё повторено'}
          </p>
        </div>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#E6F7F4] text-[#009682]">
          <Zap className="h-4 w-4" aria-hidden />
        </span>
      </header>

      {/* Прогресс-бар сессии */}
      <div className="mb-1 h-2 w-full overflow-hidden rounded-full bg-gray-200/80">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#00B49D] to-[#009682] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>

      {done ? (
        // ── Всё повторено ──
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-3xl" aria-hidden>
            🎉
          </span>
          <h2 className="mt-4 text-2xl font-black text-gray-900">Всё повторено!</h2>
          <p className="mt-1 text-sm font-semibold text-gray-500">
            Ответов: {answered}
            {againCount > 0 ? ` · провалов: ${againCount}` : ' · без провалов'}
          </p>
          {nextDueMs !== null && (
            <p className="mt-3 rounded-full bg-[#FAF6EC] px-4 py-1.5 text-xs font-bold text-gray-500">
              Следующее слово {dueLabel(nextDueMs, now)}
            </p>
          )}
          {onExit && (
            <Button onClick={onExit} className="mt-6 h-12 rounded-full bg-[#00B49D] px-8 font-black text-white hover:bg-[#009682]">
              Вернуться к колоде
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* Индикатор уровня + прогресс очков */}
          {levelChip && (
            <div className="mb-2 flex flex-col items-center gap-1">
              <span className={`rounded-full px-3 py-1 text-[11px] font-black ${levelChip.cls}`}>{levelChip.text}</span>
              {levelBar && (
                <div className="flex items-center gap-2" aria-label={`Прогресс уровня: ${levelBar.done} из ${levelBar.need} очков`}>
                  <div className="h-1.5 w-28 overflow-hidden rounded-full bg-gray-200">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#00B49D] to-[#009682] transition-all duration-300"
                      style={{ width: `${(levelBar.done / levelBar.need) * 100}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-bold text-gray-400">
                    {levelBar.done}/{levelBar.need} очков
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Таймер-шкала с цветными зонами скорости + глазик «скрыть панель».
              Панель можно убрать совсем (запоминается) — оценка всё равно видна
              бейджем после ответа. Вместо шкалы — компактный глазик на том же месте. */}
          <div className="mb-2 flex items-center gap-2">
            {timerHidden ? (
              <span className="flex-1" />
            ) : (
              <span className="min-w-0 flex-1">
                <TimerBar elapsedMs={elapsed} frozen={flash !== null} timedOut={flash?.timedOut ?? false} />
              </span>
            )}
            <button
              type="button"
              onClick={toggleTimer}
              aria-label={timerHidden ? 'Показать панель таймера' : 'Скрыть панель таймера'}
              aria-pressed={timerHidden}
              title={timerHidden ? 'Показать таймер' : 'Скрыть таймер (не влияет на оценку)'}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-300 transition hover:bg-gray-100 hover:text-gray-500"
            >
              {timerHidden ? <Eye className="h-4 w-4" aria-hidden /> : <EyeOff className="h-4 w-4" aria-hidden />}
            </button>
          </div>

          {/* Карточка: в вопросе — только слово; картинка и звук — после ответа */}
          <div className="flex flex-col items-center py-2">
            <p className="max-w-full break-words text-center text-4xl font-black text-gray-900">{viewCard.word}</p>
            {viewCard.transcription && (
              <p className="mt-1 text-center font-mono text-sm text-gray-400">[{viewCard.transcription}]</p>
            )}
            {flash !== null && viewCard.imageUrl && <FadeImg src={viewCard.imageUrl} alt={viewCard.word} />}
          </div>

          {/* Бейдж оценки + повышение уровня (только в конце раунда) */}
          {badge && (
            <div className="mb-1 flex flex-wrap items-center justify-center gap-2" aria-live="polite">
              <span className={`rounded-full px-3 py-1 text-xs font-black ${badge.cls}`}>{badge.text}</span>
              {flash.levelUp && (
                <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-black text-violet-700">
                  Уровень {viewCard.masteryLevel}!
                </span>
              )}
              {flash.graduated && (
                <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-black text-violet-700">
                  Долгосрочное повторение — через 1 день
                </span>
              )}
            </div>
          )}

          {/* 4 варианта ответа (1–4 на клавиатуре) + 5-я кнопка «Не знаю» */}
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Варианты перевода">
            {viewOptions.map((o, i) => {
              const isCorrectBtn = flash !== null && i === flash.correctIndex
              const isWrongChosen = flash !== null && flash.reveal === false && i === flash.chosen && !flash.correct
              return (
                <button
                  key={`${o.translation}-${i}`}
                  type="button"
                  onClick={() => clickOption(i)}
                  disabled={flash !== null}
                  className={`flex min-h-14 items-center gap-2 rounded-2xl border-2 px-4 py-3 text-left text-[15px] font-bold transition-all duration-150 ${
                    isCorrectBtn
                      ? 'border-emerald-500 bg-emerald-500 text-white shadow-md'
                      : isWrongChosen
                        ? 'border-rose-500 bg-rose-500 text-white shadow-md'
                        : flash !== null
                          ? 'border-transparent bg-white text-gray-400 opacity-40'
                          : 'border-[#EFECE6] bg-white text-gray-800 hover:border-[#00B49D]/60 hover:bg-[#FAF6EC]/60'
                  }`}
                >
                  <span
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[11px] font-black ${
                      isCorrectBtn || isWrongChosen ? 'bg-white/25 text-white' : 'bg-[#FAF6EC] text-gray-400'
                    }`}
                    aria-hidden
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 break-words">{o.translation}</span>
                </button>
              )
            })}

            {/* 5-я кнопка ответа: «Не знаю» — правильный ответ показывается сразу,
                баллы не начисляются (прогресс слова — как у провала: быстрый повтор
                через 30 секунд, чтобы слово вернулось и запомнилось) */}
            <button
              type="button"
              onClick={dontKnow}
              disabled={flash !== null}
              aria-label="Не знаю — показать ответ (без баллов)"
              title="Показать ответ (без баллов) — слово вернётся через 30 секунд"
              className={`col-span-full flex min-h-14 items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-3 text-left text-[15px] font-bold transition-all duration-150 ${
                flash !== null
                  ? 'border-transparent bg-white text-gray-300 opacity-40'
                  : 'border-gray-200 bg-white text-gray-500 hover:border-rose-300 hover:bg-rose-50/60 hover:text-rose-500'
              }`}
            >
              <span
                className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[#FAF6EC] text-[11px] font-black text-gray-400"
                aria-hidden
              >
                5
              </span>
              <Eye className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 break-words">Не знаю — показать ответ</span>
            </button>
          </div>

          {/* После истёкшего времени — «Далее» вручную:
              человек мог отойти, даем запомнить слово в спокойном темпе */}
          {flash?.timedOut && (
            <div className="mt-3 flex flex-col items-center gap-2">
              <div className="flex flex-wrap items-center justify-center gap-3">
                {viewCard.audioUrl && (
                  <button
                    type="button"
                    onClick={replayAudio}
                    className="flex items-center gap-1.5 rounded-full bg-[#E6F7F4] px-4 py-2 text-xs font-bold text-[#009682] transition hover:bg-[#D9F2EC]"
                  >
                    <Volume2 className="h-4 w-4" aria-hidden />
                    Послушать ещё раз
                  </button>
                )}
                <Button
                  onClick={advanceAfterTimeout}
                  className="h-10 min-w-44 rounded-full bg-[#00B49D] px-8 font-black text-white hover:bg-[#009682]"
                >
                  Далее
                </Button>
              </div>
              <p className="max-w-sm text-center text-[11px] font-semibold leading-snug text-gray-400">
                Слово подождёт: рассмотрите его, запомните и продолжайте, когда будете готовы (Enter — тоже работает)
              </p>
            </div>
          )}
        </>
      )}

      {/* Аудио текущего и следующего слова: preload="auto" — прозвучит без задержек в конце раунда */}
      <audio ref={audioCurrentRef} src={viewCard?.audioUrl || undefined} preload="auto" className="hidden" aria-hidden />
      <audio src={nextPreload?.audioUrl || undefined} preload="auto" className="hidden" aria-hidden />
    </div>
  )
}
