'use client'

// ─── Чипсы-капсулы статистики профиля с редактором состава ─────────────────────
// Запрос учителя: «в профиле капсулы (бипки 19 и т.п.); нужна чипса “бипка за
// сегодня получена или нет”; нужна возможность редактирования этих капсул —
// нажал “редактировать”, убрал ненужные, в режиме редактирования появляется
// плюсик в квадрате размером с чипсы, при нажатии вылезает окно с вариантами
// (раньше убранные, например дуэли) — можно вернуть обратно на панель».
//
// Каждый игрок правит состав СВОИХ капсул, god-режим может править ЧУЖИЕ
// (в диалоге просмотра чужого профиля). Выбор хранится на сервере
// (DbMeta «chips:<playerId>») — виден на всех устройствах.
//
// Правило показа: ненулевая капсула видна, пока её не убрали вручную;
// нулевая скрыта, пока её не включили вручную.
//
// ДВА ВИДА (запрос учителя: «не понравилось как ты уменьшил чипы в обзоре,
// верни размер как был»):
//  • variant="cards" — БОЛЬШИЕ карточки как раньше (эмодзи + крупное значение +
//    подпись снизу, сетка 2×2 / 4 колонки) — свой профиль;
//  • variant="pills" — компактные капсулы в строку — чужой профиль (там такой
//    вид нравится, его не трогаем).

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { useToast } from '@/hooks/use-toast'
import { Pencil, Plus, X } from 'lucide-react'

export interface ProfileChipItem {
  id: string
  label: string
  emoji: string
  /** Число для правила нулей; для текстовых капсул (например «получена») — 1 */
  value: number
  /** Текстовое значение вместо числа («получена», «ещё нет», «12%», «—») */
  display?: string
  /** Особая расцветка капсулы (бипка за сегодня) */
  tone?: 'amber' | 'gray'
}

