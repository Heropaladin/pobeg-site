'use client'

// ─── Раздел «Баг-репорты» в Настройках (god-аккаунт Li) ─────────────────────────
// Список репортов из быстрой кнопки «🐞»: текст, кто прислал, КОГДА и с каким
// контекстом (экран/юнит/задание/вопрос — прикладывается автоматически).
// Пометить «исправлено» / вернуть в «новые», удалить разобранное.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useToast } from '@/hooks/use-toast'
import { Bug, Check, Image as ImageIcon, Loader2, RotateCcw, Trash2, X } from 'lucide-react'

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

export function fmtReportDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export function BugReportsSection() {
  const { toast } = useToast()
  const [reports, setReports] = useState<BugReportItem[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null) // честная ошибка вместо тихого «пусто»
  const [busyId, setBusyId] = useState<string | null>(null)
  // Скриншоты: подгружаются ТОЛЬКО по клику (список/поллинг картинки не таскают);
  // тут хранятся уже загруженные data-URL по id репорта — повторный клик
  // открывает просмотр мгновенно, без повторной загрузки
  const [shots, setShots] = useState<Record<string, string>>({})
  const [shotLoadingId, setShotLoadingId] = useState<string | null>(null)
  // Полноэкранный просмотр скриншота: ОТ ПЕРВОГО клика по «Показать скриншот»
  // открываем сразу НА ВЕСЬ ЭКРАН (без промежуточной уменьшенной картинки —
  // запрос учителя: «при нажатии на скриншот в первый раз скриншот открывается
  // на весь экран»); закрывается СВАЙПОМ (на телефоне), крестиком, Escape или
  // кликом по фону
  const [fullShot, setFullShot] = useState<{ id: string; src: string } | null>(null)
  // Точка старта свайпа: вертикальный/резкий жест ≥70px закрывает просмотр
  const swipeStart = useRef<{ x: number; y: number } | null>(null)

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

  const reload = useCallback(() => {
    api
      .getBugReports()
      .then((res) => {
        setReports(res.reports)
        setLoadError(null)
      })
      .catch((e: unknown) => {
        // Раньше ошибка молча превращалась в «Репортов пока нет» — учитель думал,
        // что репортов нет, хотя список просто не загрузился (403 god-пароля,
        // сеть, 500). Теперь честно показываем проблему и кнопке «Обновить».
        setReports([])
        setLoadError(e instanceof Error ? e.message : 'Не удалось загрузить репорты')
      })
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const setStatus = async (id: string, status: 'new' | 'fixed') => {
    setBusyId(id)
    try {
      const res = await api.setBugReportStatus(id, status)
      setReports((cur) => cur?.map((r) => (r.id === id ? { ...r, status, fixedAt: status === 'fixed' ? new Date().toISOString() : null } : r)) ?? cur)
      // Бейдж на «Настройках» пересчитывается сразу, а не через 30 секунд
      window.dispatchEvent(new CustomEvent('galina:bugreports-badge-refresh'))
      // Автор уведомлён: сервер положил одноразовый диалог «баг исправлен»,
      // игрок увидит его при следующем входе (гостей уведомить некуда)
      if (status === 'fixed') {
        const rep = reports?.find((r) => r.id === id)
        toast({
          title: 'Исправлено — автор уведомлён',
          description: rep?.playerName
            ? `«${rep.playerName}» увидит сообщение о исправлении при следующем входе.`
            : 'Игрок увидит сообщение о исправлении при следующем входе.',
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
      // Скриншот хранится В строке репорта — удалился вместе с сообщением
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

  // «Показать скриншот»: подгрузка по требованию (god-заголовки прикладываются
  // сами) и СРАЗУ полноэкранный просмотр — без промежуточной уменьшенной картинки
  const toggleShot = async (id: string) => {
    const cached = shots[id]
    if (cached) {
      setFullShot({ id, src: cached })
      return
    }
    setShotLoadingId(id)
    try {
      const res = await api.getBugReportScreenshot(id)
      setShots((cur) => ({ ...cur, [id]: res.dataUrl }))
      setFullShot({ id, src: res.dataUrl })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить скриншот', variant: 'destructive' })
    } finally {
      setShotLoadingId(null)
    }
  }

  const list = reports ?? []
  const newCount = list.filter((r) => r.status === 'new').length

  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 font-black text-gray-900">
          <Bug className="h-4 w-4 text-amber-500" aria-hidden /> Баг-репорты
          {newCount > 0 && (
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white">{newCount} новых</span>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={reload} aria-label="Обновить список репортов" className="rounded-full font-bold text-gray-400">
          <RotateCcw className="h-4 w-4" />
        </Button>
      </div>
      <p className="mt-0.5 text-xs text-gray-400">
        Игроки жмут плавающую кнопку «🐞» прямо из урока — репорт прилетает сюда вместе с экраном, заданием и вопросом.
      </p>

      {reports === null ? (
        <div className="grid place-items-center py-6 text-amber-500">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : loadError ? (
        <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-xs font-bold text-red-600">
          {loadError.includes('только преподавателю') || loadError.includes('403') ? (
            <>Список не загрузился: сохранённый пароль Li не подошёл. Выйдите из аккаунта и войдите заново — репорты появятся.</>
          ) : (
            <>Список не загрузился: {loadError}. Нажмите «Обновить» — если повторится, сервер недоступен.</>
          )}
        </div>
      ) : list.length === 0 ? (
        <p className="py-4 text-center text-sm font-bold text-gray-400">Репортов пока нет — тишина и порядок.</p>
      ) : (
        <div className="nice-scroll mt-3 max-h-96 space-y-2 overflow-y-auto pr-1">
          {[...list].sort((a, b) => (a.status === b.status ? b.createdAt.localeCompare(a.createdAt) : a.status === 'new' ? -1 : 1)).map((r) => (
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
                    <span>{r.playerName || 'гость'}</span>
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
                  {/* Скриншот: чип-кнопка «Показать скриншот» → СРАЗУ ПОЛНЫЙ ЭКРАН
                      (уменьшенной вставки больше нет — была лишним кликом).
                      Картинка лежит в строке репорта и удаляется вместе с ним */}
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
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Полноэкранный просмотр скриншота: фон затемнён, картинка целиком.
          Закрытие: СВАЙП (≥70px в любую сторону — жест телефона), клик по фону,
          крестик или Escape. touchAction none — чтобы жест не конфликтовал
          со скроллом страницы */}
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
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/90 p-3 sm:p-6"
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
