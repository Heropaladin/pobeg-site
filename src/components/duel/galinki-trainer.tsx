'use client'

// ─── Тренажёр «ГалИНКИ» — карточки с 4 вариантами и SRS по времени ответа ───────
// Local-First: колода целиком (слова + SRS-параметры + пул дистракторов) снимается
// в IndexedDB, вся логика на клиенте — ответы мгновенные. Обновления SRS уходят на
// сервер в фоне (оптимистичные обновления, серверная запись — правда).
//
// Оценка ответа автоматическая, по времени (см. src/lib/srs.ts):
//   Again — >10 сек или «Не знаю» · Hard — 5–10 сек · Good — 2–5 сек · Easy — <2 сек.
// Клик по варианту: вспышка зелёным/красным, пауза 0.5 сек и авто-переход дальше —
// никаких кнопок «Далее». Дистракторы берутся только из слов языка колоды.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type DeckTrainItemDto } from '@/lib/api'
import { applySrs, dueLabel, ratingFromLatency, stepLabel, type SrsRating } from '@/lib/srs'
import { loadDeckSnapshot, patchDeckSnapshotItem, saveDeckSnapshot } from '@/lib/decks-db'
import { langLabel, speechLangFor } from '@/lib/langs'
import { speak } from '@/lib/speech'
import { Button } from '@/components/ui/button'
import { ArrowLeft, Eye, Loader2, Volume2, Zap } from 'lucide-react'

type TrainItem = DeckTrainItemDto

interface Option {
  translation: string
  correct: boolean
}

const ANSWER_PAUSE_MS = 500 // вспышка и авто-переход (по ТЗ — 0.5 сек)
const DONT_KNOW_PAUSE_MS = 1500 // «Не знаю»: время увидеть правильный ответ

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

/** Картинка-подсказка: ленивая загрузка и плавное проявление */
function FadeImg({ src, alt }: { src: string; alt: string }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onLoad={() => setLoaded(true)}
      className={`h-24 w-24 rounded-2xl border border-[#EFECE6] object-cover transition-opacity duration-500 ${
        loaded ? 'opacity-100' : 'opacity-0'
      }`}
    />
  )
}

