'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/api'
import type { BroccoliListSummary } from '@/lib/types'
import { Check, ClipboardPaste, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'

// ─── Мои списки слов для «БРОкколи диеты»: создание, правка, удаление ──────

interface ListManagerProps {
  open: boolean
  lists: BroccoliListSummary[] | null
  // null — обзор всех списков; 'new' — создание; иначе — правка списка с таким id
  editingId: string | null
  onOpenChange: (open: boolean) => void
  onEdit: (id: string | null) => void
  onSaved: (list: BroccoliListSummary) => void
  onDeleted: (id: string) => void
}

interface RowDraft {
  key: number
  term: string
  translation: string
}

let rowSeq = 0
const emptyRow = (): RowDraft => {
  rowSeq += 1
  return { key: rowSeq, term: '', translation: '' }
}

// Строка «слово — перевод»: разделитель таб, тире, «=» или двоеточие
function parsePasted(text: string): { term: string; translation: string }[] {
  const out: { term: string; translation: string }[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line
      .split(/\t|\s[—–-]\s|\s=\s|:\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length >= 2) out.push({ term: parts[0], translation: parts.slice(1).join(' ') })
  }
  return out
}

export function BroccoliListManager({
  open,
  lists,
  editingId,
  onOpenChange,
  onEdit,
  onSaved,
  onDeleted,
}: ListManagerProps) {
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('🥦')
  const [rows, setRows] = useState<RowDraft[]>([emptyRow(), emptyRow(), emptyRow(), emptyRow()])
  const [pasteMode, setPasteMode] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Открыли редактор: сброс (новый) или загрузка списка с сервера (правка)
  useEffect(() => {
    if (!open) return
    setError('')
    setPasteMode(false)
    setPasteText('')
    setConfirmDeleteId(null)
    if (editingId === 'new') {
      setName('')
      setEmoji('🥦')
      setRows([emptyRow(), emptyRow(), emptyRow(), emptyRow()])
      return
    }
    if (editingId) {
      let alive = true
      setLoading(true)
      api
        .getBroccoliList(editingId)
        .then((res) => {
          if (!alive) return
          setName(res.list.name)
          setEmoji(res.list.emoji)
          setRows(
            res.list.words.length > 0
              ? res.list.words.map((w) => {
                  rowSeq += 1
                  // Показываем варианты перевода в одном поле: «больной, болен»
                  const alts = String(w.altTranslations ?? '')
                    .split('|')
                    .map((s) => s.trim())
                    .filter(Boolean)
                  const display = [w.translation, ...alts].filter(Boolean).join(', ')
                  return { key: rowSeq, term: w.term, translation: display }
                })
              : [emptyRow()],
          )
        })
        .catch((err) => {
          if (alive) setError(err instanceof Error ? err.message : 'Не удалось загрузить список')
        })
        .finally(() => {
          if (alive) setLoading(false)
        })
      return () => {
        alive = false
      }
    }
  }, [open, editingId])

  const filledRows = rows.filter((r) => r.term.trim() !== '' && r.translation.trim() !== '')

  function updateRow(key: number, field: 'term' | 'translation', value: string) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)))
  }

  function removeRow(key: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : [emptyRow()]))
  }

  function applyPaste() {
    const parsed = parsePasted(pasteText)
    if (parsed.length === 0) {
      setError('Не удалось разобрать ни одной строки. Формат: слово - перевод')
      return
    }
    setError('')
    setRows((prev) => {
      const keep = prev.filter((r) => r.term.trim() !== '' || r.translation.trim() !== '')
      return [
        ...keep,
        ...parsed.map((p) => {
          rowSeq += 1
          return { key: rowSeq, term: p.term, translation: p.translation }
        }),
      ]
    })
    setPasteText('')
    setPasteMode(false)
  }

  async function save() {
    if (!editingId) {
      setError('Сначала выберите или создайте список')
      return
    }
    if (!name.trim()) {
      setError('Введите название списка')
      return
    }
    if (filledRows.length === 0) {
      setError('Заполните хотя бы одно слово и перевод')
      return
    }
    setSaving(true)
    setError('')
    try {
      const words = filledRows.map((r) => ({ term: r.term.trim(), translation: r.translation.trim() }))
      const res =
        editingId === 'new'
          ? await api.createBroccoliList({ name: name.trim(), emoji: emoji.trim() || undefined, words })
          : await api.updateBroccoliList(editingId, {
              name: name.trim(),
              emoji: emoji.trim() || undefined,
              words,
            })
      onSaved(res.list)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить список')
    } finally {
      setSaving(false)
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteBroccoliList(id)
      setConfirmDeleteId(null)
      onDeleted(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить список')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto nice-scroll sm:max-w-lg">
        {editingId === null ? (
          // ── Обзор: все списки ────────────────────────────────────────────
          <>
            <DialogHeader>
              <DialogTitle>Мои списки слов</DialogTitle>
              <DialogDescription>
                Свои наборы слов и фразовых глаголов для «БРОкколи диеты» — отдельно от юнитов
              </DialogDescription>
            </DialogHeader>

            {error && <p className="text-sm font-semibold text-rose-500">{error}</p>}

            <div className="nice-scroll max-h-72 space-y-2 overflow-y-auto pr-1">
              {(lists ?? []).map((l) => (
                <div
                  key={l.id}
                  className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2"
                >
                  <span className="text-xl">{l.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-gray-700">{l.name}</span>
                    <span className="text-xs font-semibold text-gray-400">
                      {l.wordsCount} слов · для игры нужно минимум 5
                    </span>
                  </span>
                  {confirmDeleteId === l.id ? (
                    <span className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => void remove(l.id)}
                      >
                        Удалить
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2.5 text-xs text-gray-400"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Отмена
                      </Button>
                    </span>
                  ) : (
                    <span className="flex shrink-0 items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-gray-400 hover:text-teal-600"
                        onClick={() => onEdit(l.id)}
                        aria-label={`Редактировать список «${l.name}»`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-gray-300 hover:text-rose-500"
                        onClick={() => setConfirmDeleteId(l.id)}
                        aria-label={`Удалить список «${l.name}»`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </span>
                  )}
                </div>
              ))}
              {lists !== null && lists.length === 0 && (
                <p className="rounded-xl border border-dashed border-orange-200 px-3 py-6 text-center text-xs font-semibold text-gray-400">
                  Пока нет своих списков. Создайте первый — например, фразовые глаголы!
                </p>
              )}
            </div>

            <Button
              onClick={() => onEdit('new')}
              className="h-11 w-full bg-teal-600 font-bold hover:bg-teal-700"
            >
              <Plus className="h-5 w-5" /> Новый список
            </Button>
          </>
        ) : (
          // ── Редактор списка ──────────────────────────────────────────────
          <>
            <DialogHeader>
              <DialogTitle>{editingId === 'new' ? 'Новый список слов' : 'Правка списка'}</DialogTitle>
              <DialogDescription>
                Слово на изучаемом языке и перевод — по одному на строку. Варианты перевода — через
                запятую: «больной, болен» — засчитается любой
              </DialogDescription>
            </DialogHeader>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm font-semibold text-gray-400">
                <Loader2 className="h-4 w-4 animate-spin" /> Загружаем список…
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <Input
                    value={emoji}
                    onChange={(e) => setEmoji(e.target.value.slice(0, 8))}
                    className="w-16 text-center text-lg"
                    aria-label="Эмодзи списка"
                  />
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value.slice(0, 60))}
                    placeholder="Название: напр. «Фразовые глаголы: get»"
                    aria-label="Название списка"
                    className="h-10 flex-1"
                  />
                </div>

                {pasteMode ? (
                  <div className="space-y-2 rounded-xl border border-orange-100 bg-orange-50/60 p-3">
                    <p className="text-xs font-semibold text-gray-600">
                      По одному слову на строку. Разделитель: таб, тире, «=» или двоеточие. Варианты
                      перевода — через запятую. Например:{' '}
                      <span className="text-gray-500">ill — больной, болен</span>
                    </p>
                    <Textarea
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      rows={7}
                      placeholder={'give up — сдаваться, capitulate\nlook for — искать\nill — больной, болен'}
                      className="nice-scroll text-sm"
                      aria-label="Вставка списка слов пачкой"
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={applyPaste}
                        className="h-9 bg-teal-600 font-bold hover:bg-teal-700"
                      >
                        Разобрать и добавить
                      </Button>
                      <Button size="sm" variant="ghost" className="h-9 text-gray-400" onClick={() => setPasteMode(false)}>
                        Отмена
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="nice-scroll max-h-64 space-y-1.5 overflow-y-auto pr-1">
                      {rows.map((row, i) => (
                        <div key={row.key} className="flex items-center gap-1.5">
                          <Input
                            value={row.term}
                            onChange={(e) => updateRow(row.key, 'term', e.target.value)}
                            placeholder={`Слово ${i + 1}`}
                            aria-label={`Слово ${i + 1}`}
                            className="h-9 min-w-0 flex-1 text-sm"
                            autoCapitalize="off"
                            autoCorrect="off"
                            spellCheck={false}
                          />
                          <Input
                            value={row.translation}
                            onChange={(e) => updateRow(row.key, 'translation', e.target.value)}
                            placeholder="Перевод (варианты через запятую)"
                            aria-label={`Перевод слова ${i + 1}`}
                            className="h-9 min-w-0 flex-1 text-sm"
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 shrink-0 text-gray-300 hover:text-rose-500"
                            onClick={() => removeRow(row.key)}
                            aria-label="Удалить строку"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 border-teal-200 text-teal-600 hover:bg-teal-50"
                        onClick={() => setRows((p) => [...p, emptyRow()])}
                      >
                        <Plus className="h-4 w-4" /> Добавить слово
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 border-orange-200 text-orange-600 hover:bg-orange-50"
                        onClick={() => setPasteMode(true)}
                      >
                        <ClipboardPaste className="h-4 w-4" /> Вставить пачкой
                      </Button>
                    </div>
                  </>
                )}

                {!pasteMode && (
                  <p
                    className={`text-xs font-bold ${
                      filledRows.length >= 5 ? 'text-emerald-600' : 'text-orange-500'
                    }`}
                  >
                    Заполнено слов: {filledRows.length}
                    {filledRows.length < 5 && ' · для игры нужно минимум 5'}
                  </p>
                )}

                {error && <p className="text-sm font-semibold text-rose-500">{error}</p>}

                <div className="flex gap-2">
                  <Button
                    onClick={() => void save()}
                    disabled={saving}
                    className="h-11 flex-1 bg-teal-600 font-bold hover:bg-teal-700"
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-5 w-5" />}
                    Сохранить список
                  </Button>
                  <Button variant="ghost" className="h-11 text-gray-400" onClick={() => onEdit(null)}>
                    Назад
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
