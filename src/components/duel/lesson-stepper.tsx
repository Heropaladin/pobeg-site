'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { QuestionCard } from './question-card'
import { RichTextEditor } from './rich-text-editor'
import { speak } from '@/lib/speech'
import { playQuestionAudio, playWordAudio, stopQuestionAudio } from '@/lib/question-audio'
import { api } from '@/lib/api'
import { applyServerStats, BUN_STREAK_AT, bunKind, localDayKey, localTzOffset, usePlayer, type BunDto } from '@/lib/player'
import { queueStudyDay } from '@/lib/study-day-queue'
import { useToast } from '@/hooks/use-toast'
import {
  evaluateTextAnswer,
  evaluateTextAnswerWithRequirements,
  normalizeAnswer,
  textRequirementsOf,
  type AnswerEvaluation,
  type AnswerEvaluationWithRequirements,
} from '@/lib/answer-match'
import { formatAnswer } from '@/lib/utils'
import { sfx } from '@/lib/sound'
import { updateBugContext } from '@/lib/bug-context'
import { sanitizeRichHtml } from '@/lib/rich-text'
import { hasGateBlocks } from '@/lib/lesson-content'
import { StepBlocksView } from './blocks-view'
import { useEnterAction } from '@/hooks/use-enter-action'
import {
  createLessonProgressStore,
  loadLocalLessonProgress,
  persistStepProgress,
  type LessonProgressStore,
  type StoredStepProgress,
} from '@/lib/lesson-progress'
import type {
  IntroBody,
  LessonExample,
  LessonStepItem,
  QuestionItem,
  QuizBody,
  QuizQuestion,
  QuizRule,
  TheoryBody,
  TheorySection,
  UnitDetail,
  VocabTestBody,
  VocabWord,
  VocabularyBody,
  WordItem,
} from '@/lib/types'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Eraser, Globe, GraduationCap, Italic, Link2, Loader2, Music, Pencil, Plus, Save, Strikethrough, Trash2, Underline, Undo2, Volume2, X, Zap, Bold, Palette } from 'lucide-react'
import { makeVocabQuestion, pluralRu, shuffleArr, splitTranslations, type VocabQ, type VocabQKind } from '@/lib/vocab-quiz'

// Русские окончания для подсказок теста слов — берутся из общих хелперов vocab-quiz

interface LessonStepperProps {
  unit: UnitDetail
  onStartPractice: (courseId: string, unitId: string) => void
  // Инлайн-правка ПРЯМО поверх юнита (god-режим): страница выглядит как обычно,
  // но у каждого блока появляется ✏️ — правь текст, слова, подсказки, жирность/
  // курсив/заливку/цвет прямо на месте. После сохранения вызывается onUnitChanged —
  // родитель перечитает юнит с сервера.
  edit?: boolean
  onUnitChanged?: () => void
  // Навигация с экрана завершения урока: «К меню юнитов» и «Следующий юнит»
  onBack?: () => void
  onOpenUnit?: (unitId: string) => void
  nextUnitId?: string | null
}

const STEP_KIND_META: Record<LessonStepItem['kind'], { label: string; icon: string }> = {
  INTRO: { label: 'Обзор', icon: '🎯' },
  THEORY: { label: 'Теория', icon: '📘' },
  QUIZ: { label: 'Проверка', icon: '✏️' },
  VOCABULARY: { label: 'Вокабуляр', icon: '📖' },
  VOCAB_TEST: { label: 'Слова', icon: '🔤' },
  BLOCKS: { label: 'Страница', icon: '📄' },
}

