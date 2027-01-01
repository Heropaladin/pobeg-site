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
import { Switch } from '@/components/ui/switch'
import { api, type UnitPracticeConfigDto } from '@/lib/api'
import { langFromSpeechLang } from '@/lib/langs'
import { playQuestionAudio } from '@/lib/question-audio'
import { usePlayer } from '@/lib/player'
import { TOPIC_ICONS, TOPIC_LABELS, TYPE_LABELS, type QuestionItem, type QuestionTopic, type QuestionType, type UnitPracticeConfig } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { BookUp, ChevronDown, ChevronUp, Image as ImageIcon, Loader2, Music, Pencil, Plus, Trash2, Volume2, X } from 'lucide-react'

const QUESTION_TYPES: QuestionType[] = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION', 'READING']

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

// ─── «Это слово, а не вопрос» ─────────────────────────────────────────────────────
// Запрос учителя: целые предложения (задания к юниту) живут во вкладке «Вопросы»,
// а СЛОВА (в том числе из двух частей — фразовые глаголы «look after» считаются
// ОДНИМ словом) — в словаре. Вопросы-«слова» в банке предлагается перенести в
// словарь юнита одной кнопкой.
const WORD_QUESTION_RE = /^(как|что|где|когда|почему|зачем|кто|выбер|выбрать|встав|постав|переведи|перевести|скажи|напиши|заполн|соедин|прослушай|дедушка|бабушка)\b/i

/** Похоже на пару «слово — перевод», а не на вопрос-задание */
function looksLikeWordPair(prompt: string, correctAnswer: string): boolean {
  const p = prompt.trim()
  const a = correctAnswer.trim()
  if (!p || !a) return false
  if (p.includes('?') || p.includes('¿')) return false
  // вопросительное/повелительное начало — это задание
  if (WORD_QUESTION_RE.test(p)) return false
  // числа/даты — осмысленное задание («дедушке было 90»), не слово
  if (/\d/.test(p) || /\d/.test(a)) return false
  // знаки предложения — предложение
  if (/[.!?…;]/.test(p) || /[.!?…;]/.test(a)) return false
  // до 3 слов с каждой стороны: «look after» — одно слово, «How are you?» уже нет
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length
  return words(p) <= 3 && words(a) <= 3
}

const CYR_RE = /[\p{Script=Cyrillic}]/u
const LATIN_RE = /[\p{Script=Latin}]/u
const JP_RE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u

/**
 * Какая сторона — изучаемое слово, какая — перевод: по письменности и языку курса.
 * en/es/de/fr — латиница-слово + кириллица-перевод; ru — наоборот; ja — иероглифы/кана-слово.
 * Фолбэк: эталон = слово, промпт = перевод.
 */
function pickTermAndTranslation(prompt: string, correctAnswer: string, langCode: string): { term: string; translation: string } {
  const p = prompt.trim()
  const a = correctAnswer.trim()
  if (langCode === 'ja') {
    if (JP_RE.test(p) && !JP_RE.test(a)) return { term: p, translation: a }
    if (JP_RE.test(a) && !JP_RE.test(p)) return { term: a, translation: p }
  } else if (langCode === 'ru') {
    if (CYR_RE.test(p) && !CYR_RE.test(a)) return { term: p, translation: a }
    if (CYR_RE.test(a) && !CYR_RE.test(p)) return { term: a, translation: p }
  } else {
    if (LATIN_RE.test(p) && !LATIN_RE.test(a)) return { term: p, translation: a }
    if (LATIN_RE.test(a) && !LATIN_RE.test(p)) return { term: a, translation: p }
  }
  return { term: a, translation: p }
}

