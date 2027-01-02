'use client'

// ─── Быстрая кнопка баг-репорта «🐞» → меню из двух вариантов ──────────────────
// Раньше клик сразу открывал форму отправки. Теперь (запрос учителя) клик
// открывает МЕНЮ из двух вариантов:
//   1) «Баг-репорты» — отправить репорт (старая форма с автоконтекстом и
//      скриншотом) ИЛИ посмотреть список: свои (у игроков) / все (у god),
//      фильтры «активные» и «исправленные»; удалённых в списке нет.
//   2) «GOD MODE» — только у аккаунта Li: кнопка-тумблер по концепт-арту
//      (тусклая в выключенном виде, яркая неоновая во включённом). Переключатель
//      god-режима из «Настроек» убран — активация теперь только здесь.
//
// Скриншот (запрос: «добавь возможность в репорты отправлять скриншот, но чтобы
// не нагружать сервер»): картинка выбирается файлом ИЛИ вставляется из буфера
// (Ctrl+V / «Скопировать и вставить» на телефоне), сжимается ЗДЕСЬ, на клиенте
// (canvas: ≤1100px, JPEG ~0.72 → обычно 60–150 КБ) и уезжает в репорт data-URL'ом.
// Хранится В САМОЙ строке репорта: удаление репорта удаляет и скриншот.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import { useBugContext } from '@/lib/bug-context'
import { useAuthState } from '@/lib/account'
import { isGodAccount, useGodMode } from '@/lib/god-mode'
import { GodModeToggleRow } from './god-mode-toggle'
import { useToast } from '@/hooks/use-toast'
import { Bug, Check, Image as ImageIcon, Loader2, RotateCcw, Send, Trash2, X } from 'lucide-react'

interface BugReportItem {
  id: string
  playerId: string
  playerName: string
  message: string
  context: { view: string; unitTitle: string; taskTitle: string; prompt: string }
  hasScreenshot: boolean
  status: 'new' | 'fixed'
  createdAt: string
  fixedAt: string | null
}

function fmtReportDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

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
  const [menuOpen, setMenuOpen] = useState(false)
  const [reportsOpen, setReportsOpen] = useState(false)
  const [sentTick, setSentTick] = useState(0) // короткая анимация «отправлено»
  const auth = useAuthState((s) => s.auth)
  const god = useGodMode((s) => s.enabled)
  const setGod = useGodMode((s) => s.setEnabled)
  const { toast } = useToast()
  const isGod = isGodAccount(auth?.username)

  const toggleGod = useCallback(() => {
    const next = !god
    setGod(next)
    toast({
      title: next ? '🧪 God-режим включён' : 'God-режим выключен',
      description: next
        ? 'Панель правки появилась в профилях, правки контента — в обучении. Выключить можно здесь же.'
        : 'Правки профиля и контента больше не доступны (до следующего включения).',
    })
  }, [god, setGod, toast])

  return (
    <>
      {/* Плавающая кнопка: над нижней панелью справа, не мешает уроку */}
      <button
        type="button"
        onClick={() => setMenuOpen(true)}
        aria-label="Баг-репорт и god-режим"
        title="Нашёл баг? Зарепорти прямо из урока · god-режим — тоже здесь"
        key={sentTick}
        className={`fixed z-40 grid h-11 w-11 place-items-center rounded-full border border-amber-200 bg-white text-amber-500 shadow-[0_4px_16px_rgba(0,0,0,0.18)] transition hover:scale-105 hover:bg-amber-50 active:scale-95 ${
          lifted ? 'bottom-4 right-4' : 'bottom-[calc(72px+env(safe-area-inset-bottom))] right-3 sm:right-4'
        } ${sentTick > 0 ? 'frog-panel-in' : ''}`}
      >
        <Bug className="h-5 w-5" aria-hidden />
      </button>

      {/* ── Меню из двух вариантов: Баг-репорты · God mode ── */}
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bug className="h-5 w-5 text-amber-500" aria-hidden /> Что открыть?
            </DialogTitle>
            <DialogDescription>Репорт об ошибке — или кнопка god-режима для владельца приложения.</DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5">
            {/* Вариант 1: баг-репорты (отправить или список) */}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                setReportsOpen(true)
              }}
              className="flex w-full items-center gap-3 rounded-2xl border-2 border-orange-100 bg-white p-3.5 text-left transition hover:border-amber-300 hover:bg-amber-50/60"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-600" aria-hidden>
                <Bug className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-black text-gray-900">Баг-репорты</span>
                <span className="block text-[11px] font-semibold text-gray-400">
                  {isGod ? 'Отправить репорт или посмотреть список всех' : 'Отправить репорт или посмотреть свои'}
                </span>
              </span>
            </button>

            {/* Вариант 2: god mode — только владельцу (аккаунт Li).
                Концепт-арт: тусклая плашка в выключенном виде, яркая неоновая во включённом */}
            {isGod && <GodModeToggleRow enabled={god} onToggle={toggleGod} />}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Диалог баг-репортов: отправка + список ── */}
      <BugReportsDialog open={reportsOpen} onOpenChange={setReportsOpen} isGod={isGod} onSent={() => setSentTick((t) => t + 1)} />
    </>
  )
}

