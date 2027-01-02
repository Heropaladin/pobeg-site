'use client'

// ─── Блоки урока: «Тренажёр ГалИНКИ» и «Задание» (домашнее задание) ──────────────
// Оба блока живут в Unit.content JSONB (модель src/lib/lesson-content.ts):
//   • galinki — полноценный SRS-тренажёр «ГалИНКИ» со словами ЮНИТА (учитель
//     может править список пикером словаря): свободный (без цели) или
//     тренажёр-задание с целью «время/баллы». Тренажёры с целью одного юнита
//     СВЯЗАНЫ: общий SRS-прогресс слов (один снапшот IndexedDB) и общая
//     статистика проблем (src/lib/galinki-goal.ts) — во втором тренажёре
//     проблемные слова показываются чаще. Цель достигнута → «Дальше» страницы
//     загорается, тренироваться можно и дальше.
//   • assignment — форма-заготовка (сочинение или перевод текста): ученик пишет
//     работу и жмёт «Отправить на проверку» — она уезжает в папку «Домашка»
//     преподавателя (аккаунт Li); после проверки на этой же странице появляется
//     ревью (правки, комментарий, оценка) под текстом ученика.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpenCheck, CheckCircle2, Loader2, NotebookPen, PenLine, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api, type HomeworkSubmissionDto } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { refreshHomeworkBadge } from '@/lib/homework-badge'
import { sanitizeRichHtml } from '@/lib/rich-text'
import { galinkiPriorityWords, recordGalinkiAnswer } from '@/lib/galinki-goal'
import type { SrsRating } from '@/lib/srs'
import { GalinkiTrainer, type GalinkiGoal, type GalinkiInlineSource } from './galinki-trainer'
import type { AssignmentBlock, GalinkiBlock } from '@/lib/lesson-content'
import type { DeckTrainItemDto } from '@/lib/api'

// ═══ Тренажёр ГалИНКИ внутри урока ═════════════════════════════════════════════

