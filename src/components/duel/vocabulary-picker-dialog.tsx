'use client'

// ─── Модалка «Выбрать из словаря» в редакторе урока и на экране колоды ──────────
// Поиск по глобальному словарю (таблица vocabulary): учитель вводит слово —
// «hola», тапает результат, и слово со ВСЕМИ полями (перевод, транскрипция,
// аудио, картинка) добавляется в блок урока / колоду ГалИНКИ. Нет слова в базе —
// «Создать новое слово» прямо из модалки: сохраняется в словарь и сразу попадает
// в урок. MP3 при этом грузится один раз (audio/vocabulary/<слово>.mp3), дублей нет.
//
// ТОПИКИ ЮНИТОВ: слова, взятые из юнитов курса, собираются в группы по юнитам
// («Юнит 0: Звуки и приветствия» и т.д.). Соответствие «слово → юнит» берём живьём
// из курса (по языку): слова, совпадающие по термину со словарными словами юнита,
// попадают в его топик. Топик сворачивается (шеврон), а одним кликом по галочке
// весь юнит добавляется в контейнер или убирается из него. Слова вне юнитов
// остаются в группе «Другие слова».
//
// Владелец (god) прямо здесь же правит и удаляет слова общего списка: карандаш
// открывает форму правки (с кнопкой «Дозаполнить автоматически»), корзина —
// подтверждение удаления. ПЛЮС: кнопка «✨» рядом с карандашом — обновить слово
// автосборкой БЕЗ открытия формы: пустые поля (перевод/транскрипция/MP3/картинка)
// дозаполняются конвейером словаря и сохраняются, заполненные — не трогаются.
// Слово исчезает из словаря целиком (карточки уже собранных уроков остаются как были).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, type VocabularyEntryDto } from '@/lib/api'
import { langFromSpeechLang, langLabel } from '@/lib/langs'
import { usePlayer } from '@/lib/player'
import { useAuthState } from '@/lib/account'
import { isGodAccount } from '@/lib/god-mode'
import { useToast } from '@/hooks/use-toast'
import { WordForm } from './vocabulary-word-form'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Folder,
  Loader2,
  Music,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'

// Топик-юнит: слова словаря, чей термин совпадает со словарным словом юнита
interface UnitTopic {
  id: string
  title: string
  subtitle: string
  terms: Set<string> // термины юнита в нижнем регистре
}

