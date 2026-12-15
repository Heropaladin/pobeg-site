'use client'

// ─── Страница «Домашка» — папка домашних заданий (ученики + учитель) ────────────
// Значок «Домашка» на панели есть у ВСЕХ пользователей:
//   • Ученик: пишет работу в блоке «Задание» урока и отправляет на проверку.
//     Здесь видит свои работы и статусы; открыв работу — видит СВОЙ текст и
//     ниже ревью преподавателя (правки, комментарий, оценка) — история в одном
//     месте. Открытие возвращённой работы гасит бейдж.
//   • Учитель (аккаунт Li): видит все присланные работы (кто прислал, что за
//     задание, из какого юнита, условия). Открывает работу и занимается
//     преподаванием: подчёркивает, красит, вносит правки прямо в тексте
//     (Word-редактор), оставляет комментарий, ставит оценку снизу и отсылает
//     работу обратно ученику.

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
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
import { api, type HomeworkSubmissionDto } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { useGodMode, isGodAccount } from '@/lib/god-mode'
import { useAuthState } from '@/lib/account'
import { sanitizeRichHtml } from '@/lib/rich-text'
import { refreshHomeworkBadge } from '@/lib/homework-badge'
import { useToast } from '@/hooks/use-toast'
import { RichTextEditor } from './rich-text-editor'
import { ArrowLeft, Check, CheckCircle2, Clock, Loader2, NotebookPen, PenLine, Send, X } from 'lucide-react'

// ── Режим страницы: учитель (Li) или ученик ──
// god-режим включается автоматически при входе под Li (syncGodAutoEnable);
// точный режим также приходит с сервера (mode: 'teacher' | 'student') —
// клиентский признак используется только для мгновенного первого рендера.

const KIND_LABEL: Record<string, string> = {
  essay: 'Сочинение',
  translation: 'Перевод текста',
}

function fmtDate(iso: string | null): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

/** Текст работы → HTML для редактора ревью: абзацы, ничего лишнего */
function textToHtml(text: string): string {
  return text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
    .join('')
}

