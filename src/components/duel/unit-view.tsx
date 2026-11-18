'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { speak } from '@/lib/speech'
import { playWordAudio } from '@/lib/question-audio'
import { usePlayer } from '@/lib/player'
import { TOPIC_ICONS, TOPIC_LABELS, TYPE_LABELS, type QuestionTopic, type QuestionType, type UnitDetail } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { BookOpen, HelpCircle, Loader2, Plus, Puzzle, Trash2, Volume2, Zap } from 'lucide-react'

const QUESTION_TYPES: QuestionType[] = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

interface UnitViewProps {
  unitId: string
  onBack: () => void
  onStartPractice: (courseId: string, unitId: string) => void
  onUnitDeleted: () => void
}

export function UnitView({ unitId, onBack, onStartPractice, onUnitDeleted }: UnitViewProps) {
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [error, setError] = useState('')
  const settings = usePlayer((s) => s.settings)
  const { toast } = useToast()

  const reload = useCallback(() => {
    api
      .getUnit(unitId)
      .then((res) => setUnit(res.unit))
      .catch(() => setError('Юнит не найден'))
  }, [unitId])

  useEffect(() => {
    reload()
  }, [reload])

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
          <div className="min-w-0">
            <h1 className="truncate text-xl font-black text-gray-900">{unit.title}</h1>
            {unit.subtitle && <p className="truncate text-sm italic text-gray-400">{unit.subtitle}</p>}
          </div>
        </div>
      </div>

      <Tabs defaultValue="lesson">
        <TabsList className="mb-4 grid h-12 w-full grid-cols-2 rounded-2xl bg-orange-100/60">
          <TabsTrigger value="lesson" className="rounded-xl font-black data-[state=active]:bg-white">
            📘 Урок
          </TabsTrigger>
          <TabsTrigger value="editor" className="rounded-xl font-black data-[state=active]:bg-white">
            🛠 Редактор
          </TabsTrigger>
        </TabsList>

        {/* ═══ УРОК ═══ */}
        <TabsContent value="lesson" className="space-y-5">
          <section>
            <h2 className="mb-2 flex items-center gap-2 font-black text-gray-800">
              <BookOpen className="h-5 w-5 text-orange-500" /> Слова урока ({unit.words.length})
            </h2>
            {unit.words.length === 0 ? (
              <EmptyHint text="В юните пока нет слов — добавьте их во вкладке «Редактор»." />
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto rounded-3xl bg-white p-3 shadow-sm ring-1 ring-orange-50">
                {unit.words.map((w) => (
                  <div key={w.id} className="flex items-start gap-3 rounded-2xl p-2 transition hover:bg-orange-50/50">
                    <button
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
                          <span
                            className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-600"
                            title="Озвучено голосом автора курса"
                          >
                            🎧 голос
                          </span>
                        )}
                        {w.transcription && <span className="text-xs text-gray-400">{w.transcription}</span>}
                      </div>
                      <div className="text-sm font-bold text-teal-700">{w.translation}</div>
                      {w.example && <div className="mt-0.5 text-xs italic text-gray-400">{w.example}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-2 flex items-center gap-2 font-black text-gray-800">
              <Puzzle className="h-5 w-5 text-teal-500" /> Грамматика ({unit.grammar.length})
            </h2>
            {unit.grammar.length === 0 ? (
              <EmptyHint text="Правил грамматики пока нет — добавьте их во вкладке «Редактор»." />
            ) : (
              <div className="space-y-3">
                {unit.grammar.map((g) => (
                  <div key={g.id} className="rounded-3xl border border-teal-100 bg-white p-4 shadow-sm">
                    <h3 className="font-black text-teal-700">{g.title}</h3>
                    <p className="mt-1 whitespace-pre-line text-sm text-gray-700">{g.explanation}</p>
                    {g.examples.length > 0 && (
                      <ul className="mt-2 space-y-1 border-l-2 border-orange-200 pl-3">
                        {g.examples.map((ex, i) => (
                          <li key={i} className="text-sm">
                            <button
                              onClick={() => speak(ex.text, unit.course.speechLang, settings.speechRate)}
                              className="font-semibold text-gray-800 hover:text-teal-600"
                            >
                              {ex.text}
                            </button>
                            {ex.translation && <span className="text-gray-400"> — {ex.translation}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-2 flex items-center gap-2 font-black text-gray-800">
              <HelpCircle className="h-5 w-5 text-orange-400" /> Вопросы для проверки ({unit.questions.length})
            </h2>
            {unit.questions.length === 0 ? (
              <EmptyHint text="Вопросов пока нет. Добавьте их во вкладке «Редактор», чтобы юнит стал доступен для практики и дуэлей." />
            ) : (
              <>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {QUESTION_TOPICS.map((t) => {
                    const n = unit.questions.filter((q) => q.topic === t).length
                    return n ? (
                      <span key={t} className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-700">
                        {TOPIC_ICONS[t]} {TOPIC_LABELS[t]}: {n}
                      </span>
                    ) : null
                  })}
                </div>
                <Button
                  onClick={() => onStartPractice(unit.courseId, unit.id)}
                  className="h-14 w-full rounded-2xl bg-orange-500 text-lg font-black shadow-lg shadow-orange-200 hover:bg-orange-600"
                >
                  <Zap className="mr-2 h-5 w-5" /> Пройти практику юнита ({unit.questions.length} вопросов)
                </Button>
              </>
            )}
          </section>
        </TabsContent>

        {/* ═══ РЕДАКТОР ═══ */}
        <TabsContent value="editor">
          <Editor unit={unit} reload={reload} />
        </TabsContent>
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

function Editor({ unit, reload }: { unit: UnitDetail; reload: () => void }) {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  // Слова
  const [wordsText, setWordsText] = useState('')
  // Грамматика
  const [gForm, setGForm] = useState({ title: '', explanation: '', examples: '' })
  // Вопрос
  const [qForm, setQForm] = useState({
    type: 'MULTIPLE_CHOICE' as QuestionType,
    topic: 'VOCABULARY' as QuestionTopic,
    prompt: '',
    options: '',
    correctAnswer: '',
    explanation: '',
    audioText: '',
    audioUrl: '',
    imageUrl: '',
  })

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

  const parseWords = (): { term: string; translation: string; transcription: string; example: string }[] => {
    return wordsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/\s*[—–|]\s*/)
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
    const words = parseWords()
    if (!words.length) {
      toast({ title: 'Формат: слово — перевод — [транскрипция] — пример', description: 'По одному слову в строке' })
      return
    }
    const ok = await run(() => api.addWords(unit.id, words), `Добавлено слов: ${words.length}`)
    if (ok) setWordsText('')
  }

  const addGrammar = async () => {
    if (!gForm.title.trim() || !gForm.explanation.trim()) {
      toast({ title: 'Нужны заголовок и объяснение' })
      return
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
    const ok = await run(
      () => api.addGrammar(unit.id, { title: gForm.title, explanation: gForm.explanation, examples }),
      'Правило добавлено',
    )
    if (ok) setGForm({ title: '', explanation: '', examples: '' })
  }

  const addQuestion = async () => {
    if (!qForm.prompt.trim() || !qForm.correctAnswer.trim()) {
      toast({ title: 'Нужны текст вопроса и правильный ответ' })
      return
    }
    const isChoice = qForm.type === 'MULTIPLE_CHOICE' || qForm.type === 'LISTENING'
    const options = qForm.options
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean)
    if (isChoice && options.length < 2) {
      toast({ title: 'Добавьте минимум 2 варианта (каждый с новой строки)' })
      return
    }
    if (isChoice && !options.includes(qForm.correctAnswer.trim())) {
      toast({ title: 'Правильный ответ должен совпадать с одним из вариантов' })
      return
    }
    if (qForm.type === 'LISTENING' && !qForm.audioText.trim() && !qForm.audioUrl.trim()) {
      toast({ title: 'Укажите аудиофайл (URL) или текст, который произнесёт робот' })
      return
    }
    const ok = await run(
      () =>
        api.addQuestion(unit.id, {
          type: qForm.type,
          topic: qForm.topic,
          prompt: qForm.prompt,
          options: isChoice ? options : undefined,
          correctAnswer: qForm.correctAnswer,
          explanation: qForm.explanation,
          audioText: qForm.audioText,
          audioUrl: qForm.audioUrl,
          imageUrl: qForm.imageUrl,
        }),
      'Вопрос добавлен',
    )
    if (ok) setQForm({ ...qForm, prompt: '', options: '', correctAnswer: '', explanation: '', audioText: '', audioUrl: '', imageUrl: '' })
  }

  const inputCls = 'h-11 rounded-2xl'

  return (
    <div className="space-y-6">
      {/* ── Слова ── */}
      <section className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
        <h3 className="mb-2 font-black text-gray-800">📖 Слова ({unit.words.length})</h3>
        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {unit.words.map((w) => (
            <div key={w.id} className="flex items-center gap-2 rounded-xl bg-orange-50/50 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <b>{w.term}</b> — {w.translation}
                {w.transcription && <span className="text-gray-400"> {w.transcription}</span>}
              </span>
              <button
                onClick={() => void run(() => api.deleteWord(w.id), 'Слово удалено')}
                aria-label="Удалить слово"
                className="shrink-0 rounded-full p-1.5 text-gray-300 hover:bg-red-50 hover:text-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {!unit.words.length && <p className="p-2 text-sm text-gray-400">Пока пусто</p>}
        </div>
        <Textarea
          value={wordsText}
          onChange={(e) => setWordsText(e.target.value)}
          rows={4}
          placeholder={'hola — привет — [о́ла] — ¡Hola! ¿Qué tal?\nгracias — спасибо — [гра́сиас]\n\nОдна строка = одно слово. Минимум: слово — перевод.'}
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
        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {unit.questions.map((q) => (
            <div key={q.id} className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-sm">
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
              <button
                onClick={() => void run(() => api.deleteQuestion(q.id), 'Вопрос удалён')}
                aria-label="Удалить вопрос"
                className="shrink-0 rounded-full p-1.5 text-gray-300 hover:bg-red-50 hover:text-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {!unit.questions.length && (
            <p className="p-2 text-sm text-gray-400">Без вопросов юнит не сможет участвовать в практике и дуэлях.</p>
          )}
        </div>

        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs text-gray-500">Тип</Label>
              <Select value={qForm.type} onValueChange={(v) => setQForm({ ...qForm, type: v as QuestionType })}>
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
              <Select value={qForm.topic} onValueChange={(v) => setQForm({ ...qForm, topic: v as QuestionTopic })}>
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
            value={qForm.prompt}
            onChange={(e) => setQForm({ ...qForm, prompt: e.target.value })}
            placeholder="Текст вопроса: Как переводится «hola»?"
            className={inputCls}
          />
          {(qForm.type === 'MULTIPLE_CHOICE' || qForm.type === 'LISTENING') && (
            <Textarea
              value={qForm.options}
              onChange={(e) => setQForm({ ...qForm, options: e.target.value })}
              placeholder={'Варианты ответа (каждый с новой строки):\nпривет\nпока\nспасибо\nдобрый вечер'}
              rows={4}
              className="rounded-2xl border-orange-100"
            />
          )}
          {qForm.type === 'LISTENING' && (
            <>
              <Input
                value={qForm.audioText}
                onChange={(e) => setQForm({ ...qForm, audioText: e.target.value })}
                placeholder="Фраза для прослушивания: ¡Hola! Me llamo María."
                className={inputCls}
              />
              <Input
                value={qForm.audioUrl}
                onChange={(e) => setQForm({ ...qForm, audioUrl: e.target.value })}
                placeholder="Свой аудиофайл вместо робота (необязательно): /audio/unit1/01.mp3 или https://…"
                className={inputCls}
              />
            </>
          )}
          <Input
            value={qForm.correctAnswer}
            onChange={(e) => setQForm({ ...qForm, correctAnswer: e.target.value })}
            placeholder={
              qForm.type === 'TEXT_INPUT'
                ? 'Правильный ответ (строчными; варианты через |): hola|¡hola'
                : 'Правильный ответ (точно как вариант): привет'
            }
            className={inputCls}
          />
          <Input
            value={qForm.explanation}
            onChange={(e) => setQForm({ ...qForm, explanation: e.target.value })}
            placeholder="Пояснение после ответа (необязательно)"
            className={inputCls}
          />
          <Input
            value={qForm.imageUrl}
            onChange={(e) => setQForm({ ...qForm, imageUrl: e.target.value })}
            placeholder="URL картинки (необязательно): /images/bakery.png или https://…"
            className={inputCls}
          />
          <Button onClick={addQuestion} disabled={busy} className="h-11 w-full rounded-2xl bg-teal-500 font-black hover:bg-teal-600">
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Добавить вопрос
          </Button>
        </div>
      </section>
    </div>
  )
}
