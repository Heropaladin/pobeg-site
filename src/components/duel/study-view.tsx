'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/api'
import { clearLocalUnitProgress } from '@/lib/lesson-progress'
import { pluralRu } from '@/lib/player'
import { usePlayer } from '@/lib/player'
import { useActivity } from '@/lib/use-activity' // Task 2-b: активность для списка друзей
import { useAuthState } from '@/lib/account'
import { isGodAccount } from '@/lib/god-mode'
import { UnitView } from './unit-view'
import { UnitExamRunner } from './unit-exam-runner'
import { WordsDeckDialog } from './words-deck-dialog'
import { WordMistakesDialog } from './word-mistakes-dialog'
import { LangExamsView } from './lang-exams-view'
import { GameLogo } from './game-logo'
import type { CourseWithUnits, CourseWordsDto } from '@/lib/types'
import { langFromSpeechLang } from '@/lib/langs'
import { useToast } from '@/hooks/use-toast'
import { BookMarked, BookOpen, Check, CheckCircle2, GraduationCap, HelpCircle, ListChecks, Loader2, Pencil, Plus, Puzzle, RotateCcw, Trash2, Zap } from 'lucide-react'

const COURSE_EMOJIS = ['🇪🇸', '🇬🇧', '🇫🇷', '🇩🇪', '🇮🇹', '🇵🇹', '🇷🇺', '🇯🇵', '🇰🇷', '🇨🇳', '🌍', '📚', '🧠', '🎼', '💻', '🧮']

const SPEECH_LANGS = [
  { value: 'es-ES', label: 'Испанский (es-ES)' },
  { value: 'en-US', label: 'Английский (en-US)' },
  { value: 'fr-FR', label: 'Французский (fr-FR)' },
  { value: 'de-DE', label: 'Немецкий (de-DE)' },
  { value: 'it-IT', label: 'Итальянский (it-IT)' },
  { value: 'pt-PT', label: 'Португальский (pt-PT)' },
  { value: 'ru-RU', label: 'Русский (ru-RU)' },
  { value: 'ja-JP', label: 'Японский (ja-JP)' },
  { value: 'ko-KR', label: 'Корейский (ko-KR)' },
  { value: 'zh-CN', label: 'Китайский (zh-CN)' },
]

interface CourseFormState {
  name: string
  emoji: string
  speechLang: string
  description: string
}

const EMPTY_FORM: CourseFormState = { name: '', emoji: '🇪🇸', speechLang: 'es-ES', description: '' }

interface StudyViewProps {
  courseId: string | null
  setCourseId: (id: string | null) => void
  unitId: string | null
  setUnitId: (id: string | null) => void
  onStartPractice: (courseId: string, unitId: string) => void
}

// Цвет ТЕКСТА статистики юнита (маленькая строка в таблетке):
// все слова — зелёный, частично — жёлтый, ноль — серый
export function wordsTextCls(done: number, total: number): string {
  if (total > 0 && done >= total) return 'text-teal-600'
  if (done > 0) return 'text-yellow-600'
  return 'text-gray-400'
}

interface UnitProgressInfo {
  completed: boolean
  totalErrors: number
  wordsDone: string[]
}

/** Переключатель внутри курса: «Юниты» или «Экзамены» на уровень языка.
    Тот же стиль, что у бывшего верхнего переключателя «Курсы | Экзамены». */
