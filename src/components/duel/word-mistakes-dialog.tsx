'use client'

// ─── «Работа над ошибками» — слова и задания юнитов ─────────────────────────────
// Всё, в чём игрок ошибся в юните, попадает сюда СРАЗУ при ошибке и висит, пока
// не исправлено: слово/вопрос уходит из списка только после 3 верных ответов
// подряд (в любом тесте урока, в тренажёре или в тренировке здесь).
// ДЕДУП: одна и та же ошибка 10 раз — ОДНА запись со счётчиком «ошибок: N».
// Как только запись исправлена — она пропадает и из списка, и со счётчика
// ошибок юнита (бейдж юнита считается из этих же записей).
//
// Два раздела: «Слова» (тест слов, сборка/ввод слова, тренажёр ГалИНКИ) и
// «Задания» (вопросы тестов и переводов). Оба можно тренировать прямо здесь —
// верные ответы идут в тот же счётчик «3 подряд».

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { QuestionCard } from './question-card'
import { api } from '@/lib/api'
import { QUIZ_MISTAKE_CLEAR_STREAK, WORD_MISTAKE_CLEAR_STREAK, usePlayer, type QuizMistakeEntry, type WordMistakeEntry } from '@/lib/player'
import { makeVocabQuestion, shuffleArr, splitTranslations, type VocabQ, type VocabQKind } from '@/lib/vocab-quiz'
import { evaluateTextAnswer } from '@/lib/answer-match'
import { speak } from '@/lib/speech'
import { sfx } from '@/lib/sound'
import { useToast } from '@/hooks/use-toast'
import { Download, GraduationCap, Loader2, Play, Trash2, Volume2, X } from 'lucide-react'

// Тренировочный вопрос СЛОВА: слово + формат (выбор/ввод)
interface TrainWordQ extends VocabQ {
  transcription?: string
  example?: string
}

// Тренировочный вопрос ЗАДАНИЯ: текст вопроса + принятые ответы через «|»
interface TrainTaskQ {
  key: string
  prompt: string
  answer: string // варианты через «|»
}

