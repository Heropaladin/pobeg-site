'use client'

// ─── Модалка «Выбрать из словаря» в редакторе урока и на экране колоды ──────────
// Поиск по глобальному словарю (таблица vocabulary): учитель вводит слово —
// «hola», тапает результат, и слово со ВСЕМИ полями (перевод, транскрипция,
// аудио, картинка) добавляется в блок урока / колоду ГалИНКИ. Нет слова в базе —
// «Создать новое слово» прямо из модалки: сохраняется в словарь и сразу попадает
// в урок. MP3 при этом грузится один раз (audio/vocabulary/<слово>.mp3), дублей нет.
//
// Владелец (god) прямо здесь же правит и удаляет слова общего списка: карандаш
// открывает форму правки, корзина — подтверждение удаления. Слово исчезает из
// словаря целиком (карточки уже собранных уроков остаются как были).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, type VocabularyEntryDto } from '@/lib/api'
import { langLabel } from '@/lib/langs'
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
import { Input } from '@/components/ui/input'
import {
  BookOpen,
  Check,
  Folder,
  Loader2,
  Music,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'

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
    api
      .getVocabulary('', language ?? '')
      .then((res) => setWords(res.words))
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить словарь')
        setWords([])
      })
  }, [open, language])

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-hidden rounded-3xl border-[#EFECE6] p-0 sm:max-w-lg">
        <div className="flex max-h-[92vh] flex-col">
          <DialogHeader className="border-b border-[#EFECE6] px-5 pb-3 pt-5 text-left">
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
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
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
                enableSmartEnrich={!editing}
                showFolderField={!isGod && !editing}
                onSubmit={(data) => void (editing ? saveEdit(data) : createAndPick(data))}
                onCancel={() => {
                  setCreating(false)
                  setEditing(null)
                }}
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Поисковая строка */}
              <div className="relative px-5 pt-4">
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

              {/* Результаты */}
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-3">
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
                ) : (
                  filtered.map((w) => {
                    const picked = isPicked(w)
                    const pending = isPending(w)
                    return (
                      <div
                        key={w.id}
                        className={`flex w-full items-center gap-1 rounded-2xl border p-3 transition ${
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
                          {/* Владелец правит и удаляет слова прямо из общего списка */}
                          {isGod && (
                            <>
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
                  })
                )}
              </div>

              {/* Подвал: создать новое слово + счётчик */}
              <div className="flex items-center justify-between gap-3 border-t border-[#EFECE6] bg-[#FAF6EC]/50 px-5 py-3">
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