export function GalinkiBlockView({
  block,
  lang,
  unitMeta,
  onSolvedChange,
  onTrainerAnswer,
}: {
  block: GalinkiBlock
  lang: string
  unitMeta?: { id: string; title: string }
  /** Цель достигнута (только у тренажёра-задания) — страница загорает «Дальше» */
  onSolvedChange?: (solved: boolean) => void
  /** Каждый ответ — для сводки тренажёров в конце юнита */
  onTrainerAnswer?: (block: { id: string; title: string }, correct: boolean) => void
}) {
  const playerId = usePlayer((s) => s.profile.id)
  const addWordMistake = usePlayer((s) => s.addWordMistake)
  const markWordCorrect = usePlayer((s) => s.markWordCorrect)

  const goal: GalinkiGoal | null =
    block.goal === 'time'
      ? { kind: 'time', value: block.goalMinutes ?? 5 }
      : block.goal === 'points'
        ? { kind: 'points', value: block.goalPoints ?? 30 }
        : block.goal === 'levels'
          ? { kind: 'levels', value: 0 } // цель считается в тренажёре: 10 РАЗНЫХ вопросов по 2 раза без ошибок (меньше 10 вопросов — все)
          : null
  const isGoalTrainer = goal !== null

  // Слова блока → карточки тренажёра (выводим из данных, без эффекта/state).
  // Пересоздание объекта inline не перезапускает загрузку: тренажёр ключуется
  // списком id слов (inlineKey).
  const inline = useMemo<GalinkiInlineSource | null>(() => {
    const items: DeckTrainItemDto[] = block.words
      .filter((w) => w.term.trim() && w.translation.trim())
      .map((w) => ({
        id: w.id,
        masteryLevel: 1,
        levelProgress: 0,
        srsInterval: 0,
        srsDue: 0, // мгновенно «к делу»: patched из IndexedDB внутри тренажёра
        word: w.term,
        translation: w.translation,
        transcription: w.transcription,
        audioUrl: w.audioUrl,
        imageUrl: w.imageUrl,
      }))
    if (items.length === 0) return null
    return {
      name: block.title.trim() || 'ГалИНКИ — слова юнита',
      language: lang,
      items,
    }
  }, [block.words, block.title, lang])

  // Проблемные слова юнита по общей статистике goal-тренажёров: читается ОДИН раз
  // при монтировании тренажёра (useState-инициализатор) — статистика растёт во
  // время сессии, но приоритет фиксируется на старте, иначе загрузка слов
  // перезапускалась бы на каждом ответе и сбрасывала прогресс
  const unitIdKey = unitMeta?.id ?? 'x'
  const [priorityWords] = useState<string[]>(() =>
    isGoalTrainer ? galinkiPriorityWords(unitIdKey, block.words.filter((w) => w.term.trim()).map((w) => w.term)) : [],
  )

  // Каждый ответ: в общую статистику юнита (связка тренажёров) + наверх для сводки
  const handleAnswer = useCallback(
    (correct: boolean, word: string, rating: SrsRating) => {
      recordGalinkiAnswer(unitIdKey, word, rating)
      onTrainerAnswer?.({ id: block.id, title: block.title.trim() || 'Тренажёр «ГалИНКИ»' }, correct)
    },
    [unitIdKey, block.id, block.title, onTrainerAnswer],
  )

  const handleGoalReached = useCallback(() => onSolvedChange?.(true), [onSolvedChange])

  if (!inline) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-amber-200 bg-amber-50/40 p-4 text-center text-sm text-gray-500">
        Тренажёр пока пуст — в юните нет слов для карточек.
      </div>
    )
  }

  // Тренажёры-задания (с целью) одного юнита делят ОДИН снапшот SRS: слова,
  // с которыми были проблемы в первом тренажёре, приходят во второй уже
  // «проблемными» (ниже уровень — чаще возвращаются).
  const deckId = isGoalTrainer ? `unit-galinki-goal:${unitIdKey}` : `unit-galinki:${unitIdKey}:${block.id}`

  return (
    <div className="overflow-hidden rounded-3xl border border-amber-200/80 bg-gradient-to-b from-amber-50/70 to-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50/80 px-4 py-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-white text-base" aria-hidden>
          🎴
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black text-amber-900">{block.title.trim() || 'Тренажёр «ГалИНКИ»'}</div>
          <div className="text-[11px] font-semibold text-amber-700/70">
            {inline.items.length} слов · SRS с таймером
            {goal
              ? goal.kind === 'points'
                ? ` · цель: ${goal.value} баллов`
                : goal.kind === 'time'
                  ? ` · цель: ${goal.value} мин`
                  : ' · цель: 2-й уровень у слов'
              : ''}
          </div>
        </div>
        <BookOpenCheck className="h-4 w-4 shrink-0 text-amber-600/60" aria-hidden />
      </div>
      <GalinkiTrainer
        deckId={deckId}
        playerId={playerId}
        inline={inline}
        goal={goal}
        priorityWords={priorityWords}
        onGoalReached={handleGoalReached}
        onAnswerResult={handleAnswer}
        // Ошибка в тренажёре — та же «работа над ошибками», что и в тесте слов;
        // верный ответ поднимает стрик исправления
        onWrongWord={(word, translation) => {
          addWordMistake({
            term: word,
            translation,
            unitId: unitMeta?.id,
            unitTitle: unitMeta?.title,
          })
        }}
        onCorrectWord={(word) => {
          if (word.trim()) markWordCorrect(word)
        }}
      />
    </div>
  )
}

// ═══ Задание (домашнее задание) внутри урока ═══════════════════════════════════

const KIND_LABEL: Record<AssignmentBlock['kind'], string> = {
  essay: 'Сочинение',
  translation: 'Перевод текста',
}

