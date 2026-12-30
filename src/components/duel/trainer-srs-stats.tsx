'use client'

// ─── Менюшка статистики тренировки (SRS) тренажёра ───────────────────────────
// Общая для канны и времён английского: уровни запоминания каждого элемента,
// точность по серверной статистике, кулдауны («пауза») и очередь разблокировки
// новичков. Слабые элементы (низкий уровень) выпадают чаще — здесь это видно.

import { useMemo } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  SRS_LEVEL_LABELS,
  SRS_MAX_NEWBIES,
  srsEntryOf,
  type SrsProgress,
  type TrainerStatLike,
} from '@/lib/trainer-srs'

/** Элемент статистики: ключ SRS + подписи для показа */
export interface TrainerSrsRow {
  key: string
  /** Символ или русское предложение */
  label: string
  /** Ромадзи / английский перевод — вторая строка */
  sublabel?: string
}

const LEVEL_CHIP_CLASSES = [
  'bg-rose-100 text-rose-700',
  'bg-amber-100 text-amber-700',
  'bg-sky-100 text-sky-700',
  'bg-violet-100 text-violet-700',
  'bg-emerald-100 text-emerald-700',
]

const LEVEL_DOT_CLASSES = ['bg-rose-500', 'bg-amber-500', 'bg-sky-500', 'bg-violet-500', 'bg-emerald-500']

export function TrainerSrsStatsPanel({
  items,
  progress,
  stats,
  onReset,
}: {
  items: TrainerSrsRow[]
  progress: SrsProgress
  stats: Map<string, TrainerStatLike>
  /** Сбросить прогресс SRS для элементов текущего пула */
  onReset: () => void
}) {
  const rows = useMemo(() => {
    return items
      .map((it) => {
        const entry = srsEntryOf(progress, it.key)
        const s = stats.get(it.key)
        const correct = s?.correct ?? 0
        const wrong = s?.wrong ?? 0
        const attempts = correct + wrong
        return { ...it, entry, correct, wrong, attempts }
      })
      .sort((a, b) => {
        const ua = a.entry.isUnlocked ? 0 : 1
        const ub = b.entry.isUnlocked ? 0 : 1
        if (ua !== ub) return ua - ub // сначала элементы в тренировке
        if (a.entry.level !== b.entry.level) return a.entry.level - b.entry.level // слабые выше
        if (a.wrong !== b.wrong) return b.wrong - a.wrong
        return a.label.localeCompare(b.label)
      })
  }, [items, progress, stats])

  const counts = useMemo(() => {
    const byLevel = [0, 0, 0, 0, 0]
    let locked = 0
    for (const r of rows) {
      if (!r.entry.isUnlocked) locked++
      else byLevel[r.entry.level]++
    }
    return { byLevel, locked }
  }, [rows])

  return (
    <div className="rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
      {/* Заголовок + сброс */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-black text-gray-700">📊 Статистика тренировки</span>
        <span className="text-[10px] font-semibold text-gray-400">слабое выпадает чаще</span>
        <button
          type="button"
          onClick={onReset}
          className="ml-auto flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold text-gray-400 transition hover:bg-gray-50 hover:text-gray-600"
        >
          <RotateCcw className="h-3 w-3" /> Сбросить прогресс
        </button>
      </div>

      {/* Сводка по уровням */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {SRS_LEVEL_LABELS.map((label, i) => (
          <span
            key={label}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${LEVEL_CHIP_CLASSES[i]}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${LEVEL_DOT_CLASSES[i]}`} />
            {label}: {counts.byLevel[i]}
          </span>
        ))}
        {counts.locked > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-black text-gray-400">
            🔒 в очереди: {counts.locked}
          </span>
        )}
      </div>

      {/* Список элементов: слабые сверху, очередь — в конце */}
      <div className="nice-scroll mt-2 max-h-64 space-y-1 overflow-y-auto pr-1">
        {rows.length === 0 && (
          <p className="py-2 text-center text-xs font-bold text-gray-400">Пул пуст — выберите элементы в настройках.</p>
        )}
        {rows.map((r) => {
          const accuracy = r.attempts > 0 ? Math.round((r.correct / r.attempts) * 100) : null
          return (
            <div key={r.key} className="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-xs font-bold text-gray-800">
                {r.label}
                {r.sublabel && <span className="ml-1.5 text-[10px] font-semibold text-gray-400">{r.sublabel}</span>}
              </span>
              {accuracy !== null && (
                <span className="shrink-0 text-[10px] font-bold text-gray-400">
                  {accuracy}% · {r.correct}/{r.attempts}
                </span>
              )}
              {r.entry.isUnlocked ? (
                <>
                  {r.entry.cooldown > 0 && (
                    <span className="shrink-0 rounded-full bg-orange-100 px-1.5 py-0.5 text-[9px] font-black text-orange-600">
                      пауза {r.entry.cooldown}
                    </span>
                  )}
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-black ${LEVEL_CHIP_CLASSES[r.entry.level]}`}
                  >
                    {SRS_LEVEL_LABELS[r.entry.level]}
                  </span>
                </>
              ) : (
                <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-black text-gray-400">
                  🔒 в очереди
                </span>
              )}
            </div>
          )
        })}
      </div>

      <p className="mt-1.5 text-[10px] font-semibold text-gray-400">
        Уровень растёт с верными ответами и падает после ошибок и подсказок; «новичков» одновременно не больше{' '}
        {SRS_MAX_NEWBIES} — новые элементы открываются по мере запоминания.
      </p>
    </div>
  )
}
