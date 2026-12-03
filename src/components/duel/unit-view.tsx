'use client'

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { playQuestionAudio, playWordAudio } from '@/lib/question-audio'
import { usePlayer } from '@/lib/player'
import { useAuthState } from '@/lib/account'
import { useGodMode, isGodAccount } from '@/lib/god-mode'
import { formatAnswer } from '@/lib/utils'
import { TOPIC_ICONS, TOPIC_LABELS, TYPE_LABELS, type QuestionItem, type QuestionTopic, type QuestionType, type UnitDetail, type WordItem } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { LessonStepper } from './lesson-stepper'
import { UnitEditor } from './unit-editor'
import { Loader2, Music, Pencil, Plus, RotateCcw, Save, Settings2, Trash2, Volume2, X } from 'lucide-react'

const QUESTION_TYPES: QuestionType[] = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

const inputCls = 'h-11 rounded-2xl'

// Состояние формы вопроса — общая для добавления и правки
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

// Крошечный карандаш: «править этот блок прямо здесь» (god-режим)
function EditBtnUnit({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Править название юнита"
      title="Править название и подзаголовок юнита"
      className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-teal-50 hover:text-teal-500"
    >
      <Pencil className="h-4 w-4" aria-hidden />
    </button>
  )
}

interface UnitViewProps {
  unitId: string
  onBack: () => void
  onStartPractice: (courseId: string, unitId: string) => void
  onUnitDeleted: () => void
  // Переход к другому юниту курса (кнопка «Следующий юнит» на экране завершения)
  onNavigateUnit?: (unitId: string) => void
}