export function ProfileChips({
  items,
  playerId,
  editable = false,
  className = '',
  variant = 'pills',
}: {
  items: ProfileChipItem[]
  /** Чей набор капсул: свой playerId или чужой (god-правка) */
  playerId: string
  /** Разрешить редактирование (свой профиль — всем, чужой — только god) */
  editable?: boolean
  className?: string
  /** «cards» — большие карточки (свой профиль), «pills» — капсулы в строку (чужой) */
  variant?: 'cards' | 'pills'
}) {
  const { toast } = useToast()
  const [shown, setShown] = useState<string[]>([])
  const [hidden, setHidden] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [addOpen, setAddOpen] = useState(false)

  // Смена игрока сбрасывает набор (правка состояния во время рендера —
  // рекомендованный React способ вместо setState внутри эффекта)
  const [prefsFor, setPrefsFor] = useState<string | null>(null)
  if (prefsFor !== playerId) {
    setPrefsFor(playerId)
    setShown([])
    setHidden([])
  }

  // Набор капсул живёт на сервере (DbMeta «chips:<playerId>») — подхватываем
  useEffect(() => {
    let alive = true
    api
      .getChipsPrefs(playerId)
      .then((res) => {
        if (!alive) return
        if (res.prefs) {
          setShown(res.prefs.shown)
          setHidden(res.prefs.hidden)
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [playerId])

  const save = useCallback(
    (nextShown: string[], nextHidden: string[]) => {
      setShown(nextShown)
      setHidden(nextHidden)
      void api
        .setChipsPrefs({ playerId, shown: nextShown, hidden: nextHidden })
        .catch(() => toast({ title: 'Не удалось сохранить набор капсул', variant: 'destructive' }))
    },
    [playerId, toast],
  )

  // Правило показа: ненулевые видны (пока не убрали), нулевые скрыты (пока не включили).
  // Капсулы с tone (например «бипка за сегодня») — статусные: всегда кандидаты на показ
  const isZero = (item: ProfileChipItem) => item.value === 0 && item.tone === undefined
  const isVisible = (item: ProfileChipItem) => (isZero(item) ? shown.includes(item.id) : !hidden.includes(item.id))

  const toggle = (id: string) => {
    const item = items.find((s) => s.id === id)
    if (!item) return
    const visible = isVisible(item)
    if (visible) {
      // убрать: ненулевую — в «скрытые», нулевую — просто снять с «включённых»
      save(
        shown.filter((x) => x !== id),
        !isZero(item) ? [...hidden.filter((x) => x !== id), id] : hidden.filter((x) => x !== id),
      )
    } else {
      // вернуть: убираем из скрытых и добавляем в явные
      save([...new Set([...shown, id])], hidden.filter((x) => x !== id))
    }
  }

  const visibleItems = items.filter(isVisible)
  const removedItems = items.filter((s) => !isVisible(s))

  // ── БОЛЬШИЕ КАРТОЧКИ (свой профиль — «верни размер как был») ────────────────
  if (variant === 'cards') {
    return (
      <div className={className}>
        <div className="flex items-center justify-end">
          {editable && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              aria-pressed={editing}
              aria-label="Редактировать набор граф"
              title={editing ? 'Закончить редактирование' : 'Убрать лишние графы или вернуть убранные'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-black transition ${
                editing ? 'bg-teal-500 text-white shadow-sm' : 'bg-white text-gray-400 shadow-sm ring-1 ring-orange-100 hover:text-gray-600'
              }`}
            >
              {editing ? <span className="text-[11px] font-black">✓ Готово</span> : <Pencil className="h-3.5 w-3.5" />}
              {editing ? '' : 'Изменить набор'}
            </button>
          )}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4" role="list" aria-label="Графы статистики профиля">
          {visibleItems.map((item) => {
            const toneCls =
              item.tone === 'amber'
                ? 'border-amber-300 bg-gradient-to-b from-amber-100 to-amber-50'
                : item.tone === 'gray'
                  ? 'border-gray-200 bg-gray-50'
                  : 'border-orange-100 bg-white shadow-sm'
            return (
              <div key={item.id} role="listitem" className={`relative rounded-3xl border p-4 text-center shadow-sm ${toneCls}`} title={item.label}>
                {/* Режим редактирования: крестик убирает графу */}
                {editing && (
                  <button
                    type="button"
                    onClick={() => toggle(item.id)}
                    aria-label={`Убрать графу «${item.label}»`}
                    title={`Убрать «${item.label}»`}
                    className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-white text-gray-400 shadow-sm ring-1 ring-gray-200 transition hover:bg-red-50 hover:text-red-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <div className="text-2xl" aria-hidden>
                  {item.emoji}
                </div>
                <div className={`mt-1 text-2xl font-black ${item.tone === 'gray' ? 'text-gray-400' : 'text-gray-900'}`}>{item.display ?? item.value}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{item.label}</div>
              </div>
            )
          })}

          {/* Плюсик в квадрате размером с карточку: окно с убранными графами —
              клик возвращает графу обратно */}
          {editing && (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              aria-label="Вернуть убранные графы"
              title="Вернуть убранные графы (дуэли, булочки и т.п.)"
              className="grid min-h-[112px] place-items-center rounded-3xl border-2 border-dashed border-orange-300 bg-orange-50/40 text-orange-400 transition hover:border-teal-300 hover:text-teal-500"
            >
              <span className="text-center">
                <Plus className="mx-auto h-7 w-7" aria-hidden />
                <span className="mt-1 block text-[11px] font-black uppercase tracking-wide">вернуть</span>
              </span>
            </button>
          )}
        </div>

        {visibleItems.length === 0 && !editing && (
          <p className="mt-2 rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-xs font-semibold text-gray-500">
            Все графы скрыты — верните нужные кнопкой «Изменить набор».
          </p>
        )}

        {/* Окно выбора: убранные графы, каждую можно вернуть кликом */}
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogContent className="max-w-sm rounded-3xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-teal-500" aria-hidden /> Вернуть графы
              </DialogTitle>
              <DialogDescription>
                {removedItems.length > 0
                  ? 'Нажмите на графу — она вернётся на панель профиля.'
                  : 'Убранных граф нет — все и так на панели.'}
              </DialogDescription>
            </DialogHeader>
            {removedItems.length === 0 ? (
              <p className="py-2 text-center text-sm font-bold text-gray-400">Пока пусто.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {removedItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggle(item.id)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-black text-gray-600 shadow-sm ring-1 ring-teal-200 transition hover:bg-teal-50 hover:text-teal-700"
                  >
                    <span aria-hidden>{item.emoji}</span>
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setAddOpen(false)} className="rounded-full px-5 font-black">
                Готово
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  // ── КОМПАКТНЫЕ КАПСУЛЫ В СТРОКУ (чужой профиль — как понравилось) ───────────
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2" role="list" aria-label="Капсулы статистики профиля">
        {visibleItems.map((item) => {
          const toneCls =
            item.tone === 'amber'
              ? 'bg-amber-400/90 text-slate-900'
              : item.tone === 'gray'
                ? 'bg-gray-100 text-gray-400'
                : 'bg-white text-gray-800 shadow-sm ring-1 ring-orange-100'
          return (
            <span
              key={item.id}
              role="listitem"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-black ${toneCls}`}
              title={item.label}
            >
              <span aria-hidden>{item.emoji}</span>
              <span className="text-[10px] font-bold uppercase tracking-wide opacity-60">{item.label}</span>
              <span>{item.display ?? item.value}</span>
              {/* Режим редактирования: крестик убирает капсулу с панели */}
              {editing && (
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  aria-label={`Убрать капсулу «${item.label}»`}
                  title={`Убрать «${item.label}»`}
                  className="grid h-4 w-4 place-items-center rounded-full bg-white/70 text-gray-500 transition hover:bg-red-100 hover:text-red-500"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          )
        })}

        {/* Плюсик в квадрате размером с чипсы: окно с убранными капсулами —
            клик возвращает капсулу обратно на панель */}
        {editing && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            aria-label="Вернуть убранные капсулы"
            title="Вернуть убранные капсулы (дуэли, булочки и т.п.)"
            className="grid h-8 w-8 place-items-center rounded-full border-2 border-dashed border-orange-300 bg-white text-orange-400 transition hover:border-teal-300 hover:text-teal-500"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        )}

        {/* Карандаш «Редактировать»: включает/выключает режим правки состава */}
        {editable && (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-pressed={editing}
            aria-label="Редактировать набор капсул"
            title={editing ? 'Закончить редактирование' : 'Убрать лишние капсулы или вернуть убранные'}
            className={`grid h-8 w-8 place-items-center rounded-full transition ${
              editing ? 'bg-teal-500 text-white shadow-sm' : 'bg-white text-gray-400 shadow-sm ring-1 ring-orange-100 hover:text-gray-600'
            }`}
          >
            {editing ? <span className="text-[11px] font-black">✓</span> : <Pencil className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {visibleItems.length === 0 && !editing && (
        <p className="text-xs font-semibold text-gray-400">Все капсулы скрыты — верните нужные кнопкой-карандашом.</p>
      )}

      {/* Окно выбора: убранные капсулы, каждую можно вернуть кликом */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-teal-500" aria-hidden /> Вернуть капсулы
            </DialogTitle>
            <DialogDescription>
              {removedItems.length > 0
                ? 'Нажмите на капсулу — она вернётся на панель профиля.'
                : 'Убранных капсул нет — все и так на панели.'}
            </DialogDescription>
          </DialogHeader>
          {removedItems.length === 0 ? (
            <p className="py-2 text-center text-sm font-bold text-gray-400">Пока пусто.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {removedItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggle(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-black text-gray-600 shadow-sm ring-1 ring-teal-200 transition hover:bg-teal-50 hover:text-teal-700"
                >
                  <span aria-hidden>{item.emoji}</span>
                  {item.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setAddOpen(false)} className="rounded-full px-5 font-black">
              Готово
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
