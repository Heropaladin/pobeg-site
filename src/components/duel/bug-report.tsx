'use client'

// ─── Быстрая кнопка баг-репорта «🐞» ─────────────────────────────────────────────
// Запрос: «добавь кнопку для быстрого баг репорта… кнопку в быстром доступе
// нужно сделать чтобы было легко без отрыва от урока зарепортить конкретное
// задание или вопрос». Плавающая кнопка живёт над нижней панелью на ЛЮБОМ
// экране (урок/соло/побег/домашка — везде); клик открывает маленький диалог:
// текст репорта + автоматом приложенный КОНТЕКСТ (вкладка, юнит, задание,
// вопрос — из useBugContext) + ОПЦИОНАЛЬНЫЙ СКРИНШОТ.
//
// Скриншот (запрос: «добавь возможность в репорты отправлять скриншот, но чтобы
// не нагружать сервер»): картинка выбирается файлом ИЛИ вставляется из буфера
// (Ctrl+V / «Скопировать и вставить» на телефоне), сжимается ЗДЕСЬ, на клиенте
// (canvas: ≤1100px, JPEG ~0.72 → обычно 60–150 КБ) и уезжает в репорт data-URL'ом.
// Хранится В САМОЙ строке репорта: удаление репорта учителем удаляет и скриншот.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { useBugContext } from '@/lib/bug-context'
import { useToast } from '@/hooks/use-toast'
import { Bug, ImagePlus, Loader2, Send, X } from 'lucide-react'

/** Сжатие скриншота на клиенте: ≤1100px по большей стороне, JPEG 0.72.
 *  Итог обычно 60–150 КБ — серверу не приходится принимать мегабайты. */
async function compressScreenshot(file: File | Blob): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Не удалось прочитать картинку'))
      el.src = url
    })
    const maxSide = 1100
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas недоступен')
    // Прозрачность PNG → белый фон (JPEG прозрачность не хранит)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.72)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function BugReportButton({ lifted = false }: { lifted?: boolean }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [screenshot, setScreenshot] = useState('') // data-URL сжатого скриншота ('' — нет)
  const [screenshotBusy, setScreenshotBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [sentTick, setSentTick] = useState(0) // короткая анимация «отправлено»
  const fileInputRef = useRef<HTMLInputElement | null>(null)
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

  const attachImage = async (file: File | Blob | null | undefined) => {
    if (!file || screenshotBusy) return
    if (!file.type.startsWith('image/')) {
      toast({ title: 'Это не картинка — скриншот должен быть изображением', variant: 'destructive' })
      return
    }
    setScreenshotBusy(true)
    try {
      const dataUrl = await compressScreenshot(file)
      setScreenshot(dataUrl)
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось обработать скриншот', variant: 'destructive' })
    } finally {
      setScreenshotBusy(false)
    }
  }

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
        screenshot: screenshot || undefined,
      })
      setOpen(false)
      setMessage('')
      setScreenshot('')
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
              Можно приложить скриншот — файлом или вставкой (Ctrl+V).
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
            onPaste={(e) => {
              // Вставка скриншота из буфера: Ctrl+V / «Вставить» с мобильной клавиатуры
              const items = e.clipboardData?.items
              if (!items) return
              for (const it of items) {
                if (it.type.startsWith('image/')) {
                  const file = it.getAsFile()
                  if (file) {
                    e.preventDefault()
                    void attachImage(file)
                  }
                  break
                }
              }
            }}
            placeholder="Например: в вопросе «…» правильный ответ не засчитывается…"
            aria-label="Текст баг-репорта"
            className="min-h-28 rounded-2xl border-orange-200 focus-visible:ring-amber-300"
            maxLength={2000}
          />

          {/* Скриншот: превью с удалением либо кнопка «прикрепить» */}
          {screenshot ? (
            <div className="flex items-center gap-3 rounded-2xl border border-orange-100 bg-orange-50/50 p-2">
              <img src={screenshot} alt="Приложенный скриншот" className="h-14 w-24 rounded-xl border border-orange-200 object-cover" />
              <div className="min-w-0 flex-1 text-[11px] font-bold text-gray-500">
                Скриншот приложен
                <span className="block text-gray-400">{Math.round((screenshot.length * 0.75) / 1024)} КБ — поедет вместе с репортом</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setScreenshot('')}
                aria-label="Убрать скриншот"
                className="h-8 w-8 shrink-0 rounded-full text-gray-400 hover:bg-red-50 hover:text-red-500"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={screenshotBusy}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 px-3 py-2.5 text-xs font-bold text-orange-500 transition hover:bg-orange-50 disabled:opacity-50"
            >
              {screenshotBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />}
              {screenshotBusy ? 'Сжимаем скриншот…' : 'Прикрепить скриншот (или вставь через Ctrl+V)'}
            </button>
          )}
          {/* Скрытый input: выбор файла скриншота */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Выбрать файл скриншота"
            onChange={(e) => {
              void attachImage(e.target.files?.[0])
              e.target.value = '' // повторный выбор того же файла тоже срабатывает
            }}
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
