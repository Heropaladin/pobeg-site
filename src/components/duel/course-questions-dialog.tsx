'use client'

// ─── Папка «Вопросы курса»: предложения, перенесённые из словаря ───────────────
// Запрос учителя (10-й раз): «слова это apple, cold, dog, а предложения это
// "I'm scared of dogs", "Steve is ill"… добавь функцию переноса из словаря в
// вопросы, просто создай ещё папку вопросы курса». Здесь живёт то, что
// перенесли: диалог открывается чипом [❓ Вопросы · N] на странице курса.
//
//  • записи сгруппированы по юнитам (юнит — топик);
//  • god может ВЕРНУТЬ выбранные записи в словарь (кнопка «Вернуть в словарь»);
//  • игрокам папка видна для чтения — перечень предложений курса.

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import type { CourseWordsDto } from '@/lib/types'
import { pluralRu } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { HelpCircle, Loader2, MoveLeft, Volume2 } from 'lucide-react'

interface CourseQuestionsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  courseId: string
  courseName: string
  data: CourseWordsDto | null // тот же ответ /api/courses/[id]/words (поле sentences)
  loading: boolean
  /** god-аккаунт: показывает возврат записей в словарь */
  isGod?: boolean
  /** После возврата родитель перечитывает слова курса */
  onRefresh?: () => void
}

export function CourseQuestionsDialog({ open, onOpenChange, courseId, courseName, data, loading, isGod = false, onRefresh }: CourseQuestionsDialogProps) {
  const { toast } = useToast()
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState('')

  // При открытии/смене курса выбор сбрасывается
  useEffect(() => {
    if (open) {
      setChecked(new Set())
      setError('')
    }
  }, [open, courseId])

  const groups = useMemo(() => (data ? data.sentences.filter((g) => g.items.length > 0) : []), [data])
  const allIds = useMemo(() => new Set(groups.flatMap((g) => g.items.map((i) => i.id))), [groups])

  const toggle = (id: string, on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const toggleGroup = (ids: string[], on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  // Возврат записей в словарь: одно слово — WORD, многословное — PHRASE
  const backToDictionary = async () => {
    if (checked.size === 0 || moving) return
    setMoving(true)
    setError('')
    try {
      const rows = groups.flatMap((g) => g.items).filter((i) => checked.has(i.id))
      const wordIds = rows.filter((i) => i.term.trim().split(/\s+/).length <= 2).map((i) => i.id)
      const phraseIds = rows.filter((i) => i.term.trim().split(/\s+/).length > 2).map((i) => i.id)
      let updated = 0
      if (wordIds.length > 0) updated += (await api.bulkSetWordKind({ ids: wordIds, kind: 'WORD' })).updated
      if (phraseIds.length > 0) updated += (await api.bulkSetWordKind({ ids: phraseIds, kind: 'PHRASE' })).updated
      toast({ title: 'Вернул в словарь', description: `${updated} ${pluralRu(updated, ['запись', 'записи', 'записей'])} снова в словаре курса.` })
      setChecked(new Set())
      onRefresh?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось вернуть в словарь')
    } finally {
      setMoving(false)
    }
  }

  const groupCheckedCount = (groupId: string): number => {
    const g = groups.find((x) => x.id === groupId)
    if (!g) return 0
    return g.items.filter((i) => checked.has(i.id)).length
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-[min(94vw,900px)] flex-col overflow-y-auto rounded-3xl supports-[height:100dvh]:max-h-[92dvh] sm:max-w-[min(94vw,900px)] sm:overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-black text-gray-900">
            <HelpCircle className="h-5 w-5 text-violet-600" aria-hidden />
            Вопросы курса «{courseName}»
          </DialogTitle>
          <DialogDescription className="text-xs leading-snug">
            Отдельная папка для ПРЕДЛОЖЕНИЙ («I'm scared of dogs», «Steve is ill»), перенесённых из словаря. В словаре
            остаются только слова (apple, cold, dog). god может вернуть запись в словарь.
          </DialogDescription>
        </DialogHeader>

        {loading || !data ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm font-bold text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Загружаем…
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-violet-200 bg-violet-50/40 p-6 text-center text-sm font-semibold text-gray-500">
            Папка пуста. Перенесите предложения из словаря: кнопка «Слова» → выделить → «Перенести в вопросы».
          </div>
        ) : (
          <>
            {/* Управление выбором + возврат в словарь (god) */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-violet-100 pb-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setChecked(new Set(allIds))}
                className="h-7 rounded-full px-3 text-xs font-bold"
              >
                Выделить все
              </Button>
              <Button size="sm" variant="outline" onClick={() => setChecked(new Set())} className="h-7 rounded-full px-3 text-xs font-bold">
                Снять все
              </Button>
              {isGod && (
                <Button
                  size="sm"
                  onClick={() => void backToDictionary()}
                  disabled={checked.size === 0 || moving}
                  className="h-7 rounded-full bg-violet-600 px-3 text-xs font-black text-white hover:bg-violet-700 disabled:opacity-40"
                >
                  {moving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <MoveLeft className="h-3.5 w-3.5" aria-hidden />}
                  Вернуть в словарь{checked.size > 0 ? ` — ${checked.size}` : ''}
                </Button>
              )}
              <span className="ml-auto rounded-full bg-violet-50 px-3 py-1 text-xs font-black text-violet-700">
                Выбрано: {checked.size} из {allIds.size} · предложений: {allIds.size}
              </span>
            </div>

            {/* Список предложений по юнитам */}
            <div className="nice-scroll pr-1 sm:min-h-0 sm:max-h-[52vh] sm:flex-1 sm:overflow-y-auto">
              {groups.map((g) => {
                const unitTotal = g.items.length
                const unitChecked = groupCheckedCount(g.id)
                const unitState = unitChecked === 0 ? false : unitChecked === unitTotal ? true : 'indeterminate'
                return (
                  <section key={g.id} className="mt-3 first:mt-1">
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-violet-50/70 p-2.5 transition hover:bg-violet-100/70">
                      <Checkbox
                        checked={unitState}
                        onCheckedChange={(v) => toggleGroup(g.items.map((i) => i.id), v === true)}
                        aria-label={`Юнит: ${g.title}`}
                      />
                      <span className="min-w-0 flex-1 text-sm font-black text-gray-900">{g.title}</span>
                      <span className="shrink-0 text-[11px] font-bold text-violet-500">
                        {unitChecked}/{unitTotal}
                      </span>
                    </label>
                    <ul className="mt-1.5 space-y-0.5">
                      {g.items.map((i) => {
                        const on = checked.has(i.id)
                        return (
                          <li key={i.id}>
                            <label
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl border-l-4 border-violet-300 px-2.5 py-1.5 transition hover:bg-violet-50/70"
                              onClick={(e) => {
                                e.preventDefault()
                                toggle(i.id, !on)
                              }}
                            >
                              <Checkbox checked={on} onCheckedChange={(v) => toggle(i.id, v === true)} aria-label={`Предложение: ${i.term}`} />
                              <span className="min-w-0 flex-1 truncate text-sm font-bold text-gray-800">{i.term}</span>
                              {i.audioUrl && <Volume2 className="h-3.5 w-3.5 shrink-0 text-violet-400" aria-label="С озвучкой" />}
                              <span className="min-w-0 shrink truncate text-right text-sm text-gray-500">
                                {i.translation.split('|').map((t) => t.trim()).filter(Boolean).join(' / ')}
                              </span>
                            </label>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
            </div>

            {error && <p className="mt-2 shrink-0 text-xs font-bold text-red-500">{error}</p>}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