export function WordMistakesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const wordMistakes = usePlayer((s) => s.wordMistakes)
  const quizMistakes = usePlayer((s) => s.quizMistakes)
  const addWordMistake = usePlayer((s) => s.addWordMistake)
  const markWordCorrect = usePlayer((s) => s.markWordCorrect)
  const removeWordMistake = usePlayer((s) => s.removeWordMistake)
  const addQuizMistake = usePlayer((s) => s.addQuizMistake)
  const markQuizCorrect = usePlayer((s) => s.markQuizCorrect)
  const removeQuizMistake = usePlayer((s) => s.removeQuizMistake)
  const { toast } = useToast()

  const [mode, setMode] = useState<'list' | 'train'>('list')
  const [trainKind, setTrainKind] = useState<'words' | 'tasks'>('words')
  const [wordQueue, setWordQueue] = useState<TrainWordQ[]>([])
  const [taskQueue, setTaskQueue] = useState<TrainTaskQ[]>([])
  const [index, setIndex] = useState(0)
  const [qPhase, setQPhase] = useState<'answering' | 'revealed'>('answering')
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<{ correct: boolean; answer: string } | null>(null)
  const [totalCorrect, setTotalCorrect] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const prevKind = useRef<Map<string, VocabQKind>>(new Map())

  const wordsMode = trainKind === 'words'
  const wordQ = wordsMode ? wordQueue[index] : undefined
  const taskQ = !wordsMode ? taskQueue[index] : undefined

  const startWordTraining = () => {
    if (wordMistakes.length === 0) return
    const pool = shuffleArr(wordMistakes).map((m) => ({
      ...makeVocabQuestion(
        { term: m.term, translations: splitTranslations(m.translation) },
        prevKind.current.get(m.term),
        Array.from(new Set(wordMistakes.flatMap((x) => splitTranslations(x.translation)))),
      ),
      transcription: m.transcription,
      example: m.example,
    }))
    setWordQueue(pool)
    setTrainKind('words')
    setIndex(0)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
    setTotalCorrect(0)
    setMode('train')
    sfx.start()
  }

  const startTaskTraining = () => {
    if (quizMistakes.length === 0) return
    // Задания тренируем вводом ответа: эталон — правильный ответ вопроса
    // (для выбора варианта — текст верного варианта, для ввода — эталон с «|»)
    const pool: TrainTaskQ[] = shuffleArr(quizMistakes).map((m) => ({
      key: m.key,
      prompt: m.prompt,
      answer: m.correct,
    }))
    setTaskQueue(pool)
    setTrainKind('tasks')
    setIndex(0)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
    setTotalCorrect(0)
    setMode('train')
    sfx.start()
  }

  const settleWord = useCallback(
    (isCorrect: boolean, answer: string) => {
      if (qPhase !== 'answering' || !wordQ) return
      setReveal({ correct: isCorrect, answer: wordQ.answer })
      setQPhase('revealed')
      if (isCorrect) {
        setTotalCorrect((n) => n + 1)
        // 3 верных подряд → слово уходит из списка «работы над ошибками»
        markWordCorrect(wordQ.term)
      } else {
        // Ошибка в тренировке освежает запись (стртик сбрасывается)
        addWordMistake({
          term: wordQ.term,
          translation: wordQ.translations.join('|'),
          transcription: wordQ.transcription,
          example: wordQ.example,
        })
        // Слово вернётся в конец очереди — как в тесте слов
        const again = {
          ...makeVocabQuestion(
            { term: wordQ.term, translations: wordQ.translations },
            wordQ.kind,
            Array.from(new Set(wordMistakes.flatMap((x) => splitTranslations(x.translation)))),
          ),
          transcription: wordQ.transcription,
          example: wordQ.example,
        }
        setWordQueue((prev) => [...prev, again])
      }
      ;(isCorrect ? sfx.correct : sfx.wrong)()
    },
    [wordQ, qPhase, addWordMistake, markWordCorrect, wordMistakes],
  )

  const settleTask = useCallback(
    (isCorrect: boolean) => {
      if (qPhase !== 'answering' || !taskQ) return
      setReveal({ correct: isCorrect, answer: taskQ.answer })
      setQPhase('revealed')
      if (isCorrect) {
        setTotalCorrect((n) => n + 1)
        // 3 верных подряд → вопрос уходит из списка и со счётчика юнита
        markQuizCorrect(taskQ.prompt)
      } else {
        // Ошибка освежает запись (стртик сбрасывается) и возвращает вопрос в конец очереди
        addQuizMistake({ prompt: taskQ.prompt, correct: taskQ.answer, your: typed })
        setTaskQueue((prev) => [...prev, { key: taskQ.key, prompt: taskQ.prompt, answer: taskQ.answer }])
      }
      ;(isCorrect ? sfx.correct : sfx.wrong)()
    },
    [taskQ, qPhase, addQuizMistake, markQuizCorrect, typed],
  )

  const next = useCallback(() => {
    const len = wordsMode ? wordQueue.length : taskQueue.length
    if (index + 1 >= len) {
      // Очередь исчерпана — тренировка завершена (список мог обновиться)
      setMode('list')
      setWordQueue([])
      setTaskQueue([])
      sfx.finish()
      return
    }
    setIndex((i) => i + 1)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
  }, [index, wordQueue.length, taskQueue.length, wordsMode])

  // Enter жмёт «Далее» на экране результата
  useEffect(() => {
    if (qPhase !== 'revealed' || mode !== 'train') return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Enter') next()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [qPhase, mode, next])

  const downloadDeck = async () => {
    setDownloading(true)
    try {
      await api.downloadAnkiDeck({
        courseName: 'Работа над ошибками',
        words: wordMistakes.map((m) => ({
          term: m.term,
          translation: m.translation,
          transcription: m.transcription,
          example: m.example,
        })),
      })
      toast({ title: 'Колода скачана', description: 'Импортируй файл .apkg в Anki' })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось собрать колоду', variant: 'destructive' })
    } finally {
      setDownloading(false)
    }
  }

  const close = () => {
    setMode('list')
    setWordQueue([])
    setTaskQueue([])
    onOpenChange(false)
  }

  const sectionBtn = (kind: 'words' | 'tasks') =>
    `rounded-2xl px-3 py-1.5 text-xs font-black transition ${
      trainKind === kind && mode === 'list' ? 'bg-orange-500 text-white' : 'bg-white text-gray-500 hover:bg-orange-50'
    }`

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            📝 Работа над ошибками
            <button type="button" onClick={close} aria-label="Закрыть" className="ml-auto rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
              <X className="h-4 w-4" />
            </button>
          </DialogTitle>
          <DialogDescription>
            Ошибки юнитов висят здесь, пока не исправишь: 3 верных ответа подряд — и запись уходит из списка и из юнита. Повторы одной ошибки не дублируются — растёт счётчик.
          </DialogDescription>
        </DialogHeader>

        {mode === 'list' ? (
          <>
            {/* Переключатель разделов: Слова / Задания */}
            <div className="flex gap-1.5">
              <button type="button" className={sectionBtn('words')} onClick={() => setTrainKind('words')}>
                Слова · {wordMistakes.length}
              </button>
              <button type="button" className={sectionBtn('tasks')} onClick={() => setTrainKind('tasks')}>
                Задания · {quizMistakes.length}
              </button>
            </div>

            {trainKind === 'words' ? (
              wordMistakes.length === 0 ? (
                <div className="rounded-2xl border-2 border-dashed border-teal-200 bg-teal-50/40 p-6 text-center text-sm font-semibold text-gray-500">
                  Пока пусто: ошибись в тесте слов или сборке — и слово окажется здесь.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <Button onClick={startWordTraining} className="h-11 flex-1 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600">
                      <Play className="mr-1 h-4 w-4" /> Тренировать ({wordMistakes.length})
                    </Button>
                    <Button onClick={() => void downloadDeck()} disabled={downloading} variant="outline" className="h-11 rounded-2xl font-black">
                      {downloading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />} Колода Anki
                    </Button>
                  </div>
                  <div className="nice-scroll max-h-80 space-y-2 overflow-y-auto rounded-2xl bg-orange-50/30 p-2.5">
                    {wordMistakes.map((m: WordMistakeEntry) => (
                      <div key={m.term} className="flex items-start gap-2 rounded-xl bg-white p-2.5">
                        <button
                          type="button"
                          onClick={() => speak(m.term)}
                          aria-label={`Прослушать ${m.term}`}
                          className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-100 text-teal-600 transition hover:bg-teal-500 hover:text-white active:scale-95"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="font-black text-gray-900">{m.term}</div>
                          <div className="text-sm font-bold text-teal-700">{splitTranslations(m.translation).join(', ')}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-gray-400">
                            {m.unitTitle && <span className="max-w-[160px] truncate">{m.unitTitle}</span>}
                            <span>
                              ошибок: <b className="text-orange-500">{m.wrongCount}</b>
                            </span>
                            <span className="flex items-center gap-0.5" title={`${m.streak} из ${WORD_MISTAKE_CLEAR_STREAK} верных подряд`}>
                              {Array.from({ length: WORD_MISTAKE_CLEAR_STREAK }, (_, i) => (
                                <span key={i} className={`inline-block h-2 w-2 rounded-full ${i < m.streak ? 'bg-teal-500' : 'bg-gray-200'}`} />
                              ))}
                            </span>
                            <span>{m.streak > 0 ? `${m.streak} верных подряд` : 'ждёт повторения'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeWordMistake(m.term)}
                          aria-label={`Убрать «${m.term}» из списка`}
                          title="Убрать из списка"
                          className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )
            ) : quizMistakes.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-violet-200 bg-violet-50/40 p-6 text-center text-sm font-semibold text-gray-500">
                Пока пусто: ошибись в тесте или переводе юнита — вопрос окажется здесь.
              </div>
            ) : (
              <div className="space-y-3">
                <Button onClick={startTaskTraining} className="h-11 w-full rounded-2xl bg-violet-500 font-black text-white hover:bg-violet-600">
                  <Play className="mr-1 h-4 w-4" /> Тренировать ({quizMistakes.length})
                </Button>
                <div className="nice-scroll max-h-80 space-y-2 overflow-y-auto rounded-2xl bg-violet-50/30 p-2.5">
                  {quizMistakes.map((m: QuizMistakeEntry) => (
                    <div key={m.key} className="flex items-start gap-2 rounded-xl bg-white p-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="font-black leading-snug text-gray-900">{m.prompt}</div>
                        <div className="mt-0.5 text-sm font-bold text-teal-700">{m.correct.split('|').join(' / ')}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-gray-400">
                          {m.unitTitle && <span className="max-w-[160px] truncate">{m.unitTitle}</span>}
                          {m.topic && <span>{m.topic}</span>}
                          <span>
                            ошибок: <b className="text-orange-500">{m.wrongCount}</b>
                          </span>
                          <span className="flex items-center gap-0.5" title={`${m.streak} из ${QUIZ_MISTAKE_CLEAR_STREAK} верных подряд`}>
                            {Array.from({ length: QUIZ_MISTAKE_CLEAR_STREAK }, (_, i) => (
                              <span key={i} className={`inline-block h-2 w-2 rounded-full ${i < m.streak ? 'bg-teal-500' : 'bg-gray-200'}`} />
                            ))}
                          </span>
                          <span>{m.streak > 0 ? `${m.streak} верных подряд` : 'ждёт повторения'}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeQuizMistake(m.key)}
                        aria-label="Убрать вопрос из списка"
                        title="Убрать из списка"
                        className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {(wordMistakes.length > 0 || quizMistakes.length > 0) && (
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-400">
                <GraduationCap className="h-3.5 w-3.5" /> Тренируй прямо здесь — верные ответы идут в тот же счётчик «3 подряд», ошибки исчезают и из юнита.
              </p>
            )}
          </>
        ) : wordsMode ? (
          wordQ && (
            <div className="space-y-3">
              <TrainHeader index={index} total={wordQueue.length} totalCorrect={totalCorrect} label="Слова" />
              <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
                <QuestionCard
                  q={{
                    id: wordQ.key,
                    type: wordQ.kind === 'EN_RU_CHOICE' ? 'MULTIPLE_CHOICE' : 'TEXT_INPUT',
                    topic: 'VOCABULARY',
                    prompt: wordQ.prompt,
                    options: wordQ.options,
                    audioText: wordQ.term,
                    speechLang: 'en-US',
                    correctAnswer: wordQ.answer,
                    explanation: '',
                  }}
                  phase={qPhase}
                  selected={selected}
                  typed={typed}
                  revealedAnswer={reveal?.answer}
                  onSelect={(option) => {
                    if (qPhase !== 'answering') return
                    setSelected(option)
                    settleWord(option === wordQ.answer, option)
                  }}
                  onTypedChange={setTyped}
                  onSubmitTyped={() => {
                    const ev = evaluateTextAnswer(typed, wordQ.answer)
                    settleWord(ev.correct, typed)
                  }}
                  onReplay={() => speak(wordQ.term)}
                />
                {qPhase === 'revealed' && reveal && <RevealFooter reveal={reveal} fallbackAnswer={wordQ.answer.replace(/\|/g, ' / ')} example={wordQ.example} onNext={next} isLast={index + 1 >= wordQueue.length} />}
              </div>
              <TrainProgress index={index} total={wordQueue.length} />
            </div>
          )
        ) : (
          taskQ && (
            <div className="space-y-3">
              <TrainHeader index={index} total={taskQueue.length} totalCorrect={totalCorrect} label="Задания" />
              <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
                <QuestionCard
                  q={{
                    id: taskQ.key,
                    type: 'TEXT_INPUT',
                    topic: 'GRAMMAR',
                    prompt: taskQ.prompt,
                    options: null,
                    audioText: '',
                    speechLang: 'en-US',
                    correctAnswer: taskQ.answer,
                    explanation: '',
                  }}
                  phase={qPhase}
                  selected={selected}
                  typed={typed}
                  revealedAnswer={reveal?.answer}
                  onSelect={() => undefined}
                  onTypedChange={setTyped}
                  onSubmitTyped={() => {
                    const ev = evaluateTextAnswer(typed, taskQ.answer)
                    settleTask(ev.correct)
                  }}
                  onReplay={() => undefined}
                />
                {qPhase === 'revealed' && reveal && <RevealFooter reveal={reveal} fallbackAnswer={taskQ.answer.replace(/\|/g, ' / ')} example="" onNext={next} isLast={index + 1 >= taskQueue.length} />}
              </div>
              <TrainProgress index={index} total={taskQueue.length} />
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  )
}

function TrainHeader({ index, total, totalCorrect, label }: { index: number; total: number; totalCorrect: number; label: string }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-teal-50/80 px-4 py-2 text-xs font-black text-teal-700">
      <span>
        Тренировка {label} · {index + 1} из {total}
      </span>
      <span>✓ {totalCorrect}</span>
    </div>
  )
}

function TrainProgress({ index, total }: { index: number; total: number }) {
  return <Progress value={(index / Math.max(1, total)) * 100} className="h-1.5 bg-orange-100 [&>div]:bg-orange-400" />
}

function RevealFooter({
  reveal,
  fallbackAnswer,
  example,
  onNext,
  isLast,
}: {
  reveal: { correct: boolean; answer: string }
  fallbackAnswer: string
  example: string
  onNext: () => void
  isLast: boolean
}) {
  return (
    <div className={`border-t p-4 ${reveal.correct ? 'border-teal-100 bg-teal-50/60' : 'border-orange-100 bg-orange-50/60'}`}>
      <div className={`font-black ${reveal.correct ? 'text-teal-700' : 'text-orange-600'}`}>
        {reveal.correct ? '✓ Верно!' : `✗ Правильный ответ: ${fallbackAnswer}`}
      </div>
      {example && <div className="mt-1 text-sm italic text-gray-500">{example}</div>}
      <div className="mt-3 text-center">
        <Button onClick={onNext} className="h-11 w-full max-w-xs rounded-full bg-teal-500 font-black hover:bg-teal-600">
          {isLast ? 'Завершить тренировку' : 'Далее →'}
        </Button>
      </div>
    </div>
  )
}
