'use client'

// ─── «Словарь курса»: централизованное хранилище слов и их аудио ───────────────
// Открывается из Настроек (god-режим). Список слов таблицы vocabulary, поиск,
// добавление/правка/удаление слов. MP3 при добавлении сразу уезжает в Supabase
// Storage по пути из слова (audio/vocabulary/hola.mp3) — уроки потом переиспользуют
// эту ссылку, файлы не дублируются (см. src/lib/media.ts, uploadVocabularyMedia).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type VocabularyEntryDto } from '@/lib/api'
import { COURSE_LANGS, langLabel, speechLangFor } from '@/lib/langs'
import { AudioChip } from './blocks-view'
import { useToast } from '@/hooks/use-toast'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  Folder,
  Image as ImageIcon,
  ImageDown,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'

import { WordForm } from './vocabulary-word-form'

// Визуальные шаги конвейера «Умного добавления»: на сервере всё идёт одним
// запросом, индикатор лишь приближённо показывает прогресс по таймеру
const SMART_STEPS = [
  { icon: BookOpen, label: 'Перевод и транскрипция' },
  { icon: Volume2, label: 'Озвучка (MP3)' },
  { icon: ImageIcon, label: 'Картинка' },
  { icon: Upload, label: 'Загрузка в Storage' },
] as const

// ── Страница-оверлей ────────────────────────────────────────────────────────────