export function UnitView({ unitId, onBack, onStartPractice, onUnitDeleted, onNavigateUnit }: UnitViewProps) {
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [error, setError] = useState('')
  const { toast } = useToast()

  // Правка заголовка/подзаголовка юнита прямо в шапке (god-режим, ✏️ рядом с названием)
  const [metaEdit, setMetaEdit] = useState(false)
  const [metaForm, setMetaForm] = useState({ title: '', subtitle: '' })
  const [metaSaving, setMetaSaving] = useState(false)

  // God-режим: кнопка полного редактора юнита видна только владельцу (аккаунт Li)
  // при включённом переключателе — тот же паттерн, что в profile-view (godActive).
  // Переключатель включается сам при входе под Li (syncGodAutoEnable в app.tsx).
  const godEnabled = useGodMode((s) => s.enabled)
  const auth = useAuthState((s) => s.auth)
  const isGodAccountUser = isGodAccount(auth?.username)
  const godActive = godEnabled && isGodAccountUser
  const [editorOpen, setEditorOpen] = useState(false)
  // Инлайн-правка шагов ПРЯМО на странице урока: тот же дизайн, но текст/примеры
  // становятся полями ввода. Кнопка «Редактор» в шапке включает/выключает её,
  // никуда не перекидывая (полный редактор остаётся на вкладке «🛠 Редактор»).
  const [inlineEdit, setInlineEdit] = useState(false)

  const reload = useCallback(() => {
    api
      .getUnit(unitId)
      .then((res) => setUnit(res.unit))
      .catch(() => setError('Юнит не найден'))
  }, [unitId])

  useEffect(() => {
    reload()
  }, [reload])

  const saveUnitMeta = async () => {
    if (!metaForm.title.trim()) {
      toast({ title: 'Название юнита не может быть пустым', variant: 'destructive' })
      return
    }
    setMetaSaving(true)
    try {
      await api.updateUnitMeta(unitId, { title: metaForm.title.trim(), subtitle: metaForm.subtitle.trim() })
      toast({ title: 'Юнит сохранён' })
      setMetaEdit(false)
      reload()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить юнит', variant: 'destructive' })
    } finally {
      setMetaSaving(false)
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-10 text-center">
        <p className="font-semibold text-red-500">{error}</p>
        <Button onClick={onBack} variant="outline" className="mt-3 rounded-full">
          Назад
        </Button>
      </div>
    )
  }
  if (!unit) {
    return (
      <div className="grid place-items-center py-20 text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  // Полноэкранная замена контента юнита: редактор для учителя (god-режим)
  if (editorOpen) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-6">
        <UnitEditor
          unitId={unitId}
          onExit={() => {
            setEditorOpen(false)
            reload() // за время правки контент изменился — обновляем страницу юнита
          }}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <button onClick={onBack} className="mb-3 text-sm font-bold text-gray-400 hover:text-teal-600">
        ← К юнитам
      </button>
      <div className="mb-4 rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="text-3xl" aria-hidden>
            {unit.course.emoji}
          </span>
          <div className="min-w-0 flex-1">
            {metaEdit ? (
              <div className="space-y-1.5">
                <Input
                  value={metaForm.title}
                  onChange={(e) => setMetaForm({ ...metaForm, title: e.target.value })}
                  className="h-10 rounded-2xl font-black text-gray-900"
                  aria-label="Название юнита"
                />
                <Input
                  value={metaForm.subtitle}
                  onChange={(e) => setMetaForm({ ...metaForm, subtitle: e.target.value })}
                  placeholder="подзаголовок (на изучаемом языке)"
                  className="h-9 rounded-2xl"
                  aria-label="Подзаголовок юнита"
                />
                <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => void saveUnitMeta()} disabled={metaSaving} className="h-8 rounded-full bg-teal-500 px-3 text-xs font-black text-white hover:bg-teal-600">
                    {metaSaving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Сохранить
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setMetaEdit(false)} className="h-8 rounded-full px-3 text-xs font-black">
                    Отмена
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <h1 className="truncate text-xl font-black text-gray-900">{unit.title}</h1>
                {unit.subtitle && <p className="truncate text-sm italic text-gray-400">{unit.subtitle}</p>}
              </>
            )}
          </div>
          {/* God-режим: ✏️ у заголовка юнита — править название/подзаголовок на месте */}
          {godActive && !metaEdit && (
            <EditBtnUnit
              onClick={() => {
                setMetaForm({ title: unit.title, subtitle: unit.subtitle })
                setMetaEdit(true)
              }}
            />
          )}
          {/* God-режим: кнопка инлайн-правки шагов прямо на странице урока.
              Полный редактор — по вкладке «🛠 Редактор». */}
          {godActive && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setInlineEdit((v) => !v)}
              aria-pressed={inlineEdit}
              aria-label={inlineEdit ? 'Выключить правку шагов на странице' : 'Править шаги прямо на странице'}
              title={inlineEdit ? 'Выключить правку на странице' : 'Править шаги прямо здесь: текст, примеры, таблицы'}
              className={`h-9 shrink-0 rounded-2xl px-3 font-black ${
                inlineEdit
                  ? 'border-teal-500 bg-teal-500 text-white hover:bg-teal-600'
                  : 'border-teal-200 text-teal-600 hover:bg-teal-50'
              }`}
            >
              <Settings2 className="mr-1 h-4 w-4" /> Редактор
            </Button>
          )}
        </div>
      </div>

      <Tabs defaultValue="lesson">
        <TabsList className={`mb-4 grid h-12 w-full rounded-2xl bg-orange-100/60 ${isGodAccountUser ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <TabsTrigger value="lesson" className="rounded-xl font-black data-[state=active]:bg-white">
            📘 Урок
          </TabsTrigger>
          {/* Редактор — только владельцу (аккаунт Li): правки контента закрыты другим игрокам */}
          {isGodAccountUser && (
            <TabsTrigger value="editor" className="rounded-xl font-black data-[state=active]:bg-white">
              🛠 Редактор
            </TabsTrigger>
          )}
        </TabsList>

        {/* ═══ УРОК: пошаговое прохождение с прогресс-шкалой ═══ */}
        <TabsContent value="lesson">
          <LessonStepper
            key={unit.id}
            unit={unit}
            onStartPractice={onStartPractice}
            edit={godActive && inlineEdit}
            onUnitChanged={reload}
            onBack={onBack}
            nextUnitId={unit.nextUnitId ?? null}
            onOpenUnit={onNavigateUnit}
          />
        </TabsContent>

        {/* ═══ РЕДАКТОР ═══ */}
        {isGodAccountUser && (
          <TabsContent value="editor">
            <Editor unit={unit} reload={reload} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}

function EmptyHint({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
      {text}
    </div>
  )
}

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

// Результат применения черновика: label — что применилось (для сводки), error — почему не вышло
interface ApplyResult {
  label: string | null
  error?: string
}

const APPLIED_NOTHING: ApplyResult = { label: null }

function Editor({ unit, reload }: { unit: UnitDetail; reload: () => void }) {
  const { toast } = useToast()
  const settings = usePlayer((s) => s.settings)
  const [busy, setBusy] = useState(false)

  // ── Аудио: прикрепляем mp3 к словам и вопросам ──
  // Один общий скрытый <input type=file>: куда прикрепить — решает audioTargetRef.
  type AudioTarget = { kind: 'word' | 'question' | 'form'; id?: string }
  const [audioUploading, setAudioUploading] = useState(false)
  const [audioTargetId, setAudioTargetId] = useState<string | null>(null)
  const audioPickRef = useRef<HTMLInputElement>(null)
  const audioTargetRef = useRef<AudioTarget | null>(null)
  const speechLang = unit.course.speechLang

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
      if (target.kind === 'word' && target.id) {
        await api.updateWord(target.id, { audioUrl: url })
      } else if (target.kind === 'question' && target.id) {
        await api.updateQuestion(target.id, { audioUrl: url })
      } else {
        setQForm((f) => ({ ...f, audioUrl: url }))
      }
      toast({ title: 'Аудио прикреплено', description: file.name })
      if (target.kind !== 'form') reload()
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

  // Слова
  const [wordsText, setWordsText] = useState('')
  // Правка слова: id редактируемого слова + черновик полей (карандаш в строке слова)
  const [editWordId, setEditWordId] = useState<string | null>(null)
  const [wordForm, setWordForm] = useState({ term: '', translation: '', transcription: '', example: '' })

  const startEditWord = (w: WordItem) => {
    setEditWordId(w.id)
    setWordForm({ term: w.term, translation: w.translation, transcription: w.transcription, example: w.example })
  }

  // ── Применители черновиков: без тостов и перезагрузки — их вызывает и кнопка
  // у каждой формы, и общая панель «Сохранить изменения» ──

  const applyWordEdit = async (): Promise<ApplyResult> => {
    if (!editWordId) return APPLIED_NOTHING
    if (!wordForm.term.trim() || !wordForm.translation.trim()) {
      return { label: null, error: 'Нужны слово и перевод' }
    }
    await api.updateWord(editWordId, {
      term: wordForm.term,
      translation: wordForm.translation,
      transcription: wordForm.transcription,
      example: wordForm.example,
    })
    return { label: `правка слова «${wordForm.term.trim().slice(0, 20)}»` }
  }

  const applyNewWords = async (): Promise<ApplyResult> => {
    const words = parseWords()
    if (!wordsText.trim()) return APPLIED_NOTHING
    if (!words.length) {
      return { label: null, error: 'Формат: слово — перевод — [транскрипция] — пример' }
    }
    await api.addWords(unit.id, words)
    return { label: `новых слов: ${words.length}` }
  }

  const applyGrammarForm = async (): Promise<ApplyResult> => {
    if (!gForm.title.trim() && !gForm.explanation.trim() && !gForm.examples.trim()) return APPLIED_NOTHING
    if (!gForm.title.trim() || !gForm.explanation.trim()) {
      return { label: null, error: 'Для правила нужны заголовок и объяснение' }
    }
    const examples = gForm.examples
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [text, translation] = l.split(/\s+[—–]\s*/)
        return { text: (text ?? '').trim(), translation: (translation ?? '').trim() }
      })
      .filter((e) => e.text)
    await api.addGrammar(unit.id, { title: gForm.title, explanation: gForm.explanation, examples })
    return { label: 'правило грамматики' }
  }

  const applyNewQuestion = async (): Promise<ApplyResult> => {
    const hasDraft = Boolean(
      qForm.prompt.trim() ||
        qForm.options.trim() ||
        qForm.correctAnswer.trim() ||
        qForm.explanation.trim() ||
        qForm.audioText.trim() ||
        qForm.audioUrl.trim() ||
        qForm.imageUrl.trim(),
    )
    if (!hasDraft) return APPLIED_NOTHING
    if (!qForm.prompt.trim() || !qForm.correctAnswer.trim()) {
      return { label: null, error: 'Для вопроса нужны текст и правильный ответ' }
    }
    const isChoice = qForm.type === 'MULTIPLE_CHOICE' || qForm.type === 'LISTENING'
    const options = parseOptions(qForm.options)
    if (isChoice && options.length < 2) {
      return { label: null, error: 'Добавьте минимум 2 варианта (каждый с новой строки)' }
    }
    if (isChoice && !options.includes(qForm.correctAnswer.trim())) {
      return { label: null, error: 'Правильный ответ должен совпадать с одним из вариантов' }
    }
    if (qForm.type === 'LISTENING' && !qForm.audioText.trim() && !qForm.audioUrl.trim()) {
      return { label: null, error: 'Укажите аудиофайл (URL) или текст, который произнесёт робот' }
    }
    await api.addQuestion(unit.id, {
      type: qForm.type,
      topic: qForm.topic,
      prompt: qForm.prompt,
      options: isChoice ? options : undefined,
      correctAnswer: qForm.correctAnswer,
      explanation: qForm.explanation,
      audioText: qForm.audioText,
      audioUrl: qForm.audioUrl,
      imageUrl: qForm.imageUrl,
    })
    return { label: 'новый вопрос' }
  }

  const applyQuestionEdit = async (): Promise<ApplyResult> => {
    if (!editQId) return APPLIED_NOTHING
    const orig = unit.questions.find((q) => q.id === editQId)
    if (!orig) return APPLIED_NOTHING
    if (!qEditForm.prompt.trim() || !qEditForm.correctAnswer.trim()) {
      return { label: null, error: 'Для вопроса нужны текст и правильный ответ' }
    }
    const isChoice = qEditForm.type === 'MULTIPLE_CHOICE' || qEditForm.type === 'LISTENING'
    const options = parseOptions(qEditForm.options)
    if (isChoice && options.length < 2) {
      return { label: null, error: 'Добавьте минимум 2 варианта (каждый с новой строки)' }
    }
    if (isChoice && !options.includes(qEditForm.correctAnswer.trim())) {
      return { label: null, error: 'Правильный ответ должен совпадать с одним из вариантов' }
    }
    if (qEditForm.type === 'LISTENING' && !qEditForm.audioText.trim() && !orig.audioUrl) {
      return { label: null, error: 'Укажите фразу для прослушивания или прикрепите аудиофайл (кнопка с нотой)' }
    }
    await api.updateQuestion(editQId, {
      type: qEditForm.type,
      topic: qEditForm.topic,
      prompt: qEditForm.prompt,
      options: isChoice ? options : null,
      correctAnswer: qEditForm.correctAnswer,
      explanation: qEditForm.explanation,
      audioText: qEditForm.audioText,
      imageUrl: qEditForm.imageUrl,
    })
    return { label: 'правка вопроса' }
  }

  const saveWord = async () => {
    const r = await runApply(applyWordEdit, 'Слово обновлено — изменения сразу в уроке и тесте слов')
    if (r) setEditWordId(null)
  }
  // Грамматика
  const [gForm, setGForm] = useState({ title: '', explanation: '', examples: '' })
  // Вопрос (добавление)
  const [qForm, setQForm] = useState<QuestionFormState>(EMPTY_Q_FORM)
  // Правка вопроса: id редактируемого вопроса + черновик полей (карандаш в строке вопроса)
  const [editQId, setEditQId] = useState<string | null>(null)
  const [qEditForm, setQEditForm] = useState<QuestionFormState>(EMPTY_Q_FORM)

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true)
    try {
      await fn()
      toast({ title: okMsg })
      reload()
      return true
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
      return false
    } finally {
      setBusy(false)
    }
  }

  // Обёртка для одиночной формы: тост + перезагрузка при успехе, тост при ошибке валидации
  const runApply = async (apply: () => Promise<ApplyResult>, okMsg: string): Promise<boolean> => {
    setBusy(true)
    try {
      const r = await apply()
      if (r.error) {
        toast({ title: r.error, variant: 'destructive' })
        return false
      }
      if (r.label) {
        toast({ title: okMsg })
        reload()
        return true
      }
      return false
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
      return false
    } finally {
      setBusy(false)
    }
  }

  const parseWords = (): { term: string; translation: string; transcription: string; example: string }[] => {
    return wordsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        // Разделяем только по тире: «|» внутри перевода — это варианты
        // («готовить|варить»), а не разделитель полей
        const parts = line.split(/\s*[—–]\s*/)
        return {
          term: parts[0] ?? '',
          translation: parts[1] ?? '',
          transcription: parts[2] ?? '',
          example: parts.slice(3).join(' — '),
        }
      })
      .filter((w) => w.term && w.translation)
  }

  const addWords = async () => {
    const ok = await runApply(applyNewWords, `Слова добавлены`)
    if (ok) setWordsText('')
  }

  const addGrammar = async () => {
    const ok = await runApply(applyGrammarForm, 'Правило добавлено')
    if (ok) setGForm({ title: '', explanation: '', examples: '' })
  }

  const addQuestion = async () => {
    const ok = await runApply(applyNewQuestion, 'Вопрос добавлен')
    if (ok) setQForm({ ...qForm, prompt: '', options: '', correctAnswer: '', explanation: '', audioText: '', audioUrl: '', imageUrl: '' })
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
    const ok = await runApply(applyQuestionEdit, 'Вопрос обновлён — изменения сразу в уроке, практике и дуэлях')
    if (ok) setEditQId(null)
  }

  // ── Панель «Сохранить изменения» / «Отменить несохранённые» ──
  // Черновики: открытые формы правки + текстовые поля добавления. Ничего не
  // теряется при уходе со вкладки — всё видно в панели и применяется одной кнопкой.
  const pendingNewWords = parseWords().length
  const wordEditOpen = !!editWordId
  const questionEditOpen = !!editQId
  const grammarPending = Boolean(gForm.title.trim() || gForm.explanation.trim() || gForm.examples.trim())
  const questionPending = Boolean(
    qForm.prompt.trim() ||
      qForm.options.trim() ||
      qForm.correctAnswer.trim() ||
      qForm.explanation.trim() ||
      qForm.audioText.trim() ||
      qForm.audioUrl.trim() ||
      qForm.imageUrl.trim(),
  )
  const wordsDraftRaw = wordsText.trim().length > 0
  const dirty = wordsDraftRaw || wordEditOpen || questionEditOpen || grammarPending || questionPending

  const pendingChips: string[] = []
  if (wordEditOpen) pendingChips.push('правка слова')
  if (pendingNewWords > 0) pendingChips.push(`новых слов: ${pendingNewWords}`)
  else if (wordsDraftRaw) pendingChips.push('черновик слов')
  if (grammarPending) pendingChips.push('новое правило')
  if (questionPending) pendingChips.push('новый вопрос')
  if (questionEditOpen) pendingChips.push('правка вопроса')

  // Применить ВСЕ черновики одной кнопкой: слова → правка слова → грамматика → вопрос → правка вопроса.
  // Часть может не пройти валидацию — остальное сохранится, ошибка покажется отдельным тостом.
  const saveAll = async () => {
    if (busy) return
    setBusy(true)
    const applied: string[] = []
    const failed: string[] = []
    try {
      const steps: { apply: () => Promise<ApplyResult>; onDone: () => void }[] = [
        { apply: applyWordEdit, onDone: () => setEditWordId(null) },
        { apply: applyNewWords, onDone: () => setWordsText('') },
        { apply: applyGrammarForm, onDone: () => setGForm({ title: '', explanation: '', examples: '' }) },
        {
          apply: applyNewQuestion,
          onDone: () => setQForm({ ...EMPTY_Q_FORM }),
        },
        { apply: applyQuestionEdit, onDone: () => setEditQId(null) },
      ]
      for (const step of steps) {
        try {
          const r = await step.apply()
          if (r.label) {
            applied.push(r.label)
            step.onDone()
          }
          if (r.error) failed.push(r.error)
        } catch (e) {
          failed.push(e instanceof Error ? e.message : 'Ошибка сохранения')
        }
      }
      if (applied.length) reload()
      if (applied.length && failed.length) {
        toast({ title: `Сохранено: ${applied.join(', ')}`, description: `Не сохранено: ${failed.join('; ')}`, variant: 'destructive' })
      } else if (applied.length) {
        toast({ title: 'Сохранено ✓', description: applied.join(', ') })
      } else if (failed.length) {
        toast({ title: failed[0], variant: 'destructive' })
      } else {
        toast({ title: 'Нет изменений для сохранения' })
      }
    } finally {
      setBusy(false)
    }
  }

  // Отменить все несохранённые черновики: закрыть формы, очистить поля добавления
  const discardAll = () => {
    setEditWordId(null)
    setWordsText('')
    setGForm({ title: '', explanation: '', examples: '' })
    setQForm({ ...EMPTY_Q_FORM })
    setEditQId(null)
    toast({ title: 'Несохранённые изменения отменены' })
  }

  return (
    <div className="space-y-6">
      {/* ── Панель сохранения черновиков редактора ── */}
      <div
        className={`sticky top-0 z-20 rounded-3xl border-2 p-3 shadow-sm backdrop-blur transition-colors ${
          dirty ? 'border-orange-300 bg-orange-50/95' : 'border-teal-200 bg-teal-50/90'
        }`}
        role="status"
        aria-live="polite"
      >
        {dirty ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-black text-orange-600">● Есть несохранённые изменения:</span>
            {pendingChips.map((c) => (
              <span key={c} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-gray-600 ring-1 ring-orange-200">
                {c}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-xs font-black text-teal-600">✓ Все изменения сохранены</span>
        )}
        <p className="mt-1 text-[11px] font-semibold leading-snug text-gray-500">
          «Сохранить изменения» применяет всё сразу на сервере. Копия контента хранится на устройстве: после обновления
          приложения правки восстановятся автоматически.
        </p>
        <div className="mt-2 flex gap-2">
          <Button
            onClick={discardAll}
            variant="outline"
            disabled={!dirty || busy}
            className="h-10 flex-1 rounded-2xl font-black"
          >
            <RotateCcw className="mr-1 h-4 w-4" /> Отменить несохранённые
          </Button>
          <Button
            onClick={() => void saveAll()}
            disabled={!dirty || busy}
            className="h-10 flex-1 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600 disabled:opacity-40"
          >
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Сохранить
            изменения
          </Button>
        </div>
      </div>

      {/* ── Слова ── */}
      <section className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <h3 className="mb-1 font-black text-gray-800">📖 Слова ({unit.words.length})</h3>
        <p className="mb-2 text-xs text-gray-400">
          Глаголы — в начальной форме с «to» (to cook, to work): так «cook-готовить» не спутают с «cook-поваром».
          Нажмите ✏️, чтобы исправить слово.
        </p>
        <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1 nice-scroll">
          {unit.words.map((w) =>
            editWordId === w.id ? (
              /* ── Инлайн-форма правки слова ── */
              <div key={w.id} className="rounded-xl border-2 border-teal-200 bg-teal-50/40 px-3 py-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-500">Слово (глагол — с «to»: to cook)</Label>
                    <Input
                      value={wordForm.term}
                      onChange={(e) => setWordForm({ ...wordForm, term: e.target.value })}
                      className={inputCls}
                      autoFocus
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-500">Перевод (варианты через |)</Label>
                    <Input
                      value={wordForm.translation}
                      onChange={(e) => setWordForm({ ...wordForm, translation: e.target.value })}
                      className={inputCls}
                      placeholder="готовить|варить"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-500">Транскрипция (необязательно)</Label>
                    <Input
                      value={wordForm.transcription}
                      onChange={(e) => setWordForm({ ...wordForm, transcription: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-500">Пример (необязательно)</Label>
                    <Input
                      value={wordForm.example}
                      onChange={(e) => setWordForm({ ...wordForm, example: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                </div>
                <div className="mt-2 flex gap-2">
                  <Button onClick={saveWord} disabled={busy} className="h-10 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
                    {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Сохранить
                  </Button>
                  <Button onClick={() => setEditWordId(null)} variant="outline" className="h-10 rounded-2xl font-bold">
                    Отмена
                  </Button>
                </div>
              </div>
            ) : (
              <div key={w.id} className="flex items-center gap-1.5 rounded-xl bg-orange-50/50 px-3 py-2 text-sm">
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    w.kind === 'PHRASE' ? 'bg-orange-100 text-orange-600' : 'bg-teal-100 text-teal-700'
                  }`}
                >
                  {w.kind === 'PHRASE' ? 'фраза' : 'слово'}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <b>{w.term}</b> — {formatAnswer(w.translation)}
                  {w.transcription && <span className="text-gray-400"> {w.transcription}</span>}
                </span>
                {w.audioUrl && (
                  <button
                    onClick={() => playWordAudio(w, speechLang, settings.speechRate)}
                    aria-label={`Прослушать: ${w.term}`}
                    title="Свой звук слова"
                    className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={() => pickAudio({ kind: 'word', id: w.id })}
                  disabled={audioUploading}
                  aria-label={`Прикрепить аудио к: ${w.term}`}
                  title="Прикрепить аудиофайл (mp3)"
                  className="shrink-0 rounded-full bg-orange-100 p-2 text-orange-500 hover:bg-orange-200 disabled:opacity-40"
                >
                  {audioUploading && audioTargetId === w.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Music className="h-4 w-4" />
                  )}
                </button>
                {w.audioUrl && (
                  <button
                    onClick={() => void run(() => api.updateWord(w.id, { audioUrl: '' }), 'Аудио убрано — вернётся синтез речи')}
                    aria-label={`Убрать аудио у: ${w.term}`}
                    title="Убрать аудио"
                    className="shrink-0 rounded-full p-2 text-gray-300 hover:bg-red-50 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={() => startEditWord(w)}
                  aria-label={`Редактировать: ${w.term}`}
                  title="Редактировать слово"
                  className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  onClick={() => void run(() => api.deleteWord(w.id), 'Слово удалено')}
                  aria-label="Удалить слово"
                  className="shrink-0 rounded-full p-2 text-gray-300 hover:bg-red-50 hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ),
          )}
          {!unit.words.length && <p className="p-2 text-sm text-gray-400">Пока пусто</p>}
        </div>
        <Textarea
          value={wordsText}
          onChange={(e) => setWordsText(e.target.value)}
          rows={4}
          placeholder={
            'to cook — готовить|варить — [kʊk]\nShe is sleeping. — Она спит.\n\nОдна строка = одно слово. Минимум: слово — перевод.\nГлаголы — в начальной форме с «to». Варианты перевода — через «|» (засчитается любой).'
          }
          className="mt-2 rounded-2xl border-orange-100"
        />
        <Button onClick={addWords} disabled={busy} className="mt-2 h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
          <Plus className="mr-1 h-4 w-4" /> Добавить слова
        </Button>
      </section>

      {/* ── Грамматика ── */}
      <section className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <h3 className="mb-2 font-black text-gray-800">🧩 Грамматика ({unit.grammar.length})</h3>
        <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
          {unit.grammar.map((g) => (
            <div key={g.id} className="flex items-center gap-2 rounded-xl bg-teal-50/60 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-bold text-teal-800">{g.title}</span>
              <button
                onClick={() => void run(() => api.deleteGrammar(g.id), 'Правило удалено')}
                aria-label="Удалить правило"
                className="shrink-0 rounded-full p-1.5 text-gray-300 hover:bg-red-50 hover:text-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {!unit.grammar.length && <p className="p-2 text-sm text-gray-400">Пока пусто</p>}
        </div>
        <div className="mt-2 space-y-2">
          <Input
            value={gForm.title}
            onChange={(e) => setGForm({ ...gForm, title: e.target.value })}
            placeholder="Заголовок: Глагол SER (быть)"
            className={inputCls}
          />
          <Textarea
            value={gForm.explanation}
            onChange={(e) => setGForm({ ...gForm, explanation: e.target.value })}
            placeholder="Объяснение правила…"
            rows={3}
            className="rounded-2xl border-orange-100"
          />
          <Textarea
            value={gForm.examples}
            onChange={(e) => setGForm({ ...gForm, examples: e.target.value })}
            placeholder={'Примеры, по одному в строке:\nYo soy Ana. — Я Ана.\nNosotros somos amigos. — Мы друзья.'}
            rows={3}
            className="rounded-2xl border-orange-100"
          />
          <Button onClick={addGrammar} disabled={busy} className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
            <Plus className="mr-1 h-4 w-4" /> Добавить правило
          </Button>
        </div>
      </section>

      {/* ── Вопросы ── */}
      <section className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <h3 className="mb-2 font-black text-gray-800">❓ Вопросы ({unit.questions.length})</h3>
        <p className="mb-2 text-xs text-gray-400">
          Нажмите ✏️ у вопроса, чтобы исправить текст, варианты или правильный ответ.
        </p>
        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 nice-scroll">
          {unit.questions.map((q) =>
            editQId === q.id ? (
              /* ── Инлайн-форма правки вопроса ── */
              <div key={q.id} className="rounded-xl border-2 border-teal-200 bg-teal-50/40 px-3 py-3">
                <QuestionFormFields form={qEditForm} setForm={setQEditForm} />
                <div className="mt-2 flex gap-2">
                  <Button onClick={saveQuestion} disabled={busy} className="h-10 flex-1 rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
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
            )
          )}
          {!unit.questions.length && (
            <p className="p-2 text-sm text-gray-400">Без вопросов юнит не сможет участвовать в практике и дуэлях.</p>
          )}
        </div>

        <div className="mt-3 space-y-2">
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
          <Button onClick={addQuestion} disabled={busy} className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Добавить вопрос
          </Button>
        </div>
      </section>

      {/* Скрытый выбор файла для прикрепления аудио (к слову / вопросу / форме) */}
      <input ref={audioPickRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a" className="hidden" onChange={(e) => void onAudioChosen(e)} />
    </div>
  )
}