// Общие поля формы вопроса (тип, тема, текст, варианты, эталон, пояснение, картинка).
// Используется и при добавлении, и при правке существующего вопроса.
function QuestionFormFields({
  form,
  setForm,
  onPickImage,
  imageUploading,
}: {
  form: QuestionFormState
  setForm: (f: QuestionFormState) => void
  /** Открыть диалог выбора файла картинки (цель решает родитель) */
  onPickImage: () => void
  /** Идёт загрузка картинки именно для этой формы */
  imageUploading: boolean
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
      <div className="flex gap-2">
        <Input
          value={form.imageUrl}
          onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
          placeholder="Картинка к вопросу: URL или кнопка «Загрузить» (необязательно)"
          className={`${inputCls} min-w-0 flex-1`}
        />
        <Button
          type="button"
          variant="outline"
          onClick={onPickImage}
          disabled={imageUploading}
          className="h-11 shrink-0 rounded-2xl border-teal-200 px-3 font-bold text-teal-600 hover:border-teal-400 hover:bg-teal-50"
        >
          {imageUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
          <span className="ml-1">Загрузить</span>
        </Button>
      </div>
      {form.imageUrl.trim() && (
        <div className="flex items-center gap-2">
          <img
            src={form.imageUrl}
            alt="Картинка вопроса"
            className="h-16 w-16 rounded-xl border border-orange-100 bg-white object-cover"
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => setForm({ ...form, imageUrl: '' })}
            className="h-9 rounded-2xl px-3 text-xs font-bold text-gray-500"
          >
            <X className="mr-1 h-3.5 w-3.5" /> Убрать картинку
          </Button>
        </div>
      )}
    </div>
  )
}

// ── Настройка практики юнита (god): лимиты вопросов всего и по типам ──────────
// Учитель задаёт, сколько вопросов каких тем выдаёт практика юнита (секции
// экзамена). Ноль = «тип не входит» / «без общего лимита». Ученик может выйти
// за лимиты кнопкой «Продолжить» («Все вопросы из пула») в соло-практике.

type PracticeSectionKey = 'listening' | 'reading' | 'vocabulary' | 'grammar'

// Порядок и подписи секций в редакторе лимитов (тот же порядок, что в экзамене)
const PRACTICE_SECTIONS: { key: PracticeSectionKey; label: string }[] = [
  { key: 'listening', label: 'Аудирование' },
  { key: 'reading', label: 'Чтение' },
  { key: 'vocabulary', label: 'Лексика' },
  { key: 'grammar', label: 'Грамматика' },
]

// Короткое описание конфига одной строкой (для свёрнутой карточки и шапки):
// «30 вопросов · Аудирование 9, Чтение 9, Лексика 9, Грамматика 3»
function describePracticeConfig(cfg: UnitPracticeConfig): string {
  const parts: string[] = []
  const t = cfg.total ?? 0
  parts.push(t > 0 ? `${t} вопросов` : 'без общего лимита')
  const bySection = cfg.bySection ?? {}
  const sectionBits = PRACTICE_SECTIONS.filter((s) => (bySection[s.key] ?? 0) > 0).map(
    (s) => `${s.label} ${bySection[s.key]}`,
  )
  if (sectionBits.length) parts.push(sectionBits.join(', '))
  return parts.join(' · ')
}

