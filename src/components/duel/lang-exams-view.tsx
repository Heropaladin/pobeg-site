'use client'

// ─── Экзамены внутри курса (языка) ────────────────────────────────────────────
// Точка входа в экзамены переехала сюда из верхнего уровня «Обучения»: список
// экзаменов ОДНОГО языка открывается вкладкой «Экзамены» на странице курса.
// Карточка экзамена: уровень, формат секций (пул/выборка/минимум), условия
// допуска (слова + обязательные юниты), статус и кнопка «Начать экзамен».
// Учитель (god): создание/редактирование (ExamEditor) и удаление экзаменов.

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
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
import { useToast } from '@/hooks/use-toast'
import { api, type ExamDto } from '@/lib/api'
import { languageLevelLabel, LANGUAGE_LEVELS } from '@/lib/language-levels'
import { Award, ChevronDown, ChevronRight, GraduationCap, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { LangExamRunner } from './lang-exam-runner'
import { ExamEditor } from './exam-editor'

// Метки секций — как на сервере (src/lib/server/unit-exams.ts)
const SECTION_ICONS: Record<string, string> = {
  listening: '🎧',
  reading: '📖',
  vocabulary: '📚',
  grammar: '🧩',
}

export function LangExamsView({
  language,
  speechLang,
  courseName,
  playerId,
  isGod,
}: {
  language: string
  speechLang: string
  courseName: string
  playerId: string
  isGod: boolean
}) {
  const { toast } = useToast()
  const [exams, setExams] = useState<ExamDto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [runningExamId, setRunningExamId] = useState<string | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorExamId, setEditorExamId] = useState<string | null>(null)
  const [deleteExamId, setDeleteExamId] = useState<string | null>(null)
  // Свёрнутые детали карточки экзамена: формат секций («9 из пула 40…»)
  // скрыт по умолчанию — по клику на строку-сводку разворачивается
  const [detailsExamId, setDetailsExamId] = useState<string | null>(null)

  const load = useCallback(() => {
    api
      .listExams(playerId, language)
      .then((res) => setExams(res.exams))
      .catch(() => setLoadError('Не удалось загрузить экзамены — проверьте связь'))
  }, [playerId, language])

  useEffect(() => {
    load()
  }, [load])

  const deleteExam = async () => {
    if (!deleteExamId) return
    try {
      await api.deleteExam(deleteExamId)
      toast({ title: 'Экзамен удалён' })
      load()
    } catch {
      toast({ title: 'Не удалось удалить экзамен', variant: 'destructive' })
    } finally {
      setDeleteExamId(null)
    }
  }

  // ── Прохождение экзамена: ранер заменяет собой список. autoStart: клик
  // «Начать экзамен» СРАЗУ начинает попытку — без повторной плашки и второго
  // «Начать» (жалоба: «нажимаешь начать — показывает ту же плашку») ──
  if (runningExamId) {
    return (
      <LangExamRunner
        examId={runningExamId}
        playerId={playerId}
        language={language}
        speechLang={speechLang}
        autoStart
        onExit={(refresh) => {
          setRunningExamId(null)
          if (refresh) load()
        }}
      />
    )
  }

  if (exams === null) {
    return (
      <div className="grid place-items-center py-16 text-teal-500">
        {loadError ? <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-500">{loadError}</p> : <Loader2 className="h-6 w-6 animate-spin" />}
      </div>
    )
  }

  // По лестнице уровней (pre-A1 → C2)
  const sorted = [...exams].sort(
    (a, b) => LANGUAGE_LEVELS.findIndex((l) => l.code === a.code) - LANGUAGE_LEVELS.findIndex((l) => l.code === b.code),
  )

  return (
    <div className="space-y-4">
      {/* Шапка */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-500 text-white" aria-hidden>
            <GraduationCap className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-black text-gray-900">Экзамены · {courseName}</h2>
            <p className="text-xs font-semibold text-gray-400">Сдайте экзамен — получите уровень языка. Порог — 80% и минимум по каждой секции.</p>
          </div>
        </div>
        {isGod && (
          <Button
            onClick={() => {
              setEditorExamId(null)
              setEditorOpen(true)
            }}
            className="rounded-full bg-teal-500 font-black text-white hover:bg-teal-600"
          >
            <Plus className="mr-1 h-4 w-4" /> Новый экзамен
          </Button>
        )}
      </div>

      {/* Пусто */}
      {sorted.length === 0 && (
        <div className="rounded-3xl border-2 border-dashed border-teal-200 bg-teal-50/30 p-8 text-center">
          {isGod ? (
            <>
              <p className="text-sm font-bold text-gray-500">Экзамены ещё не созданы. Создайте экзамен — 4 секции, пул вопросов на каждую.</p>
              <Button
                onClick={() => {
                  setEditorExamId(null)
                  setEditorOpen(true)
                }}
                className="mt-3 rounded-full bg-teal-500 font-black text-white hover:bg-teal-600"
              >
                <Plus className="mr-1 h-4 w-4" /> Новый экзамен
              </Button>
            </>
          ) : (
            <p className="text-sm font-bold text-gray-500">Экзамены этого языка ещё не созданы — загляните позже.</p>
          )}
        </div>
      )}

      {/* Карточки экзаменов — КОМПАКТНЫЕ (запрос: «насколько огромная плашка,
          всего 2 штуки поместится на весь экран»): одна строка-сводка, детали
          секций и правила попыток скрыты за кликом, допуск в одну строку */}
      <div className="space-y-2">
        {sorted.map((exam) => {
          const adm = exam.admission
          const levelLabel = languageLevelLabel(exam.code)
          const sectionsMeta = exam.sections ?? []
          const activeSections = sectionsMeta.filter((s) => s.poolSize > 0)
          const totalOnAttempt = activeSections.length > 0
            ? activeSections.reduce((acc, s) => acc + Math.max(0, Math.min(s.pick, s.poolSize)), 0)
            : exam.questionCount
          const detailsOpen = detailsExamId === exam.id
          const passPercent = exam.passPercent ?? 80
          return (
            <div key={exam.id} className="rounded-2xl border border-[#EFECE6] bg-white px-3.5 py-2.5 shadow-sm">
              {/* Строка 1: уровень + статус допуска + god-кнопки */}
              <div className="flex items-center gap-2">
                <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-black text-teal-700">{levelLabel}</span>
                {adm.passedAlready && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-black text-violet-700">
                    <Award className="h-3 w-3" aria-hidden /> уровень получен
                  </span>
                )}
                {adm.myLevelLabel && (
                  <span className="hidden shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-black text-gray-500 sm:inline">
                    ваш: {adm.myLevelLabel}
                  </span>
                )}
                {exam.title.trim() && <span className="min-w-0 truncate text-xs font-bold text-gray-500">{exam.title}</span>}
                <span className="flex-1" />
                {isGod && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditorExamId(exam.id)
                        setEditorOpen(true)
                      }}
                      aria-label="Редактировать экзамен"
                      title="Редактировать экзамен"
                      className="rounded-full p-1 text-gray-300 transition hover:bg-teal-50 hover:text-teal-600"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteExamId(exam.id)}
                      aria-label="Удалить экзамен"
                      title="Удалить экзамен"
                      className="rounded-full p-1 text-gray-300 transition hover:bg-rose-50 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Строка 2: сводка формата — клик раскрывает детали секций.
                  По умолчанию свернуто: «9 из пула 40, аудирование…» не занимает экран */}
              <button
                type="button"
                onClick={() => setDetailsExamId(detailsOpen ? null : exam.id)}
                aria-expanded={detailsOpen}
                className="mt-1.5 flex w-full items-center gap-1.5 text-left text-[11px] font-bold text-gray-400 transition hover:text-gray-600"
              >
                {detailsOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                {activeSections.length > 0 ? (
                  <span className="min-w-0 truncate">
                    {activeSections.length} {activeSections.length === 1 ? 'секция' : 'секций'} · {totalOnAttempt} вопр. · порог {passPercent}%
                  </span>
                ) : (
                  <span className="min-w-0 truncate">Вопросов: {exam.questionCount} (формат без секций)</span>
                )}
              </button>

              {/* Детали (свернуто по умолчанию): секции с пулами и минимумами + правила попыток */}
              {detailsOpen && (
                <div className="mt-2 space-y-1 rounded-xl bg-[#FAF6EC]/60 p-2.5">
                  {activeSections.map((s) => (
                    <div key={s.key} className="flex items-center gap-2 text-[11px] font-bold text-gray-600">
                      <span aria-hidden>{SECTION_ICONS[s.key] ?? '•'}</span>
                      <span className="min-w-0 flex-1 truncate">{s.title}</span>
                      <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-gray-500">
                        {Math.min(s.pick, s.poolSize)} из {s.poolSize}
                      </span>
                      <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-black text-teal-600">мин. {s.minCorrect}</span>
                    </div>
                  ))}
                  <p className="pt-0.5 text-[10px] font-semibold text-gray-400">
                    Попытки: 1-я и 2-я сразу, 3-я через час, далее раз в 6 часов. Сдал — пересдача всегда открыта.
                  </p>
                </div>
              )}

              {/* Строка 3: допуск + кнопка старта в один ряд */}
              <div className="mt-2 flex items-center gap-2">
                {adm.eligible ? (
                  <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-emerald-600">Допуск получен</span>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-rose-500" title={`Сначала сдайте «${adm.prevLevelLabel || 'предыдущий'}»`}>
                    Допуск не получен — сдайте «{adm.prevLevelLabel || 'предыдущий'}»
                  </span>
                )}
                <Button
                  onClick={() => setRunningExamId(exam.id)}
                  disabled={totalOnAttempt === 0}
                  className="h-9 shrink-0 rounded-full bg-teal-500 px-4 text-xs font-black text-white hover:bg-teal-600 disabled:opacity-40"
                >
                  Начать экзамен
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Подтверждение удаления */}
      <AlertDialog open={Boolean(deleteExamId)} onOpenChange={(v) => !v && setDeleteExamId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить экзамен?</AlertDialogTitle>
            <AlertDialogDescription>
              Экзамен исчезнет из списка, а вместе с ним — вся история попыток учеников. Действие необратимо.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => void deleteExam()} className="bg-red-500 hover:bg-red-600">
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Редактор экзамена (создание/правка) */}
      <ExamEditor
        open={editorOpen}
        onClose={(saved) => {
          setEditorOpen(false)
          if (saved) load()
        }}
        language={language}
        examId={editorExamId}
      />
    </div>
  )
}
