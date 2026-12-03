'use client'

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
import { WORD_MISTAKE_CLEAR_STREAK, usePlayer, type WordMistakeEntry } from '@/lib/player'
import { makeVocabQuestion, shuffleArr, splitTranslations, type VocabQ, type VocabQKind } from '@/lib/vocab-quiz'
import { evaluateTextAnswer } from '@/lib/answer-match'
import { speak } from '@/lib/speech'
import { sfx } from '@/lib/sound'
import { useToast } from '@/hooks/use-toast'
import { Download, GraduationCap, Loader2, Play, Trash2, Volume2, X } from 'lucide-react'

// ─── «Работа над ошибками» (слова) ────────────────────────────────────────────
// Все слова, в которых игрок ошибся в тестах слов, попадают сюда сразу при
// ошибке — независимо от того, верно ли он ответил на повтор. Слово уходит из
// списка после 3 верных ответов подряд (в любом тесте или в тренировке здесь).
// Отсюда можно потренировать слова или скачать их колодой для Anki.

interface WordMistakesDialogProps {
  open: boolean
  onOpenChange: (v: boolean) => void
}

// Тренировочный вопрос: слово + формат (выбор/ввод)
interface TrainQ extends VocabQ {
  transcription?: string
  example?: string
}

export function WordMistakesDialog({ open, onOpenChange }: WordMistakesDialogProps) {
  const wordMistakes = usePlayer((s) => s.wordMistakes)
  const addWordMistake = usePlayer((s) => s.addWordMistake)
  const markWordCorrect = usePlayer((s) => s.markWordCorrect)
  const removeWordMistake = usePlayer((s) => s.removeWordMistake)
  const { toast } = useToast()

  const [mode, setMode] = useState<'list' | 'train'>('list')
  const [queue, setQueue] = useState<TrainQ[]>([])
  const [index, setIndex] = useState(0)
  const [qPhase, setQPhase] = useState<'answering' | 'revealed'>('answering')
  const [selected, setSelected] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [reveal, setReveal] = useState<{ correct: boolean; answer: string } | null>(null)
  const [totalCorrect, setTotalCorrect] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const prevKind = useRef<Map<string, VocabQKind>>(new Map())

  const q = queue[index]

  const startTraining = () => {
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
    setQueue(pool)
    setIndex(0)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
    setTotalCorrect(0)
    setMode('train')
    sfx.start()
  }

  const settle = useCallback(
    (isCorrect: boolean, answer: string) => {
      if (qPhase !== 'answering' || !q) return
      setReveal({ correct: isCorrect, answer: q.answer })
      setQPhase('revealed')
      if (isCorrect) {
        setTotalCorrect((n) => n + 1)
        // 3 верных подряд → слово уходит из списка «работы над ошибками»
        markWordCorrect(q.term)
      } else {
        // Ошибка в тренировке освежает запись (стррик сбрасывается)
        addWordMistake({
          term: q.term,
          translation: q.translations.join('|'),
          transcription: q.transcription,
          example: q.example,
        })
        // Слово вернётся в конец очереди — как в тесте слов
        const again = {
          ...makeVocabQuestion(
            { term: q.term, translations: q.translations },
            q.kind,
            Array.from(new Set(wordMistakes.flatMap((x) => splitTranslations(x.translation)))),
          ),
          transcription: q.transcription,
          example: q.example,
        }
        setQueue((prev) => [...prev, again])
      }
      ;(isCorrect ? sfx.correct : sfx.wrong)()
    },
    [q, qPhase, addWordMistake, markWordCorrect, wordMistakes],
  )

  const next = useCallback(() => {
    if (index + 1 >= queue.length) {
      // Очередь исчерпана — тренировка завершена (список мог обновиться)
      setMode('list')
      setQueue([])
      sfx.finish()
      return
    }
    setIndex((i) => i + 1)
    setQPhase('answering')
    setSelected(null)
    setTyped('')
    setReveal(null)
  }, [index, queue.length])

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
    setQueue([])
    onOpenChange(false)
  }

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
            Слова, в которых ты ошибся. 3 верных ответа подряд — и слово покидает список. Можно потренировать или скачать колодой для Anki.
          </DialogDescription>
        </DialogHeader>

        {mode === 'list' ? (
          wordMistakes.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-teal-200 bg-teal-50/40 p-6 text-center text-sm font-semibold text-gray-500">
              Пока пусто: ошибись в тесте слов — и слово окажется здесь.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <Button onClick={startTraining} className="h-11 flex-1 rounded-2xl bg-teal-500 font-black text-white hover:bg-teal-600">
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
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold text-gray-400">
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
        ) : (
          q && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-2xl bg-teal-50/80 px-4 py-2 text-xs font-black text-teal-700">
                <span>Тренировка · слово {index + 1} из {queue.length}</span>
                <span>✓ {totalCorrect}</span>
              </div>
              <div className="rounded-3xl border border-orange-100 bg-white shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
                <QuestionCard
                  q={{
                    id: q.key,
                    type: q.kind === 'EN_RU_CHOICE' ? 'MULTIPLE_CHOICE' : 'TEXT_INPUT',
                    topic: 'VOCABULARY',
                    prompt: q.prompt,
                    options: q.options,
                    audioText: q.term,
                    speechLang: 'en-US',
                    correctAnswer: q.answer,
                    explanation: '',
                  }}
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
                    settle(ev.correct, typed)
                  }}
                  onReplay={() => speak(q.term)}
                />
                {qPhase === 'revealed' && reveal && (
                  <div className={`border-t p-4 ${reveal.correct ? 'border-teal-100 bg-teal-50/60' : 'border-orange-100 bg-orange-50/60'}`}>
                    <div className={`font-black ${reveal.correct ? 'text-teal-700' : 'text-orange-600'}`}>
                      {reveal.correct ? '✓ Верно!' : `✗ Правильный ответ: ${q.answer.replace(/\|/g, ' / ')}`}
                    </div>
                    {q.example && <div className="mt-1 text-sm italic text-gray-500">{q.example}</div>}
                    <div className="mt-3 text-center">
                      <Button onClick={next} className="h-11 w-full max-w-xs rounded-full bg-teal-500 font-black hover:bg-teal-600">
                        {index + 1 >= queue.length ? 'Завершить тренировку' : 'Далее →'}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              <Progress value={(index / Math.max(1, queue.length)) * 100} className="h-1.5 bg-orange-100 [&>div]:bg-orange-400" />
            </div>
          )
        )}

        {mode === 'list' && wordMistakes.length > 0 && (
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-400">
            <GraduationCap className="h-3.5 w-3.5" /> Тренируй прямо здесь — верные ответы идут в тот же счётчик «3 подряд».
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
