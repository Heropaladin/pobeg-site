'use client'

// ─── Браузер слов курса + экспорт колоды Anki (.apkg) ─────────────────────────
// Открывается кнопкой «N слов» в шапке курса (Обучение → курс). Внутри:
//   • все словарные слова курса, разделённые по юнитам — юнит выступает топиком;
//   • галочка напротив каждого слова; галочка юнита выделяет/снимает весь юнит;
//   • кнопки «Выделить все» и «Снять все»;
//   • кнопка «Скачать колоду»: выбранные слова уезжают на сервер и возвращаются
//     файлом .apkg (подколода на каждый юнит, карточка «слово → перевод»).

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import type { CourseWordsDto } from '@/lib/types'
import { pluralRu } from '@/lib/player'
import { usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { BookMarked, ChevronDown, ChevronRight, Download, Loader2, Sparkles, Volume2, Zap } from 'lucide-react'

interface WordsDeckDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  courseId: string
  courseName: string
  data: CourseWordsDto | null // загружается в StudyView при открытии курса
  loading: boolean
  /** Код языка курса (es|en|…): колода ГалИНКИ хранит его для дистракторов */
  language?: string
}

export function WordsDeckDialog({ open, onOpenChange, courseId, courseName, data, loading, language }: WordsDeckDialogProps) {
  // Выбранные слова: Map wordId → unitId (юнит нужен серверу только для группировки —
  // сервер восстановит его сам, поэтому достаточно списка id слов)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  // Создание колоды ГалИНКИ из выбранных слов: имя → POST /api/decks
  const [galinkiInputOpen, setGalinkiInputOpen] = useState(false)
  const [galinkiName, setGalinkiName] = useState('')
  const [galinkiBusy, setGalinkiBusy] = useState(false)
  // Свернутые юниты-топики: экономим место — длинный список слов скрыт за шевроном
  const [collapsedUnits, setCollapsedUnits] = useState<Set<string>>(new Set())
  const profileId = usePlayer((s) => s.profile.id)
  const { toast } = useToast()

  // При открытии диалога выбор сбрасывается — каждый раз выбираем заново
  useEffect(() => {
    if (open) {
      setChecked(new Set())
      setError('')
      setGalinkiInputOpen(false)
      setGalinkiName('')
      setCollapsedUnits(new Set())
    }
  }, [open, courseId])

  const allWords = useMemo(() => (data ? data.units.flatMap((u) => u.words) : []), [data])
  const allIds = useMemo(() => new Set(allWords.map((w) => w.id)), [allWords])
  const unitIdsOf = useMemo(() => {
    const map = new Map<string, string>()
    if (data) for (const u of data.units) for (const w of u.words) map.set(w.id, u.id)
    return map
  }, [data])

  const toggleWord = (wordId: string, on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (on) next.add(wordId)
      else next.delete(wordId)
      return next
    })
  }

  const toggleUnit = (unitId: string, on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (!data) return next
      const unit = data.units.find((u) => u.id === unitId)
      if (!unit) return next
      for (const w of unit.words) {
        if (on) next.add(w.id)
        else next.delete(w.id)
      }
      return next
    })
  }

  const setAll = (on: boolean) => setChecked(on ? new Set(allIds) : new Set())

  const toggleCollapsed = (unitId: string) => {
    setCollapsedUnits((prev) => {
      const next = new Set(prev)
      if (next.has(unitId)) next.delete(unitId)
      else next.add(unitId)
      return next
    })
  }

  const unitCheckedCount = (unitId: string): number => {
    if (!data) return 0
    const unit = data.units.find((u) => u.id === unitId)
    if (!unit) return 0
    return unit.words.filter((w) => checked.has(w.id)).length
  }

  const download = async () => {
    if (checked.size === 0 || downloading) return
    setDownloading(true)
    setError('')
    try {
      await api.downloadAnkiDeck({ courseName, wordIds: [...checked] })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось скачать колоду')
    } finally {
      setDownloading(false)
    }
  }

  /** «Создать колоду ГалИНКИ»: выбранные слова (или все, если ничего не отмечено)
   *  становятся SRS-колодой на вкладке «ГалИНКИ» */
  const galinkiWordIds = checked.size > 0 ? [...checked] : allWords.map((w) => w.id)
  const createGalinkiDeck = async () => {
    if (galinkiBusy || !galinkiName.trim()) return
    setGalinkiBusy(true)
    setError('')
    try {
      const res = await api.createDeck({
        playerId: profileId,
        name: galinkiName.trim(),
        language: language ?? '',
        courseId,
        wordIds: galinkiWordIds,
      })
      toast({
        title: `Колода «${res.deck.name}» создана`,
        description: `${res.added} слов ждут повторения — вкладка «ГалИНКИ» внизу.`,
      })
      setGalinkiInputOpen(false)
      setGalinkiName('')
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось создать колоду')
    } finally {
      setGalinkiBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Ширина в vw (не rem): модалка не «сдувается» при уменьшении масштаба
          страницы — занимает одну и ту же долю окна при любом зуме (17" ноутбук) */}
      <DialogContent className="flex max-h-[88vh] w-[min(94vw,1200px)] flex-col overflow-hidden rounded-3xl sm:max-w-[min(94vw,1200px)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-black text-gray-900">
            <BookMarked className="h-5 w-5 text-teal-600" aria-hidden />
            Слова курса «{courseName}»
          </DialogTitle>
          <DialogDescription className="text-xs leading-snug">
            Отметьте слова или целые юниты — скачайте колоду Anki (.apkg) или создайте колоду «ГалИНКИ».
            Слова с динамиком уедут со своей озвучкой.
          </DialogDescription>
        </DialogHeader>

        {loading || !data ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm font-bold text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Загружаем слова…
          </div>
        ) : (
          <>
            {/* Управление выбором */}
            <div className="flex flex-wrap items-center gap-2 border-b border-orange-100 pb-2">
              <Button size="sm" variant="outline" onClick={() => setAll(true)} className="h-7 rounded-full px-3 text-xs font-bold">
                Выделить все
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAll(false)} className="h-7 rounded-full px-3 text-xs font-bold">
                Снять все
              </Button>
              <span className="ml-auto rounded-full bg-teal-50 px-3 py-1 text-xs font-black text-teal-700">
                Выбрано: {checked.size} из {allWords.length}
              </span>
            </div>

            {/* Слова по юнитам (топикам) — широкая модалка даёт больше строк в кадре */}
            <div className="max-h-[52vh] overflow-y-auto pr-1">
              {data.units.map((unit) => {
                const unitTotal = unit.words.length
                const unitChecked = unitCheckedCount(unit.id)
                const unitState = unitChecked === 0 ? false : unitChecked === unitTotal ? true : 'indeterminate'
                return (
                  <section key={unit.id} className="mt-3 first:mt-0">
                    <div className="flex items-center gap-2">
                      {/* Свернуть/развернуть топик: длинный юнит не занимает место */}
                      <button
                        type="button"
                        onClick={() => toggleCollapsed(unit.id)}
                        aria-expanded={!collapsedUnits.has(unit.id)}
                        aria-label={collapsedUnits.has(unit.id) ? `Развернуть юнит ${unit.title}` : `Свернуть юнит ${unit.title}`}
                        title={collapsedUnits.has(unit.id) ? 'Развернуть' : 'Свернуть — не занимает места'}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-400 transition hover:bg-orange-100 hover:text-orange-600"
                      >
                        {collapsedUnits.has(unit.id) ? <ChevronRight className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
                      </button>
                      <label
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-2xl bg-orange-50/70 p-2.5 transition hover:bg-orange-100/70"
                        onClick={(e) => {
                          e.preventDefault()
                          toggleUnit(unit.id, unitChecked < unitTotal)
                        }}
                      >
                        <Checkbox
                          checked={unitState}
                          onCheckedChange={(v) => toggleUnit(unit.id, v === true)}
                          className="mt-0.5"
                          aria-label={`Юнит: ${unit.title}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-black text-gray-900">{unit.title}</span>
                          {unit.subtitle && <span className="block truncate text-xs italic text-gray-400">{unit.subtitle}</span>}
                          <span className="mt-0.5 block text-[11px] font-bold text-orange-500">
                            {unitChecked}/{unitTotal} выбрано
                          </span>
                        </span>
                      </label>
                    </div>

                    {!collapsedUnits.has(unit.id) && (
                      <ul className="mt-1.5 space-y-0.5">
                      {unit.words.map((w) => {
                        const on = checked.has(w.id)
                        return (
                          <li key={w.id}>
                            <label
                              className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 transition hover:bg-teal-50/70"
                              onClick={(e) => {
                                e.preventDefault()
                                toggleWord(w.id, !on)
                              }}
                            >
                              <Checkbox checked={on} onCheckedChange={(v) => toggleWord(w.id, v === true)} aria-label={`Слово: ${w.term}`} />
                              {/* Слово слева, перевод напротив (справа) — длинные списки
                                  читаются быстрее, чем с переводом «под» словом */}
                              <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="min-w-0 truncate text-sm font-bold text-gray-800">{w.term}</span>
                                  {w.audioUrl && (
                                    <Volume2
                                      className="h-3.5 w-3.5 shrink-0 text-teal-500"
                                      aria-label="С озвучкой — аудио уедет в колоду Anki"
                                    />
                                  )}
                                </span>
                                <span className="min-w-0 shrink truncate text-right text-sm text-gray-500">
                                  {w.translation.split('|').map((t) => t.trim()).filter(Boolean).join(' / ')}
                                </span>
                              </span>
                            </label>
                          </li>
                        )
                      })}
                      </ul>
                    )}
                  </section>
                )
              })}
            </div>

            {error && <p className="mt-2 text-xs font-bold text-red-500">{error}</p>}

            {/* Низ: скачивание Anki + создание колоды ГалИНКИ в один ряд —
                компактнее на 17" ноутбуке (пользователь: «кнопки слишком большие,
                расстояние слишком большое») */}
            <div className="mt-2 flex flex-col gap-2 border-t border-orange-100 pt-2 sm:flex-row">
              <Button
                onClick={download}
                disabled={checked.size === 0 || downloading}
                className="h-9 flex-1 rounded-full bg-teal-500 text-sm font-black text-white hover:bg-teal-600"
              >
                {downloading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Собираем колоду…
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden />
                    Скачать колоду{checked.size > 0 ? ` — ${checked.size} ${pluralRu(checked.size, ['слово', 'слова', 'слов'])}` : ''}
                  </>
                )}
              </Button>
              <Button
                onClick={() => setGalinkiInputOpen(true)}
                disabled={allWords.length === 0}
                className="h-9 flex-1 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-sm font-black text-white hover:from-orange-600 hover:to-amber-600"
              >
                <Zap className="h-4 w-4" aria-hidden />
                Создать колоду ГалИНКИ
                {checked.size > 0
                  ? ` — ${checked.size} ${pluralRu(checked.size, ['слово', 'слова', 'слов'])}`
                  : allWords.length > 0
                    ? ` — все ${allWords.length} слов`
                    : ''}
              </Button>
            </div>

            {/* Низ: создать колоду ГалИНКИ (интервальное повторение по времени ответа) */}
            <div className="mt-2 pb-1">
              {galinkiInputOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void createGalinkiDeck()
                  }}
                  className="space-y-2"
                >
                  <Input
                    value={galinkiName}
                    onChange={(e) => setGalinkiName(e.target.value)}
                    placeholder="Название колоды, напр. Мои глаголы"
                    autoFocus
                    maxLength={80}
                    aria-label="Название колоды ГалИНКИ"
                    className="h-9 rounded-xl font-bold"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      disabled={galinkiBusy || !galinkiName.trim()}
                      className="h-9 flex-1 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-sm font-black text-white hover:from-orange-600 hover:to-amber-600"
                    >
                      {galinkiBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
                      Создать колоду — {galinkiWordIds.length} {pluralRu(galinkiWordIds.length, ['слово', 'слова', 'слов'])}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setGalinkiInputOpen(false)} className="h-9 rounded-full">
                      Отмена
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-center text-[11px] text-gray-400">
                  Колода появится на вкладке «ГалИНКИ» — интервальное повторение: оценка сама по времени ответа.
                </p>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