export function GalinkiTrainer({ deckId, playerId, onExit }: { deckId: string; playerId: string; onExit: () => void }) {
  const [phase, setPhase] = useState<'loading' | 'playing' | 'error'>('loading')
  const [error, setError] = useState('')
  const [deckName, setDeckName] = useState('')
  const [language, setLanguage] = useState('')
  const [items, setItems] = useState<TrainItem[]>([])
  const [pool, setPool] = useState<{ id: string; translation: string }[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [cardNonce, setCardNonce] = useState(0)
  const [flash, setFlash] = useState<{ chosen: number; correctIndex: number; correct: boolean; reveal: boolean } | null>(null)
  // Карточка, на которую только что ответили: держим её на экране всю паузу вспышки.
  // Без этого оптимистичное обновление сразу делало «current» следующую карточку —
  // вспышка от отвеченной рендерилась поверх следующей (чужой правильный ответ зелёным).
  const [flashCard, setFlashCard] = useState<{ item: TrainItem; options: Option[] } | null>(null)
  const [answered, setAnswered] = useState(0)
  const [againCount, setAgainCount] = useState(0)
  const shownAt = useRef(Date.now())
  const flashTimer = useRef<number | null>(null)
  const audioCurrentRef = useRef<HTMLAudioElement | null>(null)

  // ── Загрузка колоды: сервер → IndexedDB; без сети играем из кэша ──
  useEffect(() => {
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
          setDeckName(snap.name)
          setLanguage(snap.language)
          setItems(snap.items)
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
  }, [deckId, playerId])

  // ── Тик 0.5 сек: слова с подошедшим сроком возвращаются в очередь ──
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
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

  // Начало отсчёта времени ответа — при показе каждой карточки
  useEffect(() => {
    shownAt.current = Date.now()
  }, [current, cardNonce])

  const applyAnswer = useCallback(
    (rating: SrsRating) => {
      const item = current
      if (!item) return
      // Замораживаем отвеченную карточку с её вариантами на паузу вспышки
      setFlashCard({ item, options })
      const updated = applySrs(
        {
          learningStep: item.learningStep,
          isRelearning: item.isRelearning,
          srsInterval: item.srsInterval,
          srsDue: item.srsDue,
        },
        rating,
        Date.now(),
      )
      // Оптимистичное обновление локального состояния + кэш + сервер в фоне
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...updated } : i)))
      void patchDeckSnapshotItem(deckId, item.id, updated)
      api
        .answerDeckItem(deckId, playerId, item.id, rating)
        .catch(() => {
          /* фон: сеть моргнула — серверная правда подтянется при следующем запуске */
        })
      setAnswered((a) => a + 1)
      if (rating === 'again') setAgainCount((c) => c + 1)
    },
    [current, options, deckId, playerId],
  )

  const clickOption = useCallback(
    (index: number) => {
      if (flash || !current || phase !== 'playing') return
      const latency = Date.now() - shownAt.current
      const rating = ratingFromLatency(latency, false)
      const correctIndex = options.findIndex((o) => o.correct)
      applyAnswer(rating)
      setFlash({ chosen: index, correctIndex, correct: index === correctIndex, reveal: false })
      flashTimer.current = window.setTimeout(() => {
        setFlash(null)
        setFlashCard(null)
        setCardNonce((n) => n + 1)
      }, ANSWER_PAUSE_MS)
    },
    [applyAnswer, current, flash, options, phase],
  )

  const dontKnow = useCallback(() => {
    if (flash || !current || phase !== 'playing') return
    const correctIndex = options.findIndex((o) => o.correct)
    applyAnswer('again')
    setFlash({ chosen: -1, correctIndex, correct: false, reveal: true })
    flashTimer.current = window.setTimeout(() => {
      setFlash(null)
      setFlashCard(null)
      setCardNonce((n) => n + 1)
    }, DONT_KNOW_PAUSE_MS)
  }, [applyAnswer, current, flash, options, phase])

  // Клавиши 1–4 — как в мини-тестах уроков
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key)
      if (n >= 1 && n <= 4) clickOption(n - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [clickOption])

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
        <Button onClick={onExit} variant="outline" className="mt-4 rounded-full">
          <ArrowLeft className="h-4 w-4" /> К колоде
        </Button>
      </div>
    )
  }

  const remaining = dueItems.length
  // Показанная карточка: во время вспышки — замороженная отвеченная, иначе — текущая
  const viewCard = flashCard?.item ?? current
  const viewOptions = flashCard?.options ?? options
  const nextPreload = flashCard ? (dueItems[0] ?? null) : nextItem
  const done = !viewCard
  const progressPct = remaining === 0 && !flashCard ? 100 : Math.min(100, Math.round((answered / (answered + remaining)) * 100))
  const nextDueMs = done ? items.reduce<number | null>((min, i) => (i.srsDue > now && (min === null || i.srsDue < min) ? i.srsDue : min), null) : null

  // Обычная функция (не hook): объявлена после ранних return-ов фаз loading/error
  const playAudio = () => {
    const item = viewCard
    if (!item) return
    if (item.audioUrl && audioCurrentRef.current) {
      try {
        audioCurrentRef.current.currentTime = 0
        void audioCurrentRef.current.play()
        return
      } catch {
        // файл не заиграл — синтез речи ниже
      }
    }
    speak(item.word, speechLangFor(language), 0.85)
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col px-4 pb-8">
      {/* Шапка: выход, название, осталось */}
      <header className="mb-3 flex items-center gap-3">
        <Button size="icon" variant="outline" onClick={onExit} aria-label="Выйти из тренировки" className="h-10 w-10 shrink-0 rounded-full">
          <ArrowLeft className="h-4 w-4" />
        </Button>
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
            {againCount > 0 ? ` · ошибок: ${againCount}` : ' · без ошибок'}
          </p>
          {nextDueMs !== null && (
            <p className="mt-3 rounded-full bg-[#FAF6EC] px-4 py-1.5 text-xs font-bold text-gray-500">
              Следующее слово {dueLabel(nextDueMs, now)}
            </p>
          )}
          <Button onClick={onExit} className="mt-6 h-12 rounded-full bg-[#00B49D] px-8 font-black text-white hover:bg-[#009682]">
            Вернуться к колоде
          </Button>
        </div>
      ) : (
        <>
          {/* Индикатор шага */}
          <div className="mb-2 flex justify-center">
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-black ${
                viewCard.isRelearning || viewCard.learningStep === 4
                  ? 'bg-violet-100 text-violet-600'
                  : viewCard.learningStep === 0
                    ? 'bg-sky-100 text-sky-600'
                    : 'bg-amber-100 text-amber-600'
              }`}
            >
              {stepLabel(viewCard)}
            </span>
          </div>

          {/* Карточка */}
          <div className="flex flex-col items-center py-2">
            {viewCard.imageUrl && <FadeImg src={viewCard.imageUrl} alt={viewCard.word} />}
            <p className="mt-3 max-w-full break-words text-center text-4xl font-black text-gray-900">{viewCard.word}</p>
            {viewCard.transcription && (
              <p className="mt-1 text-center font-mono text-sm text-gray-400">[{viewCard.transcription}]</p>
            )}
            <button
              type="button"
              onClick={playAudio}
              aria-label="Прослушать слово"
              className="mt-3 grid h-12 w-12 place-items-center rounded-full bg-[#E6F7F4] text-[#009682] transition hover:bg-[#D9F2EC] active:scale-95"
            >
              <Volume2 className="h-6 w-6" aria-hidden />
            </button>
          </div>

          {/* 4 варианта ответа (1–4 на клавиатуре) */}
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Варианты перевода">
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
          </div>

          {/* Не знаю — мгновенный Again + показать правильный ответ */}
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={dontKnow}
              disabled={flash !== null}
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-gray-400 transition hover:text-rose-500 disabled:opacity-40"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden />
              Не знаю
            </button>
          </div>
        </>
      )}

      {/* Аудио текущего и следующего слова: preload="auto" — 🔊 без задержек */}
      <audio ref={audioCurrentRef} src={viewCard?.audioUrl || undefined} preload="auto" className="hidden" aria-hidden />
      <audio src={nextPreload?.audioUrl || undefined} preload="auto" className="hidden" aria-hidden />
    </div>
  )
}