export function HomeworkView() {
  const playerId = usePlayer((s) => s.profile.id)
  const { toast } = useToast()
  // Мгновенный первый рендер по локальному признаку; точный mode — с сервера
  const auth = useAuthState((s) => s.auth)
  const godEnabled = useGodMode((s) => s.enabled)
  const looksTeacher = Boolean(auth?.username && isGodAccount(auth.username) && godEnabled)
  const [mode, setMode] = useState<'teacher' | 'student'>(looksTeacher ? 'teacher' : 'student')
  const [submissions, setSubmissions] = useState<HomeworkSubmissionDto[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  // Мягкое удаление из списка: подтверждение по карточке, запись в базе остаётся
  const [deleteTarget, setDeleteTarget] = useState<HomeworkSubmissionDto | null>(null)
  const [deleting, setDeleting] = useState(false)

  const reload = useCallback(() => {
    api
      .getHomework(playerId)
      .then((res) => {
        setSubmissions(res.submissions)
        setMode(res.mode)
      })
      .catch((e) => {
        toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить домашние задания', variant: 'destructive' })
        setSubmissions([])
      })
  }, [playerId, toast])

  useEffect(() => {
    reload()
  }, [reload])

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return
    setDeleting(true)
    const wasTeacher = mode === 'teacher'
    // Оптимистично скрываем из списка; в базе работа остаётся навсегда
    setSubmissions((prev) => prev?.filter((s) => s.id !== deleteTarget.id) ?? prev)
    setDeleteTarget(null)
    try {
      await api.deleteHomework(deleteTarget.id, playerId)
      refreshHomeworkBadge()
      toast({
        title: 'Убрано из вашего списка',
        description: wasTeacher
          ? `Работа «${deleteTarget.taskTitle || 'задание'}» больше не в папке, но всё, что сделал ученик, сохранено.`
          : 'Проделанная работа и ревью преподавателя сохранены на сервере.',
      })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось убрать работу', variant: 'destructive' })
      reload()
    } finally {
      setDeleting(false)
    }
  }, [deleteTarget, mode, playerId, toast, reload])

  const opened = submissions?.find((s) => s.id === openId) ?? null

  if (openId && opened) {
    return mode === 'teacher' ? (
      <TeacherReview submission={opened} onBack={() => setOpenId(null)} onSent={reload} />
    ) : (
      <StudentWork submission={opened} onBack={() => setOpenId(null)} onChanged={reload} />
    )
  }

  const pendingCount = submissions?.filter((s) => s.status === 'submitted').length ?? 0

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <h1 className="mb-1 text-xl font-black text-gray-900">📒 Домашка</h1>
      <p className="mb-4 text-sm font-semibold text-gray-400">
        {mode === 'teacher'
          ? pendingCount > 0
            ? `Работ на проверку: ${pendingCount}. Откройте работу, внесите правки, поставьте оценку и отошлите ученику.`
            : 'Присланных работ нет — как только ученик отправит задание, оно появится здесь.'
          : 'Здесь хранятся ваши работы: отправленные на проверку и возвращённые с правками преподавателя.'}
      </p>

      {submissions === null ? (
        <div className="grid place-items-center py-16 text-teal-500">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
      ) : submissions.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/40 p-8 text-center">
          <div className="text-4xl" aria-hidden>
            📒
          </div>
          <p className="mt-2 font-black text-gray-600">Папка пуста</p>
          <p className="mt-1 text-sm font-semibold text-gray-400">
            {mode === 'teacher'
              ? 'Добавьте в урок блок «Домашнее задание» — ученики пришлют работы сюда.'
              : 'Выполните «Задание» в уроке и отправьте его на проверку — работа появится здесь.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {submissions.map((s) => {
            const isPending = s.status === 'submitted'
            const isNewForStudent = mode === 'student' && s.status === 'returned' && !s.studentReadAt
            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => setOpenId(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setOpenId(s.id)
                  }
                }}
                className={`flex w-full items-start gap-3 rounded-3xl border p-4 text-left shadow-sm transition cursor-pointer ${
                  isNewForStudent
                    ? 'border-teal-300 bg-teal-50/60 hover:bg-teal-50'
                    : isPending
                      ? 'border-amber-200 bg-amber-50/50 hover:bg-amber-50'
                      : 'border-orange-100 bg-white hover:border-orange-200'
                }`}
                aria-label={`Открыть работу: ${s.taskTitle}`}
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white text-lg" aria-hidden>
                  {s.studentAvatar || '🦙'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-black text-gray-900">{s.taskTitle || KIND_LABEL[s.kind] || 'Задание'}</span>
                    <span className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-fuchsia-700">
                      {KIND_LABEL[s.kind] || 'Задание'}
                    </span>
                    {isPending ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-700">
                        <Clock className="h-3 w-3" aria-hidden /> {mode === 'teacher' ? 'ждёт проверки' : 'на проверке'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-700">
                        <CheckCircle2 className="h-3 w-3" aria-hidden /> проверено
                      </span>
                    )}
                    {isNewForStudent && (
                      <span className="rounded-full bg-teal-500 px-2 py-0.5 text-[10px] font-black text-white">новое ревью</span>
                    )}
                    {s.grade && <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-black text-white">оценка: {s.grade}</span>}
                  </span>
                  {mode === 'teacher' && (
                    <span className="mt-0.5 block text-xs font-bold text-gray-600">
                      от {s.studentName || 'ученика'} · {fmtDate(s.submittedAt)}
                    </span>
                  )}
                  {mode === 'student' && (
                    <span className="mt-0.5 block text-xs font-bold text-gray-600">
                      {s.unitTitle ? `${s.unitTitle} · ` : ''}
                      {fmtDate(s.submittedAt)}
                    </span>
                  )}
                  {s.taskInstructions && (
                    <span className="mt-1 line-clamp-2 block text-xs font-semibold text-gray-400">{s.taskInstructions}</span>
                  )}
                </span>
                {/* Убрать из списка: запись остаётся в базе (работа ученика сохраняется) */}
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`Убрать «${s.taskTitle || 'задание'}» из списка`}
                  title={mode === 'teacher' ? 'Убрать из списка — работа ученика сохранится' : 'Убрать из списка — работа сохранится'}
                  onClick={(e) => {
                    e.stopPropagation()
                    setDeleteTarget(s)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      setDeleteTarget(s)
                    }
                  }}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-300 transition hover:bg-red-50 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                >
                  <X className="h-4 w-4" aria-hidden />
                </span>
              </div>
            )
          })}
        </div>
      )}

      {/* Подтверждение мягкого удаления: из списка, но не из базы */}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Убрать из списка?</AlertDialogTitle>
            <AlertDialogDescription>
              {mode === 'teacher'
                ? `Работа «${deleteTarget?.taskTitle || 'задание'}» исчезнет из вашей папки. Текст ученика, ваши правки и оценка останутся сохранёнными — ничего не теряется.`
                : 'Работа исчезнет из вашего списка. Проделанная работа и ревью преподавателя останутся сохранёнными — ничего не теряется.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Оставить</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault()
                void confirmDelete()
              }}
              className="bg-red-500 font-black hover:bg-red-600"
            >
              {deleting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <X className="mr-1 h-4 w-4" />}
              Убрать из списка
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ═══ Учитель: правки, комментарий, оценка → отсылка ученику ═════════════════════

