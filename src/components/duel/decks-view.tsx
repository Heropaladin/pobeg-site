'use client'

// ─── «ГалИНКИ»: мои колоды + экран колоды ────────────────────────────────────────
// Вкладка нижней панели. Уровни:
//   1) список колод (название, язык, бейдж «пора повторить», всего слов);
//   2) экран колоды: большая кнопка «Тренировать (N)», список слов с их
//      SRS-статусом, добавление слов из Глобального словаря (пикер), удаление;
//   3) тренировка — отдельный компонент GalinkiTrainer (во весь экран).
// Прогресс SRS живёт в deck_items: одно слово в разных колодах учится независимо.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type DeckDto, type DeckItemDto, type VocabularyEntryDto } from '@/lib/api'
import { COURSE_LANGS, langFromSpeechLang, langLabel } from '@/lib/langs'
import { levelLabel, dueLabel, isReview } from '@/lib/srs'
import { pluralRu, usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { GalinkiTrainer } from './galinki-trainer'
import { VocabularyPickerDialog } from './vocabulary-picker-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  BookOpen,
  Check,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react'

type Level = 'decks' | 'deck'

export function DecksView() {
  const profileId = usePlayer((s) => s.profile.id)
  const { toast } = useToast()

  const [level, setLevel] = useState<Level>('decks')
  const [decks, setDecks] = useState<DeckDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  // Удаление прямо из списка: первый тап по корзине показывает «Точно удалить?»,
  // второй — удаляет. confirmId — какая колода ждёт подтверждения
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // Экран колоды
  const [deckId, setDeckId] = useState<string | null>(null)
  // Тренировка
  const [training, setTraining] = useState(false)

  const loadDecks = useCallback(() => {
    api
      .listDecks(profileId)
      .then((res) => {
        setDecks(res.decks)
        setLoadError('')
      })
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить колоды')
        setDecks([])
      })
  }, [profileId])

  useEffect(() => {
    if (level === 'decks') void loadDecks()
  }, [level, loadDecks])

  const openDeck = (id: string) => {
    setConfirmId(null)
    setDeckId(id)
    setLevel('deck')
  }

  /** Удалить колоду прямо из списка (второй тап после «Точно удалить?») */
  const deleteDeckFromList = async (deck: DeckDto) => {
    if (deletingId) return
    setDeletingId(deck.id)
    try {
      await api.deleteDeck(deck.id, profileId)
      setDecks((prev) => (prev ? prev.filter((d) => d.id !== deck.id) : prev))
      toast({ title: `Колода «${deck.name}» удалена` })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось удалить колоду',
        variant: 'destructive',
      })
    } finally {
      setDeletingId(null)
      setConfirmId(null)
    }
  }

  const backToDecks = () => {
    // сбрасываем и флаг тренировки: иначе «training» останется true и повторное
    // открытие колоды из списка провалится сразу в тренажёр, минуя экран колоды
    setTraining(false)
    setLevel('decks')
    setDeckId(null)
  }

  if (training && deckId) {
    return <GalinkiTrainer deckId={deckId} playerId={profileId} onExit={backToDecks} />
  }

  if (level === 'deck' && deckId) {
    return (
      <DeckScreen
        deckId={deckId}
        onBack={backToDecks}
        onTrain={() => setTraining(true)}
        onChanged={() => void loadDecks()}
        onToast={toast}
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8">
      {/* Шапка вкладки */}
      <header className="mb-4 flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#00B49D] to-[#009682] text-white shadow-md">
          <Zap className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-black text-gray-900">ГалИНКИ</h1>
          <p className="truncate text-xs font-semibold text-gray-500">
            Интервальное повторение слов — оценка сама по времени ответа
          </p>
        </div>
        <Button
          size="icon"
          variant="outline"
          onClick={() => void loadDecks()}
          aria-label="Обновить список колод"
          className="h-11 w-11 rounded-full"
        >
          <RefreshCw className="h-4 w-4" />
        </Button>
      </header>

      {/* Список колод */}
      {decks === null ? (
        <div className="grid place-items-center py-16 text-[#00B49D]">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : loadError ? (
        <p className="rounded-2xl bg-rose-50 p-4 text-center text-sm font-bold text-rose-500">{loadError}</p>
      ) : decks.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E7D9C5] bg-[#FAF6EC]/60 p-8 text-center">
          <GraduationCap className="mx-auto h-10 w-10 text-[#00B49D]" aria-hidden />
          <p className="mt-3 text-sm font-black text-gray-800">Колод пока нет</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-gray-500">
            Создайте колоду здесь и добавьте слова из словаря — или соберите колоду из слов курса: «Обучение» → курс →
            список слов → «Создать колоду ГалИНКИ».
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {decks.map((d) => (
            <li key={d.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openDeck(d.id)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-[#EFECE6] bg-white p-4 text-left transition hover:border-[#00B49D]/50 hover:bg-[#FAF6EC]/60"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E6F7F4] font-black text-[#009682]">
                  {d.name.slice(0, 1).toUpperCase() || '•'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-black text-gray-900">{d.name}</span>
                  <span className="block text-xs font-semibold text-gray-400">
                    {langLabel(d.language)} · {d.total} слов
                  </span>
                </span>
                {d.due > 0 ? (
                  <span className="grid h-8 min-w-8 shrink-0 place-items-center rounded-full bg-orange-500 px-2 text-xs font-black text-white shadow-sm">
                    {d.due}
                  </span>
                ) : d.total > 0 ? (
                  <span className="grid h-8 shrink-0 place-items-center rounded-full bg-emerald-50 px-2 text-[10px] font-black text-emerald-600">
                    всё ✓
                  </span>
                ) : (
                  <span className="grid h-8 shrink-0 place-items-center rounded-full bg-gray-100 px-2 text-[10px] font-black text-gray-400">
                    пусто
                  </span>
                )}
              </button>
              {confirmId === d.id ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={deletingId === d.id}
                  onClick={() => void deleteDeckFromList(d)}
                  title="Нажмите ещё раз — колода будет удалена со всеми словами"
                  className="h-11 shrink-0 rounded-2xl px-3 text-xs font-black"
                >
                  {deletingId === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Точно?
                </Button>
              ) : (
                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => setConfirmId(d.id)}
                  aria-label={`Удалить колоду ${d.name}`}
                  title="Удалить колоду"
                  className="h-11 w-11 shrink-0 rounded-2xl text-gray-300 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Создать колоду */}
      <Button
        onClick={() => setCreateOpen(true)}
        className="mt-5 h-12 w-full rounded-full bg-[#00B49D] text-base font-black text-white hover:bg-[#009682]"
      >
        <Plus className="h-5 w-5" aria-hidden /> Создать колоду
      </Button>

      <CreateDeckDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(deck) => {
          void loadDecks()
          openDeck(deck.id)
        }}
        onToast={toast}
      />
    </div>
  )
}

// ── Модалка создания колоды ──────────────────────────────────────────────────────

function CreateDeckDialog({
  open,
  onOpenChange,
  onCreated,
  onToast,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (deck: { id: string; name: string; language: string }) => void
  onToast: ReturnType<typeof useToast>['toast']
}) {
  const [name, setName] = useState('')
  // Язык по умолчанию — язык ТЕКУЩЕГО курса ученика, а не жёсткий «es»:
  // колода «es» с английскими словами юнита озвучивалась испанским голосом
  // (репорт игрока: «озвучка говорит на испанском английские слова»)
  const [language, setLanguage] = useState('')
  const [busy, setBusy] = useState(false)
  const profileId = usePlayer((s) => s.profile.id)

  useEffect(() => {
    if (!open) return
    setName('')
    setLanguage('') // ждём курс — селектор пустым не остаётся: фолбэк ниже
    let alive = true
    api
      .getCourses()
      .then((res) => {
        if (!alive) return
        const first = res.courses[0]
        setLanguage(langFromSpeechLang(first?.speechLang ?? '') || 'es')
      })
      .catch(() => {
        if (alive) setLanguage('es')
      })
    return () => {
      alive = false
    }
  }, [open])

  const create = async () => {
    if (busy) return
    const lang = language || 'es'
    setBusy(true)
    try {
      const res = await api.createDeck({ playerId: profileId, name: name.trim(), language: lang })
      onToast({ title: `Колода «${name.trim()}» создана`, description: 'Добавьте в неё слова из словаря.' })
      onOpenChange(false)
      onCreated(res.deck)
    } catch (e) {
      onToast({ title: e instanceof Error ? e.message : 'Не удалось создать колоду', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl border-[#EFECE6] sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-black">
            <Sparkles className="h-5 w-5 text-[#00B49D]" aria-hidden />
            Новая колода
          </DialogTitle>
          <DialogDescription>
            Название и язык. Слова добавите на экране колоды — из Глобального словаря, с MP3 и картинками.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Название</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="напр. Мои глаголы"
              autoFocus
              maxLength={80}
              className="h-10 rounded-xl font-bold"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Язык колоды</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#EFECE6] bg-white px-3 text-sm font-semibold text-gray-700 outline-none focus:border-[#00B49D]"
            >
              {!language && (
                <option value="">Загружаем язык курса…</option>
              )}
              {COURSE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label} ({l.code})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-gray-400">
              По умолчанию — язык вашего курса. Озвучка и дистракторы следуют языку слов колоды.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-full">
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={busy || !name.trim()}
              className="rounded-full bg-[#00B49D] text-white hover:bg-[#009682]"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Создать
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── Экран колоды ─────────────────────────────────────────────────────────────────

function DeckScreen({
  deckId,
  onBack,
  onTrain,
  onChanged,
  onToast,
}: {
  deckId: string
  onBack: () => void
  onTrain: () => void
  /** состав колоды изменился — обновить список колод и бейджи */
  onChanged: () => void
  onToast: ReturnType<typeof useToast>['toast']
}) {
  const profileId = usePlayer((s) => s.profile.id)
  const [deck, setDeck] = useState<{ id: string; name: string; language: string } | null>(null)
  const [items, setItems] = useState<DeckItemDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  // Слова, по которым тапнули в пикере и запрос ещё летит: спиннер на строке,
  // повторные тапы игнорируются (иначе двойной тап быстрее сервера)
  const [pendingWords, setPendingWords] = useState<Set<string>>(new Set())
  // Слова, удаление которых на сервере уже совершено/в пути: не дают фоновым
  // перезагрузкам колоды «воскресить» их на экране (устаревший GET-ответ может
  // прийти ПОСЛЕ успешного DELETE и затереть оптимистичное удаление)
  const deletedVocabIds = useRef<Set<string>>(new Set())
  // Слова, добавленные в этой сессии: если свежая загрузка сервера их ещё не
  // отдаёт (устаревший ответ), показываем оптимистичную карточку вместо исчезновения
  const optimisticAddedRef = useRef<Map<string, VocabularyEntryDto>>(new Map())

  const markPending = (word: string, on: boolean) => {
    const key = word.trim().toLowerCase()
    setPendingWords((prev) => {
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const now = useMemo(() => Date.now(), [items])

  const load = useCallback(() => {
    api
      .getDeck(deckId, profileId)
      .then((res) => {
        setDeck(res.deck)
        // Серверная правда + учёт локальных оптимистичных операций: удалённые
        // слова скрываются даже если ответ «позже» удаления, только что
        // добавленные — показываются, даже если ответ «раньше» добавления
        const deleted = deletedVocabIds.current
        const base = res.items.filter((i) => !deleted.has(i.vocabulary.id))
        const have = new Set(base.map((i) => i.vocabulary.id))
        const mocks = [...optimisticAddedRef.current.entries()]
          .filter(([vid]) => !have.has(vid) && !deleted.has(vid))
          .map(([vid, entry]) => ({
            id: `optimistic-${vid}`,
            masteryLevel: 1,
            levelProgress: 0,
            srsInterval: 0,
            srsDue: new Date().toISOString(),
            vocabulary: entry,
          }))
        setItems([...base, ...mocks])
        setLoadError('')
      })
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить колоду')
        setItems([])
      })
  }, [deckId, profileId])

  useEffect(() => {
    void load()
  }, [load])

  const dueCount = (items ?? []).filter((i) => i.srsDue && new Date(i.srsDue).getTime() <= Date.now()).length

  const addWords = async (entries: VocabularyEntryDto[]) => {
    entries.forEach((e) => markPending(e.word, true))
    try {
      const res = await api.addDeckItems(deckId, profileId, entries.map((e) => e.id))
      onToast({ title: `Добавлено: ${res.added} ${pluralRu(res.added, ['слово', 'слова', 'слов'])}` })
      // Оптимистично показываем слова в колоде: бейдж «в колоде» в пикере должен
      // появиться МГНОВЕННО — иначе повторный тап (тоггл-удаление) промахнётся.
      entries.forEach((e) => {
        deletedVocabIds.current.delete(e.id) // слово вернули после удаления — больше не скрываем
        optimisticAddedRef.current.set(e.id, e)
      })
      if (res.added > 0) {
        setItems((prev) => {
          if (!prev) return prev
          const have = new Set(prev.map((i) => i.vocabulary.id))
          const fresh = entries
            .filter((e) => !have.has(e.id))
            .map((e) => ({
              id: `optimistic-${e.id}`,
              masteryLevel: 1,
              levelProgress: 0,
              srsInterval: 0,
              srsDue: new Date().toISOString(),
              vocabulary: e,
            }))
          return [...prev, ...fresh]
        })
      }
      onChanged()
      // Сверку с сервером гоняем ФОНОМ: спиннер на строке больше не ждёт
      // перезагрузку колоды — на Render она занимала ещё несколько секунд после
      // ответа, и строка выглядела «зависшей» с вечным спиннером.
      void load()
    } catch (e) {
      // откат оптимистичного состояния — слово не сохранилось
      entries.forEach((e) => optimisticAddedRef.current.delete(e.id))
      onToast({
        title: e instanceof Error ? e.message : 'Не удалось добавить слова',
        variant: 'destructive',
      })
    } finally {
      entries.forEach((e) => markPending(e.word, false))
    }
  }

  const removeItem = async (itemId: string, word?: string) => {
    if (removingId) return
    setRemovingId(itemId)
    if (word) markPending(word, true)
    const snapshot = items
    const vocabId = (items ?? []).find((i) => i.id === itemId)?.vocabulary.id
    if (vocabId) deletedVocabIds.current.add(vocabId)
    // Оптимистично убираем из показа сразу: бейдж «в колоде» в пикере исчезает
    // мгновенно, не дожидаясь ответа сервера (при ошибке — откат)
    setItems((prev) => (prev ? prev.filter((i) => i.id !== itemId && !deletedVocabIds.current.has(i.vocabulary.id)) : prev))
    try {
      await api.deleteDeckItem(deckId, itemId, profileId)
      onChanged()
      // Серверная правда — фоном: удалённое слово не воскреснет даже если
      // параллельно летел устаревший ответ колоды (deletedVocabIds держит фильтр)
      void load()
    } catch (e) {
      if (vocabId) deletedVocabIds.current.delete(vocabId)
      setItems(snapshot ?? null)
      onToast({
        title: e instanceof Error ? e.message : 'Не удалось убрать слово',
        variant: 'destructive',
      })
    } finally {
      setRemovingId(null)
      if (word) markPending(word, false)
    }
  }

  /** Тоггл в пикере: повторный тап по слову, которое уже в колоде, убирает его */
  const removeByWord = (word: string) => {
    if (removingId) return // предыдущее удаление ещё летит — не дёргаем список
    const key = word.trim().toLowerCase()
    const target = (items ?? []).find(
      (i) => i.vocabulary.word.trim().toLowerCase() === key,
    )
    if (!target) return
    if (!target.id.startsWith('optimistic-')) {
      void removeItem(target.id, word)
      return
    }
    // Слово видно по оптимистичному моку (сервер его уже сохранил, фоновая
    // перезагрузка ещё не догнала). Прежняя версия просто перезагружала колоду —
    // слово ВОЗВРАЩАЛОСЬ на экран, и тоггл-удаление выглядело сломанным.
    // Теперь: скрываем сразу (deletedVocabIds держит фильтр против устаревших
    // ответов), сверяемся с сервером, находим настоящую карточку и удаляем её.
    void (async () => {
      markPending(word, true)
      deletedVocabIds.current.add(target.vocabulary.id)
      setItems((prev) => (prev ? prev.filter((i) => !deletedVocabIds.current.has(i.vocabulary.id)) : prev))
      try {
        const res = await api.getDeck(deckId, profileId)
        const real = res.items.find((i) => i.vocabulary.word.trim().toLowerCase() === key)
        if (real) await api.deleteDeckItem(deckId, real.id, profileId)
        onChanged()
        void load()
      } catch (e: unknown) {
        deletedVocabIds.current.delete(target.vocabulary.id)
        onToast({
          title: e instanceof Error ? e.message : 'Не удалось убрать слово',
          variant: 'destructive',
        })
        void load() // при ошибке — синхронизируем список с сервером
      } finally {
        markPending(word, false)
      }
    })()
  }

  /** Массовое удаление по словам (топик юнита сняли галочкой в пикере):
   *  скрываем слова сразу, удаляем одним запросом по vocabularyIds */
  const removeByWords = (words: string[]) => {
    if (removingId) return
    const keys = new Set(words.map((w) => w.trim().toLowerCase()))
    const targets = (items ?? []).filter((i) => keys.has(i.vocabulary.word.trim().toLowerCase()))
    if (targets.length === 0) return
    const vocabIds = [...new Set(targets.map((t) => t.vocabulary.id))]
    const snapshot = items
    targets.forEach((t) => {
      markPending(t.vocabulary.word, true)
      deletedVocabIds.current.add(t.vocabulary.id) // скрываем сразу — и моки, и реальные
    })
    setItems((prev) => (prev ? prev.filter((i) => !deletedVocabIds.current.has(i.vocabulary.id)) : prev))
    void (async () => {
      try {
        const res = await api.deleteDeckItemsByVocabulary(deckId, profileId, vocabIds)
        onToast({ title: `Убрано: ${res.removed} ${pluralRu(res.removed, ['слово', 'слова', 'слов'])}` })
        onChanged()
        void load()
      } catch (e: unknown) {
        vocabIds.forEach((vid) => deletedVocabIds.current.delete(vid))
        setItems(snapshot ?? null)
        onToast({
          title: e instanceof Error ? e.message : 'Не удалось убрать слова',
          variant: 'destructive',
        })
        void load()
      } finally {
        targets.forEach((t) => markPending(t.vocabulary.word, false))
      }
    })()
  }

  const deleteDeck = async () => {
    setDeleting(true)
    try {
      await api.deleteDeck(deckId, profileId)
      onToast({ title: 'Колода удалена' })
      onChanged()
      onBack()
    } catch (e) {
      onToast({
        title: e instanceof Error ? e.message : 'Не удалось удалить колоду',
        variant: 'destructive',
      })
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  // Слова, уже лежащие в колоде (пикер покажет их как «уже в колоде»)
  const pickedWords = (items ?? []).map((i) => i.vocabulary.word)

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8">
      <header className="mb-4 flex items-center gap-3">
        <Button size="icon" variant="outline" onClick={onBack} aria-label="К списку колод" className="h-11 w-11 rounded-full">
          <X className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-black text-gray-900">{deck?.name ?? 'Колода'}</h1>
          <p className="truncate text-xs font-semibold text-gray-500">
            {deck ? `${langLabel(deck.language)} · ${items?.length ?? 0} слов · ${dueCount} к повторению` : 'Загружаем…'}
          </p>
        </div>
        {confirmDelete ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={deleting}
            onClick={() => void deleteDeck()}
            className="h-11 shrink-0 rounded-full px-3 text-xs font-black"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Точно удалить?
          </Button>
        ) : (
          <Button
            size="icon"
            variant="outline"
            onClick={() => setConfirmDelete(true)}
            aria-label="Удалить колоду"
            className="h-11 w-11 shrink-0 rounded-full text-rose-500 hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </header>

      {/* Тренировка — главный действие */}
      <Button
        onClick={onTrain}
        disabled={items === null || dueCount === 0}
        className="h-13 w-full rounded-2xl bg-gradient-to-r from-[#00B49D] to-[#009682] py-4 text-base font-black text-white shadow-md hover:from-[#00A58C] hover:to-[#008878] disabled:from-gray-300 disabled:to-gray-300"
      >
        <Zap className="h-5 w-5" aria-hidden />
        {dueCount > 0 ? `Тренировать — ${dueCount} слов` : 'Всё повторено — загляните позже'}
      </Button>

      {/* Слова колоды */}
      {items === null ? (
        <div className="grid place-items-center py-14 text-[#00B49D]">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : loadError ? (
        <p className="mt-4 rounded-2xl bg-rose-50 p-4 text-center text-sm font-bold text-rose-500">{loadError}</p>
      ) : items.length === 0 ? (
        <div className="mt-4 rounded-3xl border border-dashed border-[#E7D9C5] bg-[#FAF6EC]/60 p-8 text-center">
          <BookOpen className="mx-auto h-9 w-9 text-[#00B49D]" aria-hidden />
          <p className="mt-3 text-sm font-black text-gray-800">В колоде пока нет слов</p>
          <p className="mt-1 text-xs text-gray-500">Добавьте слова из Глобального словаря кнопкой ниже.</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {items.map((it) => {
            const dueMs = it.srsDue ? new Date(it.srsDue).getTime() : 0
            const isDue = dueMs <= Date.now()
            return (
              <li
                key={it.id}
                className="flex items-center gap-3 rounded-2xl border border-[#EFECE6] bg-white p-3"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[15px] font-black text-gray-900">{it.vocabulary.word}</span>
                    {it.vocabulary.transcription && (
                      <span className="font-mono text-xs text-gray-400">[{it.vocabulary.transcription}]</span>
                    )}
                  </span>
                  <span className="block truncate text-sm text-gray-500">{it.vocabulary.translation || 'без перевода'}</span>
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-black ${
                      isDue ? 'bg-orange-100 text-orange-600' : isReview(it) ? 'bg-violet-50 text-violet-600' : 'bg-teal-50 text-teal-600'
                    }`}
                  >
                    {levelLabel(it)}
                    {isReview(it) && !isDue && it.srsDue
                      ? ` · ${dueLabel(dueMs, now)}`
                      : isDue
                        ? ' · пора'
                        : it.srsDue
                          ? ` · ${dueLabel(dueMs, Date.now())}`
                          : ''}
                  </span>
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={removingId === it.id}
                  onClick={() => void removeItem(it.id, it.vocabulary.word)}
                  aria-label={`Убрать слово ${it.vocabulary.word} из колоды`}
                  className="h-9 w-9 shrink-0 rounded-full text-gray-300 hover:bg-rose-50 hover:text-rose-500"
                >
                  {removingId === it.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      {/* Добавить слова из Глобального словаря */}
      <Button
        onClick={() => setPickerOpen(true)}
        variant="outline"
        className="mt-4 h-12 w-full rounded-full border-[#A7E8DC] bg-[#E6F7F4] font-black text-[#009682] hover:bg-[#D9F2EC]"
      >
        <Plus className="h-5 w-5" aria-hidden /> Добавить слова из словаря
      </Button>

      {deck && (
        <VocabularyPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          pickedWords={pickedWords}
          onPick={(entry) => void addWords([entry])}
          onUnpick={(entry) => removeByWord(entry.word)}
          // Топики юнитов: весь юнит одним кликом в колоду / из колоды
          onPickMany={(entries) => void addWords(entries)}
          onUnpickMany={(entries) => removeByWords(entries.map((e) => e.word))}
          pendingWords={Array.from(pendingWords)}
          language={deck.language}
          containerLabels={{ acc: 'колоду', prep: 'колоде' }}
          // Слово отредактировали/удалили прямо в пикере — состав колоды мог
          // измениться (удаление из словаря уносит карточку каскадом)
          onDictionaryChanged={() => void load()}
        />
      )}
    </div>
  )
}