export function DictionaryView({ onClose }: { onClose: () => void }) {
  const [words, setWords] = useState<VocabularyEntryDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  // Фильтр по языку курса: '' — все языки, иначе код (es|en|…)
  const [langFilter, setLangFilter] = useState('')
  // Фильтр по папке: '' — все слова, иначе точное название папки
  // (слова игроков подписаны «название (логин)», основная папка владельца — '')
  const [folderFilter, setFolderFilter] = useState('')
  const { toast } = useToast()

  // Диалог добавления/правки + подтверждение удаления
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<VocabularyEntryDto | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<VocabularyEntryDto | null>(null)
  const [deleting, setDeleting] = useState(false)
  // Пересжатие всех картинок словаря в лёгкие WebP (display ≤15 КБ + thumb ≤6 КБ)
  const [compressing, setCompressing] = useState(false)
  // «Дозаполнить» слово: у каждой строки свой спиннер, несколько кнопок можно
  // нажать ПОДРЯД — запросы идут параллельно, кнопки не блокируют друг друга
  const [enrichingIds, setEnrichingIds] = useState<Set<string>>(() => new Set())

  // ── «Умное добавление» (Smart Add): автосбор карточки слова ──────────────
  // Слово + язык → сервер сам ищет перевод/транскрипцию, озвучку и картинку,
  // заливает медиа в Storage и возвращает готовый черновик на проверку.
  const [smartOpen, setSmartOpen] = useState(false)
  const [smartStage, setSmartStage] = useState<'input' | 'loading' | 'error'>('input')
  const [smartWord, setSmartWord] = useState('')
  const [smartLang, setSmartLang] = useState('es')
  // Язык транскрипции: 'ru' — практическая («о́-ла»), 'en' — международная IPA
  const [smartTransLang, setSmartTransLang] = useState<'ru' | 'en'>('ru')
  const [smartError, setSmartError] = useState('')
  const [smartStep, setSmartStep] = useState(0)
  // Черновик Smart Add: форма слова открывается уже заполненной — проверить и сохранить
  const [draft, setDraft] = useState<VocabularyEntryDto | null>(null)
  // Номер запуска: закрытие окна посреди загрузки инвалидирует летящий запрос
  const smartRunRef = useRef(0)

  const load = useCallback(() => {
    api
      .getVocabulary()
      .then((res) => setWords(res.words))
      .catch((e: unknown) => {
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить словарь')
        setWords([])
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Поиск по слову и переводу, без учёта регистра (клиентский — словарь небольшой)
  // + фильтр по языку курса (слова без языка видны при любом фильтре)
  // + фильтр по папке (слова игроков со своей папкой)
  const filtered = useMemo(() => {
    if (!words) return []
    let list = words
    if (langFilter) list = list.filter((w) => w.language === langFilter)
    if (folderFilter) {
      // '__owner__' — слова без папки (основная папка владельца), иначе — точная папка
      list = folderFilter === '__owner__' ? list.filter((w) => !w.folder) : list.filter((w) => w.folder === folderFilter)
    }
    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (w) => w.word.toLowerCase().includes(q) || w.translation.toLowerCase().includes(q),
    )
  }, [words, query, langFilter, folderFilter])

  // Список папок игроков для фильтра (из уже загруженных слов)
  const folders = useMemo(
    () => Array.from(new Set((words ?? []).map((w) => w.folder ?? '').filter(Boolean))).sort(),
    [words],
  )

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  // Пересжать все картинки словаря: display ≤ ~15 КБ + миниатюры ≤ ~6 КБ.
  // Повторный запуск безопасен: уже сжатые слова пропускаются на сервере.
  const compressImages = async () => {
    if (compressing) return
    setCompressing(true)
    try {
      const res = await api.compressVocabularyImages()
      toast({
        title: `Сжато картинок: ${res.updated}`,
        description: `Пропущено (уже лёгкие): ${res.skipped}${res.failed ? ` · ошибок: ${res.failed}` : ''}${res.errors.length ? ` — ${res.errors[0]}` : ''}`,
      })
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось пересжать картинки', variant: 'destructive' })
    } finally {
      setCompressing(false)
    }
  }

  const openEdit = (entry: VocabularyEntryDto) => {
    setEditing(entry)
    setFormOpen(true)
  }

  // ── «Дозаполнить» слово словаря одним кликом ──────────────────────────
  // Сервер собирает ТОЛЬКО пустые поля (MP3, картинка, перевод, транскрипция),
  // заполненное не трогает; результат сразу сохраняется в словарь (доп. информация
  // обновляется) и список перечитывается. Кнопки работают параллельно.
  // Общая сборка ОДНОГО слова: её используют и кнопка строки, и «Дозаполнить все»
  const enrichOne = useCallback(
    async (entry: VocabularyEntryDto): Promise<{ filled: string[]; warnings: string[] }> => {
      const res = await api.autoEnrichWord(entry.word, entry.language || 'es', 'ru', entry.id)
      const merged = res.word
      await api.updateVocabularyWord(entry.id, {
        word: merged.word,
        translation: merged.translation,
        transcription: merged.transcription,
        audioUrl: merged.audioUrl,
        imageUrl: merged.imageUrl,
        imageThumbUrl: merged.imageThumbUrl ?? '',
        language: merged.language || entry.language,
      })
      const filled: string[] = []
      if (!entry.audioUrl?.trim() && merged.audioUrl?.trim()) filled.push('MP3')
      if (!entry.imageUrl?.trim() && merged.imageUrl?.trim()) filled.push('картинка')
      if (!entry.transcription?.trim() && merged.transcription?.trim()) filled.push('транскрипция')
      if (!entry.translation?.trim() && merged.translation?.trim()) filled.push('перевод')
      return { filled, warnings: res.warnings ?? [] }
    },
    [],
  )

  const autoFillWord = async (entry: VocabularyEntryDto) => {
    if (enrichingIds.has(entry.id)) return
    setEnrichingIds((prev) => new Set(prev).add(entry.id))
    try {
      const { filled, warnings } = await enrichOne(entry)
      toast({
        title: filled.length ? `«${entry.word}»: заполнено — ${filled.join(', ')}` : `«${entry.word}» — всё уже на месте`,
        description: warnings.length ? warnings.join(' ') : 'Словарь обновлён.',
      })
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : `Не удалось дозаполнить «${entry.word}»`, variant: 'destructive' })
    } finally {
      setEnrichingIds((prev) => {
        const next = new Set(prev)
        next.delete(entry.id)
        return next
      })
    }
  }

  // ── «Дозаполнить ВСЕ недостающие» (картинки + MP3) одним кликом ───────
  // Берём слова ТЕКУЩЕГО фильтра без картинки или MP3 и идём ОЧЕРЕДЬЮ по 3
  // слова параллельно: у каждой строки свой спиннер, отдельные кнопки строк
  // продолжают работать, интерфейс не блокируется. Кнопка «Стоп» прекращает
  // набор (уже летящие запросы дочитываются), итог — тостом.
  const [bulkRunning, setBulkRunning] = useState(false)
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 })
  const bulkCancelRef = useRef(false)
  const bulkRunningRef = useRef(false)

  const stopBulkEnrich = () => {
    bulkCancelRef.current = true
  }

  const enrichAllMissing = async () => {
    if (bulkRunningRef.current) return
    const list = filtered.filter((w) => !w.audioUrl?.trim() || !w.imageUrl?.trim())
    if (!list.length) {
      toast({ title: 'Недостающих нет — у всех слов фильтра есть картинка и MP3' })
      return
    }
    bulkCancelRef.current = false
    bulkRunningRef.current = true
    setBulkRunning(true)
    setBulkProgress({ done: 0, total: list.length })
    let done = 0
    let filledMp3 = 0
    let filledImages = 0
    let failed = 0
    const CHUNK = 3
    try {
      for (let i = 0; i < list.length; i += CHUNK) {
        if (bulkCancelRef.current) break
        const chunk = list.slice(i, i + CHUNK)
        await Promise.all(
          chunk.map(async (entry) => {
            setEnrichingIds((prev) => new Set(prev).add(entry.id))
            try {
              const { filled } = await enrichOne(entry)
              if (filled.includes('MP3')) filledMp3 += 1
              if (filled.includes('картинка')) filledImages += 1
            } catch {
              failed += 1
            } finally {
              done += 1
              setBulkProgress({ done, total: list.length })
              setEnrichingIds((prev) => {
                const next = new Set(prev)
                next.delete(entry.id)
                return next
              })
            }
          }),
        )
      }
      load()
      const cancelled = bulkCancelRef.current
      const parts = [`MP3: ${filledMp3}`, `картинок: ${filledImages}`]
      if (failed) parts.push(`ошибок: ${failed}`)
      toast({
        title: cancelled
          ? `Остановлено на ${done} из ${list.length}`
          : `Дозаполнено слов: ${done} из ${list.length}`,
        description: parts.join(', '),
      })
    } finally {
      bulkRunningRef.current = false
      setBulkRunning(false)
      setBulkProgress({ done: 0, total: 0 })
    }
  }

  // ── «Умное добавление»: ввод → загрузка → карточка на проверку ──────────
  const openSmartAdd = () => {
    setSmartWord('')
    setSmartStage('input')
    setSmartError('')
    setSmartOpen(true)
  }

  const closeSmart = (open: boolean) => {
    if (!open) {
      // Окно закрыли посреди загрузки — инвалидировать летящий запрос,
      // чтобы его результат не «внезапно» открыл форму
      smartRunRef.current += 1
      setSmartStage('input')
      setSmartError('')
    }
    setSmartOpen(false)
  }

  const runSmartAdd = async () => {
    const word = smartWord.trim()
    if (!word || smartStage === 'loading') return
    const runId = ++smartRunRef.current
    setSmartStage('loading')
    setSmartError('')
    setSmartStep(0)
    let timer: ReturnType<typeof setInterval> | null = null
    try {
      timer = setInterval(() => setSmartStep((s) => Math.min(s + 1, SMART_STEPS.length - 1)), 1800)
      const res = await api.autoEnrichWord(word, smartLang, smartTransLang)
      if (runId !== smartRunRef.current) return // окно закрыли — результат не нужен
      setSmartOpen(false)
      setSmartStage('input')
      setSmartWord('')
      setDraft({ id: '', ...res.word })
      setEditing(null)
      setFormOpen(true)
      toast(
        res.warnings.length
          ? { title: 'Слово собрано, есть оговорки', description: res.warnings.join(' ') }
          : { title: 'Слово собрано', description: 'Проверьте карточку и сохраните в словарь.' },
      )
    } catch (e) {
      if (runId !== smartRunRef.current) return
      setSmartStage('error')
      setSmartError(e instanceof Error ? e.message : 'Не удалось собрать слово')
    } finally {
      if (timer) clearInterval(timer)
    }
  }

  const save = async (data: {
    word: string
    translation: string
    transcription: string
    audioUrl: string
    imageUrl: string
    imageThumbUrl: string
    language: string
  }) => {
    setSaving(true)
    try {
      if (editing) {
        await api.updateVocabularyWord(editing.id, data)
        toast({ title: 'Слово обновлено', description: 'Уроки с этим словом можно синхронизировать кнопкой в карточке блока.' })
      } else {
        await api.createVocabularyWord(data)
        toast({ title: 'Слово добавлено в словарь', description: 'Теперь его можно выбирать в любом уроке — MP3 загружать больше не нужно.' })
      }
      setFormOpen(false)
      setEditing(null)
      setDraft(null)
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить слово', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.deleteVocabularyWord(deleteTarget.id)
      toast({ title: 'Слово удалено из словаря' })
      setDeleteTarget(null)
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить слово', variant: 'destructive' })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="shell-overlay-bg fixed inset-0 z-50 overflow-y-auto bg-gradient-to-b from-[#FFF8EA] via-[#FFF3E2] to-[#E7F6F1] pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto w-full max-w-2xl px-4 py-5">
        {/* Шапка: назад + заголовок + счётчик */}
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть словарь"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#EFECE6] bg-white text-gray-500 transition hover:text-[#009682]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-xl font-black text-gray-900">
              <BookOpen className="h-5 w-5 text-[#00B49D]" aria-hidden />
              Словарь курса
            </h1>
            <p className="text-xs text-gray-400">
              {words === null ? 'Загружаем…' : `${words.length} ${words.length === 1 ? 'слово' : words.length % 10 === 1 && words.length % 100 !== 11 ? 'слово' : 'слов'} — аудио хранится один раз и переиспользуется в уроках`}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              onClick={() => void compressImages()}
              disabled={compressing}
              title="Пересжать все картинки словаря: ≤15 КБ для показа + миниатюры ≤6 КБ — тренировка грузится мгновенно"
              className="rounded-full border border-[#EFECE6] bg-white text-gray-500 hover:border-[#00B49D]/50 hover:text-[#009682]"
            >
              {compressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageDown className="h-4 w-4" />}
              <span className="hidden sm:inline">Сжать фото</span>
            </Button>
            {/* Дозаполнить ВСЕ слова без картинки/MP3: очередь по 3 параллельно,
                интерфейс живёт — у строк свои спиннеры, список можно листать */}
            {bulkRunning ? (
              <Button
                type="button"
                onClick={stopBulkEnrich}
                title="Остановить дозаполнение (уже летящие запросы завершатся)"
                className="rounded-full border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                {bulkProgress.done}/{bulkProgress.total}
                <span className="hidden sm:inline">Стоп</span>
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void enrichAllMissing()}
                title="Дозаполнить ВСЕ слова без картинки или MP3: сервер соберёт недостающее параллельно, по 3 слова одновременно"
                className="rounded-full border border-[#A7E8DC] bg-white text-[#009682] hover:bg-[#E6F7F4]"
              >
                <Layers className="h-4 w-4" />
                <span className="hidden sm:inline">Дозаполнить всё</span>
              </Button>
            )}
            <Button
              type="button"
              onClick={openSmartAdd}
              title="Автоматически найти перевод, озвучку MP3 и картинку"
              className="rounded-full border border-[#A7E8DC] bg-[#E6F7F4] text-[#009682] hover:bg-[#D9F2EC] hover:text-[#008878]"
            >
              <Sparkles className="h-4 w-4" />
              <span className="hidden sm:inline">Умное добавление</span>
              <span className="sm:hidden">Умное</span>
            </Button>
            <Button
              type="button"
              onClick={openCreate}
              className="rounded-full bg-[#00B49D] text-white hover:bg-[#009682]"
            >
              <Plus className="h-4 w-4" /> Слово
            </Button>
          </div>
        </div>

        {/* Поиск + фильтр языка */}
        <div className="mb-4 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-300" aria-hidden />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск: слово или перевод…"
              className="h-11 rounded-2xl border-[#EFECE6] bg-white pl-9"
              aria-label="Поиск по словарю"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Очистить поиск"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-gray-300 transition hover:text-gray-500"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <select
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
            aria-label="Фильтр по языку"
            className="h-11 shrink-0 rounded-2xl border border-[#EFECE6] bg-white px-3 text-sm font-bold text-gray-700 outline-none focus:border-[#00B49D]"
          >
            <option value="">Все языки</option>
            {COURSE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          {folders.length > 0 && (
            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              aria-label="Фильтр по папке"
              title="Слова, добавленные игроками, лежат в своих папках"
              className="h-11 max-w-36 shrink-0 rounded-2xl border border-[#EFECE6] bg-white px-3 text-sm font-bold text-gray-700 outline-none focus:border-[#00B49D] sm:max-w-52"
            >
              <option value="">Все папки</option>
              <option value="__owner__">Основная (без папки)</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Список слов */}
        {words === null ? (
          <div className="grid place-items-center py-16 text-[#00B49D]">
            <Loader2 className="h-7 w-7 animate-spin" />
          </div>
        ) : loadError ? (
          <div className="rounded-3xl border border-rose-100 bg-white p-6 text-center">
            <p className="font-semibold text-rose-500">{loadError}</p>
            <Button onClick={load} variant="outline" className="mt-3 rounded-full">
              Повторить
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#E7D9C5] bg-white/70 p-8 text-center">
            <BookOpen className="mx-auto mb-2 h-8 w-8 text-[#00B49D]/40" aria-hidden />
            <p className="font-bold text-gray-700">{query ? 'Ничего не найдено' : 'Словарь пока пуст'}</p>
            <p className="mt-1 text-sm text-gray-400">
              {query ? 'Проверьте раскладку или поиск по переводу.' : 'Добавьте первое слово — MP3 загрузится сразу в Supabase Storage и будет переиспользоваться во всех уроках.'}
            </p>
            {!query && (
              <Button onClick={openCreate} className="mt-4 rounded-full bg-[#00B49D] text-white hover:bg-[#009682]">
                <Plus className="h-4 w-4" /> Добавить слово
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((w) => (
              <div
                key={w.id}
                className="flex items-center gap-3 rounded-2xl border border-[#EFECE6] bg-white p-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.03)] transition hover:border-[#00B49D]/40"
              >
                {w.imageUrl ? (
                  <img
                    src={w.imageThumbUrl || w.imageUrl}
                    alt={w.word}
                    className="h-11 w-11 shrink-0 rounded-xl border border-[#EFECE6] object-cover"
                  />
                ) : (
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#E6F7F4] font-black text-[#009682]">
                    {w.word.slice(0, 1).toUpperCase() || '•'}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[15px] font-black text-gray-900">{w.word}</span>
                    {w.transcription && <span className="font-mono text-xs text-gray-400">[{w.transcription}]</span>}
                    {/* Язык курса: чип — сразу видно, из какого словаря слово */}
                    {w.language && (
                      <span className="rounded-full bg-[#E6F7F4] px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#009682]" title={`Словарь курса: ${langLabel(w.language)}`}>
                        {langLabel(w.language)}
                      </span>
                    )}
                    {/* Папка игрока: кто добавил слово и в какую папку */}
                    {w.folder && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-black text-[#A16207]" title={`Папка игрока: ${w.folder}`}>
                        <Folder className="h-3 w-3" aria-hidden />
                        {w.folder}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-sm text-gray-500">{w.translation || <span className="italic text-gray-300">без перевода</span>}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {w.audioUrl ? (
                    <AudioChip audioUrl={w.audioUrl} text={w.word} lang={speechLangFor(w.language)} />
                  ) : (
                    <span
                      className="grid h-8 w-8 place-items-center rounded-full bg-gray-50 text-gray-300"
                      title="Аудио не загружено — в уроке сработает синтез речи"
                    >
                      <VolumeX className="h-4 w-4" aria-hidden />
                    </span>
                  )}
                  {/* Дозаполнить: MP3 + картинка + доп.инфа одним кликом (параллельно для нескольких слов) */}
                  {(!w.audioUrl?.trim() || !w.imageUrl?.trim()) && (
                    <button
                      type="button"
                      onClick={() => void autoFillWord(w)}
                      disabled={enrichingIds.has(w.id)}
                      title={`Дозаполнить «${w.word}»: озвучка MP3, картинка и доп.инфа из словарных источников`}
                      aria-label={`Дозаполнить слово ${w.word}`}
                      className="grid h-8 w-8 place-items-center rounded-full bg-[#E6F7F4] text-[#009682] transition hover:bg-[#00B49D] hover:text-white disabled:cursor-wait disabled:opacity-60"
                    >
                      {enrichingIds.has(w.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(w)}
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
                </div>
              </div>
            ))}
            <p className="pt-1 text-center text-[11px] text-gray-300">
              MP3 хранится в Supabase Storage по пути из слова (audio/vocabulary/&lt;слово&gt;.mp3) и не дублируется.
            </p>
          </div>
        )}
      </div>

      {/* Диалог добавления/правки слова */}
      <Dialog open={formOpen} onOpenChange={(open) => !open && setFormOpen(false)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl border-[#EFECE6] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-black">
              <BookOpen className="h-5 w-5 text-[#00B49D]" aria-hidden />
              {editing ? `Правка: ${editing.word}` : draft ? 'Проверьте собранное слово' : 'Новое слово словаря'}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? 'Изменения увидят все уроки, где это слово будет выбрано заново из словаря.'
                : draft
                  ? 'Карточка собрана автоматически: проверьте перевод и транскрипцию, послушайте MP3 — затем сохраните в словарь.'
                  : 'Слово сохранится в глобальный словарь — его можно добавлять в любой урок одним кликом.'}
            </DialogDescription>
          </DialogHeader>
          <WordForm
            key={editing?.id ?? (draft ? 'smart-draft' : 'create')}
            mode={editing ? 'edit' : 'create'}
            initial={editing ?? draft}
            busy={saving}
            // Правка тоже умеет автозаполняться: сервер дозаполняет только пустые
            // поля (перевод, транскрипция, MP3, картинка) — заполненные целы
            enableSmartEnrich
            existingId={editing?.id}
            onSubmit={(data) => void save(data)}
            onCancel={() => setFormOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* «Умное добавление»: ввод слова → конвейер сбора → карточка на проверку */}
      <Dialog open={smartOpen} onOpenChange={closeSmart}>
        <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl border-[#EFECE6] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-black">
              <Sparkles className="h-5 w-5 text-[#00B49D]" aria-hidden />
              Умное добавление
            </DialogTitle>
            <DialogDescription>
              Введите слово — приложение само найдёт перевод, транскрипцию, озвучку MP3 и картинку, загрузит всё в
              Storage и покажет карточку на проверку.
            </DialogDescription>
          </DialogHeader>

          {smartStage === 'input' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="smart-word" className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  Слово на изучаемом языке
                </label>
                <Input
                  id="smart-word"
                  value={smartWord}
                  onChange={(e) => setSmartWord(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void runSmartAdd()
                    }
                  }}
                  placeholder="напр. hola / water"
                  autoFocus
                  className="h-10 rounded-xl font-bold"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="smart-lang" className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  Язык
                </label>
                <select
                  id="smart-lang"
                  value={smartLang}
                  onChange={(e) => setSmartLang(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#EFECE6] bg-white px-3 text-sm font-semibold text-gray-700 outline-none focus:border-[#00B49D]"
                >
                  {COURSE_LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {langLabel(l.code)}
                    </option>
                  ))}
                </select>
              </div>
              {/* Язык транскрипции: русская практическая или международная IPA */}
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-400">Язык транскрипции</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSmartTransLang('ru')}
                    aria-pressed={smartTransLang === 'ru'}
                    title="Русская практическая: о́-ла, соль, буэнос"
                    className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                      smartTransLang === 'ru'
                        ? 'bg-[#00B49D] text-white'
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    }`}
                  >
                    Русская «о́-ла»
                  </button>
                  <button
                    type="button"
                    onClick={() => setSmartTransLang('en')}
                    aria-pressed={smartTransLang === 'en'}
                    title="Международная фонетическая: [ˈo.la], [ˈkɒpi]"
                    className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                      smartTransLang === 'en'
                        ? 'bg-[#00B49D] text-white'
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    }`}
                  >
                    IPA [ˈo.la]
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => closeSmart(false)} className="rounded-full">
                  Отмена
                </Button>
                <Button
                  type="button"
                  onClick={() => void runSmartAdd()}
                  disabled={!smartWord.trim()}
                  className="rounded-full bg-[#00B49D] text-white hover:bg-[#009682]"
                >
                  <Sparkles className="h-4 w-4" /> Создать
                </Button>
              </div>
            </div>
          )}

          {smartStage === 'loading' && (
            <div className="space-y-2.5 py-1">
              {SMART_STEPS.map((step, i) => {
                const Icon = step.icon
                const done = i < smartStep
                const current = i === smartStep
                return (
                  <div
                    key={step.label}
                    className={`flex items-center gap-3 rounded-2xl border p-3 transition ${
                      current ? 'border-[#A7E8DC] bg-[#E6F7F4]/60' : 'border-[#EFECE6] bg-white'
                    }`}
                  >
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                        done
                          ? 'bg-[#E6F7F4] text-[#009682]'
                          : current
                            ? 'bg-white text-[#00B49D]'
                            : 'bg-gray-50 text-gray-300'
                      }`}
                    >
                      {done ? (
                        <Check className="h-4 w-4" aria-hidden />
                      ) : current ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <Icon className="h-4 w-4" aria-hidden />
                      )}
                    </span>
                    <span className={`text-sm font-bold ${current ? 'text-[#009682]' : done ? 'text-gray-500' : 'text-gray-400'}`}>
                      {step.label}
                    </span>
                    {done && <span className="ml-auto text-[11px] font-black uppercase tracking-wide text-[#009682]">готово</span>}
                  </div>
                )
              })}
              <p className="pt-1 text-center text-xs text-gray-400">Обычно занимает 10–20 секунд</p>
            </div>
          )}

          {smartStage === 'error' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-2xl border border-rose-100 bg-rose-50/60 p-3">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" aria-hidden />
                <p className="text-sm font-semibold text-rose-600">{smartError}</p>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setSmartStage('input')} className="rounded-full">
                  Попробовать ещё
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    closeSmart(false)
                    setDraft(null)
                    setEditing(null)
                    setFormOpen(true)
                  }}
                  className="rounded-full bg-[#00B49D] text-white hover:bg-[#009682]"
                >
                  Ввести вручную
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Подтверждение удаления */}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить слово «{deleteTarget?.word}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Слово исчезнет из глобального словаря и его больше нельзя будет выбрать в новых уроках. Карточки
              уже собранных уроков останутся как есть. Аудиофайл в Storage не удаляется.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void remove()
              }}
              className="rounded-full bg-rose-500 text-white hover:bg-rose-600"
              disabled={deleting}
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