function TeacherReview({ submission, onBack, onSent }: { submission: HomeworkSubmissionDto; onBack: () => void; onSent: () => void }) {
  const { toast } = useToast()
  const [reviewHtml, setReviewHtml] = useState('')
  const [comment, setComment] = useState(submission.reviewComment || '')
  const [grade, setGrade] = useState(submission.grade || '')
  const [sending, setSending] = useState(false)
  const [ready, setReady] = useState(false)

  // Редактор ревью: если ревью ещё нет — подставляем текст ученика, чтобы
  // правки вносились ПРЯМО В его работу (подчёркивания, цвет, пометки)
  useEffect(() => {
    setReviewHtml(submission.reviewHtml?.trim() ? submission.reviewHtml : textToHtml(submission.studentText))
    setComment(submission.reviewComment || '')
    setGrade(submission.grade || '')
    setReady(true)
  }, [submission])

  const send = async () => {
    setSending(true)
    try {
      await api.reviewHomework({
        submissionId: submission.id,
        reviewHtml: sanitizeRichHtml(reviewHtml),
        reviewComment: comment,
        grade: grade.trim(),
      })
      refreshHomeworkBadge()
      toast({ title: 'Работа отослана ученику', description: `${submission.studentName}: правки, комментарий и оценка доставлены в «Домашку».` })
      onSent()
      onBack()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось отослать работу', variant: 'destructive' })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <button onClick={onBack} className="mb-2 text-sm font-bold text-gray-400 hover:text-teal-600">
        ← К папке «Домашка»
      </button>

      {/* Что за задание, из какого юнита, условия, кто прислал */}
      <div className="mb-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-orange-50 text-lg" aria-hidden>
            {submission.studentAvatar || '🦙'}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-fuchsia-700">
                {KIND_LABEL[submission.kind] || 'Задание'}
              </span>
              {submission.status === 'returned' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-700">
                  <CheckCircle2 className="h-3 w-3" aria-hidden /> ревью отослано
                </span>
              )}
            </div>
            <h2 className="mt-0.5 font-black text-gray-900">{submission.taskTitle || 'Домашнее задание'}</h2>
            <p className="text-xs font-bold text-gray-500">
              от {submission.studentName || 'ученика'} · {submission.unitTitle || 'юнит'} · {fmtDate(submission.submittedAt)}
            </p>
          </div>
        </div>
        {submission.taskInstructions && (
          <div className="mt-2 whitespace-pre-wrap rounded-2xl bg-orange-50/60 p-3 text-sm font-semibold text-gray-700">
            <span className="font-black text-orange-600">Условия: </span>
            {submission.taskInstructions}
          </div>
        )}
      </div>

      {/* Текст ученика (как прислал) */}
      <div className="mb-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-gray-700">
          <NotebookPen className="h-4 w-4" aria-hidden /> Текст ученика
        </h3>
        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-orange-50/40 p-3.5 text-[15px] font-medium leading-relaxed text-gray-800 nice-scroll">
          {submission.studentText || '—'}
        </div>
      </div>

      {/* Редактор правок: Word-стиль — подчёркивание, цвет, заливка, списки */}
      <div className="mb-3 rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-teal-700">
          <PenLine className="h-4 w-4" aria-hidden /> Правки преподавателя
        </h3>
        <p className="mb-2 text-xs font-semibold text-gray-400">
          Выделяйте текст и красьте его красным или другим цветом, подчёркивайте ошибки, вносите правки прямо в тексте.
        </p>
        {ready && <RichTextEditor value={reviewHtml} onChange={setReviewHtml} placeholder="Правьте текст ученика: выделяйте ошибки цветом, подчёркивайте, зачёркивайте…" minHeight={200} />}
      </div>

      {/* Комментарий + оценка снизу */}
      <div className="mb-3 rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-teal-700">
          <Check className="h-4 w-4" aria-hidden /> Комментарий и оценка
        </h3>
        <Textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Комментарий к работе: что хорошо, над чем поработать…"
          className="mb-3 min-h-24 rounded-2xl border-teal-200 focus-visible:ring-teal-300"
          aria-label="Комментарий к работе"
        />
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-black text-gray-600" htmlFor="homework-grade">
            Оценка:
          </label>
          <Input
            id="homework-grade"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            placeholder="5, 5+, зачёт…"
            className="h-11 w-32 rounded-2xl text-center font-black"
            maxLength={20}
            aria-label="Оценка за работу"
          />
        </div>
      </div>

      <Button
        onClick={() => void send()}
        disabled={sending}
        className="h-14 w-full rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600"
      >
        {sending ? <Loader2 className="mr-1 h-5 w-5 animate-spin" /> : <Send className="mr-1 h-5 w-5" />}
        Отослать ученику с ревью
      </Button>
    </div>
  )
}