function UnitPracticeLimitsCard({
  unitId,
  config,
  onChanged,
}: {
  unitId: string
  config: UnitPracticeConfig | null
  onChanged: () => void
}) {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  // Черновик лимитов — инициализируется из сохранённого конфига юнита
  const [limitsOn, setLimitsOn] = useState(Boolean(config))
  const [total, setTotal] = useState(config?.total ?? 0)
  const [sections, setSections] = useState<Partial<Record<PracticeSectionKey, number>>>(config?.bySection ?? {})
  const [saving, setSaving] = useState(false)

  // Выключение тумблера сразу снимает лимиты (PATCH practiceConfig: null);
  // включение просто раскрывает форму — лимиты сохраняет кнопка «Сохранить лимиты»
  const toggleLimits = async (on: boolean) => {
    setLimitsOn(on)
    if (on) return
    setSaving(true)
    try {
      await api.saveUnitPracticeConfig(unitId, null)
      toast({ title: 'Лимиты сняты' })
      onChanged()
    } catch (e) {
      setLimitsOn(true) // сохранить не удалось — оставляем тумблер включённым
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const saveLimits = async () => {
    setSaving(true)
    try {
      // Нули не отправляем: 0 = «тип не входит», отсутствующее поле = «без лимита»
      const bySection: Partial<Record<PracticeSectionKey, number>> = {}
      for (const { key } of PRACTICE_SECTIONS) {
        const n = Math.floor(Number(sections[key]) || 0)
        if (n > 0) bySection[key] = n
      }
      const t = Math.floor(Number(total) || 0)
      const payload: UnitPracticeConfigDto = {
        ...(t > 0 ? { total: t } : {}),
        ...(Object.keys(bySection).length ? { bySection } : {}),
      }
      await api.saveUnitPracticeConfig(unitId, payload)
      toast({ title: 'Лимиты сохранены' })
      onChanged()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Ошибка', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-violet-100 bg-violet-50/40">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
      >
        <span className="text-base" aria-hidden>
          🎯
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-black text-gray-800">Настройка практики юнита</span>
          <span className="block truncate text-xs text-gray-500">
            {limitsOn ? describePracticeConfig({ total, bySection: sections }) : 'лимиты не заданы'}
          </span>
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-violet-400" aria-hidden />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-violet-400" aria-hidden />
        )}
      </button>

      {open && (
        <div className="space-y-3 border-t border-violet-100 px-4 pb-4 pt-3">
          <label className="flex items-center gap-3">
            <Switch
              checked={limitsOn}
              onCheckedChange={(v) => void toggleLimits(v)}
              disabled={saving}
              className="data-[state=checked]:bg-teal-500"
              aria-label="Ограничить практику лимитами"
            />
            <span className="text-sm font-bold text-gray-700">Ограничить практику лимитами</span>
          </label>

          {limitsOn && (
            <>
              <div className="space-y-1">
                <Label className="text-xs text-gray-500">Всего вопросов за прохождение</Label>
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={total > 0 ? total : ''}
                  placeholder="без лимита"
                  onChange={(e) => setTotal(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                  className={`${inputCls} border-violet-100 bg-white`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PRACTICE_SECTIONS.map((s) => (
                  <div key={s.key} className="space-y-1">
                    <Label className="text-xs text-gray-500">{s.label}</Label>
                    <Input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={(sections[s.key] ?? 0) > 0 ? sections[s.key] : ''}
                      placeholder="0"
                      onChange={(e) =>
                        setSections({ ...sections, [s.key]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
                      }
                      className="h-11 rounded-2xl border-violet-100 bg-white text-center font-black"
                      aria-label={`Лимит по теме: ${s.label}`}
                    />
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-400">
                Ученик всё равно сможет открыть все вопросы кнопкой „Продолжить“ в соло-практике. Лексика включает и
                вопросы перевода.
              </p>
              <Button
                onClick={() => void saveLimits()}
                disabled={saving}
                className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
              >
                {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Сохранить лимиты
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface QuestionBankEditorProps {
  unitId: string
  questions: QuestionItem[]
  /** BCP-47 язык курса — для воспроизведения аудио */
  speechLang: string
  /** Настройка практики юнита (учитель): лимит вопросов всего и по типам */
  practiceConfig?: UnitPracticeConfig | null
  /** Вызывается после любого успешного изменения — наружу обновляет юнит */
  onChanged: () => void
}

export function QuestionBankEditor({ unitId, questions, speechLang, practiceConfig = null, onChanged }: QuestionBankEditorProps) {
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

  // ── Картинка: тот же паттерн, что у аудио — один скрытый <input type=file>,
  // куда прикрепить — решает imageTargetRef (существующий вопрос / форма добавления / форма правки)
  type ImageTarget = { kind: 'question' | 'form' | 'edit'; id?: string }
  const [imageUploading, setImageUploading] = useState(false)
  const [imageTargetId, setImageTargetId] = useState<string | null>(null)
  const imagePickRef = useRef<HTMLInputElement>(null)
  const imageTargetRef = useRef<ImageTarget | null>(null)

  const pickImage = (target: ImageTarget) => {
    imageTargetRef.current = target
    setImageTargetId(target.id ?? target.kind)
    imagePickRef.current?.click()
  }

  const onImageChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    const target = imageTargetRef.current
    if (!file || !target) return
    setImageUploading(true)
    try {
      const { url } = await api.uploadImage(file)
      if (target.kind === 'question' && target.id) {
        await api.updateQuestion(target.id, { imageUrl: url })
        toast({ title: 'Картинка прикреплена', description: file.name })
      } else if (target.kind === 'edit') {
        setQEditForm((f) => ({ ...f, imageUrl: url }))
        toast({ title: 'Картинка готова — не забудьте «Сохранить»', description: file.name })
      } else {
        setQForm((f) => ({ ...f, imageUrl: url }))
        toast({ title: 'Картинка готова для нового вопроса', description: file.name })
      }
      if (target.kind === 'question') onChanged()
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Не удалось загрузить картинку',
        variant: 'destructive',
      })
    } finally {
      setImageUploading(false)
      setImageTargetId(null)
      imageTargetRef.current = null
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

  // ── Вопросы-«слова»: предложение перенести в словарь юнита (запрос учителя —
  // слова не должны лежать в банке вопросов) ──
  const langCode = langFromSpeechLang(speechLang)
  const wordLike = questions.filter((q) => looksLikeWordPair(q.prompt, q.correctAnswer))
  const moveToDictionary = (list: QuestionItem[]) =>
    void run(async () => {
      let moved = 0
      for (const q of list) {
        const { term, translation } = pickTermAndTranslation(q.prompt, q.correctAnswer, langCode)
        if (!term.trim()) continue
        await api.addWords(unitId, [{ term, translation, kind: term.split(/\s+/).filter(Boolean).length > 2 ? 'PHRASE' : 'WORD' }])
        await api.deleteQuestion(q.id)
        moved += 1
      }
      if (moved === 0) throw new Error('Не удалось определить слово ни в одном вопросе')
      return moved
    }, `Перенесено в словарь: ${list.length} ${list.length === 1 ? 'запись' : 'записей'} · вопрос(ы) удалены из банка`)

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
        вопросы можно продублировать сюда. Слова и фразы (даже из двух частей — «look after» считается одним словом)
        должны жить в «Словаре», а не здесь.
      </p>

      {/* ── Вопросы-«слова»: перенести в словарь одним кликом ── */}
      {wordLike.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
          <p className="min-w-0 flex-1 text-xs font-semibold text-amber-900">
            📖 Похоже на слова, а не вопросы: <b>{wordLike.length}</b> ({wordLike.slice(0, 4).map((q) => `«${q.prompt}»`).join(', ')}
            {wordLike.length > 4 ? '…' : ''}). Перенесите их в словарь юнита — вопрос из банка удалится.
          </p>
          <Button
            onClick={() => moveToDictionary(wordLike)}
            disabled={busy}
            className="h-9 shrink-0 rounded-full bg-amber-400 px-4 text-xs font-black text-amber-950 hover:bg-amber-300"
          >
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <BookUp className="mr-1 h-4 w-4" />}
            Перенести все в словарь ({wordLike.length})
          </Button>
        </div>
      )}

      {/* ── Настройка практики юнита: лимиты вопросов (сворачиваемая карточка) ── */}
      <UnitPracticeLimitsCard unitId={unitId} config={practiceConfig} onChanged={onChanged} />

      {/* ── Список вопросов ── */}
      <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1 nice-scroll">
        {questions.map((q) =>
          editQId === q.id ? (
            /* ── Инлайн-форма правки вопроса ── */
            <div key={q.id} className="rounded-xl border-2 border-teal-200 bg-teal-50/40 px-3 py-3">
              <QuestionFormFields
                form={qEditForm}
                setForm={setQEditForm}
                onPickImage={() => pickImage({ kind: 'edit' })}
                imageUploading={imageUploading && imageTargetId === 'edit'}
              />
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
                onClick={() => pickImage({ kind: 'question', id: q.id })}
                disabled={imageUploading}
                aria-label="Прикрепить картинку к вопросу"
                title="Прикрепить картинку"
                className="shrink-0 rounded-full bg-teal-100 p-2 text-teal-600 hover:bg-teal-200 disabled:opacity-40"
              >
                {imageUploading && imageTargetId === q.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ImageIcon className="h-4 w-4" />
                )}
              </button>
              {q.imageUrl && (
                <button
                  onClick={() => void run(() => api.updateQuestion(q.id, { imageUrl: '' }), 'Картинка убрана')}
                  aria-label="Убрать картинку вопроса"
                  title="Убрать картинку"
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
              {looksLikeWordPair(q.prompt, q.correctAnswer) && (
                <button
                  onClick={() => moveToDictionary([q])}
                  disabled={busy}
                  aria-label="Перенести в словарь юнита"
                  title="Похоже на слово — перенести в словарь юнита (вопрос из банка удалится)"
                  className="shrink-0 rounded-full bg-amber-100 p-2 text-amber-700 hover:bg-amber-200 disabled:opacity-40"
                >
                  <BookUp className="h-4 w-4" />
                </button>
              )}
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
        <QuestionFormFields
          form={qForm}
          setForm={setQForm}
          onPickImage={() => pickImage({ kind: 'form' })}
          imageUploading={imageUploading && imageTargetId === 'form'}
 />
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
      {/* Скрытый выбор файла для прикрепления картинки (к вопросу / форме добавления / форме правки) */}
      <input ref={imagePickRef} type="file" accept="image/*,.png,.jpg,.jpeg,.webp,.gif" className="hidden" onChange={(e) => void onImageChosen(e)} />
    </div>
  )
}