function CourseTabSwitcher({ tab, onChange }: { tab: 'units' | 'exams'; onChange: (t: 'units' | 'exams') => void }) {
  const tabs: { id: 'units' | 'exams'; label: string; icon: '📘' | '🎓' }[] = [
    { id: 'units', label: 'Юниты', icon: '📘' },
    { id: 'exams', label: 'Экзамены', icon: '🎓' },
  ]
  return (
    <div className="mx-auto mb-4 flex w-full max-w-xs rounded-full bg-white p-1 shadow-sm" role="tablist" aria-label="Юниты или экзамены курса">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          onClick={() => onChange(t.id)}
          className={`flex-1 rounded-full px-4 py-2 text-sm font-black transition ${
            tab === t.id ? 'bg-teal-500 text-white shadow' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          <span className="mr-1" aria-hidden>
            {t.icon}
          </span>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function StudyView({ courseId, setCourseId, unitId, setUnitId, onStartPractice }: StudyViewProps) {
  // ── Вкладка внутри курса: «Юниты» или «Экзамены» (на уровень языка).
  // Смена курса всегда возвращает на «Юниты».
  const [courseTab, setCourseTab] = useState<'units' | 'exams'>('units')
  const [courses, setCourses] = useState<CourseWithUnits[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [courseDialogOpen, setCourseDialogOpen] = useState(false)
  const [editingCourse, setEditingCourse] = useState<CourseWithUnits | null>(null)
  const [form, setForm] = useState<CourseFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [unitDialogOpen, setUnitDialogOpen] = useState(false)
  const [unitForm, setUnitForm] = useState({ title: '', subtitle: '' })
  const [deleteCourseId, setDeleteCourseId] = useState<string | null>(null)
  const [deleteUnitId, setDeleteUnitId] = useState<string | null>(null)
  // ── Браузер слов курса (экспорт колоды Anki) ──
  // Словарные слова курса по юнитам грузятся сразу при открытии курса:
  // кнопка в шапке показывает точное количество слов, диалог открывается мгновенно.
  const [courseWords, setCourseWords] = useState<CourseWordsDto | null>(null)
  const [courseWordsLoading, setCourseWordsLoading] = useState(false)
  const [wordsOpen, setWordsOpen] = useState(false)
  const { toast } = useToast()

  // ── Прогресс по юнитам (пройден / ошибки / слова 43/72) + работа над ошибками ──
  const playerId = usePlayer((s) => s.profile.id)
  const wordMistakesCount = usePlayer((s) => s.wordMistakes.length)
  const quizMistakesCount = usePlayer((s) => s.quizMistakes.length)
  // Живые ошибки юнитов: списки «работы над ошибками» сами знают юнит каждой
  // записи — исправил (3 верных подряд) → запись ушла и счётчик юнита уменьшился
  const wordMistakes = usePlayer((s) => s.wordMistakes)
  const quizMistakes = usePlayer((s) => s.quizMistakes)
  const [unitProgress, setUnitProgress] = useState<Record<string, UnitProgressInfo>>({})
  const [mistakesOpen, setMistakesOpen] = useState(false)
  // ── Экзамен юнита + «Начать заново» ──
  const [examUnitId, setExamUnitId] = useState<string | null>(null)
  const [resetUnitId, setResetUnitId] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)

  const reloadProgress = useCallback(() => {
    if (!playerId) return
    api
      .getUnitProgress(playerId)
      .then((res) => setUnitProgress(res.progress))
      .catch(() => undefined)
  }, [playerId])

  useEffect(() => {
    reloadProgress()
  }, [reloadProgress, unitId]) // unitId: вернулись из юнита — освежаем бейджи
  // Правки контента (создание/редактирование/удаление курсов и юнитов) — только
  // владельцу (аккаунт Li). Сервер тоже закрывает правки god-проверкой: игроки
  // учатся как раньше, но кнопки «создать/удалить» им просто не показываются.
  const auth = useAuthState((s) => s.auth)
  const isGod = isGodAccount(auth?.username)

  // Task 2-b: активность для списка друзей — пока открыт конкретный юнит,
  // друзья видят «учит <название юнита>» (курс ещё не загрузился — общий «проходит урок»)
  const activityUnit = courseId && unitId ? courses?.find((c) => c.id === courseId)?.units.find((u) => u.id === unitId) : null
  useActivity(courseId && unitId ? 'study' : '', activityUnit?.title ? `учит ${activityUnit.title}` : 'проходит урок')

  const load = useCallback(() => {
    // playerId — персональный статус экзаменов юнитов (сдан/попытки) на плашках
    api
      .getCourses(playerId)
      .then((res) => setCourses(res.courses))
      .catch(() => setLoadError('Не удалось загрузить курсы. Обновите страницу.'))
  }, [playerId])

  useEffect(() => {
    load()
  }, [load])

  // Смена курса — вкладка сбрасывается на «Юниты»
  useEffect(() => {
    setCourseTab('units')
  }, [courseId])

  // Слова выбранного курса (для кнопки «N слов» и экспорта в Anki)
  useEffect(() => {
    if (!courseId) {
      setCourseWords(null)
      return
    }
    let alive = true
    setCourseWordsLoading(true)
    api
      .getCourseWords(courseId)
      .then((res) => {
        if (alive) setCourseWords(res)
      })
      .catch(() => {
        if (alive) setCourseWords(null)
      })
      .finally(() => {
        if (alive) setCourseWordsLoading(false)
      })
    return () => {
      alive = false
    }
  }, [courseId])

  const openCreateCourse = () => {
    setEditingCourse(null)
    setForm(EMPTY_FORM)
    setCourseDialogOpen(true)
  }

  const openEditCourse = (c: CourseWithUnits) => {
    setEditingCourse(c)
    setForm({ name: c.name, emoji: c.emoji, speechLang: c.speechLang, description: c.description })
    setCourseDialogOpen(true)
  }

  const saveCourse = async () => {
    if (!form.name.trim()) {
      toast({ title: 'Укажите название курса' })
      return
    }
    setSaving(true)
    try {
      if (editingCourse) {
        await api.updateCourse(editingCourse.id, form)
        toast({ title: 'Курс обновлён' })
      } else {
        const res = await api.createCourse(form)
        setCourseId(res.course.id)
        toast({ title: 'Курс создан! Добавьте первый юнит' })
      }
      setCourseDialogOpen(false)
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const saveUnit = async () => {
    if (!courseId || !unitForm.title.trim()) return
    setSaving(true)
    try {
      await api.createUnit(courseId, unitForm)
      toast({ title: 'Юнит создан' })
      setUnitDialogOpen(false)
      setUnitForm({ title: '', subtitle: '' })
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const confirmDeleteCourse = async () => {
    if (!deleteCourseId) return
    try {
      await api.deleteCourse(deleteCourseId)
      if (courseId === deleteCourseId) setCourseId(null)
      toast({ title: 'Курс удалён' })
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setDeleteCourseId(null)
    }
  }

  const confirmDeleteUnit = async () => {
    if (!deleteUnitId) return
    try {
      await api.deleteUnit(deleteUnitId)
      if (unitId === deleteUnitId) setUnitId(null)
      toast({ title: 'Юнит удалён' })
      load()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setDeleteUnitId(null)
    }
  }

  // «Начать заново»: сброс прогресса юнита (шаги/задания/пройден) и открытие урока с первого шага
  const confirmResetUnit = async () => {
    if (!resetUnitId) return
    setResetting(true)
    try {
      await api.resetUnitProgress(playerId, resetUnitId)
      // Чистим и ЛОКАЛЬНЫЙ прогресс юнита: без этого степпер «воскресал» из
      // localStorage уже пройденным, тесты считались решёнными, а сервер при
      // завершении отвечал «не все задания пройдены» — юнит нельзя было завершить
      clearLocalUnitProgress(playerId, resetUnitId)
      toast({ title: 'Прогресс юнита сброшен', description: 'Юнит начинается с первого шага — слова в словаре остались.' })
      setResetUnitId(null)
      reloadProgress()
      load() // статус экзамена/счётчики на плашках
      setUnitId(resetUnitId) // сразу открываем урок с начала
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сбросить прогресс', variant: 'destructive' })
    } finally {
      setResetting(false)
    }
  }

  if (!courses && !loadError) {
    return (
      <div className="grid place-items-center py-20 text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }
  if (loadError) {
    return <div className="mx-auto max-w-md px-4 py-10 text-center font-semibold text-red-500">{loadError}</div>
  }

  // ─── Экзамен юнита — отдельный экран (вместо списка юнитов) ───
  if (courseId && examUnitId) {
    const examCourse = courses?.find((c) => c.id === courseId)
    return (
      <UnitExamRunner
        unitId={examUnitId}
        unitTitle={examCourse?.units.find((u) => u.id === examUnitId)?.title ?? 'Юнит'}
        speechLang={examCourse?.speechLang ?? 'en-US'}
        playerId={playerId}
        onExit={(refresh) => {
          setExamUnitId(null)
          if (refresh) {
            load()
            reloadProgress()
          }
        }}
      />
    )
  }

  // ─── Страница юнита рендерится отдельно (unit-view) ───
  if (courseId && unitId) {
    return (
      <UnitPageWrapper
        unitId={unitId}
        onBack={() => setUnitId(null)}
        onNavigateUnit={(id) => setUnitId(id)}
        onStartPractice={(cid, uid) => onStartPractice(cid, uid)}
        onUnitDeleted={() => {
          setUnitId(null)
          load()
        }}
      />
    )
  }

  // ─── Список курсов ───
  if (!courseId) {
    return (
      <div className="mx-auto max-w-2xl px-4 pb-6">
        <div className="mb-4 flex items-center justify-center gap-3">
          <GameLogo size={56} className="rounded-2xl shadow-md" />
          <div>
            <h1 className="text-2xl font-black leading-tight text-gray-900">Битва за булочки Галлины</h1>
            <p className="text-sm text-gray-500">Обучение · выберите курс: урок, затем практика</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {courses!.map((c) => {
            const questions = c.units.reduce((acc, u) => acc + u.questionsCount, 0)
            return (
              <button
                key={c.id}
                onClick={() => setCourseId(c.id)}
                className="group rounded-3xl border-2 border-orange-100 bg-white p-5 text-left shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)] transition hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-lg"
              >
                <div className="flex items-start justify-between">
                  <span className="text-4xl" aria-hidden>
                    {c.emoji}
                  </span>
                  {isGod && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation()
                        openEditCourse(c)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.stopPropagation()
                          openEditCourse(c)
                        }
                      }}
                      className="rounded-full p-1.5 text-gray-300 transition hover:bg-orange-50 hover:text-orange-400"
                      aria-label={`Редактировать курс ${c.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-lg font-black text-gray-900 group-hover:text-teal-600">{c.name}</h2>
                {c.description && <p className="mt-0.5 line-clamp-2 text-xs text-gray-500">{c.description}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-600">{c.units.length} юнитов</span>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-500">{questions} вопросов</span>
                </div>
              </button>
            )
          })}
          {isGod && (
            <button
              onClick={openCreateCourse}
              className="grid min-h-36 place-items-center rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-orange-400 transition hover:border-teal-300 hover:text-teal-500"
            >
              <span className="text-center">
                <Plus className="mx-auto h-8 w-8" />
                <span className="mt-1 block font-black">Новый курс</span>
                <span className="text-xs font-semibold">язык или любой навык</span>
              </span>
            </button>
          )}
        </div>

        <CourseDialog
          open={courseDialogOpen}
          onOpenChange={setCourseDialogOpen}
          form={form}
          setForm={setForm}
          isEdit={Boolean(editingCourse)}
          saving={saving}
          onSave={saveCourse}
        />

        <AlertDialog open={Boolean(deleteCourseId)} onOpenChange={(v) => !v && setDeleteCourseId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить курс?</AlertDialogTitle>
              <AlertDialogDescription>
                Будут удалены все юниты, слова и вопросы этого курса. Действие необратимо.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction onClick={confirmDeleteCourse} className="bg-red-500 hover:bg-red-600">
                Удалить
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    )
  }

  // ─── Юниты курса ───
  const course = courses!.find((c) => c.id === courseId)
  if (!course) {
    setCourseId(null)
    return null
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <button onClick={() => setCourseId(null)} className="mb-3 text-sm font-bold text-gray-400 hover:text-teal-600">
        ← Все курсы
      </button>
      <div className="mb-3 flex items-start gap-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <span className="text-4xl" aria-hidden>
          {course.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-black text-gray-900">{course.name}</h1>
          {course.description && <p className="text-sm text-gray-500">{course.description}</p>}
        </div>
        {isGod && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDeleteCourseId(course.id)}
            aria-label="Удалить курс"
            className="text-gray-300 hover:bg-red-50 hover:text-red-500"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Вкладки курса: «Юниты» | «Экзамены» (экзамены переехали внутрь курса) */}
      <CourseTabSwitcher tab={courseTab} onChange={setCourseTab} />

      {/* Содержимое вкладки «Юниты»: слова курса, работа над ошибками, юниты */}
      {courseTab === 'units' && (
        <>
      {/* Кнопка «N слов»: браузер слов курса + экспорт колоды Anki (.apkg).
          Количество живое: пересчитывается при добавлении/удалении слов юнитов. */}
      {(() => {
        const totalWords = courseWords ? courseWords.units.reduce((n, u) => n + u.words.length, 0) : null
        const fallbackWords = course.units.reduce((n, u) => n + (u.wordsCount ?? 0), 0)
        return (
          <button
            onClick={() => setWordsOpen(true)}
            className="mb-4 flex w-full items-center gap-3 rounded-3xl border border-teal-100 bg-teal-50/60 p-4 text-left shadow-sm transition hover:border-teal-300 hover:bg-teal-50"
            aria-label="Открыть список слов курса и экспорт в Anki"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
              <BookMarked className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-black text-gray-900">
                {courseWordsLoading ? 'Слова курса…' : `${totalWords ?? fallbackWords} ${pluralRu(totalWords ?? fallbackWords, ['слово', 'слова', 'слов'])}`}
              </span>
              <span className="block text-xs font-semibold text-gray-500">
                Нажмите, чтобы посмотреть список и скачать колоду для Anki
              </span>
            </span>
          </button>
        )
      })()}

      <WordsDeckDialog
        open={wordsOpen}
        onOpenChange={setWordsOpen}
        courseId={course.id}
        courseName={course.name}
        data={courseWords}
        loading={courseWordsLoading}
        language={langFromSpeechLang(course.speechLang)}
      />

      {/* Работа над ошибками: слова И задания юнитов, в которых были ошибки.
          Записи висят, пока не исправлены (3 верных подряд); дедуп по ошибке. */}
      <button
        onClick={() => setMistakesOpen(true)}
        className={`mb-4 flex w-full items-center gap-3 rounded-3xl border p-4 text-left shadow-sm transition ${
          wordMistakesCount + quizMistakesCount > 0
            ? 'border-orange-200 bg-orange-50/60 hover:border-orange-300 hover:bg-orange-50'
            : 'border-gray-100 bg-gray-50/60 opacity-80'
        }`}
        aria-label="Открыть работу над ошибками"
      >
        <span
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white ${
            wordMistakesCount + quizMistakesCount > 0 ? 'bg-orange-500' : 'bg-gray-300'
          }`}
          aria-hidden
        >
          <ListChecks className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-black text-gray-900">
            {wordMistakesCount + quizMistakesCount > 0
              ? `Работа над ошибками — ${wordMistakesCount + quizMistakesCount} ${pluralRu(wordMistakesCount + quizMistakesCount, ['ошибка', 'ошибки', 'ошибок'])}`
              : 'Работа над ошибками — пока пусто'}
          </span>
          <span className="block text-xs font-semibold text-gray-500">
            {wordMistakesCount + quizMistakesCount > 0
              ? `Слова: ${wordMistakesCount} · Задания: ${quizMistakesCount} · потренируй или скачай колоду для Anki`
              : 'Ошибёшься в юните — ошибка появится здесь и будет висеть, пока не ответишь верно 3 раза подряд'}
          </span>
        </span>
      </button>
      <WordMistakesDialog open={mistakesOpen} onOpenChange={setMistakesOpen} />

      <div className="space-y-3">
        {course.units.map((u, i) => {
          // Прогресс юнита: пройден — ВСЯ таблетка светится зелёным (запрос игрока);
          // в маленькой строке статистики: ошибки красным, слова — зелёные/жёлтые/серые
          const prog = unitProgress[u.id]
          const completed = prog?.completed ?? false
          // Живые ошибки юнита: записи «работы над ошибками» этого юнита (слова +
          // задания). Исправил ошибку (3 верных подряд) — она ушла из списка и
          // счётчик уменьшился; дубли одной ошибки — одна запись со счётчиком
          const unitActiveErrors =
            wordMistakes.filter((m) => m.unitId === u.id).length + quizMistakes.filter((m) => m.unitId === u.id).length
          return (
            <div
              key={u.id}
              className={`rounded-3xl border-2 p-4 transition ${
                completed
                  ? 'border-emerald-400 bg-gradient-to-b from-emerald-100 to-teal-100 shadow-[0_0_30px_-4px_rgba(16,185,129,0.6)] dark:shadow-[0_0_26px_-8px_rgba(16,185,129,0.3)]'
                  : 'border-orange-100 bg-white shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]'
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-sm font-black text-white ${
                    completed ? 'bg-emerald-500 ring-2 ring-white' : 'bg-teal-500'
                  }`}
                >
                  {completed ? <Check className="h-5 w-5" strokeWidth={3} aria-hidden /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className={`font-black ${completed ? 'text-emerald-900' : 'text-gray-900'}`}>{u.title}</h2>
                  {u.subtitle && (
                    <p className={`truncate text-xs italic ${completed ? 'text-emerald-700/80' : 'text-gray-400'}`}>{u.subtitle}</p>
                  )}
                  {/* Статистика юнита маленькими буквами (не перегружает, но всё видно):
                      ошибки — красным, слова X/Y — зелёные (все) / жёлтые (частично) / серые (ноль) */}
                  {prog && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-bold">
                      {unitActiveErrors > 0 && (
                        <span className="text-red-500" title="Нерешённые ошибки юнита: висят в «Работе над ошибками», пока не ответишь верно 3 раза подряд">
                          ошибки: {unitActiveErrors}
                        </span>
                      )}
                      {u.wordsCount > 0 && (
                        <span
                          className={wordsTextCls(prog.wordsDone.length, u.wordsCount)}
                          title="Слова юнита, отвеченные верно в тестах слов"
                        >
                          слова {prog.wordsDone.length}/{u.wordsCount}
                        </span>
                      )}
                      {completed && (
                        <span className="inline-flex items-center gap-1 text-teal-600">
                          <CheckCircle2 className="h-3 w-3" /> пройден
                        </span>
                      )}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-bold">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${completed ? 'bg-white/85 text-orange-500' : 'bg-orange-50 text-orange-500'}`}>
                      <BookOpen className="h-3 w-3" /> {u.wordsCount}
                    </span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${completed ? 'bg-white/85 text-teal-600' : 'bg-teal-50 text-teal-600'}`}>
                      <Puzzle className="h-3 w-3" /> {u.grammarCount}
                    </span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${completed ? 'bg-white/85 text-gray-500' : 'bg-gray-100 text-gray-500'}`}>
                      <HelpCircle className="h-3 w-3" /> {u.questionsCount}
                    </span>
                  </div>
                </div>
                {isGod && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setDeleteUnitId(u.id)}
                    aria-label="Удалить юнит"
                    className="shrink-0 text-gray-300 hover:bg-red-50 hover:text-red-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  onClick={() => setUnitId(u.id)}
                  variant={completed ? 'default' : 'outline'}
                  className={
                    completed
                      ? 'h-11 flex-1 rounded-2xl bg-teal-600 font-black text-white hover:bg-teal-700'
                      : 'h-11 flex-1 rounded-2xl border-2 border-teal-200 font-black text-teal-600 hover:bg-teal-50'
                  }
                >
                  <GraduationCap className="mr-1 h-4 w-4" /> Урок
                </Button>
                <Button
                  onClick={() => onStartPractice(course.id, u.id)}
                  disabled={u.questionsCount === 0}
                  className={
                    completed
                      ? 'h-11 flex-1 rounded-2xl bg-emerald-200 font-black text-emerald-800 hover:bg-emerald-300 disabled:opacity-40'
                      : 'h-11 flex-1 rounded-2xl bg-orange-500 font-black hover:bg-orange-600 disabled:opacity-40'
                  }
                >
                  <Zap className="mr-1 h-4 w-4" /> Практика
                </Button>
              </div>
              {/* Вторая строка: «Экзамен юнита» (если учитель создал экзамен) и
                  «Начать заново» — ВСЕГДА, не только у пройденных: юнит мог остаться
                  в странном состоянии (прошёл урок — сервер не засчитал), и без
                  кнопки игрок был заперт (жалоба: «кнопка пропадает») */}
              <div className="mt-2 flex gap-2">
                {u.exam && u.exam.total > 0 && (
                  <Button
                    onClick={() => setExamUnitId(u.id)}
                    className={
                      u.exam.passed
                        ? 'h-10 flex-1 rounded-2xl bg-emerald-500 font-black text-white hover:bg-emerald-600'
                        : 'h-10 flex-1 rounded-2xl bg-violet-500 font-black text-white hover:bg-violet-600'
                    }
                  >
                    {u.exam.passed ? <CheckCircle2 className="mr-1 h-4 w-4" /> : <GraduationCap className="mr-1 h-4 w-4" />}
                    Экзамен{u.exam.passed ? ' сдан' : ''}
                  </Button>
                )}
                <Button
                  onClick={() => setResetUnitId(u.id)}
                  variant="outline"
                  className="h-10 flex-1 rounded-2xl border-2 border-gray-200 font-black text-gray-500 hover:bg-gray-50"
                >
                  <RotateCcw className="mr-1 h-4 w-4" /> Начать заново
                </Button>
              </div>
            </div>
          )
        })}

        {isGod && (
          <button
            onClick={() => setUnitDialogOpen(true)}
            className="grid w-full place-items-center rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 font-black text-orange-400 transition hover:border-teal-300 hover:text-teal-500"
          >
            <Plus className="mr-1 inline h-5 w-5" /> Добавить юнит
          </button>
        )}
        <p className="pb-2 text-center text-xs text-gray-400">
          Юнит = раздел учебника. Слова и грамматика изучаются на «Уроке»{isGod ? ', вопросы добавляются в редакторе юнита.' : '.'}
        </p>
          </div>
        </>
      )}

      {/* Вкладка «Экзамены»: экзамены на уровень языка этого курса */}
      {courseTab === 'exams' && (
        <LangExamsView
          language={langFromSpeechLang(course.speechLang)}
          speechLang={course.speechLang}
          courseName={course.name}
          playerId={playerId}
          isGod={isGod}
        />
      )}

      {/* Диалог создания юнита */}
      <Dialog open={unitDialogOpen} onOpenChange={setUnitDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новый юнит</DialogTitle>
            <DialogDescription>Например: «Юнит 4. Еда» с подзаголовком «La comida»</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Название</Label>
              <Input
                value={unitForm.title}
                onChange={(e) => setUnitForm({ ...unitForm, title: e.target.value })}
                placeholder="Юнит 4. Еда"
                className="h-11 rounded-2xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Подзаголовок (на изучаемом языке)</Label>
              <Input
                value={unitForm.subtitle}
                onChange={(e) => setUnitForm({ ...unitForm, subtitle: e.target.value })}
                placeholder="La comida"
                className="h-11 rounded-2xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={saveUnit} disabled={saving || !unitForm.title.trim()} className="rounded-full bg-teal-500 font-black hover:bg-teal-600">
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Подтверждение «Начать заново»: сброс прогресса юнита */}
      <AlertDialog open={Boolean(resetUnitId)} onOpenChange={(v) => !v && setResetUnitId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Начать юнит заново?</AlertDialogTitle>
            <AlertDialogDescription>
              Сбросится прогресс юнита: пройденные шаги, решённые задания и ошибки юнита. Слова, которые уже осели в словаре, и сданные экзамены останутся.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmResetUnit}
              disabled={resetting}
              className="bg-teal-600 hover:bg-teal-700"
            >
              {resetting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Начать заново
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CourseDialog
        open={courseDialogOpen}
        onOpenChange={setCourseDialogOpen}
        form={form}
        setForm={setForm}
        isEdit={Boolean(editingCourse)}
        saving={saving}
        onSave={saveCourse}
      />

      <AlertDialog open={Boolean(deleteUnitId)} onOpenChange={(v) => !v && setDeleteUnitId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить юнит?</AlertDialogTitle>
            <AlertDialogDescription>Слова, грамматика и вопросы юнита будут удалены навсегда.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteUnit} className="bg-red-500 hover:bg-red-600">
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function CourseDialog({
  open,
  onOpenChange,
  form,
  setForm,
  isEdit,
  saving,
  onSave,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  form: CourseFormState
  setForm: (f: CourseFormState) => void
  isEdit: boolean
  saving: boolean
  onSave: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Настройки курса' : 'Новый курс'}</DialogTitle>
          <DialogDescription>Курс — это язык (или любой навык), из юнитов которого собираются вопросы.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Название</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Например: Французский"
              className="h-11 rounded-2xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Значок</Label>
            <div className="flex flex-wrap gap-1">
              {COURSE_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setForm({ ...form, emoji: e })}
                  className={`grid h-10 w-10 place-items-center rounded-xl text-xl transition ${
                    form.emoji === e ? 'bg-teal-100 ring-2 ring-teal-400' : 'hover:bg-orange-50'
                  }`}
                  aria-label={`Значок ${e}`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Язык озвучки (для аудирования)</Label>
            <Select value={form.speechLang} onValueChange={(v) => setForm({ ...form, speechLang: v })}>
              <SelectTrigger className="h-11 rounded-2xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SPEECH_LANGS.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Описание</Label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Например: по учебнику A1, юниты 1–10"
              className="rounded-2xl"
              rows={2}
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onSave} disabled={saving || !form.name.trim()} className="rounded-full bg-teal-500 font-black hover:bg-teal-600">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} {isEdit ? 'Сохранить' : 'Создать курс'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
// Обёртка страницы юнита внутри вкладки «Обучение»
function UnitPageWrapper({
  unitId,
  onBack,
  onNavigateUnit,
  onStartPractice,
  onUnitDeleted,
}: {
  unitId: string
  onBack: () => void
  onNavigateUnit: (unitId: string) => void
  onStartPractice: (courseId: string, unitId: string) => void
  onUnitDeleted: () => void
}) {
  return (
    <UnitView
      unitId={unitId}
      onBack={onBack}
      onNavigateUnit={onNavigateUnit}
      onStartPractice={onStartPractice}
      onUnitDeleted={onUnitDeleted}
    />
  )
}