// ═══ Ученик: своя работа + ревью преподавателя на одной странице ════════════════

function StudentWork({ submission, onBack, onChanged }: { submission: HomeworkSubmissionDto; onBack: () => void; onChanged: () => void }) {
  const playerId = usePlayer((s) => s.profile.id)
  const returned = submission.status === 'returned'
  const hasReview = Boolean(submission.reviewHtml.trim() || submission.reviewComment.trim() || submission.grade.trim())
  const needReadMark = returned && !submission.studentReadAt

  // Открыл возвращённую работу → бейдж «Домашки» гаснет (studentReadAt).
  // Синхронно помечаем через «прочитано локально» без лишнего state: статус
  // читается из submission, обновление прилетит через onChanged (reload списка)
  useEffect(() => {
    if (!needReadMark) return
    api
      .markHomeworkRead(submission.id, playerId)
      .then(() => {
        refreshHomeworkBadge()
        onChanged()
      })
      .catch(() => undefined)
  }, [needReadMark, submission.id, playerId, onChanged])

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <button onClick={onBack} className="mb-2 text-sm font-bold text-gray-400 hover:text-teal-600">
        ← К папке «Домашка»
      </button>

      {/* Задание: что, из какого юнита, условия */}
      <div className="mb-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-fuchsia-700">
            {KIND_LABEL[submission.kind] || 'Задание'}
          </span>
          {submission.status === 'submitted' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-700">
              <Clock className="h-3 w-3" aria-hidden /> на проверке
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-700">
              <CheckCircle2 className="h-3 w-3" aria-hidden /> проверено {submission.reviewedAt ? `· ${fmtDate(submission.reviewedAt)}` : ''}
            </span>
          )}
        </div>
        <h2 className="mt-1 font-black text-gray-900">{submission.taskTitle || 'Домашнее задание'}</h2>
        <p className="text-xs font-bold text-gray-500">{submission.unitTitle || ''}</p>
        {submission.taskInstructions && (
          <div className="mt-2 whitespace-pre-wrap rounded-2xl bg-orange-50/60 p-3 text-sm font-semibold text-gray-700">
            <span className="font-black text-orange-600">Условия: </span>
            {submission.taskInstructions}
          </div>
        )}
      </div>

      {/* То, что отправил ученик (история сдачи — здесь же) */}
      <div className="mb-3 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-gray-700">
          <NotebookPen className="h-4 w-4" aria-hidden /> Твоя работа
        </h3>
        <div className="whitespace-pre-wrap rounded-2xl bg-orange-50/40 p-3.5 text-[15px] font-medium leading-relaxed text-gray-800">
          {submission.studentText || '—'}
        </div>
        <p className="mt-1.5 text-xs font-semibold text-gray-400">Отправлено: {fmtDate(submission.submittedAt)}</p>
      </div>

      {/* Ревью преподавателя — НИЖЕ текста, на той же странице */}
      {returned && hasReview && (
        <div className="space-y-3 rounded-3xl border-2 border-teal-200 bg-teal-50/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-black text-teal-800">
              <PenLine className="h-4 w-4" aria-hidden /> Проверка преподавателя
            </span>
            {submission.grade.trim() && (
              <span className="rounded-full bg-teal-600 px-3 py-1 text-sm font-black text-white">Оценка: {submission.grade}</span>
            )}
          </div>
          {submission.reviewHtml.trim() && (
            <div
              className="rich-editor max-h-96 overflow-y-auto rounded-2xl border border-teal-100 bg-white p-4 text-[15px] leading-relaxed text-gray-800 nice-scroll"
              // HTML прошёл санитизацию на стороне учителя; рендерим отформатированным
              dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(submission.reviewHtml) || '<p>—</p>' }}
            />
          )}
          {submission.reviewComment.trim() && (
            <div className="rounded-2xl bg-white p-3.5 text-sm font-semibold leading-relaxed text-gray-700">
              <span className="mr-1 font-black text-teal-700">Комментарий:</span>
              {submission.reviewComment}
            </div>
          )}
        </div>
      )}
      {returned && !hasReview && (
        <div className="rounded-3xl border border-teal-200 bg-teal-50/50 p-4 text-sm font-semibold text-gray-600">
          Работа проверена — правок в тексте нет.
        </div>
      )}
    </div>
  )
}
