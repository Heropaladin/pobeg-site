'use client'

// ─── «Словарь курса»: централизованное хранилище слов и их аудио ───────────────
// Открывается из Настроек (god-режим). Список слов таблицы vocabulary, поиск,
// добавление/правка/удаление слов. MP3 при добавлении сразу уезжает в Supabase
// Storage по пути из слова (audio/vocabulary/hola.mp3) — уроки потом переиспользуют
// эту ссылку, файлы не дублируются (см. src/lib/media.ts, uploadVocabularyMedia).

import { useCallback, useEffect, useMemo, useState } from 'react'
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
  ArrowLeft,
  BookOpen,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react'

import { WordForm } from './vocabulary-word-form'

// ── Страница-оверлей ────────────────────────────────────────────────────────────

export function DictionaryView({ onClose }: { onClose: () => void }) {
  const [words, setWords] = useState<VocabularyEntryDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  // Фильтр по языку курса: '' — все языки, иначе код (es|en|…)
  const [langFilter, setLangFilter] = useState('')
  const { toast } = useToast()

  // Диалог добавления/правки + подтверждение удаления
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<VocabularyEntryDto | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<VocabularyEntryDto | null>(null)
  const [deleting, setDeleting] = useState(false)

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
  const filtered = useMemo(() => {
    if (!words) return []
    let list = words
    if (langFilter) list = list.filter((w) => w.language === langFilter)
    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (w) => w.word.toLowerCase().includes(q) || w.translation.toLowerCase().includes(q),
    )
  }, [words, query, langFilter])

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  const openEdit = (entry: VocabularyEntryDto) => {
    setEditing(entry)
    setFormOpen(true)
  }

  const save = async (data: {
    word: string
    translation: string
    transcription: string
    audioUrl: string
    imageUrl: string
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
    <div className="fixed inset-0 z-50 overflow-y-auto bg-gradient-to-b from-[#FFF8EA] via-[#FFF3E2] to-[#E7F6F1] pb-[env(safe-area-inset-bottom)]">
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
          <Button
            type="button"
            onClick={openCreate}
            className="shrink-0 rounded-full bg-[#00B49D] text-white hover:bg-[#009682]"
          >
            <Plus className="h-4 w-4" /> Слово
          </Button>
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
                  <img src={w.imageUrl} alt={w.word} className="h-11 w-11 shrink-0 rounded-xl border border-[#EFECE6] object-cover" />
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
              {editing ? `Правка: ${editing.word}` : 'Новое слово словаря'}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? 'Изменения увидят все уроки, где это слово будет выбрано заново из словаря.'
                : 'Слово сохранится в глобальный словарь — его можно добавлять в любой урок одним кликом.'}
            </DialogDescription>
          </DialogHeader>
          <WordForm
            key={editing?.id ?? 'create'}
            mode={editing ? 'edit' : 'create'}
            initial={editing}
            busy={saving}
            onSubmit={(data) => void save(data)}
            onCancel={() => setFormOpen(false)}
          />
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
