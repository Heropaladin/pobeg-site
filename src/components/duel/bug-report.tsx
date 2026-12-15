'use client'

// ─── Быстрая кнопка баг-репорта «🐞» ─────────────────────────────────────────────
// Запрос: «добавь кнопку для быстрого баг репорта… кнопку в быстром доступе
// нужно сделать чтобы было легко без отрыва от урока зарепортить конкретное
// задание или вопрос». Плавающая кнопка живёт над нижней панелью на ЛЮБОМ
// экране (урок/соло/побег/домашка — везде); клик открывает маленький диалог:
// текст репорта + автоматом приложенный КОНТЕКСТ (вкладка, юнит, задание,
// вопрос — из useBugContext). Репорт видит учитель (Li) в Настройках.

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { useBugContext } from '@/lib/bug-context'
import { useToast } from '@/hooks/use-toast'
import { Bug, Loader2, Send } from 'lucide-react'

export function BugReportButton({ lifted = false }: { lifted?: boolean }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sentTick, setSentTick] = useState(0) // короткая анимация «отправлено»
  const profile = usePlayer((s) => s.profile)
  const context = useBugContext((s) => s.context)
  const { toast } = useToast()

  // Экран урока (fullscreen-режимы дуэлей/броуГалли скрывают кнопку через lifted)
  const hasContext = Boolean(context && (context.unitTitle || context.taskTitle || context.prompt))

  const contextChips = useMemo(() => {
    if (!context) return []
    return [
      context.view ? { label: 'Экран', value: context.view } : null,
      context.unitTitle ? { label: 'Юнит', value: context.unitTitle } : null,
      context.taskTitle ? { label: 'Задание', value: context.taskTitle } : null,
      context.prompt ? { label: 'Вопрос', value: context.prompt } : null,
    ].filter(Boolean) as { label: string; value: string }[]
  }, [context])

  // Клавиша Enter в textarea отправляет (Shift+Enter — перенос строки)
  const submit = async () => {
    if (!message.trim() || sending) return
    setSending(true)
    try {
      await api.submitBugReport({
        playerId: profile.id,
        playerName: profile.name,
        message: message.trim(),
        context: context ?? undefined,
      })
      setOpen(false)
      setMessage('')
      setSentTick((t) => t + 1)
      toast({
        title: '🐞 Репорт отправлен!',
        description: hasContext
          ? 'Спасибо! Вместе с текстом уехала информация об экране и задании — разберёмся быстрее.'
          : 'Спасибо! Опишешь точнее в следующий раз — починим быстрее.',
      })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось отправить репорт', variant: 'destructive' })
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      {/* Плавающая кнопка: над нижней панелью справа, не мешает уроку */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Сообщить об ошибке (баг-репорт)"
        title="Нашёл баг? Нажми — зарепорти задание или вопрос прямо из урока"
        key={sentTick}
        className={`fixed z-40 grid h-11 w-11 place-items-center rounded-full border border-amber-200 bg-white text-amber-500 shadow-[0_4px_16px_rgba(0,0,0,0.18)] transition hover:scale-105 hover:bg-amber-50 active:scale-95 ${
          lifted ? 'bottom-4 right-4' : 'bottom-[calc(72px+env(safe-area-inset-bottom))] right-3 sm:right-4'
        } ${sentTick > 0 ? 'frog-panel-in' : ''}`}
      >
        <Bug className="h-5 w-5" aria-hidden />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bug className="h-5 w-5 text-amber-500" aria-hidden /> Сообщить об ошибке
            </DialogTitle>
            <DialogDescription>
              Что сломалось? Опиши своими словами — репорт уйдёт учителю вместе с экраном и заданием, на котором ты был.
            </DialogDescription>
          </DialogHeader>

          {/* Автоконтекст: чтобы «зарепортить конкретное задание или вопрос»
              было не нужно — он прикладывается сам */}
          {contextChips.length > 0 && (
            <div className="space-y-1.5 rounded-2xl border border-orange-100 bg-orange-50/60 p-3">
              <div className="text-[10px] font-black uppercase tracking-wide text-orange-500">Приложено автоматически</div>
              {contextChips.map((c) => (
                <div key={c.label} className="truncate text-xs font-bold text-gray-600">
                  <span className="text-gray-400">{c.label}: </span>
                  {c.value}
                </div>
              ))}
            </div>
          )}

          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void submit()
              }
            }}
            placeholder="Например: в вопросе «…» правильный ответ не засчитывается…"
            aria-label="Текст баг-репорта"
            className="min-h-28 rounded-2xl border-orange-200 focus-visible:ring-amber-300"
            maxLength={2000}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] font-bold text-gray-400">Enter — отправить, Shift+Enter — новая строка</span>
            <Button
              onClick={() => void submit()}
              disabled={sending || !message.trim()}
              className="h-11 shrink-0 rounded-2xl bg-amber-500 font-black text-white hover:bg-amber-600"
            >
              {sending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
              Отправить
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