// ═══ Диалог баг-репортов: «Отправить» | «Активные» | «Исправленные» ═══════════
// У god список — ВСЕ репорты игроков (с кнопками «исправлено»/удалить),
// у обычного игрока — только СВОИ (отправленные им и их статусы).
function BugReportsDialog({
  open,
  onOpenChange,
  isGod,
  onSent,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  isGod: boolean
  onSent?: () => void
}) {
  const [view, setView] = useState<'send' | 'active' | 'fixed'>('send')
  const profile = usePlayer((s) => s.profile)
  const { toast } = useToast()

  // Смена диалога возвращает на «Отправить» (правка состояния во время рендера —
  // рекомендованный React способ вместо setState внутри эффекта)
  const [openPrev, setOpenPrev] = useState(false)
  if (open !== openPrev) {
    setOpenPrev(open)
    if (open) setView('send')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bug className="h-5 w-5 text-amber-500" aria-hidden /> Баг-репорты
          </DialogTitle>
          <DialogDescription>
            {isGod ? 'Отправить репорт или разобрать список всех репортов игроков.' : 'Отправь репорт или посмотри, что с твоими прошлыми.'}
          </DialogDescription>
        </DialogHeader>

        {/* Переключатель: отправить / активные / исправленные */}
        <div className="flex gap-1 rounded-2xl bg-[#FAF6EC] p-1" role="tablist" aria-label="Отправка или список репортов">
          {(
            [
              { id: 'send', label: 'Отправить' },
              { id: 'active', label: isGod ? 'Активные' : 'Мои активные' },
              { id: 'fixed', label: 'Исправленные' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={view === t.id}
              onClick={() => setView(t.id)}
              className={`flex-1 rounded-xl px-2 py-2 text-xs font-black transition ${
                view === t.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {view === 'send' ? (
          <BugReportForm
            onSent={() => {
              onSent?.()
              setView('active') // после отправки сразу видно репорт в списке активных
            }}
          />
        ) : (
          <BugReportsList filter={view} isGod={isGod} />
        )}
      </DialogContent>
    </Dialog>
  )
}

// ═══ Форма отправки (бывший отдельный диалог) ══════════════════════════════════
function BugReportForm({ onSent }: { onSent?: () => void }) {
  const [message, setMessage] = useState('')
  const [screenshot, setScreenshot] = useState('') // data-URL сжатого скриншота ('' — нет)
  const [screenshotBusy, setScreenshotBusy] = useState(false)
  const [sending, setSending] = useState(false)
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
      setMessage('')
      setScreenshot('')
      toast({
        title: '🐞 Репорт отправлен!',
        description: hasContext
          ? 'Спасибо! Вместе с текстом уехала информация об экране и задании — разберёмся быстрее.'
          : 'Спасибо! Опишешь точнее в следующий раз — починим быстрее.',
      })
      onSent?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось отправить репорт', variant: 'destructive' })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-3">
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
          {screenshotBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImageIcon className="h-4 w-4" aria-hidden />}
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
    </div>
  )
}

// ═══ Список репортов: у god — все, у игрока — свои ═════════════════════════════
function BugReportsList({ filter, isGod }: { filter: 'active' | 'fixed'; isGod: boolean }) {
  const profile = usePlayer((s) => s.profile)
  const { toast } = useToast()
  const [reports, setReports] = useState<BugReportItem[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  // Скриншоты подгружаются ТОЛЬКО по клику; кэш data-URL по id репорта
  const [shots, setShots] = useState<Record<string, string>>({})
  const [shotLoadingId, setShotLoadingId] = useState<string | null>(null)
  const [fullShot, setFullShot] = useState<{ id: string; src: string } | null>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)

  const mineOpts = useMemo(() => (isGod ? undefined : { minePlayerId: profile.id }), [isGod, profile.id])

  const reload = useCallback(() => {
    api
      .getBugReports(mineOpts ? { minePlayerId: mineOpts.minePlayerId } : undefined)
      .then((res) => {
        setReports(res.reports)
        setLoadError('')
      })
      .catch((e: unknown) => {
        setReports([])
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить репорты')
      })
  }, [mineOpts])

  useEffect(() => {
    reload()
  }, [reload])

  // Escape закрывает полноэкранный просмотр; под ним страница не скроллится
  useEffect(() => {
    if (!fullShot) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullShot(null)
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [fullShot])

  const setStatus = async (id: string, status: 'new' | 'fixed') => {
    setBusyId(id)
    try {
      await api.setBugReportStatus(id, status)
      setReports((cur) => cur?.map((r) => (r.id === id ? { ...r, status, fixedAt: status === 'fixed' ? new Date().toISOString() : null } : r)) ?? cur)
      window.dispatchEvent(new CustomEvent('galina:bugreports-badge-refresh'))
      if (status === 'fixed') {
        const rep = reports?.find((r) => r.id === id)
        toast({
          title: 'Исправлено — автор уведомлён',
          description: rep?.playerName ? `«${rep.playerName}» увидит сообщение при следующем входе.` : 'Игрок увидит сообщение при следующем входе.',
        })
      }
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось изменить статус', variant: 'destructive' })
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (id: string) => {
    setBusyId(id)
    try {
      await api.deleteBugReport(id)
      setReports((cur) => cur?.filter((r) => r.id !== id) ?? cur)
      setShots((cur) => {
        if (!(id in cur)) return cur
        const next = { ...cur }
        delete next[id]
        return next
      })
      window.dispatchEvent(new CustomEvent('galina:bugreports-badge-refresh'))
      toast({ title: 'Репорт удалён (скриншот — тоже)' })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить репорт', variant: 'destructive' })
    } finally {
      setBusyId(null)
    }
  }

  const toggleShot = async (id: string) => {
    const cached = shots[id]
    if (cached) {
      setFullShot({ id, src: cached })
      return
    }
    setShotLoadingId(id)
    try {
      const res = await api.getBugReportScreenshot(id, mineOpts ? { minePlayerId: mineOpts.minePlayerId } : undefined)
      setShots((cur) => ({ ...cur, [id]: res.dataUrl }))
      setFullShot({ id, src: res.dataUrl })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить скриншот', variant: 'destructive' })
    } finally {
      setShotLoadingId(null)
    }
  }

  const list = (reports ?? []).filter((r) => (filter === 'active' ? r.status === 'new' : r.status === 'fixed'))

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-gray-400">
          {isGod ? 'Все репорты игроков — кроме удалённых.' : 'Твои репорты: активные и исправленные.'}
        </p>
        <Button variant="ghost" size="sm" onClick={reload} aria-label="Обновить список репортов" className="h-8 rounded-full font-bold text-gray-400">
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {reports === null ? (
        <div className="grid place-items-center py-6 text-amber-500">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : loadError ? (
        <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-xs font-bold text-red-600">
          Список не загрузился: {loadError}. Нажмите «Обновить» — если повторится, сервер недоступен.
        </div>
      ) : list.length === 0 ? (
        <p className="py-4 text-center text-sm font-bold text-gray-400">
          {filter === 'active' ? 'Активных репортов нет — тишина и порядок.' : 'Исправленных репортов пока нет.'}
        </p>
      ) : (
        <div className="nice-scroll mt-2 max-h-[46vh] space-y-2 overflow-y-auto pr-1">
          {list.map((r) => (
            <div
              key={r.id}
              className={`rounded-2xl border p-3 ${
                r.status === 'new' ? 'border-amber-200 bg-amber-50/50' : 'border-gray-100 bg-gray-50/60 opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-gray-800">{r.message}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-gray-400">
                    {isGod && <span>{r.playerName || 'гость'}</span>}
                    <span>·</span>
                    <span>{fmtReportDate(r.createdAt)}</span>
                    {r.status === 'fixed' && (
                      <>
                        <span>·</span>
                        <span className="font-black text-teal-600">исправлено {r.fixedAt ? fmtReportDate(r.fixedAt) : ''}</span>
                      </>
                    )}
                  </div>
                  {(r.context.unitTitle || r.context.taskTitle || r.context.prompt || r.context.view) && (
                    <div className="mt-1.5 rounded-xl bg-orange-50 px-2.5 py-1.5 text-[11px] font-bold text-gray-500">
                      {r.context.view && <span className="text-orange-500">{r.context.view}</span>}
                      {r.context.unitTitle && <div>📦 {r.context.unitTitle}</div>}
                      {r.context.taskTitle && <div>🎯 {r.context.taskTitle}</div>}
                      {r.context.prompt && <div className="truncate">❓ {r.context.prompt}</div>}
                    </div>
                  )}
                  {r.hasScreenshot && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleShot(r.id)}
                        disabled={shotLoadingId === r.id}
                        className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-500 transition hover:bg-gray-200 disabled:opacity-50"
                      >
                        {shotLoadingId === r.id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <ImageIcon className="h-3 w-3" aria-hidden />}
                        Показать скриншот
                      </button>
                    </div>
                  )}
                </div>
                {isGod && (
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void setStatus(r.id, r.status === 'new' ? 'fixed' : 'new')}
                      disabled={busyId === r.id}
                      aria-label={r.status === 'new' ? 'Пометить исправленным' : 'Вернуть в новые'}
                      title={r.status === 'new' ? 'Исправлено' : 'Вернуть в новые'}
                      className="h-8 rounded-lg px-2 text-teal-600 hover:bg-teal-50"
                    >
                      {busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : r.status === 'new' ? <Check className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void remove(r.id)}
                      disabled={busyId === r.id}
                      aria-label="Удалить репорт"
                      title="Удалить"
                      className="h-8 rounded-lg px-2 text-gray-400 hover:bg-red-50 hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Полноэкранный просмотр скриншота: закрытие свайпом/кликом/крестиком/Esc */}
      {fullShot && (
        <div
          role="dialog"
          aria-label="Просмотр скриншота на весь экран"
          onClick={() => setFullShot(null)}
          onTouchStart={(e) => {
            const t = e.touches[0]
            swipeStart.current = { x: t.clientX, y: t.clientY }
          }}
          onTouchEnd={(e) => {
            const start = swipeStart.current
            swipeStart.current = null
            if (!start) return
            const t = e.changedTouches[0]
            const dx = t.clientX - start.x
            const dy = t.clientY - start.y
            if (Math.hypot(dx, dy) >= 70) setFullShot(null)
          }}
          style={{ touchAction: 'none' }}
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-black/90 p-3 sm:p-6"
        >
          <button
            type="button"
            onClick={() => setFullShot(null)}
            aria-label="Закрыть просмотр"
            className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
          <img
            src={fullShot.src}
            alt="Скриншот баг-репорта на весь экран"
            draggable={false}
            className="max-h-full max-w-full select-none rounded-2xl bg-white object-contain shadow-2xl"
          />
          <p className="mt-3 text-[11px] font-bold text-white/60">Свайп, клик, крестик или Esc — закрыть</p>
        </div>
      )}
    </div>
  )
}
