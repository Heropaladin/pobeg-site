'use client'

// ─── Словарь курса: уровни, баллы, статусы слов + колоды Anki/ГалИНКИ ───────────
// Открывается кнопкой «N слов» в шапке курса (Обучение → курс). Внутри:
//   • все словарные слова курса, разделённые по юнитам — юнит выступает топиком;
//   • ЕДИНЫЙ ПРОГРЕСС СЛОВА у игрока (word_progress): у каждого слова — уровень
//     мастерства (Ур. 1…5 / Повторение), баллы (X/Y до следующего уровня, всего
//     баллов) и срок следующего повтора. Баллы сходят из «Побега» (+1 за верный
//     повтор) и «ГалИНКИ» (1–3 по скорости ответа). Прогресс ЛИЧНЫЙ — другие
//     игроки его не видят;
//   • ЦВЕТА статусов: серый — ещё не изучалось; зелёный — оттренировано, время
//     повтора не пришло (слово «отдыхает» до срока, потом желтеет); жёлтый —
//     пора повторить; красный — много ошибок;
//   • быстрые чипы выбора статусов (пора/проблемные/новые/изученные) и УРОВНЕЙ
//     (галочка на «Ур. 1, 2, 4» выделяет все слова этих уровней);
//   • сортировка: по юнитам или по уровню (сначала слабые слова);
//   • галочка напротив каждого слова; галочка юнита выделяет/снимает весь юнит;
//   • кнопки «Выделить все» и «Снять все»;
//   • кнопка «Скачать колоду»: выбранные слова уезжают на сервер и возвращаются
//     файлом .apkg (подколода на каждый юнит, карточка «слово → перевод»);
//   • кнопка «Создать колоду ГалИНКИ»: выбранные слова становятся SRS-колодой.
//
// ПЕРЕНОС ПРЕДЛОЖЕНИЙ В ВОПРОСЫ (запрос учителя, «уже 10 раз просил»): словарь —
// только СЛОВА (apple, cold, dog); ПРЕДЛОЖЕНИЯ («I'm scared of dogs», «Steve is
// ill») уезжают в папку «Вопросы курса» (см. CourseQuestionsDialog). Перенос
// ручной: выделяешь строки (чип «Выбрать предложения» помогает выделить всё,
// где есть пробел) → «Перенести в вопросы». Обратно — из папки «Вопросы».

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api, type WordProgressEntryDto } from '@/lib/api'
import type { CourseWordsDto } from '@/lib/types'
import { LEVEL_POINTS, MAX_LEVEL, dueLabel, isReview } from '@/lib/srs'
import { ALL_WORD_STATUSES, WORD_STATUS_BORDER, WORD_STATUS_DOT, WORD_STATUS_LABEL, WORD_STATUS_ROW, wordStatusOf, type WordStatus } from '@/lib/word-status'
import { pluralRu } from '@/lib/player'
import { usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { BookMarked, ChevronDown, ChevronRight, Download, HelpCircle, Loader2, MoveRight, Sparkles, Volume2, Zap } from 'lucide-react'

interface WordsDeckDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  courseId: string
  courseName: string
  data: CourseWordsDto | null // загружается в StudyView при открытии курса
  loading: boolean
  /** Код языка курса (es|en|…): колода ГалИНКИ хранит его для дистракторов */
  language?: string
  /** god-аккаунт: показывает перенос «в вопросы» (правка контента — только учителю) */
  isGod?: boolean
  /** После переноса родитель перечитывает слова курса (словарь/вопросы изменились) */
  onRefresh?: () => void
}

/** Ключ чипа уровня: 1–5 или 'rev' («Повторение» — долгосрочный режим) */
type LevelChipKey = 'rev' | '1' | '2' | '3' | '4' | '5'

const LEVEL_CHIP_KEYS: LevelChipKey[] = ['1', '2', '3', '4', '5', 'rev']

