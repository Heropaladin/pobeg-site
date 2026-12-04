'use client'

// ─── Банк вопросов юнита (страница «Вопросы» в блочном редакторе) ──────────────
// Вопросы из банка используются практикой и дуэлями. Редактор минималистичный:
// правки вступают сразу (добавить/удалить/аудио), правка существующего вопроса —
// маленькой инлайн-формой с одной кнопкой «Сохранить». Никаких рамок-секций.

import { useRef, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/api'
import { playQuestionAudio } from '@/lib/question-audio'
import { usePlayer } from '@/lib/player'
import { TOPIC_ICONS, TOPIC_LABELS, TYPE_LABELS, type QuestionItem, type QuestionTopic, type QuestionType } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { Loader2, Music, Pencil, Plus, Trash2, Volume2, X } from 'lucide-react'

const QUESTION_TYPES: QuestionType[] = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

const inputCls = 'h-11 rounded-2xl'

// Состояние формы вопроса — общее для добавления и правки
interface QuestionFormState {
  type: QuestionType
  topic: QuestionTopic
  prompt: string
  options: string
  correctAnswer: string
  explanation: string
  audioText: string
  audioUrl: string
  imageUrl: string
}

const EMPTY_Q_FORM: QuestionFormState = {
  type: 'MULTIPLE_CHOICE',
  topic: 'VOCABULARY',
  prompt: '',
  options: '',
  correctAnswer: '',
  explanation: '',
  audioText: '',
  audioUrl: '',
  imageUrl: '',
}

// Парсим варианты ответа из textarea (по одному в строке)
const parseOptions = (raw: string) =>
  raw
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean)