// Фрагменты в **двойных звёздочках** → жирный текст
function RichText({ text }: { text: string }) {
  const parts = text.split('**')
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-black text-gray-900">
            {p}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

// Тапабельный пример: играет файл автора (audioUrl), без файла — синтез речи
function ExampleLine({
  text,
  translation,
  audioUrl,
  speechLang,
  speechRate,
  size = 'md',
}: {
  text: string
  translation?: string
  audioUrl?: string
  speechLang: string
  speechRate: number
  size?: 'md' | 'sm'
}) {
  return (
    <li className="flex items-start gap-1.5">
      <button
        type="button"
        onClick={() => playQuestionAudio({ audioUrl, audioText: text }, speechLang, speechRate)}
        className={`text-left font-bold text-gray-800 transition hover:text-teal-600 ${size === 'sm' ? 'text-sm' : 'text-base'}`}
        aria-label={`Прослушать: ${text}`}
      >
        {text}
      </button>
      {audioUrl && <Music className="mt-1 h-3 w-3 shrink-0 text-teal-500" aria-hidden />}
      {translation && <span className={`text-gray-400 ${size === 'sm' ? 'text-xs' : 'text-sm'}`}>— {translation}</span>}
    </li>
  )
}

// ─── Рендер теории ────────────────────────────────────────────────────────────

function TheoryView({ body, speechLang, speechRate }: { body: TheoryBody; speechLang: string; speechRate: number }) {
  const html = body.html ? sanitizeRichHtml(body.html) : ''
  const examples = body.examples ?? []
  return (
    <div className="space-y-4">
      {/* Word-подобный текст шага (rich-text редактор мастера) */}
      {html && (
        <div
          className="rich-view rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}

      {/* Тапабельные примеры с озвучкой */}
      {examples.length > 0 && (
        <ul className="space-y-1 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
          {examples.map((ex, i) => (
            <ExampleLine key={i} text={ex.text} translation={ex.translation} audioUrl={ex.audioUrl} speechLang={speechLang} speechRate={speechRate} />
          ))}
        </ul>
      )}

      {body.sections?.map((section: TheorySection, si) => (
        <div key={si} className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
          {section.heading && (
            <h3 className="mb-2 flex items-center gap-2 text-base font-black text-teal-700">
              <span className="inline-block h-2 w-2 rounded-full bg-teal-400" aria-hidden />
              {section.heading}
            </h3>
          )}

          {section.paragraphs?.map((p, i) => (
            <p key={i} className="mb-2 text-sm leading-relaxed text-gray-700 sm:text-base">
              {/* Абзац из инлайн-редактора может быть HTML (курсив/заливка/цвет);
                  старые тексты — с **жирным** через звёздочки */}
              {/<[a-z][\s\S]*>/i.test(p) ? (
                <span className="rich-view" dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(p) }} />
              ) : (
                <RichText text={p} />
              )}
            </p>
          ))}

          {section.bullets && (
            <ul className="space-y-3">
              {section.bullets.map((b, i) => (
                <li key={i} className="rounded-2xl bg-orange-50/50 p-3">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="rounded-lg bg-teal-500 px-2.5 py-0.5 font-mono text-sm font-black text-white">{b.lead}</span>
                    <span className="text-sm text-gray-700 sm:text-base">{b.text}</span>
                  </div>
                  {b.examples && b.examples.length > 0 && (
                    <ul className="mt-2 space-y-1 border-l-2 border-teal-200 pl-3">
                      {b.examples.map((ex, i) => (
                        <ExampleLine key={i} text={ex.text} translation={ex.translation} audioUrl={ex.audioUrl} speechLang={speechLang} speechRate={speechRate} size="sm" />
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}

          {section.examples && section.examples.length > 0 && (
            <ul className="mt-2 space-y-1 border-l-2 border-orange-200 pl-3">
              {section.examples.map((ex, i) => (
                <ExampleLine key={i} text={ex.text} translation={ex.translation} audioUrl={ex.audioUrl} speechLang={speechLang} speechRate={speechRate} />
              ))}
            </ul>
          )}

          {section.table && (
            <div className="mt-3 overflow-x-auto rounded-2xl ring-1 ring-orange-100">
              <table className="w-full min-w-[420px] border-collapse text-sm">
                <thead>
                  <tr className="bg-teal-50/80">
                    {section.table.headers.map((h, i) => (
                      <th key={i} className="px-3 py-2 text-left text-xs font-black uppercase tracking-wide text-teal-700">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.table.rows.map((row, ri) => (
                    <tr key={ri} className={ri % 2 === 1 ? 'bg-orange-50/30' : 'bg-white'}>
                      {row.map((cell, ci) => (
                        <td key={ci} className={`px-3 py-2 align-top ${ci === 0 ? 'font-bold text-gray-800' : 'text-gray-700'}`}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section.callout && (
            <div className="mt-3 rounded-2xl border-l-4 border-orange-400 bg-orange-50/60 p-3">
              {section.callout.title && <div className="text-sm font-black text-orange-600">{section.callout.title}:</div>}
              <div className="text-sm italic text-gray-700">{section.callout.text}</div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Обзор: два раскрывающихся блока-кнопки, чтобы не грузить страницу стеной текста ─────

function IntroView({ body }: { body: IntroBody }) {
  const [open, setOpen] = useState({ learn: false, apply: false })
  const objectives = body.objectives ?? []
  const applications = body.applications ?? []

  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
      <p className="mb-3 text-sm font-semibold text-gray-500">
        Нажмите на кнопку — список раскроется. Так на экране только то, что вам сейчас нужно.
      </p>

      {objectives.length > 0 && (
        <div className="mb-2.5">
          <button
            type="button"
            onClick={() => setOpen((o) => ({ ...o, learn: !o.learn }))}
            aria-expanded={open.learn}
            className="flex w-full items-center gap-3 rounded-2xl border-2 border-teal-100 bg-teal-50/50 px-4 py-3.5 font-black text-teal-700 transition hover:border-teal-300 hover:bg-teal-50"
          >
            <span className="text-xl" aria-hidden>
              🎓
            </span>
            <span className="flex-1 text-left">Чему вы научитесь</span>
            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-black text-teal-600">{objectives.length}</span>
            <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open.learn ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {open.learn && (
            <ul className="mt-2.5 space-y-2">
              {objectives.map((o, i) => (
                <li key={i} className="flex items-start gap-2.5 rounded-2xl bg-teal-50/50 p-3">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-teal-500 text-white" aria-hidden>
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-sm leading-snug text-gray-700 sm:text-base">{o}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {applications.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setOpen((o) => ({ ...o, apply: !o.apply }))}
            aria-expanded={open.apply}
            className="flex w-full items-center gap-3 rounded-2xl border-2 border-orange-100 bg-orange-50/50 px-4 py-3.5 font-black text-orange-600 transition hover:border-orange-300 hover:bg-orange-50"
          >
            <span className="text-xl" aria-hidden>
              🌍
            </span>
            <span className="flex-1 text-left">Где применить эти знания</span>
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-black text-orange-600">{applications.length}</span>
            <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open.apply ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {open.apply && (
            <ul className="mt-2.5 space-y-2">
              {applications.map((a, i) => (
                <li key={i} className="flex items-start gap-2.5 rounded-2xl bg-orange-50/60 p-3">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-orange-400 text-white" aria-hidden>
                    <Globe className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-sm leading-snug text-gray-700 sm:text-base">{a}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Вокабулярный шаг ─────────────────────────────────────────────────────────

function VocabularyView({ body, unit }: { body: VocabularyBody; unit: UnitDetail }) {
  const settings = usePlayer((s) => s.settings)
  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-orange-100 text-2xl" aria-hidden>
            📖
          </span>
          <div>
            <h2 className="text-lg font-black text-gray-900">Слова и фразы юнита ({unit.words.length})</h2>
            <p className="text-xs text-gray-400">{body.intro || 'Нажмите 🔊, чтобы прослушать'}</p>
          </div>
        </div>
        <div className="max-h-96 space-y-2 overflow-y-auto rounded-3xl bg-orange-50/30 p-3">
          {unit.words.map((w) => (
            <div key={w.id} className="flex items-start gap-3 rounded-2xl bg-white p-2 transition hover:bg-orange-50/60">
              <button
                type="button"
                onClick={() => playWordAudio(w, unit.course.speechLang, settings.speechRate)}
                aria-label={`Прослушать ${w.term}`}
                className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-100 text-teal-600 transition hover:bg-teal-500 hover:text-white active:scale-95"
              >
                <Volume2 className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-black text-gray-900">{w.term}</span>
                  {w.audioUrl && (
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-600" title="Озвучено голосом автора курса">
                      🎧 голос
                    </span>
                  )}
                </div>
                {/* Варианты перевода хранятся через «|» — показываем через запятую */}
                <div className="text-sm font-bold text-teal-700">{translationsOf(w).join(', ')}</div>
                {w.example && <div className="mt-0.5 text-xs italic text-gray-400">{w.example}</div>}
              </div>
            </div>
          ))}
          {unit.words.length === 0 && (
            <p className="p-2 text-sm text-gray-400">В юните пока нет слов — добавьте их во вкладке «Редактор».</p>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Шаг «Тест: слова юнита» — учим слова ДО заданий ────────────────────────
// Элементар не может знать слова, которые мы просим вставить в упражнениях.
// Сначала — карточки со словами (с озвучкой), затем тест-очередь в трёх
// форматах (выбор перевода, ввод по-английски, ввод по-русски).
// МЕХАНИКА ПЕНАЛЬТИ (анки-стиль): обязательная часть — 30 слов. Ошибся —
// ошибённое слово вернётся через 30 СЕКУНД (таймер), а в конец очереди
// добавляется 1 НОВОЕ слово из списка (31-е, 32-е…). Каждое ошибённое слово
// сразу попадает в «Работу над ошибками» и покидает её после 3 верных
// ответов подряд. Если обязательные слова уже закончились, а 30-секундные
// таймеры ещё не вышли — все неотвеченные слова выдаются в конце сразу,
// по очереди. Варианты перевода равнозначны: «cold» — холод или холодно,
// засчитывается любой.

// Слово теста: как VocabWord, плюс данные для «работы над ошибками»
type VocabTestWord = VocabWord & { transcription?: string; example?: string }

// Вопрос теста + id слова (для учёта освоенных слов юнита «43/72»)
interface VocabTestQ extends VocabQ {
  wordId?: string
  transcription?: string
  example?: string
}

const VOCAB_BASE_SIZE = 30 // обязательная часть теста (минимум 30 слов)
const VOCAB_RETRY_DELAY_MS = 30_000 // ошибка → слово вернётся через 30 секунд (анки)

interface VocabTestProps {
  body: VocabTestBody
  unit: UnitDetail
  speechLang: string
  speechRate: number
  onFinish: (correct: number, total: number, extra: { correctWordIds: string[]; wrongCount: number }) => void
  /** Персистентный прогресс шага: возврат к шагу не сбрасывает пройденное */
  progress?: QuizProgressBinding
}

// Связка legacy-тестов (QUIZ / адаптивный / VOCAB_TEST) с персистентным прогрессом
// шага: решённые вопросы (solvedTasks) и счётчики (quizAnswered/quizCorrect) живут
// в LessonProgress — «К следующему шагу» → «Назад» ВОССТАНАВЛИВАЕТ пройденное,
// а не заставляет отвечать заново (жалоба игрока на сброс прогресса)
interface QuizProgressBinding {
  store: LessonProgressStore
  stepId: string
  persist: (data: StoredStepProgress) => void
}

// Прочитать сохранённый прогресс legacy-теста шага (пустой — если связки нет)
function readQuizResume(progress?: QuizProgressBinding): { solved: Set<string>; answered: number; correct: number } {
  if (!progress) return { solved: new Set(), answered: 0, correct: 0 }
  const d = progress.store.getStep(progress.stepId)
  return {
    solved: new Set((d?.solvedTasks ?? []).filter(Boolean)),
    answered: Math.max(0, Math.floor(Number(d?.quizAnswered) || 0)),
    correct: Math.max(0, Math.floor(Number(d?.quizCorrect) || 0)),
  }
}

// Записать ответ на вопрос/слово в персистентный прогресс шага (вызывается из settle)
function writeQuizAnswer(
  progress: QuizProgressBinding | undefined,
  taskId: string | undefined,
  isCorrect: boolean,
): void {
  if (!progress) return
  const prev = progress.store.getStep(progress.stepId)
  const solved = new Set(prev.solvedTasks ?? [])
  if (isCorrect && taskId) solved.add(taskId)
  progress.persist({
    ...prev,
    solvedTasks: [...solved],
    quizAnswered: Math.max(0, Math.floor(Number(prev.quizAnswered) || 0)) + 1,
    quizCorrect: Math.max(0, Math.floor(Number(prev.quizCorrect) || 0)) + (isCorrect ? 1 : 0),
  })
}

// Равнозначные переводы хранятся в одной строке через «|» («готовить|варить») —
// разворачиваем в список. Ничего не потеряли — вернём хотя бы пустую строку.
function translationsOf(word: WordItem): string[] {
  return splitTranslations(word.translation)
}

function VocabTestView({ body, unit, speechLang, speechRate, onFinish, progress }: VocabTestProps) {
  const settings = usePlayer((s) => s.settings)
  const addWordMistake = usePlayer((s) => s.addWordMistake)
  const markWordCorrect = usePlayer((s) => s.markWordCorrect)
  // Слова берём из таблицы Word юнита (kind=WORD): правка в редакторе сразу
  // видна в тесте. PHRASE-карточки («She's eating an apple.») и ПРЕДЛОЖЕНИЯ
  // (kind=QUESTION — папка «Вопросы курса») в тест слов НЕ идут: словарь —
  // только слова (запрос учителя о разделении слов и предложений).
  // Если в юните ещё нет слов-строк (старые юниты) — откатываемся на слова,
  // вшитые в шаг урока при создании.
  const fromUnitWords: VocabTestWord[] = unit.words
    .filter((w) => w.kind === 'WORD' || w.kind === 'PHRASE')
    .map((w) => ({ id: w.id, term: w.term, translations: translationsOf(w), transcription: w.transcription, example: w.example }))
    .filter((w) => w.term && w.translations.some(Boolean))
  const words: VocabTestWord[] = fromUnitWords.length > 0 ? fromUnitWords : (body.words ?? [])
  // Таймеры повторов (анки): слово → момент, когда оно вернётся в очередь
  const retries = useRef<Map<string, { word: VocabTestWord; dueAt: number }>>(new Map())
  // «Остальные слова» списка (после обязательной тридцатки) — state, потому что
  // их количество показывается на choice/done-экранах. Это же — резерв пенальти:
  // за каждую ошибку в конец очереди добавляется 1 НОВОЕ слово (31-е, 32-е…).
  const penaltyPool = useRef<VocabTestWord[]>([])
  const translationsPool = useRef<string[]>([])
  const prevKindByTerm = useRef<Map<string, VocabQKind>>(new Map())

  // ── Возврат к шагу: восстанавливаем пройденное («Следующий шаг» → «Назад» не сбрасывает) ──
  const [resume] = useState(() => readQuizResume(progress))
  const mandatoryCount = Math.min(VOCAB_BASE_SIZE, words.length)
  const resumedToChoice = resume.answered > 0 && resume.solved.size >= mandatoryCount
  // Одноразовая сборка возобновлённой очереди (без обращения к refs в рендере):
  // в очереди только ещё НЕ решённые слова, хвост — резерв пенальти
  const [resumeInit] = useState(() => {
    const empty = { queue: [] as VocabTestQ[], penalty: [] as VocabTestWord[] }
    if (resume.answered === 0 && resume.solved.size === 0) return empty
    if (resumedToChoice) return empty
    const translations = Array.from(new Set(words.flatMap((w) => w.translations)))
    const rest = shuffleArr(words.filter((w) => !w.id || !resume.solved.has(w.id)))
    const base = rest.slice(0, Math.max(1, mandatoryCount - resume.solved.size))
    return {
      queue: base.map(
        (w) =>
          ({
            ...makeVocabQuestion(w, undefined, translations),
            wordId: w.id,
            transcription: w.transcription,
            example: w.example,
          }) as VocabTestQ,
      ),
      penalty: rest.slice(base.length),
    }
  })

  // Вопрос по слову (формат отличается от прошлого) + данные для «работы над ошибками»
  const makeQueueItem = (w: VocabTestWord): VocabTestQ => ({
    ...makeVocabQuestion(w, prevKindByTerm.current.get(w.term), translationsPool.current),
    wordId: w.id,
    transcription: w.transcription,
    example: w.example,
  })

  // stage: study → test (обязательные 30) → choice (выбор: доучить остальные или идти дальше) → done
  const [stage, setStage] = useState<'study' | 'test' | 'choice' | 'done'>(() => {
    if (resume.answered === 0 && resume.solved.size === 0) return 'study'
    return resumedToChoice ? 'choice' : 'test'
  })
  // phase: mandatory — обязательная тридцатка, extended — «остальные слова» по выбору ученика
  const [phase, setPhase] = useState<'mandatory' | 'extended'>('mandatory')
  const [qPhase, setQPhase] = useState<'answering' | 'revealed'>('answering')
  const [queue, setQueue] = useState<VocabTestQ[]>(resumeInit.queue)
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<QuizRevealData | null>(null)
  const [totalCorrect, setTotalCorrect] = useState(resume.correct)
  const [totalAnswered, setTotalAnswered] = useState(resume.answered)
  const [seenCount, setSeenCount] = useState(resume.solved.size) // уникальных слов встречено в тесте
  const [mandatorySize, setMandatorySize] = useState(mandatoryCount)
  const [pendingRetries, setPendingRetries] = useState(0) // слов ждут своего 30-секундного таймера
  const [remainingWords, setRemainingWords] = useState<VocabTestWord[]>(() =>
    resumedToChoice ? words.filter((w) => !w.id || !resume.solved.has(w.id)) : [],
  )
  const correctTerms = useRef<Set<string>>(new Set())
  const correctWordIds = useRef<Set<string>>(new Set())
  const wrongCountRef = useRef(0)

  // Возобновлённая сессия: словарь переводов + резерв пенальти — заполняем refs
  // в ЭФФЕКТЕ (не в рендере): дальше их читают makeQueueItem/applyPenalty
  useEffect(() => {
    if (resume.answered === 0 && resume.solved.size === 0) return
    translationsPool.current = Array.from(new Set(words.flatMap((w) => w.translations)))
    penaltyPool.current = resumeInit.penalty
    // Один раз при монтировании шага
  }, [])

  const soundOn = settings.sound
  const q = queue[index]

  // Контекст баг-репорта (тест слов юнита): слово и вопрос — на кнопке «🐞».
  // Эффект стоит ДО ранних возвратов (rules-of-hooks), queue/index — state выше
  useEffect(() => {
    const cur = queue[index]
    if (!cur) return
    updateBugContext({ taskTitle: `Слова юнита: ${unit.title}`, prompt: cur.prompt })
  }, [queue, index, unit.title])

  // Очередь из списка слов: перемешиваем и делаем вопросы
  const makeQueue = (list: VocabTestWord[]) => shuffleArr(list).map(makeQueueItem)

  const startTest = () => {
    correctTerms.current = new Set()
    correctWordIds.current = new Set()
    wrongCountRef.current = 0
    retries.current = new Map()
    setPendingRetries(0)
    prevKindByTerm.current = new Map()
    translationsPool.current = Array.from(new Set(words.flatMap((w) => w.translations)))
    const shuffled = shuffleArr(words)
    const base = shuffled.slice(0, Math.min(VOCAB_BASE_SIZE, shuffled.length))
    const rest = shuffled.slice(base.length)
    penaltyPool.current = [...rest] // резерв пенальти: за ошибку — 1 новое слово
    setRemainingWords(rest)
    setMandatorySize(base.length)
    setPhase('mandatory')
    setQueue(makeQueue(base))
    setIndex(0)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
    setTotalCorrect(0)
    setTotalAnswered(0)
    setSeenCount(0)
    setStage('test')
    if (soundOn) sfx.start()
  }

  // Выбор на choice-экране: доучить остальные слова списка (после обязательной тридцатки)
  const startExtended = () => {
    setPhase('extended')
    penaltyPool.current = [] // список уже весь в очереди — пенальти больше не добавляет
    setQueue(makeQueue(remainingWords))
    setIndex(0)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
    setStage('test')
    if (soundOn) sfx.start()
  }

  // ── Пенальти за ошибку (анки-механика) ──
  // 1) Ошибённое слово вернётся через 30 секунд (таймер);
  // 2) в конец очереди добавляется 1 НОВОЕ слово из списка (31-е, 32-е…).
  const applyPenalty = (missed: VocabTestQ) => {
    const word = words.find((w) => w.term === missed.term)
    if (word && !retries.current.has(missed.term)) {
      retries.current.set(missed.term, { word, dueAt: Date.now() + VOCAB_RETRY_DELAY_MS })
      setPendingRetries(retries.current.size)
    }
    const next = penaltyPool.current.shift()
    if (next) setQueue((prev) => [...prev, makeQueueItem(next)])
  }

  // Тик таймера: слово «дозрело» — возвращаем в конец очереди, пока ученик
  // отвечает на другие слова. Если очередь исчерпана раньше таймеров — слова
  // всё равно будут выданы в конце (см. next): ждать некому.
  useEffect(() => {
    if (stage !== 'test') return
    const int = setInterval(() => {
      if (retries.current.size === 0) return
      const now = Date.now()
      const due = [...retries.current.entries()]
        .filter(([, r]) => r.dueAt <= now)
        .sort((a, b) => a[1].dueAt - b[1].dueAt)
      if (due.length === 0) return
      const items = due.map(([term, r]) => {
        retries.current.delete(term)
        return makeQueueItem(r.word)
      })
      setQueue((prev) => [...prev, ...items])
      setPendingRetries(retries.current.size)
    }, 500)
    return () => clearInterval(int)
  }, [stage])

  const settle = (isCorrect: boolean, answer: string, evaluation: AnswerEvaluation | null = null) => {
    if (qPhase !== 'answering' || !q) return
    setReveal({
      correct: isCorrect,
      strict: evaluation ? evaluation.strict : true,
      answer: q.answer,
      explanation: `${q.term} — ${q.translations.join(', ')}`,
      typed: answer,
      evaluation,
    })
    setQPhase('revealed')
    setTotalAnswered((n) => n + 1)
    const seenBefore = prevKindByTerm.current.has(q.term)
    prevKindByTerm.current.set(q.term, q.kind)
    if (!seenBefore) setSeenCount((n) => n + 1)
    if (isCorrect) {
      setTotalCorrect((n) => n + 1)
      correctTerms.current.add(q.term)
      if (q.wordId) correctWordIds.current.add(q.wordId)
      // 3 верных ответа подряд → слово уходит из «работы над ошибками»
      markWordCorrect(q.term)
    } else {
      wrongCountRef.current += 1
      // Слово попадает в «работу над ошибками» сразу и независимо от того,
      // как будет отвечен повтор (требование механики)
      addWordMistake({
        term: q.term,
        translation: q.translations.join('|'),
        transcription: q.transcription,
        example: q.example,
        unitId: unit.id,
        unitTitle: unit.title,
      })
      applyPenalty(q)
    }
    // Прогресс шага: слово отвечено — сохраняем (возврат к шагу не задаст его заново)
    writeQuizAnswer(progress, q.wordId, isCorrect)
    if (soundOn) (isCorrect ? sfx.correct : sfx.wrong)()
  }

  // Извлечь повторы: dueOnly=true — только дозревшие (30 сек вышли), иначе все оставшиеся
  const takeRetries = (all: boolean): VocabTestQ[] => {
    if (retries.current.size === 0) return []
    const now = Date.now()
    const entries = [...retries.current.entries()]
      .filter(([, r]) => all || r.dueAt <= now)
      .sort((a, b) => a[1].dueAt - b[1].dueAt)
    const items = entries.map(([term, r]) => {
      retries.current.delete(term)
      return makeQueueItem(r.word)
    })
    setPendingRetries(retries.current.size)
    return items
  }

  const next = () => {
    let extra = takeRetries(false) // дозревшие — возвращаются, как и обещал таймер
    let nextQueue = extra.length > 0 ? [...queue, ...extra] : queue
    if (index + 1 >= nextQueue.length && retries.current.size > 0) {
      // Обязательные слова закончились, а 30-секундные таймеры ещё идут —
      // выдаём все неотвеченные слова сразу, по очереди (в конце теста таймер не важен)
      extra = [...extra, ...takeRetries(true)]
      nextQueue = [...queue, ...extra]
    }
    if (extra.length > 0) setQueue(nextQueue)
    if (index + 1 < nextQueue.length) {
      setIndex((i) => i + 1)
      setQPhase('answering')
      setSelected(null)
      setTyped('')
      setReveal(null)
      return
    }
    // Очередь исчерпана и таймерных слов больше нет — часть теста завершена
    const extra2 = { correctWordIds: [...correctWordIds.current], wrongCount: wrongCountRef.current }
    if (phase === 'mandatory') {
      // Обязательная тридцатка закрыта: шаг засчитан — дальше выбор ученика
      setStage('choice')
      onFinish(totalCorrect, totalAnswered, extra2)
    } else {
      // Доучены остальные слова — весь список освоен
      setStage('done')
      onFinish(totalCorrect, totalAnswered, extra2)
    }
    if (soundOn) sfx.finish()
  }

  // Enter жмёт «Далее» на экране результата — без мышки
  useEnterAction(qPhase === 'revealed' && Boolean(reveal), next)

  if (words.length === 0) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-center text-sm text-gray-500">
        Для теста пока нет слов.
      </div>
    )
  }

  // ── Этап 1: изучение слов ──
  if (stage === 'study') {
    return (
      <div className="space-y-3">
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-1 flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-teal-100 text-2xl" aria-hidden>
              🔤
            </span>
            <div>
              <h2 className="text-lg font-black text-gray-900">Слова юнита ({words.length})</h2>
              <p className="text-xs text-gray-400">
                Они понадобятся в заданиях — познакомьтесь с ними до проверки. Нажмите на слово, чтобы прослушать.
              </p>
            </div>
          </div>
          {body.intro && <p className="mt-2 rounded-2xl bg-teal-50/70 p-3 text-sm font-semibold text-teal-800">{body.intro}</p>}

          <div className="nice-scroll mt-3 max-h-96 space-y-1.5 overflow-y-auto rounded-2xl bg-orange-50/30 p-3">
            {words.map((w) => (
              <div key={w.term} className="flex items-start gap-2 rounded-xl bg-white p-2 transition hover:bg-orange-50/60">
                <button
                  type="button"
                  onClick={() => speak(w.term, speechLang, speechRate)}
                  aria-label={`Прослушать: ${w.term}`}
                  className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-100 text-teal-600 transition hover:bg-teal-500 hover:text-white active:scale-95"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
                <div className="min-w-0 flex-1">
                  <span className="font-black text-gray-900">{w.term}</span>
                  <span className="ml-2 text-sm font-bold text-teal-700">{w.translations.join(', ')}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <Button
          onClick={startTest}
          className="h-12 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
        >
          Пройти тест: {Math.min(VOCAB_BASE_SIZE, words.length)} {pluralRu(Math.min(VOCAB_BASE_SIZE, words.length), 'обязательное слово', 'обязательных слова', 'обязательных слов')} →
        </Button>
      </div>
    )
  }

  // ── Этап выбора: обязательная часть пройдена — доучить остальные или идти дальше ──
  if (stage === 'choice') {
    const pct = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : 0
    const rest = remainingWords.length
    return (
      <div className="rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-sm">
        <div className="text-5xl" aria-hidden>
          🎓
        </div>
        <h3 className="mt-2 text-xl font-black text-gray-900">Обязательные слова пройдены!</h3>
        <p className="mt-1 font-bold text-gray-600">
          Выучено слов: {mandatorySize} · верных ответов: {totalCorrect} из {totalAnswered} ({pct}%)
        </p>
        {rest > 0 ? (
          <p className="mt-2 text-sm font-semibold text-gray-500">
            В списке ещё {rest} {pluralRu(rest, 'слово', 'слова', 'слов')} — они тоже встречаются в заданиях и в игре «броуГалли». Доучите их сейчас или вернитесь к этому шагу позже.
          </p>
        ) : (
          <p className="mt-2 text-sm font-semibold text-gray-500">Это были все слова списка — отлично!</p>
        )}
        <div className="mt-4 flex flex-col gap-2">
          {rest > 0 && (
            <Button
              onClick={startExtended}
              className="h-12 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
            >
              Выучить остальные {rest} {pluralRu(rest, 'слово', 'слова', 'слов')} →
            </Button>
          )}
          <Button
            onClick={() => setStage('done')}
            variant="outline"
            className="h-12 w-full rounded-2xl font-black text-teal-700 hover:bg-teal-50"
          >
            Идти дальше по юниту
          </Button>
        </div>
      </div>
    )
  }

  // ── Этап завершения: весь список освоен или ученик выбрал идти дальше ──
  if (stage === 'done') {
    const pct = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : 0
    const rest = remainingWords.length
    const learnedAll = phase === 'extended' || rest === 0
    return (
      <div className="rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-sm">
        <div className="text-5xl" aria-hidden>
          {learnedAll ? '🎓' : '💪'}
        </div>
        <h3 className="mt-2 text-xl font-black text-gray-900">{learnedAll ? 'Все слова выучены!' : 'Обязательные слова пройдены!'}</h3>
        <p className="mt-1 font-bold text-gray-600">
          Слов пройдено: {seenCount} из {words.length}
        </p>
        <p className="mt-1 text-sm text-gray-400">Всего ответов: {totalAnswered}, верных: {totalCorrect} ({pct}%)</p>
        {learnedAll ? (
          <p className="mt-2 text-sm font-semibold text-teal-700">Теперь эти слова встретятся в заданиях юнита.</p>
        ) : (
          <p className="mt-2 text-sm font-semibold text-teal-700">
            Идите дальше по юниту. Остальные {rest} {pluralRu(rest, 'слово', 'слова', 'слов')} можно доучить позже — вернитесь к шагу «Слова».
          </p>
        )}
      </div>
    )
  }

  // ── Этап теста: очередь закрывается только безошибочными ответами ──
  if (!q) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-center text-sm text-gray-500">
        Для теста пока нет вопросов.
      </div>
    )
  }

  // Вопрос для карточки: у VOCAB_TEST нет требований к минимуму — просто слово/перевод
  const quizQuestion: QuizQuestion = {
    id: q.key,
    type: q.kind === 'EN_RU_CHOICE' ? 'MULTIPLE_CHOICE' : 'TEXT_INPUT',
    topic: 'VOCABULARY',
    prompt: q.prompt,
    options: q.options,
    audioText: q.term,
    speechLang,
    correctAnswer: q.answer,
    explanation: '',
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-2xl bg-teal-50/80 px-4 py-2 text-xs font-black text-teal-700">
        <span>
          {phase === 'mandatory' ? 'Обязательные слова' : 'Остальные слова'} · слово {index + 1} из {queue.length}
        </span>
        <span className="flex items-center gap-2">
          {pendingRetries > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-700" title="Слова с ошибкой вернутся через 30 секунд">
              ⏳ {pendingRetries} на повтор
            </span>
          )}
          <span>✓ {totalCorrect}</span>
        </span>
      </div>
      <p className="px-1 text-[11px] font-semibold text-gray-400">
        За ошибку слово вернётся через 30 секунд, а в конец очереди добавится 1 новое слово из списка. Все ошибённые слова попадают в «Работу над ошибками».
      </p>
      <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        <QuestionCard
          q={quizQuestion}
          phase={qPhase}
          selected={selected}
          typed={typed}
          revealedAnswer={reveal?.answer}
          onSelect={(option) => {
            if (qPhase !== 'answering') return
            setSelected(option)
            settle(option === q.answer, option)
          }}
          onTypedChange={setTyped}
          onSubmitTyped={() => {
            const ev = evaluateTextAnswer(typed, q.answer)
            settle(ev.correct, typed, ev)
          }}
          onReplay={() => speak(q.term, speechLang, speechRate)}
        />
        {qPhase === 'revealed' && reveal && (
          <QuizReveal
            reveal={reveal}
            nextLabel={index + 1 >= queue.length ? (phase === 'mandatory' ? 'Завершить обязательную часть' : 'Завершить тест') : 'Далее →'}
            onNext={next}
          />
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-xs font-bold text-gray-400">
          {index + 1}/{queue.length}
        </span>
        <Progress value={(index / queue.length) * 100} className="h-1.5 bg-orange-100 [&>div]:bg-orange-400" />
        <span className="shrink-0 text-xs font-bold text-teal-600">✓ {totalCorrect}</span>
      </div>
    </div>
  )
}

// ─── Шаг-проверка: лёгкий встроенный квиз ─────────────────────────────────────
// МЕХАНИКА ПЕНАЛЬТИ: за ошибку в конец очереди добавляются QUIZ_PENALTY_COUNT
// похожих вопросов (то же правило/та же тема юнита, но другие).

const QUIZ_PENALTY_COUNT = 5

interface LessonQuizProps {
  questions: QuizQuestion[]
  intro?: string
  // Пул похожих вопросов юнита (для пенальти за ошибку)
  similarPool?: QuizQuestion[]
  onFinish: (correct: number, total: number, wrong: number) => void
  /** Юнит-владелец: ошибки уходят в «Работу над ошибками» с его id */
  unitMeta?: { id: string; title: string }
  /** Персистентный прогресс шага: возврат к шагу не сбрасывает пройденное */
  progress?: QuizProgressBinding
}

function LessonQuiz({ questions, intro, similarPool, onFinish, unitMeta, progress }: LessonQuizProps) {
  const settings = usePlayer((s) => s.settings)
  const addMistakes = usePlayer((s) => s.addMistakes)
  const clearMistake = usePlayer((s) => s.clearMistake)
  // «Работа над ошибками»: ошибка вопроса юнита — запись с дедупом (одинаковый
  // вопрос 10 раз = одна запись со счётчиком), 3 верных подряд — исправлен
  const addQuizMistake = usePlayer((s) => s.addQuizMistake)
  const markQuizCorrect = usePlayer((s) => s.markQuizCorrect)
  // Очередь — state: за ошибку в неё дописываются похожие вопросы.
  // Возврат к шагу: уже решённые (solvedTasks) вопросы в очередь не попадают,
  // счётчики продолжаются с сохранённых — «Следующий шаг» → «Назад» не сбрасывает
  const [resume] = useState(() => readQuizResume(progress))
  const [queue, setQueue] = useState<QuizQuestion[]>(() => questions.filter((x) => !resume.solved.has(x.id)))
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<'answering' | 'revealed'>('answering')
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<QuizRevealData | null>(null)
  const [correctCount, setCorrectCount] = useState(resume.correct)
  const [wrongCount, setWrongCount] = useState(Math.max(0, resume.answered - resume.correct))
  // Все вопросы шага уже были решены (в прошлый заход) — сразу показываем результат
  const [finished, setFinished] = useState(
    () => questions.length > 0 && resume.answered > 0 && resume.solved.size >= questions.length,
  )

  const q = queue[index]
  const total = queue.length
  const soundOn = settings.sound

  // Контекст баг-репорта: репортим конкретный вопрос урока без отрыва —
  // на кнопке «🐞» уже юнит и текст вопроса
  useEffect(() => {
    updateBugContext({
      taskTitle: unitMeta ? `Урок: ${unitMeta.title}` : 'Урок · Проверка',
      prompt: q?.prompt ?? '',
    })
  }, [q?.prompt, unitMeta?.title])

  // Пенальти: ошибка → +5 похожих вопросов (то же правило → та же тема → любые) в конец очереди
  const appendSimilar = (wrongQ: QuizQuestion) => {
    const pool = similarPool ?? []
    if (pool.length === 0) return
    const used = new Set(queue.map((x) => x.id))
    const candidates = pool.filter((x) => !used.has(x.id))
    const sameRule = wrongQ.ruleTag ? shuffleArr(candidates.filter((x) => x.ruleTag && x.ruleTag === wrongQ.ruleTag)) : []
    const sameRuleIds = new Set(sameRule.map((x) => x.id))
    const sameTopic = shuffleArr(candidates.filter((x) => !sameRuleIds.has(x.id) && x.topic === wrongQ.topic))
    const sameTopicIds = new Set(sameTopic.map((x) => x.id))
    const rest = shuffleArr(candidates.filter((x) => !sameRuleIds.has(x.id) && !sameTopicIds.has(x.id)))
    const picked = [...sameRule, ...sameTopic, ...rest].slice(0, QUIZ_PENALTY_COUNT)
    if (picked.length > 0) setQueue((prev) => [...prev, ...picked])
  }

  const settle = (isCorrect: boolean, answer: string, evaluation: AnswerEvaluationWithRequirements | null = null) => {
    if (phase === 'revealed' || !q) return
    // Подсказка о требованиях (минимум слов / обязательные слова) — рядом с пояснением
    const explanation = [q.explanation ?? '', evaluation?.requirementHint].filter(Boolean).join(' ')
    setReveal({
      correct: isCorrect,
      strict: evaluation ? evaluation.strict : true,
      answer: q.correctAnswer ?? '',
      explanation,
      typed: answer,
      evaluation,
    })
    setPhase('revealed')
    if (isCorrect) {
      setCorrectCount((c) => c + 1)
      clearMistake(q.id)
      markQuizCorrect(q.prompt)
    } else {
      setWrongCount((w) => w + 1)
      addMistakes([{ qid: q.id, prompt: q.prompt, correct: q.correctAnswer ?? '', your: answer, topic: q.topic, at: Date.now() }])
      addQuizMistake({
        prompt: q.prompt,
        correct: q.correctAnswer ?? '',
        your: answer,
        topic: q.topic,
        unitId: unitMeta?.id,
        unitTitle: unitMeta?.title,
      })
      // Пенальти: в конец очереди добавляются похожие вопросы
      appendSimilar(q)
    }
    // Прогресс шага: вопрос отвечен — сохраняем (возврат к шагу не задаст его заново)
    writeQuizAnswer(progress, q.id, isCorrect)
    if (soundOn) (isCorrect ? sfx.correct : sfx.wrong)()
    stopQuestionAudio()
  }

  // Озвучка аудирования (если в проверку попали listening-вопросы)
  useEffect(() => {
    if (!q || q.type !== 'LISTENING' || phase !== 'answering') return
    const t = setTimeout(() => playQuestionAudio(q, q.speechLang, settings.speechRate), 350)
    return () => clearTimeout(t)
  }, [index])

  const next = () => {
    if (index + 1 >= total) {
      setFinished(true)
      onFinish(correctCount + 0, total, wrongCount)
      if (soundOn) sfx.finish()
    } else {
      setIndex((i) => i + 1)
      setPhase('answering')
      setSelected(null)
      setTyped('')
      setReveal(null)
    }
  }

  // Enter жмёт «Далее» на экране результата
  useEnterAction(phase === 'revealed' && Boolean(reveal), next)

  // Сначала «завершён» (восстановленный прогресс мог опустошить очередь), потом пустая очередь
  if (finished) {
    const doneTotal = Math.max(total, questions.length) // с пенальти или как в шаге
    const pct = doneTotal ? Math.round((correctCount / doneTotal) * 100) : 0
    return (
      <div className="rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-sm">
        <div className="text-5xl" aria-hidden>
          {pct >= 80 ? '🏆' : pct >= 50 ? '💪' : '📚'}
        </div>
        <h3 className="mt-2 text-xl font-black text-gray-900">Проверка пройдена!</h3>
        <p className="mt-1 font-bold text-gray-600">
          Верно {correctCount} из {doneTotal} ({pct}%)
        </p>
        <p className="mt-2 text-sm text-gray-400">{pct >= 80 ? 'Отлично — можно двигаться дальше!' : 'Ничего страшного: нажмите «Назад» и повторите шаги теории.'}</p>
      </div>
    )
  }

  if (!q) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-center text-sm text-gray-500">
        Для проверки пока нет вопросов.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {intro && index === 0 && phase === 'answering' && (
        <p className="rounded-2xl bg-teal-50/70 p-3 text-sm font-semibold text-teal-800">{intro}</p>
      )}
      <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        <QuestionCard
          q={q}
          phase={phase}
          selected={selected}
          typed={typed}
          revealedAnswer={reveal?.answer}
          onSelect={(option) => {
            if (phase !== 'answering') return
            setSelected(option)
            // Регистр/пунктуация не важны: эталон мог храниться в другом регистре
            // («I never eat breakfast.» vs «i never eat breakfast.») — верный ответ
            // больше не считается неправильным (как в duel-сервисе)
            settle(normalizeAnswer(option) === normalizeAnswer(q.correctAnswer ?? ''), option)
          }}
          onTypedChange={setTyped}
          onSubmitTyped={() => {
            // Проверка с требованиями учителя (минимум слов / обязательные слова);
            // у вопросов без требований textRequirementsOf вернёт undefined —
            // функция поведёт себя как обычная evaluateTextAnswer
            const ev = evaluateTextAnswerWithRequirements(typed, q.correctAnswer ?? '', textRequirementsOf(q))
            settle(ev.correct, typed, ev)
          }}
          onReplay={() => q.type === 'LISTENING' && playQuestionAudio(q, q.speechLang, settings.speechRate)}
        />
        {phase === 'revealed' && reveal && (
          <QuizReveal
            reveal={reveal}
            nextLabel={index + 1 >= total ? 'Завершить проверку' : 'Далее →'}
            onNext={next}
          />
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-xs font-bold text-gray-400">
          {index + 1}/{total}
        </span>
        <Progress value={(index / total) * 100} className="h-1.5 bg-orange-100 [&>div]:bg-orange-400" />
        <span className="shrink-0 text-xs font-bold text-teal-600">✓ {correctCount}</span>
      </div>
    </div>
  )
}

// ─── Шаг-проверка с адаптивным пулом: раунды по N вопросов ───────────────────
// Ученик отвечает на batchSize вопросов за раунд. Если в раунде есть ошибки —
// показываем правила, которые надо знать, и даём новый раунд из похожих, но
// других вопросов (приоритет — вопросы «слабых» правил). Раунд без ошибок
// завершает проверку.

// Эталон с вариантами через «|» показываем красиво: «I'm working или I am working»
// (formatAnswer живёт в '@/lib/utils' — общий для соло, дуэлей и урока)

// Данные результата вопроса: верность + мягкие расхождения (артикли, слова-маячки)
interface QuizRevealData {
  correct: boolean
  strict: boolean
  answer: string
  explanation: string
  typed: string
  evaluation: AnswerEvaluation | null
}

// Единый блок результата: строго верно / засчитано с подсветкой мелочей / ошибка.
// Мягкая засчитка: костяк предложения верный (предмет урока), расхождения —
// артикли и лишние слова-маячки. Они подсвечиваются волнистой линией и объясняются,
// но не роняют ответ — элементар не знает артиклей на этом этапе.
function QuizReveal({ reveal, nextLabel, onNext }: { reveal: QuizRevealData; nextLabel: string; onNext: () => void }) {
  const soft = reveal.correct && !reveal.strict && reveal.evaluation
  const typedWords = soft ? reveal.typed.split(/\s+/).filter(Boolean) : []
  return (
    <div className={`border-t p-4 ${reveal.correct ? 'border-teal-100 bg-teal-50/60' : 'border-orange-100 bg-orange-50/60'}`}>
      <div className={`font-black ${reveal.correct ? 'text-teal-700' : 'text-orange-600'}`}>
        {reveal.correct ? (soft ? '✓ Засчитано!' : '✓ Верно!') : `✗ Правильный ответ: ${formatAnswer(reveal.answer)}`}
      </div>

      {soft && (
        <div className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-[11px] font-black uppercase tracking-wide text-amber-600">
            Грамматика урока верная — мелочи подсвечены и не считаются ошибкой
          </div>
          <p className="mt-1.5 text-base font-bold leading-relaxed text-gray-800" aria-label="Ваш ответ с подсветкой мелких расхождений">
            {typedWords.map((w, i) => {
              const isSoft = reveal.evaluation?.softWordIndexes.includes(i) ?? false
              return (
                <span key={i}>
                  <span
                    className={
                      isSoft
                        ? 'rounded bg-amber-200/80 px-1 underline decoration-amber-500 decoration-wavy decoration-2 underline-offset-4'
                        : undefined
                    }
                  >
                    {w}
                  </span>{' '}
                </span>
              )
            })}
          </p>
          <ul className="mt-2 space-y-1">
            {reveal.evaluation?.issues.map((issue, i) => (
              <li key={i} className="text-xs font-semibold leading-snug text-amber-700">
                {issue.message}
              </li>
            ))}
          </ul>
          {reveal.evaluation?.matched && (
            <div className="mt-1.5 text-xs font-bold text-gray-500">В учебнике: {reveal.evaluation.matched}</div>
          )}
        </div>
      )}

      {reveal.explanation && <div className="mt-1 text-sm text-gray-600">{reveal.explanation}</div>}
      <div className="mt-3 text-center">
        <Button onClick={onNext} className="h-11 w-full max-w-xs rounded-full bg-teal-500 font-black hover:bg-teal-600">
          {nextLabel}
        </Button>
      </div>
    </div>
  )
}

// Русское склонение существительного после числа и перемешивание переехали
// в '@/lib/vocab-quiz' — общий для теста слов и «работы над ошибками»

/**
 * Составление раунда из пула:
 *  1. «Слабые» правила (ошибки прошлого раунда), ещё не отвеченные верно — до 2 шт.
 *  2. Свежие вопросы (ни разу не отвечены верно) — остальное.
 *  3. Закрепление слабого правила (уже отвечено верно) — до 1 шт.
 *  4. Повторение освоенного — если не хватает нового.
 * Вопросы последнего раунда не повторяются, чтобы не решать одно и то же подряд.
 */
function buildRound(
  pool: QuizQuestion[],
  weakTags: string[],
  correctEver: Set<string>,
  lastRound: Set<string>,
  size: number,
): QuizQuestion[] {
  const candidates = pool.filter((q) => !lastRound.has(q.id))
  const weak = new Set(weakTags)
  const isWeak = (q: QuizQuestion) => Boolean(q.ruleTag) && weak.has(q.ruleTag!)
  const chosen: QuizQuestion[] = []
  const chosenIds = new Set<string>()
  const push = (list: QuizQuestion[], max?: number) => {
    for (const q of list) {
      if (chosen.length >= size) return
      if (max !== undefined && max <= 0) return
      if (chosenIds.has(q.id)) continue
      chosenIds.add(q.id)
      chosen.push(q)
      if (max !== undefined) max -= 1
    }
  }
  push(shuffleArr(candidates.filter((q) => isWeak(q) && !correctEver.has(q.id))), 2)
  push(shuffleArr(candidates.filter((q) => !isWeak(q) && !correctEver.has(q.id))))
  push(shuffleArr(candidates.filter((q) => isWeak(q) && correctEver.has(q.id))), 1)
  push(shuffleArr(candidates.filter((q) => !isWeak(q) && correctEver.has(q.id))))
  if (chosen.length < size) push(shuffleArr(pool)) // пул исчерпан — добираем любыми
  return chosen
}

interface AdaptiveQuizProps {
  questions: QuizQuestion[]
  rules: QuizRule[]
  batchSize: number
  intro?: string
  speechLang: string
  speechRate: number
  onFinish: (correct: number, total: number, wrong: number) => void
  /** Юнит-владелец: ошибки уходят в «Работу над ошибками» с его id */
  unitMeta?: { id: string; title: string }
  /** Персистентный прогресс шага: возврат к шагу не сбрасывает пройденное */
  progress?: QuizProgressBinding
}

function AdaptiveQuiz({ questions, rules, batchSize, intro, speechLang, speechRate, onFinish, unitMeta, progress }: AdaptiveQuizProps) {
  const settings = usePlayer((s) => s.settings)
  const addMistakes = usePlayer((s) => s.addMistakes)
  const clearMistake = usePlayer((s) => s.clearMistake)
  // «Работа над ошибками»: дедуп по вопросу, 3 верных подряд — исправлен
  const addQuizMistake = usePlayer((s) => s.addQuizMistake)
  const markQuizCorrect = usePlayer((s) => s.markQuizCorrect)
  // Возврат к шагу: уже решённые вопросы не задаются заново (correctEver — из сохранённых)
  const [resume] = useState(() => readQuizResume(progress))
  const [roundNumber, setRoundNumber] = useState(1)
  const [queue, setQueue] = useState<QuizQuestion[]>(() => buildRound(questions, [], resume.solved, new Set(), batchSize))
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<'answering' | 'revealed' | 'rules' | 'finished'>(
    () => (questions.length > 0 && resume.answered > 0 && resume.solved.size >= questions.length ? 'finished' : 'answering'),
  )
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<QuizRevealData | null>(null)
  const [roundCorrect, setRoundCorrect] = useState(0)
  const [roundWrong, setRoundWrong] = useState(0)
  const [wrongTags, setWrongTags] = useState<string[]>([])
  const [shownRules, setShownRules] = useState<QuizRule[]>([])
  const [totalCorrect, setTotalCorrect] = useState(resume.correct)
  const [totalAnswered, setTotalAnswered] = useState(resume.answered)
  const correctEver = useRef<Set<string>>(resume.solved)
  const lastRound = useRef<Set<string>>(new Set())

  const q = queue[index]
  const soundOn = settings.sound

  // Контекст баг-репорта (адаптивный тест юнита): конкретный вопрос — на кнопке «🐞»
  useEffect(() => {
    updateBugContext({
      taskTitle: unitMeta ? `Урок: ${unitMeta.title}` : 'Урок · Тест',
      prompt: q?.prompt ?? '',
    })
  }, [q?.prompt, unitMeta?.title])

  const settle = (isCorrect: boolean, answer: string, evaluation: AnswerEvaluationWithRequirements | null = null) => {
    if (phase !== 'answering' || !q) return
    // Подсказка о требованиях (минимум слов / обязательные слова) — рядом с пояснением
    const explanation = [q.explanation ?? '', evaluation?.requirementHint].filter(Boolean).join(' ')
    setReveal({
      correct: isCorrect,
      strict: evaluation ? evaluation.strict : true,
      answer: q.correctAnswer ?? '',
      explanation,
      typed: answer,
      evaluation,
    })
    setPhase('revealed')
    setTotalAnswered((n) => n + 1)
    if (isCorrect) {
      setTotalCorrect((n) => n + 1)
      setRoundCorrect((n) => n + 1)
      correctEver.current.add(q.id)
      clearMistake(q.id)
      markQuizCorrect(q.prompt)
    } else {
      setRoundWrong((n) => n + 1)
      addMistakes([{ qid: q.id, prompt: q.prompt, correct: q.correctAnswer ?? '', your: answer, topic: q.topic, at: Date.now() }])
      addQuizMistake({
        prompt: q.prompt,
        correct: q.correctAnswer ?? '',
        your: answer,
        topic: q.topic,
        unitId: unitMeta?.id,
        unitTitle: unitMeta?.title,
      })
      if (q.ruleTag) setWrongTags((tags) => (tags.includes(q.ruleTag!) ? tags : [...tags, q.ruleTag!]))
    }
    // Прогресс шага: вопрос отвечен — сохраняем (возврат к шагу не задаст его заново)
    writeQuizAnswer(progress, q.id, isCorrect)
    if (soundOn) (isCorrect ? sfx.correct : sfx.wrong)()
    stopQuestionAudio()
  }

  // Озвучка аудирования (если в раунде попались listening-вопросы)
  useEffect(() => {
    if (!q || q.type !== 'LISTENING' || phase !== 'answering') return
    const t = setTimeout(() => playQuestionAudio(q, q.speechLang, settings.speechRate), 350)
    return () => clearTimeout(t)
  }, [queue, index, phase])

  const next = () => {
    if (index + 1 < queue.length) {
      setIndex((i) => i + 1)
      setPhase('answering')
      setSelected(null)
      setTyped('')
      setReveal(null)
      return
    }
    // Раунд завершён
    lastRound.current = new Set(queue.map((x) => x.id))
    if (wrongTags.length === 0) {
      // Раунд без ошибок — проверка пройдена
      setPhase('finished')
      onFinish(totalCorrect, totalAnswered, totalAnswered - totalCorrect)
      if (soundOn) sfx.finish()
    } else {
      const tags = new Set(wrongTags)
      setShownRules(rules.filter((r) => tags.has(r.tag)))
      setPhase('rules')
    }
  }

  const startNextRound = () => {
    setRoundNumber((n) => n + 1)
    setQueue(buildRound(questions, wrongTags, correctEver.current, lastRound.current, batchSize))
    setIndex(0)
    setPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
    setRoundCorrect(0)
    setRoundWrong(0)
    setWrongTags([])
    setShownRules([])
  }

  // Enter: «Далее» после ответа, «Пройти раунд N» после правил
  useEnterAction(phase === 'revealed' && Boolean(reveal), next)
  useEnterAction(phase === 'rules', startNextRound)

  // Сначала «завершён» (восстановленный прогресс мог опустошить раунд), потом пустая очередь
  if (phase === 'finished') {
    const pct = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : 0
    return (
      <div className="rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-sm">
        <div className="text-5xl" aria-hidden>
          {pct >= 80 ? '🏆' : pct >= 50 ? '💪' : '📚'}
        </div>
        <h3 className="mt-2 text-xl font-black text-gray-900">Проверка пройдена!</h3>
        <p className="mt-1 font-bold text-gray-600">
          Финальный раунд ({roundNumber}) без ошибок: {roundCorrect} из {queue.length}
        </p>
        <p className="mt-1 text-sm text-gray-400">
          Всего ответов: {totalAnswered}, верных: {totalCorrect} ({pct}%) · раундов всего: {roundNumber}
        </p>
      </div>
    )
  }

  if (!q) {
    return (
      <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5 text-center text-sm text-gray-500">
        Для проверки пока нет вопросов.
      </div>
    )
  }

  if (phase === 'rules') {
    return (
      <div className="space-y-3">
        <div className="rounded-3xl border border-orange-200 bg-white p-5 shadow-sm">
          <div className="text-center">
            <div className="text-4xl" aria-hidden>
              📚
            </div>
            <h3 className="mt-1 text-lg font-black text-gray-900">
              Раунд {roundNumber} завершён: {roundCorrect} из {queue.length} верно
            </h3>
            <p className="mt-1 text-sm font-semibold text-gray-500">
              Ошибки были в этом раунде — повторите правила ниже. Дальше будет раунд {roundNumber + 1}: {batchSize} похожих, но других вопросов.
            </p>
          </div>
          <div className="mt-4 space-y-3">
            {shownRules.map((rule) => (
              <div key={rule.tag} className="rounded-2xl border border-teal-100 bg-teal-50/50 p-4">
                <div className="font-black text-teal-800">{rule.title}</div>
                <div className="mt-1 text-sm leading-relaxed text-gray-700">
                  <RichText text={rule.text} />
                </div>
                {rule.examples && rule.examples.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {rule.examples.map((ex) => {
                      const dash = ex.indexOf(' — ')
                      const en = dash > 0 ? ex.slice(0, dash) : ex
                      const ru = dash > 0 ? ex.slice(dash + 3) : ''
                      return (
                        <li key={ex} className="flex items-start gap-1.5 text-sm">
                          <button
                            type="button"
                            onClick={() => speak(en, speechLang, speechRate)}
                            className="text-left font-bold text-gray-800 transition hover:text-teal-600"
                            aria-label={`Прослушать: ${en}`}
                          >
                            {en}
                          </button>
                          {ru && <span className="text-gray-400">— {ru}</span>}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            ))}
          </div>
          <Button
            onClick={startNextRound}
            className="mt-4 h-12 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
          >
            Пройти раунд {roundNumber + 1} →
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {intro && roundNumber === 1 && index === 0 && phase === 'answering' && (
        <p className="rounded-2xl bg-teal-50/70 p-3 text-sm font-semibold text-teal-800">{intro}</p>
      )}
      <div className="flex items-center justify-between rounded-2xl bg-orange-50/80 px-4 py-2 text-xs font-black text-orange-600">
        <span>
          Раунд {roundNumber} · вопрос {index + 1} из {queue.length}
        </span>
        <span>
          {roundWrong > 0 ? `✓ ${roundCorrect} · ✗ ${roundWrong} в раунде` : `✓ ${roundCorrect} в раунде`}
        </span>
      </div>
      <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        <QuestionCard
          q={q}
          phase={phase}
          selected={selected}
          typed={typed}
          revealedAnswer={reveal?.answer}
          onSelect={(option) => {
            if (phase !== 'answering') return
            setSelected(option)
            // Регистр/пунктуация не важны: эталон мог храниться в другом регистре
            // («I never eat breakfast.» vs «i never eat breakfast.») — верный ответ
            // больше не считается неправильным (как в duel-сервисе)
            settle(normalizeAnswer(option) === normalizeAnswer(q.correctAnswer ?? ''), option)
          }}
          onTypedChange={setTyped}
          onSubmitTyped={() => {
            // Проверка с требованиями учителя (минимум слов / обязательные слова)
            const ev = evaluateTextAnswerWithRequirements(typed, q.correctAnswer ?? '', textRequirementsOf(q))
            settle(ev.correct, typed, ev)
          }}
          onReplay={() => q.type === 'LISTENING' && playQuestionAudio(q, q.speechLang, settings.speechRate)}
        />
        {phase === 'revealed' && reveal && (
          <QuizReveal
            reveal={reveal}
            nextLabel={index + 1 >= queue.length ? 'Завершить раунд' : 'Далее →'}
            onNext={next}
          />
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-xs font-bold text-gray-400">
          {index + 1}/{queue.length}
        </span>
        <Progress value={(index / queue.length) * 100} className="h-1.5 bg-orange-100 [&>div]:bg-orange-400" />
        <span className="shrink-0 text-xs font-bold text-teal-600">✓ {totalCorrect}</span>
      </div>
    </div>
  )
}

// Восстановление прогресса урока из localStorage (per-unit).
// Храним также сигнатуру шагов: если состав шагов изменился (пересид/правка урока),
// старый прогресс сбрасывается — индексы больше не соответствуют тем же шагам.
// Вызывается в ленивой инициализации state: LessonStepper монтируется только после
// загрузки юнита на клиенте, поэтому localStorage здесь безопасен.
// current тоже сохраняется: раньше восстановление всегда прыгало на первый
// непройденный шаг, а в полностью пройденном уроке — сразу на экран «Урок
// пройден». Из-за этого выход из редактора юнита («Вернуться к обучению»)
// перемонтировал степпер и швырял учителя на финальную страницу, хотя он
// смотрел обычный шаг. Теперь возвращаемся ровно туда, где остановились.
function loadProgress(unitId: string, signature: string, total: number): { completed: number[]; current: number } {
  try {
    const raw = localStorage.getItem(`idioma-lesson-${unitId}`)
    if (raw) {
      const data = JSON.parse(raw) as { completed?: number[]; sig?: string; current?: number }
      if (!data.sig || data.sig !== signature) return { completed: [], current: 0 }
      const done = (data.completed ?? []).filter((i) => Number.isInteger(i) && i >= 0 && i < total)
      // Сохранённая позиция точнее «первого непройденного»: возвращаемся на тот
      // шаг, который пользователь смотрел перед уходом (в т.ч. из редактора).
      // НО: ПОЛНОСТЬЮ пройденный урок при возврате открываем с ПЕРВОГО шага —
      // финальный экран «Урок пройден» показывается только сразу после завершения
      // урока в этой же сессии. Раньше выход из редактора юнита («Вернуться к
      // обучению») швырял на «спасибо за урок», хотя учитель смотрел обычный шаг.
      if (Number.isInteger(data.current) && (data.current as number) >= 0 && (data.current as number) <= total) {
        const cur = data.current as number
        return { completed: done, current: cur >= total ? 0 : cur }
      }
      const firstUn = Array.from({ length: total }, (_, i) => i).find((i) => !done.includes(i))
      return { completed: done, current: firstUn === undefined ? 0 : firstUn }
    }
  } catch {
    // повреждённый прогресс — начинаем с начала
  }
  return { completed: [], current: 0 }
}

// ─── Степпер урока ─────────────────────────────────────���──────────────────────

// Тот же дизайн карточек, что в режиме урока, но текст/примеры/таблицы —
// поля ввода. «Сохранить» пишет шаг целиком (PATCH /api/steps/[id]) и
// вызывает onSaved — родитель перечитает юнит, и правка сразу видна в уроке.
// (смотрите новый оверлей-редактор ниже: StepOverlayEditor + EditorQuickPanel)

// Список примеров «текст — перевод» (в режиме урока — тапабельные с озвучкой).
// К каждому примеру можно прикрепить свой звук (mp3): тап играет его вместо
// синтеза речи — произношение автора курса лучше робота.
function ExamplesEditor({
  label,
  items,
  onChange,
}: {
  label: string
  items: LessonExample[]
  onChange: (items: LessonExample[]) => void
}) {
  const { toast } = useToast()
  const [uploadingIdx, setUploadingIdx] = useState(-1)

  const attachAudio = async (file: File, i: number) => {
    setUploadingIdx(i)
    try {
      const { url } = await api.uploadAudio(file)
      onChange(items.map((x, xi) => (xi === i ? { ...x, audioUrl: url } : x)))
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить аудио', variant: 'destructive' })
    } finally {
      setUploadingIdx(-1)
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-black uppercase tracking-wide text-gray-400">{label}</Label>
        <button
          type="button"
          onClick={() => onChange([...items, { text: '', translation: '' }])}
          className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-1 text-[11px] font-black text-teal-600 transition hover:bg-teal-100"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> пример
        </button>
      </div>
      {items.map((ex, i) => (
        <div key={i} className="space-y-1">
          <div className="flex gap-1.5">
            <Input
              value={ex.text}
              onChange={(e) => onChange(items.map((x, xi) => (xi === i ? { ...x, text: e.target.value } : x)))}
              placeholder="el hijo"
              aria-label="Текст примера"
              className="h-9 min-w-0 flex-1 rounded-xl"
            />
            <Input
              value={ex.translation ?? ''}
              onChange={(e) => onChange(items.map((x, xi) => (xi === i ? { ...x, translation: e.target.value } : x)))}
              placeholder="сын"
              aria-label="Перевод примера"
              className="h-9 min-w-0 flex-1 rounded-xl"
            />
            <label
              className={`grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl transition ${
                ex.audioUrl
                  ? 'bg-teal-100 text-teal-600 hover:bg-teal-200'
                  : 'bg-white text-gray-300 ring-1 ring-gray-200 hover:bg-teal-50 hover:text-teal-500'
              }`}
              title={ex.audioUrl ? 'Заменить аудио' : 'Прикрепить аудио (mp3) — тап по слову озвучит файл'}
              aria-label={ex.audioUrl ? `Заменить аудио примера ${ex.text}` : `Прикрепить аудио к примеру ${ex.text}`}
            >
              {uploadingIdx === i ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Music className="h-4 w-4" aria-hidden />}
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void attachAudio(file, i)
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => onChange(items.filter((_, xi) => xi !== i))}
              aria-label="Удалить пример"
              title="Удалить пример"
              className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {ex.audioUrl && (
            <div className="flex items-center gap-2 pl-1">
              <audio controls src={ex.audioUrl} preload="metadata" className="h-8 w-full max-w-xs" />
              <button
                type="button"
                onClick={() => onChange(items.map((x, xi) => (xi === i ? { ...x, audioUrl: '' } : x)))}
                aria-label="Убрать аудио"
                title="Убрать аудио — вернётся синтез речи"
                className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Инлайн-редактор ПРЯМО ПОВЕРХ юнита (god-режим) ──────────────────────────
// Режим правки не заменяет урок формой: страница выглядит как обычно, но у
// каждого блока появляется ✏️, а «Панель редактора» держит быстрые форматки:
// жирный/курсив/подчёркнутый/зачёркнутый, ссылка, цвет текста и заливка.
// Правь заголовок, слова, подсказки, абзацы прямо на месте — сохранил и видно.

const editCardCls = 'rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5'

// Быстрые цвета форматирования (как в «Панели редактора» из концепта)
const TEXT_COLORS = ['#111827', '#dc2626', '#16a34a', '#0d9488', '#7c3aed', '#ea580c']
const FILL_COLORS = ['#fef08a', '#fdba74', '#bbf7d0', '#99f6e4', '#e9d5ff', '#fecdd3']

// Событие «Сохранить» из панели редактора: активные contentEditable-блоки
// коммитят текст в черновик шага, после чего шаг сохраняется целиком
const INLINE_SAVE_EVENT = 'pobeg-inline-save'

function execCmd(cmd: string, value?: string) {
  try {
    document.execCommand(cmd, false, value)
  } catch {
    // execCommanddeprecated в новых браузерах, но работает везде, где нам нужно
  }
}

// **жирный** из старых текстов → <strong> для contentEditable-редактирования
function mdToHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>')
}

// HTML без тегов → чистый текст (не тащим обёртку в данные)
function htmlToPlainIfNoTags(html: string): string {
  if (!html) return ''
  if (/<[a-z][\s\S]*>/i.test(html)) return html
  const d = document.createElement('div')
  d.innerHTML = html
  return (d.textContent ?? '').trim()
}

// Крошечная кнопка-карандаш: «править этот блок прямо здесь»
function EditBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="shrink-0 rounded-full p-1 text-gray-300 transition hover:bg-teal-50 hover:text-teal-500"
    >
      <Pencil className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

// Строка «Сохранить / Отменить» под редактируемым блоком
function EditActions({ onSave, onCancel, saving }: { onSave: () => void; onCancel: () => void; saving?: boolean }) {
  return (
    <div className="mt-2 flex justify-end gap-1.5">
      <Button type="button" size="sm" variant="outline" onClick={onCancel} className="h-8 rounded-full px-3 text-xs font-black">
        <Undo2 className="mr-1 h-3.5 w-3.5" /> Отменить
      </Button>
      <Button
        type="button"
        size="sm"
        onClick={onSave}
        disabled={saving}
        className="h-8 rounded-full bg-teal-500 px-4 text-xs font-black text-white hover:bg-teal-600"
      >
        {saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Сохранить
      </Button>
    </div>
  )
}

// ── Панель редактора: быстрые форматки поверх страницы ──
// Кнопки действуют на выделение в активном contentEditable (как в Word).
function EditorQuickPanel({ onSaveAll, onCollapse }: { onSaveAll: () => void; onCollapse: () => void }) {
  const btnCls =
    'grid h-8 w-8 place-items-center rounded-lg border border-teal-100 bg-white text-gray-700 transition hover:bg-teal-50 hover:text-teal-600'
  const stop = (e: React.MouseEvent) => {
    // preventDefault: кнопка не должна забирать выделение из contentEditable
    e.preventDefault()
  }
  return (
    <div className="fixed right-3 top-20 z-40 w-56 rounded-2xl border border-teal-200 bg-white shadow-[0_10px_40px_-10px_rgba(0,0,0,0.25)]">
      <div className="flex items-center justify-between rounded-t-2xl bg-teal-700 px-3 py-2">
        <span className="text-xs font-black text-white">Панель редактора</span>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Свернуть панель редактора"
          className="text-white/80 transition hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-2 p-3">
        <div className="grid grid-cols-5 gap-1">
          <button type="button" className={btnCls} onMouseDown={stop} onClick={() => execCmd('bold')} aria-label="Жирный" title="Жирный (Ctrl+B)">
            <Bold className="h-4 w-4" />
          </button>
          <button type="button" className={btnCls} onMouseDown={stop} onClick={() => execCmd('italic')} aria-label="Курсив" title="Курсив (Ctrl+I)">
            <Italic className="h-4 w-4" />
          </button>
          <button type="button" className={btnCls} onMouseDown={stop} onClick={() => execCmd('underline')} aria-label="Подчёркнутый" title="Подчёркнутый">
            <Underline className="h-4 w-4" />
          </button>
          <button type="button" className={btnCls} onMouseDown={stop} onClick={() => execCmd('strikeThrough')} aria-label="Зачёркнутый" title="Зачёркнутый">
            <Strikethrough className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={btnCls}
            onMouseDown={stop}
            onClick={() => {
              const url = window.prompt('Ссылка (URL):', 'https://')
              if (url) execCmd('createLink', url)
            }}
            aria-label="Вставить ссылку"
            title="Вставить ссылку"
          >
            <Link2 className="h-4 w-4" />
          </button>
        </div>
        <div className="text-[10px] font-black uppercase tracking-wide text-gray-400">Цвет текста</div>
        <div className="flex flex-wrap gap-1">
          {TEXT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onMouseDown={stop}
              onClick={() => execCmd('foreColor', c)}
              aria-label={`Цвет текста ${c}`}
              title="Цвет текста"
              className="h-6 w-6 rounded-md border border-gray-200 transition hover:scale-110"
              style={{ backgroundColor: c }}
            />
          ))}
          <button type="button" className={btnCls} onMouseDown={stop} onClick={() => execCmd('removeFormat')} aria-label="Убрать форматирование" title="Убрать форматирование">
            <Eraser className="h-4 w-4" />
          </button>
        </div>
        <div className="text-[10px] font-black uppercase tracking-wide text-gray-400">Заливка</div>
        <div className="flex flex-wrap gap-1">
          {FILL_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onMouseDown={stop}
              onClick={() => execCmd('hiliteColor', c)}
              aria-label={`Заливка ${c}`}
              title="Заливка фона"
              className="h-6 w-6 rounded-md border border-gray-200 transition hover:scale-110"
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <Button
          type="button"
          onClick={onSaveAll}
          className="h-9 w-full rounded-xl bg-teal-500 text-xs font-black text-white hover:bg-teal-600"
        >
          <Save className="mr-1 h-3.5 w-3.5" /> Сохранить
        </Button>
        <p className="text-[10px] leading-snug text-gray-400">
          Выдели текст в блоке и жми кнопки. ✏️ у блока — правка прямо на месте.
        </p>
      </div>
    </div>
  )
}

// ── ContentEditable-блок: правка текста прямо на месте ──
// На сохранении HTML санитизируется; текст без тегов кладётся как обычная строка.
function RichInline({
  initialText,
  onCommit,
  className,
  placeholder,
}: {
  initialText: string
  onCommit: (text: string) => void
  className?: string
  placeholder?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current && !ref.current.innerHTML) ref.current.innerHTML = mdToHtml(initialText)
  }, [])
  // Автофокус при монтировании
  useEffect(() => {
    ref.current?.focus()
  }, [])
  const save = useCallback(() => {
    const el = ref.current
    if (!el) return
    const clean = htmlToPlainIfNoTags(sanitizeRichHtml(el.innerHTML))
    onCommit(clean.trim() ? clean : '')
  }, [onCommit])
  useEffect(() => {
    const h = () => save()
    document.addEventListener(INLINE_SAVE_EVENT, h)
    return () => document.removeEventListener(INLINE_SAVE_EVENT, h)
  }, [save])
  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={placeholder ?? 'Редактируемый текст'}
      data-placeholder={placeholder}
      onKeyDown={(e) => {
        if (e.key === 'Escape') (e.target as HTMLElement).blur()
      }}
      className={`rich-inline min-h-[2.25rem] whitespace-pre-wrap rounded-xl border-2 border-teal-300 bg-white px-2.5 py-1.5 text-sm leading-relaxed text-gray-800 outline-none focus:border-teal-500 ${className ?? ''}`}
    />
  )
}

// Список строковых пунктов с правкой каждого прямо на месте (обзор, применения)
function RichStringList({
  label,
  items,
  onChange,
  placeholder,
}: {
  label: string
  items: string[]
  onChange: (items: string[]) => void
  placeholder?: string
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-black uppercase tracking-wide text-gray-400">{label}</Label>
        <button
          type="button"
          onClick={() => onChange([...items, ''])}
          className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-1 text-[11px] font-black text-teal-600 transition hover:bg-teal-100"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> пункт
        </button>
      </div>
      {items.map((it, i) => (
        <div key={i} className="flex gap-1.5">
          <RichInline
            initialText={it}
            className="min-w-0 flex-1"
            placeholder={placeholder}
            onCommit={(text) => onChange(items.map((x, xi) => (xi === i ? text : x)))}
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, xi) => xi !== i))}
            aria-label="Удалить пункт"
            title="Удалить пункт"
            className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  )
}

// Редактор THEORY-секции: заголовок, абзацы (правка прямо в тексте — жирный,
// курсив, заливка), пункты с lead-меткой, примеры, таблица, врезка
function SectionEditor({
  section,
  onChange,
}: {
  section: TheorySection
  onChange: (s: TheorySection) => void
}) {
  const tableText = section.table
    ? [section.table.headers.join(' | '), ...section.table.rows.map((r) => r.join(' | '))].join('\n')
    : ''
  return (
    <div className="space-y-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
      <Input
        value={section.heading ?? ''}
        onChange={(e) => onChange({ ...section, heading: e.target.value })}
        placeholder="Заголовок секции"
        aria-label="Заголовок секции"
        className="h-10 rounded-2xl font-black text-teal-700"
      />

      {/* Абзацы: правка прямо в тексте (форматки — в «Панели редактора») */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-black uppercase tracking-wide text-gray-400">Абзацы</Label>
          <button
            type="button"
            onClick={() => onChange({ ...section, paragraphs: [...(section.paragraphs ?? []), ''] })}
            className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-1 text-[11px] font-black text-teal-600 transition hover:bg-teal-100"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> абзац
          </button>
        </div>
        {(section.paragraphs ?? []).map((p, i) => (
          <div key={i} className="flex gap-1.5">
            <RichInline
              initialText={p}
              className="min-w-0 flex-1"
              placeholder="Текст абзаца — выделяй и форматируй"
              onCommit={(text) =>
                onChange({ ...section, paragraphs: (section.paragraphs ?? []).map((x, xi) => (xi === i ? text : x)) })
              }
            />
            <button
              type="button"
              onClick={() => onChange({ ...section, paragraphs: (section.paragraphs ?? []).filter((_, xi) => xi !== i) })}
              aria-label="Удалить абзац"
              title="Удалить абзац"
              className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>

      {/* Пункты с lead-меткой (например, «am» / «is» / «are») */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-black uppercase tracking-wide text-gray-400">Пункты с выделением</Label>
          <button
            type="button"
            onClick={() => onChange({ ...section, bullets: [...(section.bullets ?? []), { lead: '', text: '', examples: [] }] })}
            className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-1 text-[11px] font-black text-teal-600 transition hover:bg-teal-100"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> пункт списка
          </button>
        </div>
        {(section.bullets ?? []).map((b, bi) => (
          <div key={bi} className="space-y-2 rounded-2xl bg-orange-50/50 p-2.5">
            <div className="flex gap-1.5">
              <Input
                value={b.lead}
                onChange={(e) =>
                  onChange({
                    ...section,
                    bullets: (section.bullets ?? []).map((x, xi) => (xi === bi ? { ...x, lead: e.target.value } : x)),
                  })
                }
                placeholder="am"
                aria-label="Выделенное начало пункта"
                className="h-9 w-24 shrink-0 rounded-xl text-center font-mono font-black"
              />
              <Input
                value={b.text}
                onChange={(e) =>
                  onChange({
                    ...section,
                    bullets: (section.bullets ?? []).map((x, xi) => (xi === bi ? { ...x, text: e.target.value } : x)),
                  })
                }
                placeholder="Текст пункта"
                aria-label="Текст пункта"
                className="h-9 min-w-0 flex-1 rounded-xl"
              />
              <button
                type="button"
                onClick={() => onChange({ ...section, bullets: (section.bullets ?? []).filter((_, xi) => xi !== bi) })}
                aria-label="Удалить пункт"
                title="Удалить пункт"
                className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <ExamplesEditor
              label="Примеры пункта"
              items={b.examples ?? []}
              onChange={(examples) =>
                onChange({
                  ...section,
                  bullets: (section.bullets ?? []).map((x, xi) => (xi === bi ? { ...x, examples } : x)),
                })
              }
            />
          </div>
        ))}
      </div>

      <ExamplesEditor
        label="Примеры секции"
        items={section.examples ?? []}
        onChange={(examples) => onChange({ ...section, examples })}
      />

      {/* Таблица: каждая строка — ячейки через «|», первая строка — заголовок */}
      <div className="space-y-1.5">
        <Label className="text-xs font-black uppercase tracking-wide text-gray-400">
          Таблица (ячейки через «|», первая строка — заголовок)
        </Label>
        <Textarea
          value={tableText}
          onChange={(e) => {
            const lines = e.target.value
              .split('\n')
              .map((l) => l.split('|').map((c) => c.trim()))
              .filter((cells) => cells.some((c) => c !== ''))
            const [headers, ...rows] = lines
            onChange({
              ...section,
              table: lines.length > 0 ? { headers: headers ?? [], rows } : undefined,
            })
          }}
          rows={4}
          placeholder={'el | la\nel hijo (сын) | la hija (дочь)'}
          className="min-h-0 rounded-xl border-orange-100 font-mono text-[13px]"
          aria-label="Таблица (ячейки через вертикальную черту)"
        />
      </div>

      {/* Врезка (ATENCIÓN) */}
      {(section.callout || section.callout === undefined) && (
        <div className="space-y-1.5">
          {section.callout ? (
            <div className="space-y-1.5 rounded-2xl border-l-4 border-orange-400 bg-orange-50/60 p-2.5">
              <Input
                value={section.callout?.title ?? ''}
                onChange={(e) => onChange({ ...section, callout: { title: e.target.value, text: section.callout?.text ?? '' } })}
                placeholder="Заголовок врезки (ATENCIÓN)"
                aria-label="Заголовок врезки"
                className="h-9 rounded-xl font-black text-orange-600"
              />
              <Textarea
                value={section.callout?.text ?? ''}
                onChange={(e) => onChange({ ...section, callout: { title: section.callout?.title ?? '', text: e.target.value } })}
                placeholder="Текст врезки"
                rows={2}
                aria-label="Текст врезки"
                className="min-h-0 rounded-xl border-orange-100"
              />
              <button
                type="button"
                onClick={() => onChange({ ...section, callout: undefined })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-black text-gray-400 transition hover:bg-white hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> убрать врезку
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onChange({ ...section, callout: { title: '', text: '' } })}
              className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-1 text-[11px] font-black text-orange-500 transition hover:bg-orange-100"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> врезка
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Оверлей-редактор шага: страница урока остаётся собой, у блоков ✏️ ───────
// Правки текста/абзацев сохраняются кнопкой «Сохранить» в блоке или в панели
// (PATCH /api/steps/[id]); слова правятся своими API. onSaved — родитель
// перечитает юнит, и правка сразу видна в уроке.

// Правка слов юнита прямо в списке вокабуляра (✏️ → строка становится полями)
function VocabularyOverlayEdit({ unit, onSaved }: { unit: UnitDetail; onSaved?: () => void }) {
  const { toast } = useToast()
  const settings = usePlayer((s) => s.settings)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState({ term: '', translation: '', transcription: '', example: '', audioUrl: '' })
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [audioBusyId, setAudioBusyId] = useState<string | null>(null)
  const [addAudioBusy, setAddAudioBusy] = useState(false)

  const startEdit = (w: WordItem) => {
    setEditId(w.id)
    setForm({ term: w.term, translation: w.translation, transcription: w.transcription, example: w.example, audioUrl: '' })
  }

  const saveWord = async () => {
    if (!editId) return
    if (!form.term.trim() || !form.translation.trim()) {
      toast({ title: 'Нужны слово и перевод', variant: 'destructive' })
      return
    }
    setBusy(true)
    try {
      await api.updateWord(editId, {
        term: form.term,
        translation: form.translation,
        transcription: form.transcription,
        example: form.example,
      })
      toast({ title: 'Слово сохранено' })
      setEditId(null)
      onSaved?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить слово', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const removeWord = async (id: string, term: string) => {
    try {
      await api.deleteWord(id)
      toast({ title: `Слово «${term}» удалено` })
      onSaved?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить слово', variant: 'destructive' })
    }
  }

  // Прикрепить/убрать аудио слова: файл автора звучит вместо синтеза речи
  const attachAudio = async (file: File, id: string) => {
    setAudioBusyId(id)
    try {
      const { url } = await api.uploadAudio(file)
      await api.updateWord(id, { audioUrl: url })
      toast({ title: 'Аудио прикреплено' })
      onSaved?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить аудио', variant: 'destructive' })
    } finally {
      setAudioBusyId(null)
    }
  }

  const removeAudio = async (id: string) => {
    setAudioBusyId(id)
    try {
      await api.updateWord(id, { audioUrl: '' })
      toast({ title: 'Аудио убрано — вернётся синтез речи' })
      onSaved?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось убрать аудио', variant: 'destructive' })
    } finally {
      setAudioBusyId(null)
    }
  }

  const addWord = async () => {
    if (!form.term.trim() || !form.translation.trim()) {
      toast({ title: 'Нужны слово и перевод', variant: 'destructive' })
      return
    }
    setBusy(true)
    try {
      await api.addWords(unit.id, [
        {
          term: form.term,
          translation: form.translation,
          transcription: form.transcription,
          example: form.example,
          ...(form.audioUrl.trim() ? { audioUrl: form.audioUrl.trim() } : {}),
        },
      ])
      toast({ title: 'Слово добавлено' })
      setForm({ term: '', translation: '', transcription: '', example: '', audioUrl: '' })
      setAdding(false)
      onSaved?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось добавить слово', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-orange-100 text-2xl" aria-hidden>
          📖
        </span>
        <div>
          <h2 className="text-lg font-black text-gray-900">Слова и фразы юнита ({unit.words.length})</h2>
          <p className="text-xs text-gray-400">Правь слово прямо в строке: ✏️ — правка, корзина — удалить</p>
        </div>
      </div>

      <div className="nice-scroll max-h-96 space-y-2 overflow-y-auto rounded-3xl bg-orange-50/30 p-3">
        {unit.words.map((w) =>
          editId === w.id ? (
            <div key={w.id} className="space-y-1.5 rounded-2xl bg-white p-2.5 ring-2 ring-teal-300">
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  value={form.term}
                  onChange={(e) => setForm({ ...form, term: e.target.value })}
                  placeholder="слово (to cook)"
                  aria-label="Слово"
                  className="h-9 rounded-xl"
                />
                <Input
                  value={form.translation}
                  onChange={(e) => setForm({ ...form, translation: e.target.value })}
                  placeholder="перевод (варианты через |)"
                  aria-label="Перевод"
                  className="h-9 rounded-xl"
                />
                <Input
                  value={form.transcription}
                  onChange={(e) => setForm({ ...form, transcription: e.target.value })}
                  placeholder="транскрипция"
                  aria-label="Транскрипция"
                  className="h-9 rounded-xl"
                />
                <Input
                  value={form.example}
                  onChange={(e) => setForm({ ...form, example: e.target.value })}
                  placeholder="пример"
                  aria-label="Пример"
                  className="h-9 rounded-xl"
                />
              </div>
              <EditActions onSave={() => void saveWord()} onCancel={() => setEditId(null)} saving={busy} />
            </div>
          ) : (
            <div key={w.id} className="flex items-start gap-3 rounded-2xl bg-white p-2 transition hover:bg-orange-50/60">
              <button
                type="button"
                onClick={() => playWordAudio(w, unit.course.speechLang, settings.speechRate)}
                aria-label={`Прослушать ${w.term}`}
                className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-100 text-teal-600 transition hover:bg-teal-500 hover:text-white active:scale-95"
              >
                <Volume2 className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-black text-gray-900">{w.term}</span>
                  {w.audioUrl && (
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-600" title="Озвучено голосом автора курса">
                      🎧 голос
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-teal-700">{splitTranslations(w.translation).join(', ')}</div>
                {w.example && <div className="mt-0.5 text-xs italic text-gray-400">{w.example}</div>}
              </div>
              <label
                className={`grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full transition ${
                  w.audioUrl
                    ? 'bg-teal-100 text-teal-600 hover:bg-teal-200'
                    : 'bg-orange-100 text-orange-500 hover:bg-orange-200'
                } ${audioBusyId === w.id ? 'opacity-50' : ''}`}
                title={w.audioUrl ? 'Заменить аудио' : 'Прикрепить аудио (mp3) — звучит вместо робота'}
                aria-label={w.audioUrl ? `Заменить аудио слова ${w.term}` : `Прикрепить аудио к слову ${w.term}`}
              >
                {audioBusyId === w.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music className="h-4 w-4" aria-hidden />}
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void attachAudio(file, w.id)
                  }}
                />
              </label>
              {w.audioUrl && (
                <button
                  type="button"
                  onClick={() => void removeAudio(w.id)}
                  aria-label={`Убрать аудио слова ${w.term}`}
                  title="Убрать аудио — вернётся синтез речи"
                  className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
              <EditBtn onClick={() => startEdit(w)} label={`Править «${w.term}»`} />
              <button
                type="button"
                onClick={() => void removeWord(w.id, w.term)}
                aria-label={`Удалить «${w.term}»`}
                title="Удалить слово"
                className="shrink-0 rounded-full p-1 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ),
        )}
        {unit.words.length === 0 && <p className="p-2 text-sm text-gray-400">В юните пока нет слов — добавьте первое ниже.</p>}
      </div>

      {/* Добавление слова прямо в списке */}
      {adding ? (
        <div className="mt-3 space-y-1.5 rounded-2xl bg-teal-50/50 p-2.5 ring-2 ring-teal-200">
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              value={form.term}
              onChange={(e) => setForm({ ...form, term: e.target.value })}
              placeholder="слово (to cook)"
              aria-label="Новое слово"
              className="h-9 rounded-xl"
            />
            <Input
              value={form.translation}
              onChange={(e) => setForm({ ...form, translation: e.target.value })}
              placeholder="перевод (варианты через |)"
              aria-label="Перевод нового слова"
              className="h-9 rounded-xl"
            />
            <Input
              value={form.transcription}
              onChange={(e) => setForm({ ...form, transcription: e.target.value })}
              placeholder="транскрипция"
              aria-label="Транскрипция нового слова"
              className="h-9 rounded-xl"
            />
            <Input
              value={form.example}
              onChange={(e) => setForm({ ...form, example: e.target.value })}
              placeholder="пример"
              aria-label="Пример нового слова"
              className="h-9 rounded-xl"
            />
          </div>
          {/* Аудио нового слова: файл автора звучит вместо синтеза речи */}
          <div className="flex items-center gap-2">
            <label
              className={`grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl transition ${
                form.audioUrl
                  ? 'bg-teal-100 text-teal-600 hover:bg-teal-200'
                  : 'bg-white text-gray-300 ring-1 ring-gray-200 hover:bg-teal-50 hover:text-teal-500'
              } ${addAudioBusy ? 'opacity-50' : ''}`}
              title={form.audioUrl ? 'Заменить аудио' : 'Прикрепить аудио (mp3) — необязательно'}
              aria-label="Аудио нового слова"
            >
              {addAudioBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Music className="h-4 w-4" aria-hidden />}
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  setAddAudioBusy(true)
                  try {
                    const { url } = await api.uploadAudio(file)
                    setForm((cur) => ({ ...cur, audioUrl: url }))
                  } catch (err) {
                    toast({ title: err instanceof Error ? err.message : 'Не удалось загрузить аудио', variant: 'destructive' })
                  } finally {
                    setAddAudioBusy(false)
                  }
                }}
              />
            </label>
            {form.audioUrl ? (
              <>
                <audio controls src={form.audioUrl} preload="metadata" className="h-8 w-full max-w-xs" />
                <button
                  type="button"
                  onClick={() => setForm({ ...form, audioUrl: '' })}
                  aria-label="Убрать аудио"
                  title="Убрать аудио"
                  className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </>
            ) : (
              <span className="text-xs font-bold text-gray-400">Аудио необязательно — без него слово озвучит робот</span>
            )}
          </div>
          <EditActions onSave={() => void addWord()} onCancel={() => setAdding(false)} saving={busy} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-3 inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-black text-teal-600 transition hover:bg-teal-100"
        >
          <Plus className="h-4 w-4" aria-hidden /> Добавить слово
        </button>
      )}
    </div>
  )
}

// Оверлей-редактор шага: правка ПРЯМО поверх страницы урока
function StepOverlayEditor({ step, unit, onSaved }: { step: LessonStepItem; unit: UnitDetail; onSaved?: () => void }) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState(step.title)
  const [subtitle, setSubtitle] = useState(step.subtitle)
  const [body, setBody] = useState<Record<string, unknown>>(
    () => JSON.parse(JSON.stringify(step.body ?? {})) as Record<string, unknown>,
  )
  const [panelOpen, setPanelOpen] = useState(true)
  // ref — синхронный доступ к черновику: панель «Сохранить» сохраняет то,
  // что только что закоммитили contentEditable-блоки в этом же событии
  const bodyRef = useRef(body)
  bodyRef.current = body

  const tb = body as unknown as TheoryBody
  const ib = body as unknown as IntroBody
  const patch = (p: Record<string, unknown>) => {
    bodyRef.current = { ...bodyRef.current, ...p }
    setBody(bodyRef.current)
  }
  const resetBody = () => {
    const fresh = JSON.parse(JSON.stringify(step.body ?? {})) as Record<string, unknown>
    bodyRef.current = fresh
    setBody(fresh)
  }

  const saveStep = useCallback(async () => {
    if (saving) return
    setSaving(true)
    try {
      await api.updateStep(step.id, {
        title: title.trim() || step.title,
        subtitle: subtitle.trim(),
        kind: step.kind,
        body: bodyRef.current,
      })
      toast({
        title: 'Шаг сохранён',
        description: `«${title.trim() || step.title}» обновлён — правка уже видна в уроке.`,
      })
      onSaved?.()
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось сохранить шаг',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }, [onSaved, saving, step, subtitle, title, toast])

  // «Сохранить» из панели редактора: contentEditable-блоки коммитят текст
  // (их слушатели сработают раньше — дети монтируются раньше), затем шаг целиком
  useEffect(() => {
    const h = () => void saveStep()
    document.addEventListener(INLINE_SAVE_EVENT, h)
    return () => document.removeEventListener(INLINE_SAVE_EVENT, h)
  }, [saveStep])

  const saveActions = <EditActions onSave={() => void saveStep()} onCancel={resetBody} saving={saving} />

  return (
    <div className="space-y-4">
      {panelOpen && (
        <EditorQuickPanel
          onSaveAll={() => document.dispatchEvent(new CustomEvent(INLINE_SAVE_EVENT))}
          onCollapse={() => setPanelOpen(false)}
        />
      )}

      {/* Полоса правки: бейдж + вернуть панель, если свернули */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-3xl border-2 border-dashed border-teal-300 bg-teal-50/50 px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-black text-teal-700">
          <Pencil className="h-4 w-4" aria-hidden />
          Правка поверх юнита: ✏️ у блока — править на месте, панель справа — жирный/курсив/цвета
        </span>
        {!panelOpen && (
          <Button
            type="button"
            size="sm"
            onClick={() => setPanelOpen(true)}
            className="h-8 rounded-full bg-teal-500 px-3 text-xs font-black text-white hover:bg-teal-600"
          >
            <Palette className="mr-1 h-3.5 w-3.5" /> Панель редактора
          </Button>
        )}
      </div>

      {/* Название и подзаголовок шага */}
      <div className={editCardCls}>
        <div className="space-y-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-11 rounded-2xl font-black text-gray-900"
            aria-label="Название шага"
          />
          <Input
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="подзаголовок (можно пустым)"
            className="h-10 rounded-2xl"
            aria-label="Подзаголовок шага"
          />
          {saveActions}
        </div>
      </div>

      {/* ── Блоки по типу шага (выглядят как в уроке, но редактируются) ── */}
      {step.kind === 'THEORY' && (
        <>
          <div className={editCardCls}>
            <Label className="mb-1.5 block text-xs font-black uppercase tracking-wide text-gray-400">
              Текст шага (Word-стиль: жирный, курсив, заливка, списки)
            </Label>
            <RichTextEditor
              value={String(tb.html ?? '')}
              onChange={(html) => patch({ html })}
              placeholder="Текст теории — как в документе Word…"
              minHeight={220}
            />
            {saveActions}
          </div>

          <div className={editCardCls}>
            <ExamplesEditor
              label="Примеры шага (тапабельные, с озвучкой)"
              items={tb.examples ?? []}
              onChange={(examples) => patch({ examples })}
            />
            {saveActions}
          </div>

          {(tb.sections ?? []).map((section, si) => (
            <div key={si} className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-black text-teal-700">Секция {si + 1}</span>
                <button
                  type="button"
                  onClick={() => patch({ sections: (tb.sections ?? []).filter((_, xi) => xi !== si) })}
                  aria-label="Удалить секцию"
                  title="Удалить секцию"
                  className="rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
              <SectionEditor
                section={section}
                onChange={(s) => patch({ sections: (tb.sections ?? []).map((x, xi) => (xi === si ? s : x)) })}
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => patch({ sections: [...(tb.sections ?? []), { heading: '', paragraphs: [], examples: [] }] })}
            className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-black text-teal-600 transition hover:bg-teal-100"
          >
            <Plus className="h-4 w-4" aria-hidden /> добавить секцию
          </button>
          <div className="flex items-center justify-between gap-2 rounded-3xl border border-orange-100 bg-white px-4 py-3 shadow-sm">
            <span className="text-xs font-bold text-gray-400">
              Шаг «{step.title}» · {STEP_KIND_META[step.kind].label}
            </span>
            <Button
              type="button"
              size="sm"
              onClick={() => void saveStep()}
              disabled={saving}
              className="h-9 rounded-full bg-teal-500 px-4 text-xs font-black text-white hover:bg-teal-600"
            >
              {saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Сохранить всё
            </Button>
          </div>
        </>
      )}

      {step.kind === 'INTRO' && (
        <div className={editCardCls}>
          <div className="space-y-4">
            <RichStringList
              label="Чему вы научитесь"
              items={ib.objectives ?? []}
              onChange={(objectives) => patch({ objectives })}
              placeholder="Например: спрягать am / is / are"
            />
            <RichStringList
              label="Где применить эти знания"
              items={ib.applications ?? []}
              onChange={(applications) => patch({ applications })}
              placeholder="Например: переписка с друзьями"
            />
            {saveActions}
          </div>
        </div>
      )}

      {step.kind === 'VOCABULARY' && (
        <>
          <div className={editCardCls}>
            <Label className="mb-1.5 block text-xs font-black uppercase tracking-wide text-gray-400">Вступление шага</Label>
            <Input
              value={String((body as Record<string, unknown>).intro ?? '')}
              onChange={(e) => patch({ intro: e.target.value })}
              placeholder="Например: нажмите 🔊, чтобы прослушать"
              className="h-11 rounded-2xl"
              aria-label="Вступление шага"
            />
            {saveActions}
          </div>
          <VocabularyOverlayEdit unit={unit} onSaved={onSaved} />
        </>
      )}

      {(step.kind === 'VOCAB_TEST' || step.kind === 'QUIZ') && (
        <div className={editCardCls}>
          <div className="space-y-2">
            <div>
              <Label className="mb-1.5 block text-xs font-black uppercase tracking-wide text-gray-400">Вступление шага</Label>
              <Input
                value={String((body as Record<string, unknown>).intro ?? '')}
                onChange={(e) => patch({ intro: e.target.value })}
                placeholder="Например: пройдите проверку, чтобы завершить урок"
                className="h-11 rounded-2xl"
                aria-label="Вступление шага"
              />
            </div>
            {saveActions}
            {step.kind === 'VOCAB_TEST' && (
              <p className="rounded-2xl bg-teal-50/70 p-3 text-xs font-semibold text-teal-800">
                Слова теста — из списка слов юнита. Хочешь добавить/поправить слова — включи шаг «Вокабуляр» в этом же режиме: там правка слов прямо в списке.
              </p>
            )}
            {step.kind === 'QUIZ' && (
              <p className="rounded-2xl bg-teal-50/70 p-3 text-xs font-semibold text-teal-800">
                Вопросы проверки правятся во вкладке «🛠 Редактор» → «Вопросы»; состав вопросов шага — там же в разделе «Шаги».
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function LessonStepper({
  unit,
  onStartPractice,
  edit = false,
  onUnitChanged,
  onBack,
  onOpenUnit,
  nextUnitId,
}: LessonStepperProps) {
  const settings = usePlayer((s) => s.settings)
  const profile = usePlayer((s) => s.profile)
  const speechLang = unit.course.speechLang
  const speechRate = settings.speechRate
  const steps = unit.steps

  // Сигнатура шагов: меняется при пересоздании/перестановке шагов → прогресс сбросится
  const signature = useMemo(() => steps.map((s) => s.id).join(','), [steps])
  // Ленивая гидрация прогресса из localStorage (один раз при монтировании).
  // LessonStepper монтируется только после загрузки юнита на клиенте, поэтому
  // localStorage безопасен, а смена юнита обрабатывается key={unit.id} (ремаунт).
  const [initial] = useState(() => loadProgress(unit.id, signature, steps.length))
  const [current, setCurrent] = useState(initial.current)
  const [completed, setCompleted] = useState<number[]>(initial.completed)
  const [quizResults, setQuizResults] = useState<Record<number, { correct: number; total: number }>>({})
  // ── Сводка тренажёров «ГалИНКИ» (порядка «на первом столько правильных, на втором столько») ──
  const [trainerResults, setTrainerResults] = useState<Record<string, { id: string; title: string; correct: number; wrong: number }>>({})
  const handleTrainerAnswer = useCallback((b: { id: string; title: string }, correct: boolean) => {
    setTrainerResults((prev) => {
      const cur = prev[b.id] ?? { id: b.id, title: b.title, correct: 0, wrong: 0 }
      return { ...prev, [b.id]: { ...cur, title: b.title, correct: cur.correct + (correct ? 1 : 0), wrong: cur.wrong + (correct ? 0 : 1) } }
    })
  }, [])
  // ── Статистика попытки юнита: результат + лучшая прошлая попытка (для подсветки) ──
  const [attemptStats, setAttemptStats] = useState<{ attempt: { correct: number; wrong: number; percent: number }; prevBest: { correct: number; wrong: number; percent: number } | null } | null>(null)
  // Зеркало quizResults для finishLesson (замыкание не устаревает — бипки и попытка
  // сохраняются с актуальными результатами всех тестов юнита). Синхронизация в
  // эффекте: на момент завершения урока все результаты тестов уже внутри.
  const quizResultsRef = useRef(quizResults)
  useEffect(() => {
    quizResultsRef.current = quizResults
  }, [quizResults])

  // ── Счётчик живых ответов в заданиях шагов (диктанты, вводы, сборки, тесты,
  // пары, произношение): раньше учитывались только QUIZ/VOCAB_TEST-шаги, и урок,
  // целиком состоящий из диктантов, заканчивался со сводкой 0/0/0% (жалоба игрока).
  // Ref — чтобы не перерисовывать урок на каждый ответ.
  const attemptTallyRef = useRef({ correct: 0, wrong: 0 })
  const handleLessonAnswer = useCallback((correct: boolean) => {
    attemptTallyRef.current[correct ? 'correct' : 'wrong'] += 1
  }, [])

  // ── Детальный прогресс урока на сервере (перезагрузка не сбрасывает задания) ──
  // Сервер — источник правды: грузим ДО рендера урока, чтобы шаги восстановились
  // сразу в правильном состоянии (решённые задания, очередь штрафных, страница).
  // Пока загрузка идёт — показываем спиннер (юнит и так грузится асинхронно).
  // LessonStepper монтируется заново на каждый юнит (key={unit.id}) — сброс в
  // null не нужен, стартовое состояние и так loading.
  const [serverSteps, setServerSteps] = useState<Record<string, StoredStepProgress> | null>(null)
  useEffect(() => {
    let alive = true
    api
      .getLessonProgress(profile.id, unit.id)
      .then((res) => {
        if (!alive) return
        const loaded = res.steps ?? {}
        setServerSteps(loaded)
        // Флаги завершённых шагов с сервера: объединяем с localStorage-прогрессом —
        // урок, законченный на другом устройстве, открывается уже пройденным
        const idToIdx = new Map(steps.map((s, i) => [s.id, i]))
        const fromServer = Object.entries(loaded)
          .filter(([, d]) => d?.completed === true)
          .map(([sid]) => idToIdx.get(sid))
          .filter((i): i is number => i !== undefined)
        if (fromServer.length > 0) {
          setCompleted((prev) => Array.from(new Set([...prev, ...fromServer])).sort((a, b) => a - b))
        }
        // Результаты тестов шагов тоже восстанавливаем (quizAnswered/quizCorrect):
        // без этого возврат к пройденному шагу не переспрашивает вопросы (resume),
        // и сводка попытки юнита оставалась бы пустой
        const restoredResults: Record<number, { correct: number; total: number }> = {}
        for (const [sid, d] of Object.entries(loaded)) {
          const idx = idToIdx.get(sid)
          const answered = Math.floor(Number(d?.quizAnswered) || 0)
          if (idx !== undefined && answered > 0) {
            restoredResults[idx] = { correct: Math.floor(Number(d?.quizCorrect) || 0), total: answered }
          }
        }
        if (Object.keys(restoredResults).length > 0) {
          setQuizResults((prev) => ({ ...restoredResults, ...prev }))
        }
      })
      .catch(() => {
        if (alive) setServerSteps({}) // сервер недоступен — живём на localStorage
      })
    return () => {
      alive = false
    }
    // Шаги юнита стабильны в рамках монтирования (unit загружен до рендера
    // степпера), поэтому перезапускать загрузку на каждое обновление steps не нужно
  }, [unit.id, profile.id])

  // Стор прогресса: серверные данные + localStorage-фолбэк для шагов, которых
  // на сервере ещё нет (офлайн-прохождение)
  const progressStore = useMemo<LessonProgressStore>(() => {
    const local = loadLocalLessonProgress(profile.id, unit.id)
    const merged: Record<string, StoredStepProgress> = { ...local }
    for (const [sid, data] of Object.entries(serverSteps ?? {})) merged[sid] = data
    return createLessonProgressStore(merged)
  }, [serverSteps, profile.id, unit.id])

  const persistStep = useCallback(
    (stepId: string, data: StoredStepProgress): Promise<void> => {
      progressStore.setStep(stepId, data)
      // Возвращаем промис: перед «Завершить урок» дождёмся записи на сервер
      return persistStepProgress(profile.id, unit.id, stepId, data)
    },
    [progressStore, profile.id, unit.id],
  )

  // Сохранение прогресса при изменениях (шаги И текущая позиция — см. loadProgress)
  useEffect(() => {
    try {
      localStorage.setItem(`idioma-lesson-${unit.id}`, JSON.stringify({ completed, sig: signature, current }))
    } catch {
      // ignore
    }
  }, [completed, current, unit.id, signature])

  const markCompleted = useCallback(
    (i: number): Promise<void> => {
      setCompleted((prev) => (prev.includes(i) ? prev : [...prev, i].sort((a, b) => a - b)))
      // Флаг шага на сервер: для legacy-шагов (теория, проверка, тест слов,
      // старые блочные) это ЕДИНСТВЕННЫЙ сигнал завершённости — сервер требует
      // его при валидации «Завершить урок». Блочным шагам «эталона Gemini»
      // флаг ставит сам LessonContentView (вместе с решёнными заданиями).
      const st = steps[i]
      if (!st) return Promise.resolve()
      const isGeminiBlocks = st.kind === 'BLOCKS' && (st.body as { format?: string } | null)?.format === 'gemini'
      if (isGeminiBlocks) return Promise.resolve()
      // MERGE, а не замена: запись {completed:true} стирала бы решённые вопросы
      // и счётчики legacy-тестов — возврат к шагу сбрасывал бы прогресс.
      // Промис возвращаем: goNext дождётся его перед «Завершить урок»
      const prev = progressStore.getStep(st.id)
      return persistStep(st.id, { ...prev, completed: true })
    },
    [steps, persistStep, progressStore],
  )

  // ── Бипки: юнит пройден — отмечаем учебный день на сервере ──
  const [studyNote, setStudyNote] = useState<string | null>(null)
  const [bunAwarded, setBunAwarded] = useState<BunDto | null>(null)
  const { toast } = useToast()

  const finishLesson = useCallback(() => {
    const p = usePlayer.getState().profile
    const dayPayload = {
      playerId: p.id,
      unitId: unit.id,
      localDay: localDayKey(),
      tzOffset: localTzOffset(),
    }
    // СЕРВЕРНАЯ ПРОВЕРКА: бипка и «урок пройден» только если решены задания
    // ВСЕХ шагов. Раньше можно было допрыгнуть до последнего шага чипсами и
    // получить бипку, не проходя сам урок — теперь сервер это отсекает.
    // Один повтор через 1.2 с: последний persist шага мог ещё лететь, когда
    // сервер проверял (гонка «Дальше» → completeLesson — урок не завершался).
    const completeOnce = () => api.completeLesson({ playerId: p.id, unitId: unit.id })
    completeOnce()
      .then((res) => {
        if (!res.ok && (res.unsolved ?? 0) > 0) {
          return new Promise<typeof res>((resolve) => window.setTimeout(() => resolve(completeOnce()), 1200))
        }
        return res
      })
      .then((res) => {
        if (!res.ok) {
          toast({
            title: 'Урок ещё не пройден полностью',
            description: res.unsolvedTitles?.length
              ? `Не доведены шаги: ${res.unsolvedTitles.slice(0, 4).join(' · ')}${res.unsolvedTitles.length > 4 ? '…' : ''}`
              : 'Пройдите задания всех шагов урока — бипка начисляется только за полностью пройденный урок.',
            variant: 'destructive',
          })
          return
        }
        // Прогресс юнита: урок полностью пройден (для меню юнитов)
        void api.saveUnitProgress({ playerId: p.id, unitId: unit.id, completed: true }).catch(() => undefined)
        // ── Статистика попытки: сумма результатов всех проверок юнита (тесты,
        // тест слов, тест-блоки). Тренажёры «ГалИНКИ» считаются отдельно —
        // они показываются в сводке тренажёров и не смешиваются с ответами.
        // Пытаемся сохранить ВСЕГДА (даже 0/0): попытка — это и запись в
        // «Истории» профиля (какие юниты когда проходил). Уроки без тестов
        // тоже должны попасть в историю, иначе день пройдёт незаметно.
        let runCorrect = 0
        let runWrong = 0
        for (const r of Object.values(quizResultsRef.current)) {
          runCorrect += r.correct
          runWrong += Math.max(0, r.total - r.correct)
        }
        // + живые ответы заданий блочных шагов (диктант, ввод, сборка, пары…)
        runCorrect += attemptTallyRef.current.correct
        runWrong += attemptTallyRef.current.wrong
        // ── Разбор ошибок попытки: клик по плашке юнита в «Истории» покажет,
        // что спрашивали, что ученик ответил и что было правильно.
        // Источники: ошибки вопросов юнита (quizMistakes) и ошибённые слова
        // (wordMistakes) этого юнита из «Работы над ошибками»
        const state = usePlayer.getState()
        const mistakeRows: { prompt: string; your: string; correct: string }[] = []
        for (const m of state.quizMistakes) {
          if (m.unitId && m.unitId !== unit.id) continue
          mistakeRows.push({ prompt: m.prompt, your: m.your, correct: m.correct })
        }
        for (const m of state.wordMistakes) {
          if (m.unitId && m.unitId !== unit.id) continue
          mistakeRows.push({ prompt: `Слово: ${m.term}`, your: '', correct: m.translation })
        }
        void api
          .saveUnitAttempt({ playerId: p.id, unitId: unit.id, correct: runCorrect, wrong: runWrong, mistakes: mistakeRows })
          .then((att) => {
            setAttemptStats({
              attempt: { correct: att.attempt.correct, wrong: att.attempt.wrong ?? 0, percent: att.attempt.percent },
              prevBest: att.prevBest ? { correct: att.prevBest.correct, wrong: att.prevBest.wrong ?? 0, percent: att.prevBest.percent } : null,
            })
          })
          .catch(() => undefined)
        return api
          .recordStudyDay({ ...dayPayload, name: p.name, avatar: p.avatar })
          .then((res2) => {
            applyServerStats(res2.stats)
            const daysLeft = BUN_STREAK_AT - (res2.streak % BUN_STREAK_AT)
            if (res2.bun) {
              const awarded = bunKind(res2.bun.index)
              setBunAwarded(res2.bun)
              setStudyNote(`${awarded.emoji} ${awarded.name} — ваша! Бипок: ${res2.streak} подряд`)
              toast({
                title: `${awarded.emoji} ${awarded.name} — ваша!`,
                description: '30 бипок подряд — булочка Галлины на складе. Обменяйте её на подарок в профиле!',
              })
            } else if (res2.countedToday) {
              setStudyNote(`⚡ Бипка за сегодня! Бипок: ${res2.streak} · до булочки Галлины: ${daysLeft} ${daysLeft === 1 ? 'день' : 'дн.'}`)
            } else {
              setStudyNote(`⚡ Бипка за сегодня уже получена · бипок: ${res2.streak}`)
            }
          })
      })
      .catch(() => {
        // Сервер недоступен — бипка не теряется: уйдёт в очередь и дОтправится
        // при запуске приложения / возврате на вкладку / следующей бипке
        queueStudyDay(dayPayload)
        setStudyNote('⚡ Бипка сохранена и догрузится сама, когда связь появится')
      })
  }, [unit.id, toast])

  // ── Дозасчитывание юнита «задним числом» ──
  // Юниты, пройденные до появления счётчика (или на другом устройстве), при
  // открытии полностью завершённого урока отправляем на сервер без бипки
  // (bip: false) — раз в жизни на этом устройстве, сервер сам не задвоит.
  useEffect(() => {
    const flagKey = `idioma-unit-counted-${unit.id}`
    const isFullyDone = steps.length > 0 && initial.completed.length >= steps.length
    if (!isFullyDone) return
    try {
      if (localStorage.getItem(flagKey)) return
      const p = usePlayer.getState().profile
      const backfillPayload = {
        playerId: p.id,
        unitId: unit.id,
        bip: false,
        localDay: localDayKey(),
        tzOffset: localTzOffset(),
      }
      api
        .recordStudyDay({ ...backfillPayload, name: p.name, avatar: p.avatar })
        .then((res) => {
          applyServerStats(res.stats)
          try {
            localStorage.setItem(flagKey, '1')
          } catch {
            // ignore
          }
        })
        .catch(() => {
          // Не теряем дозасчитывание: в очередь (без бипки), повторим позже
          queueStudyDay(backfillPayload)
        })
    } catch {
      // localStorage недоступен — дозасчитывание пропускаем
    }
  }, [])

  const goNext = useCallback(() => {
    // Последний шаг: сначала ДОЖИДАЕМСЯ записи флага шага на сервер, только
    // потом «Завершить урок» — иначе completeLesson приходил раньше persist,
    // сервер не видел последний шаг и не пускал завершить юнит (жалоба игрока)
    const persist = markCompleted(current)
    if (current === steps.length - 1) {
      void Promise.resolve(persist).then(() => finishLesson())
    }
    setCurrent((c) => Math.min(c + 1, steps.length))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [current, markCompleted, steps.length, finishLesson])

  const goBack = useCallback(() => {
    setCurrent((c) => Math.max(0, c - 1))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const finished = current >= steps.length
  const progressValue = steps.length ? (completed.length / steps.length) * 100 : 0

  // Вопросы для QUIZ-шага
  const questionsById = useMemo(() => new Map(unit.questions.map((q) => [q.id, q])), [unit.questions])

  // Прогресс юнита: ошибки/освоенные слова тестов пишутся на сервер сразу после
  // проверки/теста (меню юнитов покажет «ошибок N» и «слова 43/72»)
  const recordProgress = useCallback(
    (data: { errors?: number; correctWordIds?: string[] }) => {
      const p = usePlayer.getState().profile
      void api.saveUnitProgress({ playerId: p.id, unitId: unit.id, ...data }).catch(() => undefined)
    },
    [unit.id],
  )

  const toQuizQuestion = useCallback(
    (q: QuestionItem): QuizQuestion => ({
      id: q.id,
      type: q.type,
      topic: q.topic,
      prompt: q.prompt,
      options: q.options,
      audioText: q.audioText,
      audioUrl: q.audioUrl,
      imageUrl: q.imageUrl,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      ruleTag: q.ruleTag,
      // Требования к текстовому ответу (Task 2-a) — едут в проверку вместе с вопросом
      minWords: q.minWords,
      requiredTokens: q.requiredTokens,
      speechLang,
    }),
    [speechLang],
  )

  if (steps.length === 0) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
        Урок пока пуст — добавьте слова, грамматику и вопросы во вкладке «Редактор».
      </div>
    )
  }

  // Детальный прогресс шагов ещё грузится — короткий спиннер вместо урока,
  // чтобы шаги не мигали «непройденным» состоянием до восстановления
  if (serverSteps === null) {
    return (
      <div className="grid place-items-center py-16 text-teal-500">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    )
  }

  // ── Блокировка чипсов шагов: перепрыгнуть непройденные нельзя ──
  // Раньше любой шаг открывался кликом: допрыгнул до последнего, нажал «Далее»
  // — и урок «завершён» с бипкой, без прохождения самого урока. Теперь открытой
  // является только граница: пройденные шаги (обзор) + первый непройденный.
  const frontier = (() => {
    for (let i = 0; i < steps.length; i++) if (!completed.includes(i)) return i
    return steps.length // всё пройдено
  })()

  const step = steps[Math.min(current, steps.length - 1)]
  const quizBody = step.kind === 'QUIZ' ? (step.body as QuizBody) : null
  // Вопросы QUIZ-шага: если у шага есть questionIds, но ВСЕ они «мёртвые»
  // (вопросы удалялись/пересоздавались, а шаг остался со старыми ссылками),
  // подхватываем пул вопросов юнита — урок не должен ломаться из-за рассинхрона
  const quizQuestions = quizBody
    ? (() => {
        const resolved = (quizBody.questionIds ?? [])
          .map((id) => questionsById.get(id))
          .filter(Boolean)
          .map((q) => toQuizQuestion(q!))
        if (resolved.length > 0 || unit.questions.length === 0) return resolved
        return shuffleArr(unit.questions.map(toQuizQuestion)).slice(0, 15)
      })()
    : []
  // Дальше нельзя, пока не пройдена проверка (QUIZ), тест слов (VOCAB_TEST)
  // или задания блочного шага (BLOCKS): тесты и сборки слова — но в режиме правки
  // шага ходим свободно
  const stepBlocked =
    !edit &&
    (step.kind === 'QUIZ' || step.kind === 'VOCAB_TEST' || (step.kind === 'BLOCKS' && hasGateBlocks(step.body))) &&
    !completed.includes(current)
  const isLast = current === steps.length - 1
  // Связка legacy-тестов шага с персистентным прогрессом: решённые вопросы
  // восстанавливаются при возврате (кнопки «Назад»/чипсы шагов).
  // Обычный объект, НЕ useMemo: после ранних возвратов хуки вызывать нельзя.
  const quizProgressBinding: QuizProgressBinding = {
    store: progressStore,
    stepId: step.id,
    persist: (data: StoredStepProgress) => persistStep(step.id, data),
  }

  return (
    <div className="space-y-4">
      {/* ── Прогресс-шкала (сверху) ── */}
      <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="text-sm font-black text-gray-800">
            {finished ? '🎉 Урок пройден' : step.kind === 'INTRO' ? '🎯 Обзор' : step.label ? `${step.label} из ${steps.length}` : `Шаг ${current} из ${steps.length - 1}`}
          </span>
          <span className="text-xs font-bold text-teal-600">
            {Math.round(progressValue)}% · {completed.length}/{steps.length} шагов
          </span>
        </div>
        <Progress value={progressValue} className="h-2.5 bg-orange-100 [&>div]:bg-teal-500" aria-label="Прогресс урока" />
        <div className="sr-only" aria-live="polite">
          {finished ? 'Урок пройден полностью.' : `Пройдено ${completed.length} из ${steps.length} шагов.`}
        </div>

        {/* Чипсы шагов: ✓ пройден, ● текущий, ○ впереди. Впереди — ЗАКРЫТО:
            перейти можно только к пройденным шагам и к границе (первому
            непройденному) — перепрыгивать задания нельзя.
            flex-wrap: плашки переносятся на следующую строку — на телефоне
            все шаги видны сразу (запрос: «изначально всё вмещалось на экране»),
            без горизонтальной прокрутки */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {steps.map((s, i) => {
            const done = completed.includes(i)
            const isCurrent = i === current
            const locked = !edit && i > frontier
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (locked) return
                  setCurrent(i)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
                disabled={locked}
                aria-label={`${STEP_KIND_META[s.kind].label}: ${s.title}${done ? ' (пройден)' : locked ? ' (закрыт — сначала пройдите предыдущие шаги)' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
                title={locked ? 'Шаг закрыт: сначала пройдите предыдущие' : undefined}
                className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-black transition ${
                  locked
                    ? 'cursor-not-allowed bg-gray-100 text-gray-300'
                    : isCurrent
                      ? 'cursor-pointer bg-orange-500 text-white shadow-sm'
                      : done
                        ? 'cursor-pointer bg-teal-100 text-teal-700 hover:bg-teal-200'
                        : 'cursor-pointer bg-gray-100 text-gray-400 hover:bg-gray-200 hover:text-gray-600'
                }`}
              >
                {locked ? <span aria-hidden>🔒</span> : done ? <Check className="h-3.5 w-3.5" /> : <span aria-hidden>{STEP_KIND_META[s.kind].icon}</span>}
                {s.label ?? (s.kind === 'INTRO' ? 'Обзор' : s.kind === 'QUIZ' ? `Шаг ${i} · Проверка` : s.kind === 'VOCAB_TEST' ? `Шаг ${i} · Слова` : `Шаг ${i}`)}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Навигация шагов (НАВЕРХУ, сразу под прогрессом) ──
          Раньше «К следующему шагу» висела под заданиями — на телефоне она
          оказывалась прямо под пальцем, и случайный тап уводил вперёд посреди
          теста (жалоба игрока). Теперь кнопки стоят над контентом шага:
          случайно задеть их при вводе ответа невозможно.
          Пока шаг не пройден, кнопки «Дальше» нет вообще (запрос игрока):
          она не отвлекает и не позволяет перепрыгнуть непройденные тесты. */}
      {!finished && (
        <nav className="flex gap-2" aria-label="Навигация по шагам урока">
          <Button
            onClick={goBack}
            disabled={current === 0}
            variant="outline"
            className="h-12 flex-1 rounded-2xl border-2 border-orange-100 font-black text-gray-500 hover:bg-orange-50 disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" /> Назад
          </Button>
          {!stepBlocked && (
            <Button
              onClick={goNext}
              className="h-12 flex-[2] rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
            >
              {isLast ? 'Завершить урок' : 'К следующему шагу'}
              <ChevronRight className="ml-1 h-5 w-5" />
            </Button>
          )}
        </nav>
      )}

      {/* ── Контент шага ── */}
      {finished ? (
        <div className="rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <div className="text-6xl" aria-hidden>
            🥐
          </div>
          <h2 className="mt-2 text-2xl font-black text-gray-900">Урок пройден!</h2>
          <p className="mt-1 text-sm font-semibold text-gray-500">
            Все {steps.length} шагов юнита «{unit.title}» завершены
          </p>
          {Object.entries(quizResults).length > 0 && (
            <div className="mt-3 inline-block rounded-2xl bg-teal-50 px-5 py-2 font-black text-teal-700">
              {Object.values(quizResults)
                .map((r) => `Проверка: ${r.correct}/${r.total}`)
                .join(' · ')}
            </div>
          )}

          {/* ── Статистика попытки: правильно/неправильно/процент + прошлая лучшая.
              Подсветка против прошлой лучшей попытки: лучше — зелёный,
              хуже — красный, поровну — серый; первой попытке — нейтральный ── */}
          {attemptStats && (() => {
            const prev = attemptStats.prevBest
            const cmp = (now: number, before?: number) =>
              before === undefined ? 'text-gray-800' : now > before ? 'text-emerald-600' : now < before ? 'text-rose-600' : 'text-gray-400'
            return (
              <div className="mx-auto mt-4 max-w-md rounded-3xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-4">
                <div className="text-sm font-black text-gray-700">Статистика попытки</div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className={`text-2xl font-black ${cmp(attemptStats.attempt.correct, prev?.correct)}`}>{attemptStats.attempt.correct}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">правильно</div>
                  </div>
                  <div>
                    <div className={`text-2xl font-black ${cmp(attemptStats.attempt.wrong, prev?.wrong)}`}>{attemptStats.attempt.wrong}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">неправильно</div>
                  </div>
                  <div>
                    <div className={`text-2xl font-black ${cmp(attemptStats.attempt.percent, prev?.percent)}`}>{attemptStats.attempt.percent}%</div>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">верных ответов</div>
                  </div>
                </div>
                <p className="mt-2 text-[11px] font-semibold leading-snug text-gray-400">
                  {prev ? (
                    <>
                      Прошлая лучшая попытка: правильно {prev.correct}, неправильно {prev.wrong}, {prev.percent}%.{' '}
                      <span className="text-emerald-500">Зелёный — лучше</span> · <span className="text-rose-500">красный — хуже</span> · <span>серый — поровну</span>
                    </>
                  ) : (
                    'Это ваша первая попытка — следующий результат сравним с этим.'
                  )}
                </p>
              </div>
            )
          })()}

          {/* ── Сводка тренажёров «ГалИНКИ» юнита: на первом столько правильных, на втором столько ── */}
          {Object.keys(trainerResults).length > 0 && (
            <div className="mx-auto mt-3 max-w-md rounded-3xl border border-amber-200 bg-amber-50/70 p-4 text-left">
              <div className="text-sm font-black text-amber-800">🎴 Тренажёры юнита</div>
              <div className="mt-1.5 space-y-1">
                {Object.values(trainerResults).map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3 text-sm font-bold text-gray-700">
                    <span className="min-w-0 truncate">«{t.title}»</span>
                    <span className="shrink-0">
                      правильно <span className="text-emerald-600">{t.correct}</span> · ошибок <span className="text-rose-500">{t.wrong}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {bunAwarded && (
            <div className="mx-auto mt-4 max-w-sm rounded-3xl border-2 border-orange-300 bg-orange-50 p-4">
              <img
                src={bunKind(bunAwarded.index).img}
                alt={bunKind(bunAwarded.index).name}
                className="mx-auto h-20 w-20 object-contain drop-shadow-[0_4px_10px_rgba(234,88,12,0.3)]"
                aria-hidden
              />
              <div className="mt-1 font-black text-orange-600">{bunKind(bunAwarded.index).name} — ваша!</div>
              <div className="mt-1 text-xs font-semibold text-gray-500">
                30 бипок подряд! Булочка на складе в профиле — выберите награду, которую хотите получить.
              </div>
            </div>
          )}
          {studyNote && !bunAwarded && (
            <div className="mt-3 inline-block rounded-2xl bg-orange-50 px-5 py-2 text-sm font-bold text-orange-600">{studyNote}</div>
          )}
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              onClick={() => onStartPractice(unit.courseId, unit.id)}
              className="h-12 rounded-2xl bg-orange-500 px-6 font-black shadow-lg shadow-orange-200 hover:bg-orange-600"
            >
              <Zap className="mr-1 h-5 w-5" /> Практика юнита
            </Button>
            {/* К меню юнитов и следующий юнит — вместо «Пройти заново» (запрос игрока) */}
            {onBack && (
              <Button onClick={onBack} variant="outline" className="h-12 rounded-2xl px-6 font-black">
                ← К меню юнитов
              </Button>
            )}
            {nextUnitId && onOpenUnit && (
              <Button
                onClick={() => onOpenUnit(nextUnitId)}
                variant="outline"
                className="h-12 rounded-2xl border-2 border-teal-200 px-6 font-black text-teal-700 hover:bg-teal-50"
              >
                Следующий юнит <ChevronRight className="ml-1 h-5 w-5" />
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Шапка шага: у QUIZ-шагов («Проверка · Ответьте на вопросы юнита»)
              убрана — заголовок съедал место, а проверка говорит сама за себя
              и уже помечена в прогресс-шкале (запрос игрока) */}
          {step.kind !== 'QUIZ' && (
            <header className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-teal-500 text-lg font-black text-white" aria-hidden>
                {step.kind === 'INTRO' ? <GraduationCap className="h-5 w-5" /> : step.kind === 'VOCABULARY' ? '📖' : step.kind === 'VOCAB_TEST' ? '🔤' : step.kind === 'BLOCKS' ? '📄' : '📘'}
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-black leading-tight text-gray-900">{step.title}</h2>
                {step.subtitle && <p className="truncate text-xs text-gray-400">{step.subtitle}</p>}
              </div>
            </header>
          )}

          {/* ── Контент шага: в режиме правки — оверлей-редактор поверх урока,
              иначе обычный вид (тот же, что всегда) ── */}
          {edit ? (
            <StepOverlayEditor key={step.id} step={step} unit={unit} onSaved={onUnitChanged} />
          ) : (
            <>
              {step.kind === 'INTRO' && <IntroView body={step.body as IntroBody} />}
              {step.kind === 'THEORY' && <TheoryView body={step.body as TheoryBody} speechLang={speechLang} speechRate={speechRate} />}
              {step.kind === 'BLOCKS' && (
                <StepBlocksView
                  key={step.id}
                  body={step.body}
                  speechLang={speechLang}
                  speechRate={speechRate}
                  // Юнит-владелец: ошибки заданий уходят в «Работу над ошибками» с его id
                  unitMeta={{ id: unit.id, title: unit.title }}
                  // Персистентный прогресс шага: решённые задания и очередь
                  // штрафных живут на сервере — перезагрузка не сбрасывает
                  progress={{
                    store: progressStore,
                    stepId: step.id,
                    persist: (data: StoredStepProgress) => persistStep(step.id, data),
                  }}
                  // Ответы в тренажёрах «ГалИНКИ»: сводка на экране завершения юнита
                  onTrainerAnswer={handleTrainerAnswer}
                  // Живые ответы заданий шага: правильные/ошибки идут в статистику попытки
                  onAnswer={handleLessonAnswer}
                  onComplete={() => {
                    markCompleted(current)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  onWrong={() => recordProgress({ errors: 1 })}
                />
              )}
              {step.kind === 'VOCABULARY' && <VocabularyView body={step.body as VocabularyBody} unit={unit} />}
              {step.kind === 'VOCAB_TEST' && (
                <VocabTestView
                  key={step.id}
                  body={step.body as VocabTestBody}
                  unit={unit}
                  speechLang={speechLang}
                  speechRate={speechRate}
                  progress={quizProgressBinding}
                  onFinish={(correct, total, extra) => {
                    setQuizResults((prev) => ({ ...prev, [current]: { correct, total } }))
                    markCompleted(current)
                    // Прогресс юнита: ошибки теста + освоенные слова (43/72 в меню юнитов)
                    recordProgress({ errors: extra.wrongCount, correctWordIds: extra.correctWordIds })
                  }}
                />
              )}
              {step.kind === 'QUIZ' &&
                (quizBody?.batchSize && quizBody.rules?.length ? (
                  <AdaptiveQuiz
                    key={step.id}
                    questions={quizQuestions}
                    rules={quizBody.rules}
                    batchSize={quizBody.batchSize}
                    intro={quizBody.intro}
                    speechLang={speechLang}
                    speechRate={speechRate}
                    unitMeta={{ id: unit.id, title: unit.title }}
                    progress={quizProgressBinding}
                    onFinish={(correct, total, wrong) => {
                      setQuizResults((prev) => ({ ...prev, [current]: { correct, total } }))
                      markCompleted(current)
                      recordProgress({ errors: wrong })
                    }}
                  />
                ) : (
                  <LessonQuiz
                    key={step.id}
                    questions={quizQuestions}
                    intro={quizBody?.intro}
                    unitMeta={{ id: unit.id, title: unit.title }}
                    // Пул похожих вопросов юнита — для пенальти «+5 похожих» за ошибку
                    similarPool={unit.questions.map(toQuizQuestion)}
                    progress={quizProgressBinding}
                    onFinish={(correct, total, wrong) => {
                      setQuizResults((prev) => ({ ...prev, [current]: { correct, total } }))
                      markCompleted(current)
                      recordProgress({ errors: wrong })
                    }}
                  />
                ))}
            </>
          )}
        </>
      )}
    </div>
  )
}