function levelChipLabel(key: LevelChipKey): string {
  return key === 'rev' ? 'Повторение' : `Ур. ${key}`
}

/** Название чипа статуса с цветной точкой — рисует сам вызывающий */
function statusChipLabel(s: WordStatus): string {
  return WORD_STATUS_LABEL[s]
}

// Признак ПРЕДЛОЖЕНИЯ: «I'm scared of dogs», «Steve is ill» — это не слово.
// Правило: 3+ слова ИЛИ есть знак конца предложения/запятая. Двухчастное слово
// (фразовый глагол «give up», «wake up») — ОДНО слово и остаётся в словаре
// (запрос учителя: «двухчастное слово = один словарь»).
export function isSentenceTerm(term: string): boolean {
  const t = term.trim()
  if (!t) return false
  if (/[.!?…,;:]/.test(t)) return true
  return t.split(/\s+/).filter(Boolean).length >= 3
}

export function WordsDeckDialog({ open, onOpenChange, courseId, courseName, data, loading, language, isGod = false, onRefresh }: WordsDeckDialogProps) {
  // Выбранные слова: Set id слов юнитов (сервер сам восстановит юнит для группировки)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  // Создание колоды ГалИНКИ из выбранных слов: имя → POST /api/decks
  const [galinkiInputOpen, setGalinkiInputOpen] = useState(false)
  const [galinkiName, setGalinkiName] = useState('')
  const [galinkiBusy, setGalinkiBusy] = useState(false)
  // Перенос выбранных записей в папку «Вопросы» (god): kind QUESTION на сервере
  const [moving, setMoving] = useState(false)
  // Свернутые юниты-топики: экономим место — длинный список слов скрыт за шевроном
  const [collapsedUnits, setCollapsedUnits] = useState<Set<string>>(new Set())
  // Единый прогресс слов (уровни/баллы/сроки) — личный, грузится при открытии
  const [progress, setProgress] = useState<Record<string, WordProgressEntryDto>>({})
  const [progressLoading, setProgressLoading] = useState(false)
  // Сортировка: по юнитам (как в учебнике) или по уровню (сначала слабые)
  const [sortByLevel, setSortByLevel] = useState(false)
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

  // Единый прогресс слов: личные уровни/баллы/сроки повтора у каждого слова.
  // Сбой загрузки не блокирует словарь — слова просто останутся серыми.
  useEffect(() => {
    if (!open || !data || !profileId) return
    let alive = true
    setProgressLoading(true)
    api
      .getWordProgress(profileId, courseId)
      .then((res) => {
        if (alive) setProgress(res.progress ?? {})
      })
      .catch(() => {
        if (alive) setProgress({})
      })
      .finally(() => {
        if (alive) setProgressLoading(false)
      })
    return () => {
      alive = false
    }
  }, [open, data, profileId, courseId])

  const allWords = useMemo(() => (data ? data.units.flatMap((u) => u.words) : []), [data])
  const allIds = useMemo(() => new Set(allWords.map((w) => w.id)), [allWords])
  const unitIdsOf = useMemo(() => {
    const map = new Map<string, string>()
    if (data) for (const u of data.units) for (const w of u.words) map.set(w.id, u.id)
    return map
  }, [data])

  // Статус/уровень каждого слова — из личного прогресса. now берём на каждый
  // рендер: пока словарь открыт, слова «желтеют» сразу как придёт их срок.
  const nowMs = Date.now()
  const statusOf = useMemo(() => {
    const cache = new Map<string, { status: WordStatus; progress: WordProgressEntryDto | null }>()
    return (wordId: string) => {
      const hit = cache.get(wordId)
      if (hit) return hit
      const p = progress[wordId] ?? null
      const value = {
        status: p
          ? wordStatusOf(
              { hasProgress: true, srsDue: p.srsDue ? new Date(p.srsDue).getTime() : null, mistakes: p.mistakes, corrects: p.corrects },
              nowMs,
            )
          : ('new' as WordStatus),
        progress: p,
      }
      cache.set(wordId, value)
      return value
    }
    // nowMs сознательно внутри useMemo-замыкания: пересчёт при каждом новом рендере диалога
  }, [progress, nowMs])

  /** Ключ уровня слова для чипов: '1'…'5', 'rev' (Повторение) или 'new' (прогресса нет) */
  const levelKeyOf = (wordId: string): LevelChipKey | 'new' => {
    const { progress: p } = statusOf(wordId)
    if (!p) return 'new'
    if (isReview({ srsInterval: p.srsInterval })) return 'rev'
    return String(Math.min(MAX_LEVEL, Math.max(1, p.masteryLevel))) as LevelChipKey
  }

  // Счётчики чипов: уровни и статусы (видны всегда — удобная сводка словаря)
  const counts = useMemo(() => {
    const levels: Record<LevelChipKey | 'new', number> = { new: 0, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, rev: 0 }
    const statuses: Record<WordStatus, number> = { new: 0, due: 0, ok: 0, problem: 0 }
    for (const w of allWords) {
      levels[levelKeyOf(w.id)] += 1
      statuses[statusOf(w.id).status] += 1
    }
    return { levels, statuses }
  }, [allWords, statusOf])

  const wordsOfLevel = (key: LevelChipKey): string[] => allWords.filter((w) => levelKeyOf(w.id) === key).map((w) => w.id)
  const wordsOfStatus = (s: WordStatus): string[] => allWords.filter((w) => statusOf(w.id).status === s).map((w) => w.id)
  const isLevelChipActive = (key: LevelChipKey): boolean => {
    const ids = wordsOfLevel(key)
    return ids.length > 0 && ids.every((id) => checked.has(id))
  }
  const isStatusChipActive = (s: WordStatus): boolean => {
    const ids = wordsOfStatus(s)
    return ids.length > 0 && ids.every((id) => checked.has(id))
  }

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

  /** Чип уровня/статуса: галочка выделяет ВСЕ слова группы (и снимает их) */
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

  const setAll = (on: boolean) => setChecked(on ? new Set(allIds) : new Set())

  // «Выбрать предложения»: выделяет ВСЕ записи, где есть пробел — это
  // предложения («I'm scared of dogs»), их и переносят в папку «Вопросы».
  // Слово из двух частей (фразовый глагол «give up») — ОДНО слово, пробел не
  // признак предложения, поэтому порог — 2+ пробела (3+ слова) или знаки конца.
  const selectSentences = () => {
    const ids = allWords.filter((w) => isSentenceTerm(w.term)).map((w) => w.id)
    setChecked((prev) => {
      const next = new Set(prev)
      for (const id of ids) next.add(id)
      return next
    })
  }

  // Перенос выбранных записей в папку «Вопросы курса» (kind QUESTION):
  // они исчезают из словаря и появляются в диалоге «Вопросы»
  const moveToQuestions = async () => {
    if (checked.size === 0 || moving) return
    setMoving(true)
    setError('')
    try {
      const res = await api.bulkSetWordKind({ ids: [...checked], kind: 'QUESTION' })
      toast({ title: 'Перенесено в «Вопросы»', description: `${res.updated} ${pluralRu(res.updated, ['запись', 'записи', 'записей'])} больше не в словаре — папка «Вопросы» на странице курса.` })
      setChecked(new Set())
      onRefresh?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось перенести')
    } finally {
      setMoving(false)
    }
  }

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

  /** Мета-строка слова: уровень · баллы · срок повтора (в словаре под словом) */
  const progressMeta = (wordId: string): { chip: string; meta: string; due: string; review: boolean } | null => {
    const { progress: p } = statusOf(wordId)
    if (!p) return null
    const review = isReview({ srsInterval: p.srsInterval })
    const threshold = LEVEL_POINTS[Math.min(MAX_LEVEL, Math.max(1, p.masteryLevel))] ?? 25
    const chip = review ? 'Повторение' : `Ур. ${p.masteryLevel} · ${p.levelProgress}/${threshold}`
    const meta = `${p.totalPoints} ${pluralRu(p.totalPoints, ['балл', 'балла', 'баллов'])}`
    const due = p.srsDue ? dueLabel(new Date(p.srsDue).getTime(), nowMs) : 'ещё не изучалось'
    return { chip, meta, due, review }
  }

  /** Плоский список по уровню: сначала новенькие, потом Ур. 1→5, Повторение в конце.
   *  Внутри уровня — по сроку повтора (просроченные первыми), затем алфавит. */
  const levelSorted = useMemo(() => {
    const orderOf = (key: LevelChipKey | 'new'): number => (key === 'new' ? 0 : key === 'rev' ? 99 : Number(key))
    return [...allWords].sort((a, b) => {
      const oa = orderOf(levelKeyOf(a.id))
      const ob = orderOf(levelKeyOf(b.id))
      if (oa !== ob) return oa - ob
      const da = statusOf(a.id).progress?.srsDue
      const db_ = statusOf(b.id).progress?.srsDue
      const ta = da ? new Date(da).getTime() : Number.MAX_SAFE_INTEGER
      const tb = db_ ? new Date(db_).getTime() : Number.MAX_SAFE_INTEGER
      if (ta !== tb) return ta - tb
      return a.term.localeCompare(b.term, 'ru')
    })
  }, [allWords, statusOf])

  /** Отрисовка одной строки слова (общая для режимов «по юнитам» и «по уровню») */
  const renderWordRow = (w: CourseWordsDto['units'][number]['words'][number]) => {
    const on = checked.has(w.id)
    const { status } = statusOf(w.id)
    const meta = progressMeta(w.id)
    return (
      <li key={w.id}>
        <label
          className={`flex cursor-pointer items-center gap-2.5 rounded-xl border-l-4 px-2.5 py-1.5 transition hover:bg-teal-50/70 ${WORD_STATUS_ROW[status]} ${WORD_STATUS_BORDER[status]}`}
          onClick={(e) => {
            e.preventDefault()
            toggleWord(w.id, !on)
          }}
        >
          <Checkbox checked={on} onCheckedChange={(v) => toggleWord(w.id, v === true)} aria-label={`Слово: ${w.term}`} />
          {/* Цветной маркер статуса: серый — не изучалось, зелёный — отдыхает до
              срока, жёлтый — пора повторить, красный — много ошибок */}
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${WORD_STATUS_DOT[status]}`} aria-hidden title={statusChipLabel(status)} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 truncate text-sm font-bold text-gray-800">{w.term}</span>
              {w.audioUrl && (
                <Volume2
                  className="h-3.5 w-3.5 shrink-0 text-teal-500"
                  aria-label="С озвучкой — аудио уедет в колоду Anki"
                />
              )}
            </span>
            {/* Личный прогресс слова: уровень · очки до уровня · всего баллов · срок */}
            {meta && (
              <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[10px] font-bold leading-tight">
                <span
                  className={`rounded-full px-1.5 py-px ${
                    meta.review ? 'bg-teal-100 text-teal-700' : 'bg-orange-100 text-orange-600'
                  }`}
                >
                  {meta.chip}
                </span>
                <span className="text-gray-500">{meta.meta}</span>
                <span className={meta.due === 'пора повторить' ? 'text-amber-600' : 'text-gray-400'}>{meta.due}</span>
              </span>
            )}
          </span>
          <span className="min-w-0 shrink truncate text-right text-sm text-gray-500">
            {w.translation.split('|').map((t) => t.trim()).filter(Boolean).join(' / ')}
          </span>
        </label>
      </li>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Ширина в vw (не rem): модалка не «сдувается» при уменьшении масштаба
          страницы — занимает одну и ту же долю окна при любом зуме (17" ноутбук).
          МОБИЛЬНАЯ ПОЛИТКА СКРОЛЛА (фикс «список не листается» на телефоне):
          на маленьких экранах скроллится САМА модалка (overflow-y-auto на контенте)
          — единственный скролл-контейнер работает на iOS Safari гарантированно;
          внутренние скроллы внутри центрированного fixed-родителя с transform
          на iOS часто «проглатывают» тач. На sm+ поведение прежнее: модалка
          фиксированной высоты, список скроллится внутри. */}
      <DialogContent className="flex max-h-[88vh] w-[min(94vw,1200px)] flex-col overflow-y-auto rounded-3xl supports-[height:100dvh]:max-h-[92dvh] sm:max-w-[min(94vw,1200px)] sm:overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-black text-gray-900">
            <BookMarked className="h-5 w-5 text-teal-600" aria-hidden />
            Слова курса «{courseName}»
          </DialogTitle>
          <DialogDescription className="text-xs leading-snug">
            Личный прогресс слов: уровень растёт от баллов (+1 за повтор в «Побеге», 1–3 за скорость в «ГалИНКИ»),
            ошибка может уронить уровень. Цвета: серый — не изучалось, зелёный — отдыхает до срока, жёлтый — пора
            повторить, красный — много ошибок. Отмечайте слова и создавайте колоды Anki / «ГалИНКИ».
          </DialogDescription>
        </DialogHeader>

        {loading || !data ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm font-bold text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Загружаем слова…
          </div>
        ) : (
          <>
            {/* Управление выбором */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-orange-100 pb-2">
              <Button size="sm" variant="outline" onClick={() => setAll(true)} className="h-7 rounded-full px-3 text-xs font-bold">
                Выделить все
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAll(false)} className="h-7 rounded-full px-3 text-xs font-bold">
                Снять все
              </Button>
              {/* Сортировка: по юнитам (учебник) или по уровню (сначала слабые) */}
              <span className="inline-flex overflow-hidden rounded-full border border-teal-200" role="group" aria-label="Сортировка слов">
                <button
                  type="button"
                  onClick={() => setSortByLevel(false)}
                  aria-pressed={!sortByLevel}
                  className={`h-7 px-3 text-xs font-black transition ${!sortByLevel ? 'bg-teal-500 text-white' : 'bg-white text-teal-700 hover:bg-teal-50'}`}
                >
                  По юнитам
                </button>
                <button
                  type="button"
                  onClick={() => setSortByLevel(true)}
                  aria-pressed={sortByLevel}
                  className={`h-7 px-3 text-xs font-black transition ${sortByLevel ? 'bg-teal-500 text-white' : 'bg-white text-teal-700 hover:bg-teal-50'}`}
                >
                  По уровню
                </button>
              </span>
              <span className="ml-auto rounded-full bg-teal-50 px-3 py-1 text-xs font-black text-teal-700">
                Выбрано: {checked.size} из {allWords.length}
                {progressLoading && <Loader2 className="ml-1 inline h-3 w-3 animate-spin" aria-hidden />}
              </span>
            </div>

            {/* ПЕРЕНОС В ВОПРОСЫ (god): словарь — только слова, предложения уезжают
                в папку «Вопросы». Чип помогает выделить предложения одной кнопкой */}
            {isGod && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-violet-50/70 px-2.5 py-2">
                <button
                  type="button"
                  onClick={selectSentences}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full border border-violet-300 bg-white px-2.5 text-xs font-bold text-violet-700 transition hover:bg-violet-100"
                  title="Выделить все записи, похожие на предложения («I'm scared of dogs» и т.п.)"
                >
                  Выбрать предложения
                </button>
                <Button
                  size="sm"
                  onClick={() => void moveToQuestions()}
                  disabled={checked.size === 0 || moving}
                  className="h-7 rounded-full bg-violet-600 px-3 text-xs font-black text-white hover:bg-violet-700 disabled:opacity-40"
                >
                  {moving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <MoveRight className="h-3.5 w-3.5" aria-hidden />}
                  Перенести в вопросы{checked.size > 0 ? ` — ${checked.size}` : ''}
                </Button>
                <span className="min-w-0 flex-1 text-[11px] font-semibold leading-snug text-violet-500">
                  Словарь — только слова; выбранные предложения уедут в папку «Вопросы» и исчезнут отсюда.
                </span>
              </div>
            )}

            {/* Быстрый выбор по СТАТУСАМ: пора повторить / проблемные / новые / изученные */}
            <div className="mt-2 flex shrink-0 flex-wrap items-center gap-1.5" role="group" aria-label="Быстрый выбор по статусу">
              <span className="text-[11px] font-black uppercase tracking-wide text-gray-400">Статусы:</span>
              {ALL_WORD_STATUSES.map((s) => {
                const active = isStatusChipActive(s)
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleGroup(wordsOfStatus(s), !active)}
                    aria-pressed={active}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition ${
                      active ? 'border-teal-400 bg-teal-50 ring-1 ring-teal-400' : 'border-gray-200 bg-white hover:bg-gray-50'
                    }`}
                    title={`Выделить все слова: ${statusChipLabel(s)}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${WORD_STATUS_DOT[s]}`} aria-hidden />
                    {statusChipLabel(s)} · {counts.statuses[s]}
                  </button>
                )
              })}
            </div>

            {/* Быстрый выбор по УРОВНЯМ: галочка «Ур. 1, 2, 4» выделяет слова этих уровней */}
            <div className="mt-1.5 flex shrink-0 flex-wrap items-center gap-1.5" role="group" aria-label="Выделить по уровню">
              <span className="text-[11px] font-black uppercase tracking-wide text-gray-400">Уровни:</span>
              {LEVEL_CHIP_KEYS.map((key) => {
                const active = isLevelChipActive(key)
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleGroup(wordsOfLevel(key), !active)}
                    aria-pressed={active}
                    className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-bold transition ${
                      active ? 'border-orange-400 bg-orange-50 ring-1 ring-orange-400' : 'border-gray-200 bg-white hover:bg-gray-50'
                    }`}
                    title={`Выделить все слова уровня: ${levelChipLabel(key)}`}
                  >
                    {levelChipLabel(key)} · {counts.levels[key]}
                  </button>
                )
              })}
            </div>

            {/* Слова: по юнитам (топикам) или плоско по уровню.
                На телефоне высота естественная — скроллит сама модалка; на sm+
                список ограничен и скроллится внутри (шапка/кнопки всегда видны) */}
            <div className="nice-scroll pr-1 sm:min-h-0 sm:max-h-[46vh] sm:flex-1 sm:overflow-y-auto">
              {sortByLevel ? (
                <ul className="mt-2 space-y-0.5">{levelSorted.map(renderWordRow)}</ul>
              ) : (
                data.units.map((unit) => {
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

                      {!collapsedUnits.has(unit.id) && <ul className="mt-1.5 space-y-0.5">{unit.words.map(renderWordRow)}</ul>}
                    </section>
                  )
                })
              )}
            </div>

            {error && <p className="mt-2 text-xs font-bold text-red-500">{error}</p>}

            {/* Низ: скачивание Anki + создание колоды ГалИНКИ в один ряд —
                компактнее на 17" ноутбуке (пользователь: «кнопки слишком большие,
                расстояние слишком большое») */}
            <div className="mt-2 flex shrink-0 flex-col gap-2 border-t border-orange-100 pt-2 sm:flex-row">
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
                    Скачать колоду Anki{checked.size > 0 ? ` — ${checked.size} ${pluralRu(checked.size, ['слово', 'слова', 'слов'])}` : ''}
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
            <div className="mt-2 shrink-0 pb-1">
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