// Общие поля формы вопроса (тип, тема, текст, варианты, эталон, пояснение, картинка).
// Используется и при добавлении, и при правке существующего вопроса.
function QuestionFormFields({
  form,
  setForm,
}: {
  form: QuestionFormState
  setForm: (f: QuestionFormState) => void
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Тип</Label>
          <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v as QuestionType })}>
            <SelectTrigger className={inputCls}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {TYPE_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-gray-500">Тема</Label>
          <Select value={form.topic} onValueChange={(v) => setForm({ ...form, topic: v as QuestionTopic })}>
            <SelectTrigger className={inputCls}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_TOPICS.map((t) => (
                <SelectItem key={t} value={t}>
                  {TOPIC_ICONS[t]} {TOPIC_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <Input
        value={form.prompt}
        onChange={(e) => setForm({ ...form, prompt: e.target.value })}
        placeholder="Текст вопроса: Как переводится «hola»?"
        className={inputCls}
      />
      {(form.type === 'MULTIPLE_CHOICE' || form.type === 'LISTENING') && (
        <Textarea
          value={form.options}
          onChange={(e) => setForm({ ...form, options: e.target.value })}
          placeholder={'Варианты ответа (каждый с новой строки):\nпривет\nпока\nспасибо\nдобрый вечер'}
          rows={4}
          className="rounded-2xl border-orange-100"
        />
      )}
      {form.type === 'LISTENING' && (
        <Input
          value={form.audioText}
          onChange={(e) => setForm({ ...form, audioText: e.target.value })}
          placeholder="Фраза для прослушивания: ¡Hola! Me llamo María."
          className={inputCls}
        />
      )}
      <Input
        value={form.correctAnswer}
        onChange={(e) => setForm({ ...form, correctAnswer: e.target.value })}
        placeholder={
          form.type === 'TEXT_INPUT'
            ? 'Правильный ответ (строчными; варианты через |): hola|¡hola'
            : 'Правильный ответ (точно как вариант): привет'
        }
        className={inputCls}
      />
      <Input
        value={form.explanation}
        onChange={(e) => setForm({ ...form, explanation: e.target.value })}
        placeholder="Пояснение после ответа (необязательно)"
        className={inputCls}
      />
      <Input
        value={form.imageUrl}
        onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
        placeholder="URL картинки (необязательно): /images/bakery.png или https://…"
        className={inputCls}
      />
    </div>
  )
}

interface QuestionBankEditorProps {
  unitId: string
  questions: QuestionItem[]
  /** BCP-47 язык курса — для воспроизведения аудио */
  speechLang: string
  /** Вызывается после любого успешного изменения — наружу обновляет юнит */
  onChanged: () => void
}

export function QuestionBankEditor({ unitId, questions, speechLang, onChanged }: QuestionBankEditorProps) {
  const { toast } = useToast()
  const settings = usePlayer((s) => s.settings)
  const [busy, setBusy] = useState(false)

  // ── Аудио: один скрытый <input type=file>, куда прикрепить — решает audioTargetRef ──
  type AudioTarget = { kind: 'question' | 'form'; id?: string }
  const [audioUploading, setAudioUploading] = useState(false)
  const [audioTargetId, setAudioTargetId] = useState<string | null>(null)
  const audioPickRef = useRef<HTMLInputElement>(null)
  const audioTargetRef = useRef<AudioTarget | null>(null)

  const pickAudio = (target: AudioTarget) => {
    audioTargetRef.current = target
    setAudioTargetId(target.id ?? 'form')
    audioPickRef.current?.click()
  }

  const onAudioChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    const target = audioTargetRef.current
    if (!file || !target) return
    setAudioUploading(true)
    try {
      const { url } = await api.uploadAudio(file)
      if (target.kind === 'question' && target.id) {
        await api.updateQuestion(target.id, { audioUrl: url })
        toast({ title: 'Аудио прикреплено', description: file.name })
      } else {
        setQForm((f) => ({ ...f, audioUrl: url }))
        toast({ title: 'Аудио готово для нового вопроса', description: file.name })
      }
      if (target.kind === 'question') onChanged()
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Не удалось загрузить аудио',
        variant: 'destructive',
      })
    } finally {
      setAudioUploading(false)
      setAudioTargetId(null)
      audioTargetRef.current = null
    }
  }

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true)
    try {
      await fn()
      toast({ title: okMsg })
      onChanged()
      return true
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
      return false
    } finally {
      setBusy(false)
    }
  }

  // Вопрос (добавление)
  const [qForm, setQForm] = useState<QuestionFormState>(EMPTY_Q_FORM)
  // Правка вопроса: id редактируемого вопроса + черновик полей (карандаш в строке вопроса)
  const [editQId, setEditQId] = useState<string | null>(null)
  const [qEditForm, setQEditForm] = useState<QuestionFormState>(EMPTY_Q_FORM)

  const validateForm = (form: QuestionFormState, opts: { audioUrl?: string }): string | null => {
    if (!form.prompt.trim() || !form.correctAnswer.trim()) return 'Для вопроса нужны текст и правильный ответ'
    const isChoice = form.type === 'MULTIPLE_CHOICE' || form.type === 'LISTENING'
    const options = parseOptions(form.options)
    if (isChoice && options.length < 2) return 'Добавьте минимум 2 варианта (каждый с новой строки)'
    if (isChoice && !options.includes(form.correctAnswer.trim())) return 'Правильный ответ должен совпадать с одним из вариантов'
    if (form.type === 'LISTENING' && !form.audioText.trim() && !opts.audioUrl) {
      return 'Укажите аудиофайл (URL), фразу для робота или прикрепите mp3 (кнопка с нотой)'
    }
    return null
  }

  const addQuestion = async () => {
    const error = validateForm(qForm, { audioUrl: qForm.audioUrl })
    if (error) {
      toast({ title: error, variant: 'destructive' })
      return
    }
    const isChoice = qForm.type === 'MULTIPLE_CHOICE' || qForm.type === 'LISTENING'
    setBusy(true)
    try {
      await api.addQuestion(unitId, {
        type: qForm.type,
        topic: qForm.topic,
        prompt: qForm.prompt,
        options: isChoice ? parseOptions(qForm.options) : undefined,
        correctAnswer: qForm.correctAnswer,
        explanation: qForm.explanation,
        audioText: qForm.audioText,
        audioUrl: qForm.audioUrl,
        imageUrl: qForm.imageUrl,
      })
      toast({ title: 'Вопрос добавлен' })
      setQForm({ ...qForm, prompt: '', options: '', correctAnswer: '', explanation: '', audioText: '', audioUrl: '', imageUrl: '' })
      onChanged()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const startEditQuestion = (q: QuestionItem) => {
    setEditQId(q.id)
    setQEditForm({
      type: q.type,
      topic: q.topic,
      prompt: q.prompt,
      options: (q.options ?? []).join('\n'),
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      audioText: q.audioText,
      audioUrl: q.audioUrl,
      imageUrl: q.imageUrl,
    })
  }

  const saveQuestion = async () => {
    if (!editQId) return
    const orig = questions.find((q) => q.id === editQId)
    const error = validateForm(qEditForm, { audioUrl: orig?.audioUrl })
    if (error) {
      toast({ title: error, variant: 'destructive' })
      return
    }
    const isChoice = qEditForm.type === 'MULTIPLE_CHOICE' || qEditForm.type === 'LISTENING'
    setBusy(true)
    try {
      await api.updateQuestion(editQId, {
        type: qEditForm.type,
        topic: qEditForm.topic,
        prompt: qEditForm.prompt,
        options: isChoice ? parseOptions(qEditForm.options) : null,
        correctAnswer: qEditForm.correctAnswer,
        explanation: qEditForm.explanation,
        audioText: qEditForm.audioText,
        imageUrl: qEditForm.imageUrl,
      })
      toast({ title: 'Вопрос обновлён — изменения сразу в уроке, практике и дуэлях' })
      setEditQId(null)
      onChanged()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <p className="rounded-2xl bg-teal-50/70 px-4 py-2.5 text-xs font-semibold text-teal-800">
        Вопросы из банка используются практикой и дуэлями. Тест-блоки в страницах урока — отдельные; при желании их
        вопросы можно продублировать сюда.
      </p>

      {/* ── Список вопросов ── */}
      <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1 nice-scroll">
        {questions.map((q) =>
          editQId === q.id ? (
            /* ── Инлайн-форма правки вопроса ── */
            <div key={q.id} className="rounded-xl border-2 border-teal-200 bg-teal-50/40 px-3 py-3">
              <QuestionFormFields form={qEditForm} setForm={setQEditForm} />
              <div className="mt-2 flex gap-2">
                <Button
                  onClick={() => void saveQuestion()}
                  disabled={busy}
                  className="h-10 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
                >
                  {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Сохранить
                </Button>
                <Button onClick={() => setEditQId(null)} variant="outline" className="h-10 rounded-2xl font-bold">
                  Отмена
                </Button>
              </div>
            </div>
          ) : (
            <div key={q.id} className="flex items-center gap-1.5 rounded-xl bg-gray-50 px-3 py-2 text-sm">
              <span className="shrink-0" aria-hidden>
                {TOPIC_ICONS[q.topic]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-gray-800">
                  {q.imageUrl && <span title="С картинкой">🖼 </span>}
                  {q.prompt}
                </span>
                <span className="block truncate text-xs text-gray-400">
                  {TYPE_LABELS[q.type]} · ответ: {q.correctAnswer}
                </span>
              </span>
              {q.audioUrl && (
                <button
                  onClick={() =>
                    playQuestionAudio({ audioUrl: q.audioUrl, audioText: q.audioText || q.prompt }, speechLang, settings.speechRate)
                  }
                  aria-label="Прослушать аудио вопроса"
                  title="Свой звук вопроса"
                  className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={() => pickAudio({ kind: 'question', id: q.id })}
                disabled={audioUploading}
                aria-label="Прикрепить аудио к вопросу"
                title="Прикрепить аудиофайл (mp3)"
                className="shrink-0 rounded-full bg-orange-100 p-2 text-orange-500 hover:bg-orange-200 disabled:opacity-40"
              >
                {audioUploading && audioTargetId === q.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Music className="h-4 w-4" />
                )}
              </button>
              {q.audioUrl && (
                <button
                  onClick={() => void run(() => api.updateQuestion(q.id, { audioUrl: '' }), 'Аудио убрано — вернётся синтез речи')}
                  aria-label="Убрать аудио вопроса"
                  title="Убрать аудио"
                  className="shrink-0 rounded-full p-2 text-gray-300 hover:bg-red-50 hover:text-red-500"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={() => startEditQuestion(q)}
                aria-label="Редактировать вопрос"
                title="Редактировать вопрос"
                className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                onClick={() => void run(() => api.deleteQuestion(q.id), 'Вопрос удалён')}
                aria-label="Удалить вопрос"
                className="shrink-0 rounded-full p-2 text-gray-300 hover:bg-red-50 hover:text-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ),
        )}
        {!questions.length && (
          <p className="p-2 text-sm text-gray-400">Без вопросов юнит не сможет участвовать в практике и дуэлях.</p>
        )}
      </div>

      {/* ── Форма добавления ── */}
      <div className="space-y-2 border-t border-orange-100 pt-3">
        <p className="text-sm font-black text-gray-800">Добавить вопрос</p>
        <QuestionFormFields form={qForm} setForm={setQForm} />
        {/* Свой аудиофайл: доступен для ЛЮБОГО типа вопроса и для ЛИСТЕНИНГА тоже */}
        <div className="flex gap-2">
          <Input
            value={qForm.audioUrl}
            onChange={(e) => setQForm({ ...qForm, audioUrl: e.target.value })}
            placeholder="Свой аудиофайл вместо робота: /audio/… или https://… (необязательно)"
            className={`${inputCls} min-w-0 flex-1`}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => pickAudio({ kind: 'form' })}
            disabled={audioUploading}
            className="h-11 shrink-0 rounded-2xl border-orange-200 px-3 font-bold text-orange-600 hover:border-orange-400 hover:bg-orange-50"
          >
            {audioUploading && audioTargetId === 'form' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Music className="h-4 w-4" />
            )}
            <span className="ml-1">Загрузить</span>
          </Button>
        </div>
        <Button
          onClick={() => void addQuestion()}
          disabled={busy}
          className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
        >
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Добавить вопрос
        </Button>
      </div>

      {/* Скрытый выбор файла для прикрепления аудио (к вопросу / форме) */}
      <input ref={audioPickRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a" className="hidden" onChange={(e) => void onAudioChosen(e)} />
    </div>
  )
}