export function AssignmentBlockView({
  block,
  unitMeta,
}: {
  block: AssignmentBlock
  unitMeta?: { id: string; title: string }
}) {
  const playerId = usePlayer((s) => s.profile.id)
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [submission, setSubmission] = useState<HomeworkSubmissionDto | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)

  // Моя работа по этому заданию: подставляем сохранённый текст и статус
  useEffect(() => {
    let alive = true
    setLoading(true)
    api
      .getHomeworkByBlock(block.id, playerId)
      .then((res) => {
        if (!alive) return
        setSubmission(res.submission)
        if (res.submission?.studentText) setText(res.submission.studentText)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [block.id, playerId])

  const submit = useCallback(async () => {
    if (!text.trim()) {
      toast({ title: 'Сначала напишите работу', variant: 'destructive' })
      return
    }
    setSending(true)
    try {
      const res = await api.submitHomework({
        playerId,
        blockId: block.id,
        unitId: unitMeta?.id ?? '',
        unitTitle: unitMeta?.title ?? '',
        taskTitle: block.title || KIND_LABEL[block.kind],
        taskInstructions: block.instructions,
        kind: block.kind,
        text,
      })
      setSubmission(res.submission)
      refreshHomeworkBadge()
      toast({ title: 'Работа отправлена на проверку', description: 'Преподаватель увидит её в папке «Домашка».' })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось отправить работу', variant: 'destructive' })
    } finally {
      setSending(false)
    }
  }, [block, playerId, text, toast, unitMeta])

  const returned = submission?.status === 'returned'
  const pending = submission?.status === 'submitted'

  return (
    <div className="space-y-3 rounded-3xl border-2 border-fuchsia-200/80 bg-gradient-to-b from-fuchsia-50/60 to-white p-4 shadow-sm sm:p-5">
      {/* Шапка задания */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-100 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-fuchsia-700">
              <NotebookPen className="h-3 w-3" aria-hidden />
              {KIND_LABEL[block.kind] || 'Задание'}
            </span>
            {pending && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-700">
                ⏳ На проверке
              </span>
            )}
            {returned && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-black text-teal-700">
                <CheckCircle2 className="h-3 w-3" aria-hidden /> Проверено
              </span>
            )}
          </div>
          <h3 className="font-black leading-snug text-gray-900">{block.title.trim() || 'Домашнее задание'}</h3>
        </div>
      </div>

      {/* Условия задания */}
      {block.instructions.trim() && (
        <div className="whitespace-pre-wrap rounded-2xl border border-fuchsia-100 bg-white p-3.5 text-[15px] font-semibold leading-relaxed text-gray-800">
          {block.instructions}
        </div>
      )}

      {/* Форма ответа ученика */}
      <div className="space-y-2">
        {loading ? (
          <div className="grid place-items-center py-6 text-fuchsia-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={block.kind === 'essay' ? 'Напишите сочинение здесь…' : 'Напишите перевод здесь…'}
              className="min-h-40 rounded-2xl border-fuchsia-200 text-[15px] font-medium focus-visible:ring-fuchsia-300"
              aria-label="Ваша работа"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => void submit()}
                disabled={sending || !text.trim()}
                className="h-11 flex-1 rounded-2xl bg-fuchsia-600 font-black text-white hover:bg-fuchsia-700 sm:flex-none sm:px-8"
              >
                {sending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
                {pending ? 'Отправить снова' : 'Отправить на проверку'}
              </Button>
              {pending && (
                <span className="text-xs font-semibold text-gray-400">
                  Работа уже отправлена — преподаватель вернёт её с правками
                </span>
              )}
              {submission && !text.trim() && (
                <span className="text-xs font-semibold text-gray-400">Текст работы восстановлен из последней сдачи</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* ── Ревью преподавателя: правки, комментарий, оценка — под текстом ученика ── */}
      {returned && submission && (
        <div className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-black text-teal-800">
              <PenLine className="h-4 w-4" aria-hidden /> Проверка преподавателя
            </span>
            {submission.grade.trim() && (
              <span className="rounded-full bg-teal-600 px-3 py-1 text-sm font-black text-white">Оценка: {submission.grade}</span>
            )}
          </div>
          {submission.reviewHtml.trim() ? (
            <div
              className="rich-editor max-h-96 overflow-y-auto rounded-2xl border border-teal-100 bg-white p-4 text-[15px] leading-relaxed text-gray-800 nice-scroll"
              // HTML прошёл санитизацию на стороне учителя перед сохранением
              dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(submission.reviewHtml) || '<p>—</p>' }}
            />
          ) : (
            <p className="text-sm text-gray-500">Правок в тексте нет — смотрите комментарий ниже.</p>
          )}
          {submission.reviewComment.trim() && (
            <div className="rounded-2xl bg-white p-3.5 text-sm font-semibold leading-relaxed text-gray-700">
              <span className="mr-1 font-black text-teal-700">Комментарий:</span>
              {submission.reviewComment}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