export function VocabularyPickerDialog({
  open,
  onOpenChange,
  /** Слова, уже добавленные в контейнер (блок урока / колода) — по ним показываем «уже в …» */
  pickedWords,
  onPick,
  /** Код языка курса (es|en|…): показываем только слова этого языка (+ без языка), новые сохраняем с ним */
  language,
  /** Названия контейнера в склонениях: «в блок»/«в блоке» или «в колоду»/«в колоде» */
  containerLabels,
  /** Повторный тап по слову, которое уже в контейнере, УБИРАЕТ его (тоггл).
   *  Колода передаёт удаление из колоды; без пропа — просто тост «уже в …» */
  onUnpick,
  /** Слова, по которым тапнули и запрос ещё летит: на строке спиннер, тап игнорируется —
   *  иначе двойной тап быстрее сервера успевает добавить слово дважды */
  pendingWords,
  /** Словарь изменился (слово отредактировано/удалено) — контейнеру нужно
   *  перечитать состав (в колоде слово могло уехать каскадным удалением) */
  onDictionaryChanged,
  /** Массовое добавление (топик юнита одним кликом): показывает галочку на топике */
  onPickMany,
  /** Массовое удаление уже добавленных слов топика (галочка топика снята) */
  onUnpickMany,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pickedWords: string[]
  onPick: (entry: VocabularyEntryDto) => void
  language?: string
  containerLabels?: { acc: string; prep: string }
  onUnpick?: (entry: VocabularyEntryDto) => void
  pendingWords?: string[]
  onDictionaryChanged?: () => void
  onPickMany?: (entries: VocabularyEntryDto[]) => void
  onUnpickMany?: (entries: VocabularyEntryDto[]) => void
}) {
  const labels = containerLabels ?? { acc: 'блок', prep: 'блоке' }
  const [words, setWords] = useState<VocabularyEntryDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  // Правка/удаление слова общего словаря (только владелец, god)
  const [editing, setEditing] = useState<VocabularyEntryDto | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<VocabularyEntryDto | null>(null)
  const [deleting, setDeleting] = useState(false)
  // «Обновить из словаря»: id слова, по которому сейчас идёт автосборка
  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  // ── Топики юнитов курса: слова группируются по юнитам, топик сворачивается ──
  const [unitTopics, setUnitTopics] = useState<UnitTopic[] | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const { toast } = useToast()
  // Кто перед нами: владелец (god) кладёт слова в основную папку словаря,
  // обычный игрок обязан назвать свою — сервер подпишет её его логином
  const auth = useAuthState((s) => s.auth)
  const profileId = usePlayer((s) => s.profile.id)
  const isGod = isGodAccount(auth?.username)

  // Словарь загружаем при каждом открытии: свежие слова после правок на странице
  // словаря. Фильтруем по языку курса НА СЕРВЕРЕ (lang=): в испанском курсе не
  // показываем английские и японские слова.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setCreating(false)
    setEditing(null)
    setDeleteTarget(null)
    setLoadError('')
    setCollapsed(new Set())
    api
      .getVocabulary('', language ?? '')
      .then((res) => setWords(res.words))
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить словарь')
        setWords([])
      })
  }, [open, language])

  // ── Топики: по языку находим курс, берём его юниты со словами ──
  // Соответствие «термин → юнит» позволит собрать слова словаря в группы-топики.
  // Ошибка загрузки не страшна: показываем плоский список, как раньше.
  useEffect(() => {
    if (!open || !language) {
      setUnitTopics(null)
      return
    }
    let alive = true
    api
      .getCourses()
      .then((res) => {
        const course = res.courses.find((c) => langFromSpeechLang(c.speechLang) === language)
        if (!alive) return
        if (!course) {
          setUnitTopics(null)
          return
        }
        return api
          .getCourseWords(course.id)
          .then((data) => {
            if (!alive) return
            const topics: UnitTopic[] = data.units.map((u) => ({
              id: u.id,
              title: u.title,
              subtitle: u.subtitle,
              terms: new Set(
                u.words.map((w) => w.term.trim().toLowerCase()).filter(Boolean),
              ),
            }))
            setUnitTopics(topics.length > 0 ? topics : null)
          })
          .catch(() => {
            if (alive) setUnitTopics(null)
          })
      })
      .catch(() => {
        if (alive) setUnitTopics(null)
      })
    return () => {
      alive = false
    }
  }, [open, language])

  /** Термин слова → топик юнита (сверка без учёта регистра) */
  const termToUnit = useMemo(() => {
    const map = new Map<string, UnitTopic>()
    if (unitTopics) {
      for (const topic of unitTopics) {
        for (const term of topic.terms) {
          if (!map.has(term)) map.set(term, topic)
        }
      }
    }
    return map
  }, [unitTopics])

  /** Группировка слов по топикам юнитов; null — показываем плоский список */
  const grouped = useMemo(() => {
    if (!words || !unitTopics) return null
    const byUnit = new Map<string, VocabularyEntryDto[]>()
    const loose: VocabularyEntryDto[] = []
    for (const w of words) {
      const topic = termToUnit.get(w.word.trim().toLowerCase())
      if (topic) {
        const arr = byUnit.get(topic.id) ?? []
        arr.push(w)
        byUnit.set(topic.id, arr)
      } else {
        loose.push(w)
      }
    }
    const sections = unitTopics
      .map((topic) => ({
        topic,
        words: (byUnit.get(topic.id) ?? []).sort((a, b) => a.word.localeCompare(b.word, 'ru')),
      }))
      // Топик без слов словаря не занимает места
      .filter((s) => s.words.length > 0)
    return {
      sections,
      loose: loose.sort((a, b) => a.word.localeCompare(b.word, 'ru')),
    }
  }, [words, unitTopics, termToUnit])

  // Поиск без учёта регистра по слову и переводу
  const filtered = useMemo(() => {
    if (!words) return []
    const q = query.trim().toLowerCase()
    if (!q) return words
    return words.filter(
      (w) => w.word.toLowerCase().includes(q) || w.translation.toLowerCase().includes(q),
    )
  }, [words, query])

  /** Слово уже добавлено в блок урока? (сверка без учёта регистра) */
  const isPicked = useCallback(
    (w: VocabularyEntryDto) => pickedWords.some((p) => p.trim().toLowerCase() === w.word.trim().toLowerCase()),
    [pickedWords],
  )

  /** Запрос по этому слову ещё летит — тапы игнорируются, строка показывает спиннер */
  const isPending = useCallback(
    (w: VocabularyEntryDto) => (pendingWords ?? []).some((p) => p.trim().toLowerCase() === w.word.trim().toLowerCase()),
    [pendingWords],
  )

  const toggleCollapsed = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  /** Топик одним кликом: если выбран не весь — добавляем недостающие,
   *  если выбран весь — снимаем (убираем из колоды/блока) */
  const toggleUnitWords = (sectionWords: VocabularyEntryDto[]) => {
    const picked = sectionWords.filter((w) => isPicked(w))
    const allPicked = picked.length === sectionWords.length
    if (allPicked) {
      if (!onUnpickMany) return // контейнер не умеет снимать — ничего не делаем
      if (sectionWords.some((w) => isPending(w))) return // запросы ещё летят
      onUnpickMany(picked)
    } else {
      if (!onPickMany) return
      const fresh = sectionWords.filter((w) => !isPicked(w) && !isPending(w))
      if (fresh.length === 0) return
      onPickMany(fresh)
    }
  }

  const pick = (entry: VocabularyEntryDto) => {
    if (isPending(entry)) return // запрос уже летит — не дублируем
    if (isPicked(entry)) {
      if (onUnpick) {
        // Тоггл: слово уже в контейнере — повторный тап УБИРАЕТ его,
        // закрывать модалку и искать крестик в списке не нужно
        onUnpick(entry)
        toast({ title: `«${entry.word}» убрана ${labels.acc === 'колоду' ? 'из колоды' : 'из блока'}` })
      } else {
        toast({
          title: `«${entry.word}» уже ${labels.prep === 'колоде' ? 'в колоде' : 'в блоке'}`,
          description: `Удалите карточку ${labels.prep === 'колоде' ? 'из колоды' : 'из блока'}, если хотите добавить заново.`,
        })
      }
      return
    }
    onPick(entry)
    toast({ title: `«${entry.word}» добавлена ${labels.prep === 'колоде' ? 'в колоду' : 'в блок'}`, description: 'Перевод, транскрипция, аудио и картинка приехали из словаря.' })
  }

  /** «Создать новое слово» прямо из модалки: сохраняем в словарь и сразу в урок/колоду.
   *  Язык берём из формы (она детектит русские слова и фиксирует язык курса) —
   *  игроки сохраняют в свою папку, владелец — в основную. */
  const createAndPick = async (data: {
    word: string
    translation: string
    transcription: string
    audioUrl: string
    imageUrl: string
    imageThumbUrl: string
    language: string
    folderName: string
  }) => {
    setSaving(true)
    try {
      const res = await api.createVocabularyWord({
        ...data,
        language: data.language || language,
        playerId: profileId,
        folderName: isGod ? undefined : data.folderName,
      })
      // Слово сразу видно в списке модалки (и на странице словаря после открытия)
      setWords((prev) => (prev ? [...prev, res.word].sort((a, b) => a.word.localeCompare(b.word, 'ru')) : prev))
      onPick(res.word)
      toast({
        title: `«${res.word.word}» сохранена в словарь и добавлена ${labels.acc === 'колоду' ? 'в колоду' : 'в блок'}`,
        description: res.word.folder ? `Папка: ${res.word.folder}` : undefined,
      })
      onOpenChange(false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Не удалось сохранить слово'
      // 409 «уже есть в словаре»: вместо ошибки честно добавляем существующее слово
      if (msg.includes('уже есть')) {
        const existing = words?.find(
          (w) => w.word.trim().toLowerCase() === data.word.trim().toLowerCase(),
        )
        if (existing) {
          if (isPicked(existing)) {
            toast({ title: `«${existing.word}» уже ${labels.prep === 'колоде' ? 'в колоде' : 'в блоке'}` })
          } else {
            onPick(existing)
            toast({ title: `«${existing.word}» уже была в словаре — добавлена ${labels.prep === 'колоде' ? 'в колоду' : 'в блок'}` })
          }
          onOpenChange(false)
          return
        }
      }
      toast({ title: msg, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  /** Правка слова общего словаря (god): PATCH → обновляем строку на месте */
  const saveEdit = async (data: {
    word: string
    translation: string
    transcription: string
    audioUrl: string
    imageUrl: string
    imageThumbUrl: string
    language: string
  }) => {
    if (!editing) return
    setSaving(true)
    try {
      const res = await api.updateVocabularyWord(editing.id, data)
      setWords((prev) => (prev ? prev.map((w) => (w.id === res.word.id ? res.word : w)) : prev))
      setEditing(null)
      toast({ title: `«${res.word.word}» обновлена`, description: 'Изменения увидят все уроки, где слово будет выбрано заново из словаря.' })
      // Состав колоды/блока мог «переименоваться» — контейнер перечитает слова
      onDictionaryChanged?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить слово', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  /** Удаление слова из общего словаря (god): карточки в колодах уезжают каскадом */
  const removeWord = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.deleteVocabularyWord(deleteTarget.id)
      const gone = deleteTarget
      setWords((prev) => (prev ? prev.filter((w) => w.id !== gone.id) : prev))
      setDeleteTarget(null)
      toast({ title: `«${gone.word}» удалена из словаря`, description: 'Из колод и блоков слово тоже исчезнет при следующей загрузке.' })
      onDictionaryChanged?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить слово', variant: 'destructive' })
    } finally {
      setDeleting(false)
    }
  }

  const formMode = editing ? 'edit' : 'create'

  // ── «Обновить из словаря» (god): автосборка дозаполняет пустые поля карточки ──
  // Конвейер auto-enrich с existingId возвращает карточку с уже заполненными
  // полями учителя и дозаполненными пустыми; PATCH сохраняет её в словарь.
  // Ничего не открываем и не перетираем: нажал ✨ — слово стало полнее.
  const refreshWord = async (w: VocabularyEntryDto) => {
    if (refreshingId) return // один запрос за раз
    setRefreshingId(w.id)
    try {
      const res = await api.autoEnrichWord(w.word, w.language || language || 'en', 'ru', w.id)
      const filled: string[] = []
      const patch: { translation?: string; transcription?: string; audioUrl?: string; imageUrl?: string; imageThumbUrl?: string } = {}
      if (!w.translation.trim() && res.word.translation.trim()) {
        patch.translation = res.word.translation
        filled.push('перевод')
      }
      if (!w.transcription.trim() && res.word.transcription.trim()) {
        patch.transcription = res.word.transcription
        filled.push('транскрипция')
      }
      if (!w.audioUrl.trim() && res.word.audioUrl.trim()) {
        patch.audioUrl = res.word.audioUrl
        filled.push('MP3')
      }
      if (!w.imageUrl.trim() && res.word.imageUrl.trim()) {
        patch.imageUrl = res.word.imageUrl
        if (res.word.imageThumbUrl) patch.imageThumbUrl = res.word.imageThumbUrl
        filled.push('картинка')
      }
      if (filled.length === 0) {
        toast({
          title: `«${w.word}» уже заполнена полностью`,
          description: 'Автозаполнению нечего добавить — поправьте слово вручную (карандаш).',
        })
        return
      }
      const updated = await api.updateVocabularyWord(w.id, patch)
      setWords((prev) => (prev ? prev.map((x) => (x.id === updated.word.id ? updated.word : x)) : prev))
      toast({
        title: `«${updated.word.word}» дозаполнена из словаря`,
        description: `Заполнено: ${filled.join(', ')}. Изменения увидят все уроки, где слово будет выбрано заново.`,
      })
      onDictionaryChanged?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : `Не удалось обновить «${w.word}»`, variant: 'destructive' })
    } finally {
      setRefreshingId(null)
    }
  }

  // ── Строка слова: общая для плоского списка и топиков ──
  const renderWordRow = (w: VocabularyEntryDto) => {
    const picked = isPicked(w)
    const pending = isPending(w)
    return (
      <div
        key={w.id}
        className={`flex w-full items-center gap-1 rounded-2xl border p-2.5 transition ${
          picked
            ? 'border-[#A7E8DC] bg-[#E6F7F4]/60'
            : 'border-[#EFECE6] bg-white hover:border-[#00B49D]/50 hover:bg-[#FAF6EC]/60'
        }`}
      >
        {/* Тап по слову — добавить/убрать (отдельная кнопка, чтобы
            карандаш и корзина не оказались ВНУТРИ кнопки) */}
        <button
          type="button"
          onClick={() => pick(w)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          aria-label={picked ? `Убрать слово ${w.word}` : `Добавить слово ${w.word}`}
        >
          {w.imageThumbUrl || w.imageUrl ? (
            <img src={w.imageThumbUrl || w.imageUrl} alt={w.word} className="h-10 w-10 shrink-0 rounded-xl border border-[#EFECE6] object-cover" />
          ) : (
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E6F7F4] font-black text-[#009682]">
              {w.word.slice(0, 1).toUpperCase() || '•'}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[15px] font-black text-gray-900">{w.word}</span>
              {w.transcription && <span className="font-mono text-xs text-gray-400">[{w.transcription}]</span>}
            </span>
            <span className="block truncate text-sm text-gray-500">{w.translation || 'без перевода'}</span>
            {/* Папка игрока: сразу видно, кто и куда добавил слово */}
            {w.folder && (
              <span className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-[#A16207]">
                <Folder className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{w.folder}</span>
              </span>
            )}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          {w.audioUrl && (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-50 text-teal-600" title="Аудио есть в словаре">
              <Music className="h-4 w-4" aria-hidden />
            </span>
          )}
          {/* Владелец: обновить слово автосборкой (без формы правки), править и удалять прямо из списка.
              ✨ дозаполняет пустые поля (перевод/транскрипция/MP3/картинка) конвейером словаря */}
          {isGod && (
            <>
              <button
                type="button"
                onClick={() => void refreshWord(w)}
                disabled={refreshingId !== null}
                aria-label={`Обновить слово «${w.word}» из словаря`}
                title="Обновить из словаря: дозаполнить перевод, транскрипцию, MP3 и картинку (пустые поля)"
                className="grid h-8 w-8 place-items-center rounded-full text-gray-300 transition hover:bg-violet-50 hover:text-violet-600 disabled:cursor-wait disabled:opacity-40"
              >
                {refreshingId === w.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setEditing(w)}
                aria-label={`Править слово ${w.word}`}
                title="Править слово"
                className="grid h-8 w-8 place-items-center rounded-full text-gray-300 transition hover:bg-[#E6F7F4] hover:text-[#009682]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(w)}
                aria-label={`Удалить слово ${w.word}`}
                title="Удалить из словаря"
                className="grid h-8 w-8 place-items-center rounded-full text-gray-300 transition hover:bg-rose-50 hover:text-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {pending && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#009682]" aria-hidden />}
          {picked && !pending && (
            <span className="shrink-0 rounded-full bg-[#00B49D] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
              {labels.acc === 'колоду' ? 'в колоде' : 'в блоке'}
            </span>
          )}
        </div>
      </div>
    )
  }

  // ── Секция топика: шапка (шеврон-сворачивание + галочка «весь юнит») + слова ──
  const renderTopicSection = (key: string, title: string, subtitle: string, sectionWords: VocabularyEntryDto[]) => {
    const isCollapsed = collapsed.has(key)
    const total = sectionWords.length
    const pickedCount = sectionWords.filter((w) => isPicked(w)).length
    const checkState = pickedCount === 0 ? false : pickedCount === total ? true : 'indeterminate'
    return (
      <section key={key} className="overflow-hidden rounded-2xl border border-[#EFECE6] bg-[#FAF6EC]/40">
        <div className="flex items-center gap-1 px-1.5 py-1.5">
          <button
            type="button"
            onClick={() => toggleCollapsed(key)}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? `Развернуть топик ${title}` : `Свернуть топик ${title}`}
            title={isCollapsed ? 'Развернуть' : 'Свернуть — не занимает места'}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-400 transition hover:bg-[#E6F7F4] hover:text-[#009682]"
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
          </button>
          {onPickMany && (
            <Checkbox
              checked={checkState}
              onCheckedChange={() => toggleUnitWords(sectionWords)}
              className="shrink-0"
              aria-label={`Выбрать весь топик «${title}»`}
              title={pickedCount === total ? 'Убрать все слова топика' : 'Добавить все слова топика'}
            />
          )}
          <button
            type="button"
            onClick={() => toggleCollapsed(key)}
            className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-black text-gray-900">{title}</span>
              {subtitle && <span className="block truncate text-[11px] italic text-gray-400">{subtitle}</span>}
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                pickedCount > 0 ? 'bg-[#E6F7F4] text-[#009682]' : 'bg-white text-gray-400'
              }`}
            >
              {onPickMany ? `${pickedCount}/${total}` : `${total} слов`}
            </span>
          </button>
        </div>
        {!isCollapsed && <div className="space-y-1 px-1.5 pb-1.5">{sectionWords.map(renderWordRow)}</div>}
      </section>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Фикс «список не листается на телефоне»: на маленьких экранах скроллится
          САМА модалка (единый скролл-контейнер — iOS Safari не глотает тач);
          на sm+ модалка фиксированной высоты, список скроллится внутри */}
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl border-[#EFECE6] p-0 supports-[height:100dvh]:max-h-[92dvh] sm:max-w-lg sm:overflow-hidden">
        <div className="flex flex-col sm:max-h-[92dvh]">
          <DialogHeader className="shrink-0 border-b border-[#EFECE6] px-5 pb-3 pt-5 text-left">
            <DialogTitle className="flex items-center gap-2 text-lg font-black">
              <BookOpen className="h-5 w-5 text-[#00B49D]" aria-hidden />
              Выбрать из словаря
            </DialogTitle>
            <DialogDescription>
              {editing ? (
                <>Правка слова «{editing.word}». Изменения увидят все уроки, где это слово будет выбрано заново.</>
              ) : language ? (
                <>Словарь курса «{langLabel(language)}» — чужие языки скрыты. Слово добавится {labels.acc === 'колоду' ? 'в колоду' : 'в блок'} со всеми полями и аудио.</>
              ) : (
                'Слово добавится в блок со всеми полями и аудио из глобального словаря — MP3 отдельно загружать не нужно.'
              )}
            </DialogDescription>
          </DialogHeader>

          {creating || editing ? (
            // ── Форма нового слова / правки существующего прямо в модалке ──
            <div className="px-5 py-4 sm:min-h-0 sm:flex-1 sm:overflow-y-auto">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-black text-gray-800">
                  {editing ? `Правка: ${editing.word}` : 'Новое слово словаря'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false)
                    setEditing(null)
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FAF6EC] px-2.5 py-1 text-xs font-bold text-gray-500 transition hover:text-gray-800"
                >
                  <X className="h-3.5 w-3.5" /> к поиску
                </button>
              </div>
              <WordForm
                key={editing?.id ?? 'create'}
                mode={formMode}
                initial={editing}
                busy={saving}
                submitLabel={editing ? 'Сохранить изменения' : 'Сохранить и добавить в урок'}
                fixedLanguage={language}
                // Автозаполнение и при создании, и при правке: в правке сервер
                // дозаполняет только пустые поля (перевод/MP3/картинка/транскрипция)
                enableSmartEnrich
                existingId={editing?.id}
                showFolderField={!isGod && !editing}
                onSubmit={(data) => void (editing ? saveEdit(data) : createAndPick(data))}
                onCancel={() => {
                  setCreating(false)
                  setEditing(null)
                }}
              />
            </div>
          ) : (
            <div className="flex flex-col sm:min-h-0 sm:flex-1">
              {/* Поисковая строка */}
              <div className="relative shrink-0 px-5 pt-4">
                <Search className="pointer-events-none absolute left-8 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-300" aria-hidden />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Введите слово, напр. hola…"
                  autoFocus
                  className="h-11 rounded-2xl border-[#EFECE6] bg-white pl-9"
                  aria-label="Поиск по словарю"
                />
              </div>

              {/* Результаты: топики юнитов (без поиска) или плоский список.
                  На телефоне высота естественная — скроллит сама модалка */}
              <div className="space-y-2 px-5 py-3 sm:min-h-0 sm:flex-1 sm:overflow-y-auto">
                {words === null ? (
                  <div className="grid place-items-center py-10 text-[#00B49D]">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                ) : loadError ? (
                  <p className="py-6 text-center text-sm font-semibold text-rose-500">{loadError}</p>
                ) : filtered.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#E7D9C5] bg-[#FAF6EC]/50 p-5 text-center">
                    <p className="text-sm font-bold text-gray-700">
                      {query
                        ? `«${query}» нет в словаре${language ? ` курса «${langLabel(language)}»` : ''}`
                        : `Словарь${language ? ` курса «${langLabel(language)}»` : ''} пока пуст`}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Создайте слово прямо здесь — оно сохранится в словарь и сразу попадёт в блок.
                    </p>
                    <button
                      type="button"
                      onClick={() => setCreating(true)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#E6F7F4] px-3.5 py-2 text-xs font-bold text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> Создать новое слово
                    </button>
                  </div>
                ) : !query && grouped && (grouped.sections.length > 0 || grouped.loose.length > 0) ? (
                  <>
                    {grouped.sections.map((s) =>
                      renderTopicSection(s.topic.id, s.topic.title, s.topic.subtitle, s.words),
                    )}
                    {grouped.loose.length > 0 &&
                      renderTopicSection(
                        '__loose__',
                        'Другие слова',
                        'не входят в юниты курса',
                        grouped.loose,
                      )}
                  </>
                ) : (
                  filtered.map(renderWordRow)
                )}
              </div>

              {/* Подвал: создать новое слово + счётчик */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#EFECE6] bg-[#FAF6EC]/50 px-5 py-3">
                <span className="text-[11px] text-gray-400">
                  {words === null ? '' : `${words.length} слов в словаре`}
                </span>
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F7F4] px-3.5 py-2 text-xs font-bold text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Создать новое слово
                </button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>

      {/* Подтверждение удаления слова из общего словаря (god) */}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить слово «{deleteTarget?.word}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Слово исчезнет из общего словаря и его больше нельзя будет выбрать в уроках и колодах. Карточки уже
              собранных уроков останутся как есть. Аудиофайл и картинка в Storage не удаляются.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void removeWord()
              }}
              disabled={deleting}
              className="rounded-full bg-rose-500 text-white hover:bg-rose-600"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
