'use client'

// ─── «История» и «Статистика» профиля (по дням, с поиском дня) ────────────────
// История: какие юниты человек проходил и когда — по календарным дням ученика.
// Статистика: сколько занимался (минуты), уникальные юниты, повторы, ошибки,
// верные ответы, процент и средние ошибки на юнит + ошибки по юнитам.
// Данные собирает сервер (/api/player/study-stats): время — из сердцебиений
// клиента, попытки — из завершений уроков (UnitAttempt).
// ПРИВАТНОСТЬ: раздел показывается только в СВОЁМ профиле (в чужом — только
// god-аккаунту через панель правки), чужой день и ошибки не подсмотреть.
//
// Оптимизация экрана (запрос учителя: «слишком загружены»):
//  • день СВЁРНУТ по умолчанию — клик по строке дня разворачивает список юнитов;
//  • клик по плашке юнита разворачивает РАЗБОР ОШИБОК попытки: что спрашивали,
//    какой ответ дал ученик, какой был правильный (данные UnitAttempt.mistakes).

import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Search } from 'lucide-react'
import { api } from '@/lib/api'
import { localDayKey, type StudyStatsDto } from '@/lib/player'
import { useMounted } from '@/lib/use-mounted'

// ── Форматирование ──

// 594 сек → «10 мин», 4530 → «1 ч 16 мин», 0 → «—»
export function formatStudyTime(sec: number): string {
  const m = Math.round(sec / 60)
  if (m <= 0) return sec > 0 ? '<1 мин' : '—'
  if (m < 60) return `${m} мин`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest > 0 ? `${h} ч ${rest} мин` : `${h} ч`
}

const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTHS_RU_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

// «2025-12-20» → «20 декабря 2025» (+ «Сегодня»/«Вчера» для свежих дней)
export function dayTitle(day: string, today: string): string {
  if (day === today) return 'Сегодня'
  const yesterday = (() => {
    const d = new Date(`${today}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 1)
    return d.toISOString().slice(0, 10)
  })()
  if (day === yesterday) return 'Вчера'
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return day
  const year = Number(m[1])
  const month = Number(m[2]) - 1
  const date = Number(m[3])
  const thisYear = new Date().getFullYear()
  return year === thisYear ? `${date} ${MONTHS_RU[month]}` : `${date} ${MONTHS_RU[month]} ${year}`
}

// Поиск дня: «20 декабря», «20 дек», «20.12», «12.2025», «2025-12-20», «декабрь»
export function dayMatchesQuery(day: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return day.includes(q)
  const year = m[1]
  const monthIdx = Number(m[2]) - 1
  const date = Number(m[3])
  const hay = [
    day, // 2025-12-20
    `${date}.${m[2]}`, // 20.12
    `${date}.${m[2]}.${year}`,
    `${date} ${MONTHS_RU[monthIdx]}`, // 20 декабря
    `${date} ${MONTHS_RU_SHORT[monthIdx]}`, // 20 дек
    `${date} ${MONTHS_RU_SHORT[monthIdx]}.`,
    MONTHS_RU[monthIdx], // декабрь
    MONTHS_RU_SHORT[monthIdx],
    String(year),
  ]
  return hay.some((h) => h.includes(q))
}

// Человеческая строка поиска дня для placeholder
export const DAY_SEARCH_HINT = '20 декабря / 20.12 / декабрь'

// ── Загрузка статистики ──

export function useStudyStats(playerId: string | null, enabled: boolean) {
  const mounted = useMounted()
  const [stats, setStats] = useState<StudyStatsDto | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!mounted || !enabled || !playerId) return
    let alive = true
    setLoading(true)
    setError(null)
    api
      .getStudyStats(playerId)
      .then((res) => {
        if (alive) setStats(res)
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : 'Не удалось загрузить статистику')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [mounted, enabled, playerId])

  return { stats, loading, error, today: localDayKey() }
}

// ── Поле поиска дня (компактное, не нагромождает экран) ──

function DaySearch({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="relative mb-2.5 flex items-center">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 h-4 w-4 text-gray-300" aria-hidden />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={DAY_SEARCH_HINT}
        aria-label={label}
        className="h-10 w-full rounded-2xl border border-orange-100 bg-white pl-9 pr-3 text-sm font-semibold text-gray-700 placeholder:font-medium placeholder:text-gray-300 focus:border-teal-300 focus:outline-none"
      />
    </label>
  )
}

function LoadingRow() {
  return (
    <div className="grid place-items-center rounded-2xl border border-orange-100 bg-white py-6 text-teal-500">
      <Loader2 className="h-5 w-5 animate-spin" />
    </div>
  )
}

// ── Разбор ошибок попытки (клик по плашке юнита) ──────────────────────────────

function AttemptMistakes({ rows }: { rows: StudyStatsDto['events'][number]['mistakes'] }) {
  if (rows.length === 0) {
    return <p className="px-2 py-1 text-[11px] font-semibold text-gray-400">Разбора ошибок нет — попытка прошла без ошибок или урок без заданий.</p>
  }
  return (
    <ul className="space-y-1.5">
      {rows.map((m, i) => (
        <li key={i} className="rounded-xl bg-white px-2.5 py-1.5 text-xs shadow-sm ring-1 ring-orange-100">
          <div className="truncate font-bold text-gray-800">{m.prompt}</div>
          <div className="mt-0.5 grid gap-1 sm:grid-cols-2">
            <span className="truncate rounded-lg bg-red-50 px-2 py-0.5 font-semibold text-red-500" title={m.your || 'нет ответа'}>
              ваш ответ: {m.your.trim() || '—'}
            </span>
            <span className="truncate rounded-lg bg-teal-50 px-2 py-0.5 font-semibold text-teal-700" title={m.correct}>
              правильно: {m.correct.split('|')[0]?.trim() || '—'}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}

// ── ИСТОРИЯ: какие юниты проходил, по дням ────────────────────────────────────

export function StudyHistorySection({ playerId }: { playerId: string }) {
  const { stats, loading, error, today } = useStudyStats(playerId, true)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(10) // сразу немного, «Показать ещё» — по желанию
  // Свёрнутые дни: по клику на заголовок дня список юнитов скрывается/возвращается
  const [collapsedDays, setCollapsedDays] = useState<Set<string>>(new Set())
  // Развёрнутая плашка юнита: id события → показать разбор ошибок попытки
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null)

  const groups = useMemo(() => {
    if (!stats) return []
    const byDay = new Map<string, StudyStatsDto['events']>()
    for (const e of stats.events) {
      const list = byDay.get(e.day) ?? []
      list.push(e)
      byDay.set(e.day, list)
    }
    return [...byDay.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([day, events]) => ({ day, events }))
      .filter((g) => dayMatchesQuery(g.day, query))
  }, [stats, query])

  const toggleDay = (day: string) => {
    setCollapsedDays((prev) => {
      const next = new Set(prev)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      return next
    })
  }

  if (loading) return <LoadingRow />
  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-xs font-bold text-red-600">
        История не загрузилась: {error}
      </div>
    )
  }
  if (!stats) return null

  return (
    <section aria-label="История занятий">
      <p className="mb-2 text-xs font-semibold text-gray-500">
        Клик по дню — свернуть/развернуть. Клик по плашке юнита — разбор ошибок: что спрашивали, что ответили, что правильно.
      </p>
      <DaySearch value={query} onChange={setQuery} label="Поиск по дням" />

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
          {query ? 'Такого дня нет в истории — попробуйте другой формат: «20 декабря», «20.12» или «декабрь».' : 'Пока пусто: пройдите первый урок — он появится в истории.'}
        </div>
      ) : (
        <div className="space-y-2">
          {groups.slice(0, limit).map((g) => {
            const collapsed = collapsedDays.has(g.day)
            return (
              <div key={g.day} className="overflow-hidden rounded-2xl border border-orange-100 bg-white">
                {/* Заголовок дня: клик сворачивает/разворачивает список юнитов */}
                <button
                  type="button"
                  onClick={() => toggleDay(g.day)}
                  aria-expanded={!collapsed}
                  className="flex w-full items-center justify-between gap-2 border-b border-orange-50 bg-orange-50/50 px-3.5 py-2 text-left transition hover:bg-orange-100/60"
                >
                  <span className="flex items-center gap-1.5 text-sm font-black text-gray-800">
                    {collapsed ? <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden /> : <ChevronDown className="h-4 w-4 text-gray-400" aria-hidden />}
                    {dayTitle(g.day, today)}
                  </span>
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-gray-400">
                    {g.events.length} {g.events.length === 1 ? 'юнит' : 'юнита'}
                  </span>
                </button>
                {!collapsed && (
                  <div className="divide-y divide-orange-50">
                    {g.events.map((e) => {
                      const open = expandedEvent === e.id
                      const hasMistakes = e.mistakes.length > 0
                      return (
                        <div key={e.id}>
                          {/* Плашка юнита: клик разворачивает разбор ошибок попытки */}
                          <button
                            type="button"
                            onClick={() => setExpandedEvent(open ? null : e.id)}
                            aria-expanded={open}
                            title={hasMistakes ? 'Показать разбор ошибок этой попытки' : 'Разбора ошибок нет'}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm transition hover:bg-orange-50/40"
                          >
                            <span className="shrink-0 text-base" aria-hidden>
                              {e.courseEmoji || '📘'}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-bold text-gray-800">{e.unitTitle}</div>
                              {e.courseName && <div className="truncate text-[11px] font-semibold text-gray-400">{e.courseName}</div>}
                            </div>
                            {e.repeat && (
                              <span className="shrink-0 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-black text-violet-600" title="Юнит уже был пройден раньше — это повтор">
                                повтор
                              </span>
                            )}
                            {/* Результат показываем только если в уроке были задания:
                                «0✓» у урока без тестов выглядит как ошибка */}
                            {e.correct + e.wrong > 0 && (
                              <span className="shrink-0 text-xs font-black text-teal-600">
                                {e.correct}✓{e.wrong > 0 ? ` ${e.wrong}✗` : ''}
                              </span>
                            )}
                            {hasMistakes && (
                              <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-black text-red-500">
                                ошибок: {e.mistakes.length}
                              </span>
                            )}
                            {open ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden />
                            )}
                          </button>
                          {open && (
                            <div className="border-t border-orange-50 bg-orange-50/30 px-3.5 py-2.5">
                              <AttemptMistakes rows={e.mistakes} />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
          {groups.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((l) => l + 10)}
              className="flex w-full items-center justify-center gap-1 rounded-2xl border border-orange-100 bg-white py-2.5 text-xs font-black text-teal-600 transition hover:bg-orange-50"
            >
              <ChevronDown className="h-4 w-4" aria-hidden /> Показать ещё ({groups.length - limit})
            </button>
          )}
        </div>
      )}
    </section>
  )
}

// ── СТАТИСТИКА: сколько занимался, юниты, повторы, ошибки ────────────────────

function MiniStat({ emoji, label, value, hint }: { emoji: string; label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-orange-100 bg-white px-3 py-2.5" title={hint}>
      <div className="text-[10px] font-black uppercase tracking-wide text-gray-400">
        <span aria-hidden className="mr-1 text-sm">
          {emoji}
        </span>
        {label}
      </div>
      <div className="mt-0.5 text-lg font-black leading-tight text-gray-900">{value}</div>
    </div>
  )
}

export function StudyStatsSection({ playerId }: { playerId: string }) {
  const { stats, loading, error, today } = useStudyStats(playerId, true)
  const [query, setQuery] = useState('')
  // Свёрнутые дни в «По дням»: клик по строке скрывает/показывает детали
  const [collapsedDays, setCollapsedDays] = useState<Set<string>>(new Set())
  // Разбор ошибок юнита: клик по строке «Ошибок по юнитам» показывает
  // свежий разбор ошибок этого юнита (из последней попытки в истории)
  const [expandedUnit, setExpandedUnit] = useState<string | null>(null)

  const visibleDays = useMemo(() => (stats?.days ?? []).filter((d) => dayMatchesQuery(d.day, query)), [stats, query])

  const toggleDay = (day: string) => {
    setCollapsedDays((prev) => {
      const next = new Set(prev)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      return next
    })
  }

  if (loading) return <LoadingRow />
  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-xs font-bold text-red-600">
        Статистика не загрузилась: {error}
      </div>
    )
  }
  if (!stats) return null

  const t = stats.totals
  const todayRow = stats.days.find((d) => d.day === today)
  const hasAny = t.attempts > 0 || t.seconds > 0

  // Свежий разбор ошибок юнита — из последней попытки этого юнита в истории
  const latestMistakesOfUnit = (unitId: string) => stats.events.find((e) => e.unitId === unitId)?.mistakes ?? []

  return (
    <section aria-label="Статистика занятий">
      {!hasAny ? (
        <div className="rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
          Пока пусто: время занятий копится автоматически, пока вы в уроке, тренажёрах или «Побеге».
        </div>
      ) : (
        <>
          {/* Сводка: сегодня / всего / юниты / повторы / верные / ошибки */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <MiniStat emoji="⏱" label="сегодня" value={formatStudyTime(todayRow?.seconds ?? 0)} hint={`Юнитов сегодня: ${todayRow?.attempts ?? 0}`} />
            <MiniStat emoji="🕒" label="всего занимался" value={formatStudyTime(t.seconds)} />
            <MiniStat emoji="📗" label="юнитов пройдено" value={String(t.units)} hint="Уникальные юниты — без повторов" />
            <MiniStat emoji="🔁" label="повторов" value={String(t.repeats)} hint="Юниты, пройденные повторно" />
            <MiniStat emoji="✅" label="верных ответов" value={t.percent === null ? '—' : `${t.correct} · ${t.percent}%`} hint={`Из ${t.correct + t.wrong} ответов`} />
            <MiniStat
              emoji="❌"
              label="ошибок"
              value={String(t.wrong)}
              hint={t.avgWrongPerUnit === null ? undefined : `В среднем ${t.avgWrongPerUnit} ошиб. на юнит`}
            />
          </div>
          {t.avgWrongPerUnit !== null && (
            <p className="mt-2 text-[11px] font-semibold text-gray-400">
              В среднем вы ошибаетесь {t.avgWrongPerUnit === 1 ? 'один раз' : `${t.avgWrongPerUnit} раз`} в юните · процент верных ответов: {t.percent}%.
            </p>
          )}
        </>
      )}

      {/* По дням: клик по дню сворачивает/разворачивает цифры дня */}
      <h3 className="mb-2 mt-5 text-sm font-black text-gray-900">📅 По дням</h3>
      <DaySearch value={query} onChange={setQuery} label="Поиск по дням" />
      {visibleDays.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 p-4 text-center text-sm text-gray-500">
          {query ? 'Такого дня нет — попробуйте «20 декабря», «20.12» или название месяца.' : 'Дней пока нет.'}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-orange-100 bg-white">
          <div className="divide-y divide-orange-50">
            {visibleDays.slice(0, 20).map((d) => {
              const collapsed = collapsedDays.has(d.day)
              return (
                <div key={d.day}>
                  <button
                    type="button"
                    onClick={() => toggleDay(d.day)}
                    aria-expanded={!collapsed}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm transition hover:bg-orange-50/40"
                  >
                    {collapsed ? <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden /> : <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />}
                    <span className="min-w-0 flex-1 truncate font-bold text-gray-800">{dayTitle(d.day, today)}</span>
                    <span className="shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-black text-teal-700" title="Время занятий">
                      ⏱ {formatStudyTime(d.seconds)}
                    </span>
                    {d.attempts > 0 && (
                      <span className="shrink-0 text-[11px] font-bold text-gray-400">
                        📗 {d.attempts} · <span className="text-teal-600">{d.correct}✓</span>
                        {d.wrong > 0 ? <span className="text-orange-500"> {d.wrong}✗</span> : null}
                      </span>
                    )}
                  </button>
                  {!collapsed && d.attempts > 0 && (
                    <div className="border-t border-orange-50 bg-orange-50/30 px-3.5 py-2">
                      <ul className="space-y-1">
                        {stats.events
                          .filter((e) => e.day === d.day)
                          .map((e) => (
                            <li key={e.id} className="flex items-center gap-2 text-xs">
                              <span aria-hidden>{e.courseEmoji || '📘'}</span>
                              <span className="min-w-0 flex-1 truncate font-bold text-gray-700">{e.unitTitle}</span>
                              {e.wrong > 0 && <span className="shrink-0 font-bold text-orange-500">{e.wrong}✗</span>}
                              <span className="shrink-0 font-bold text-teal-600">{e.correct}✓</span>
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Ошибки по юнитам: клик по строке — разбор ошибок (свой ответ/правильный) */}
      {stats.unitErrors.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-black text-gray-900">🎯 Ошибки по юнитам</h3>
          <div className="space-y-1.5">
            {stats.unitErrors.map((u) => {
              const open = expandedUnit === u.unitId
              const mistakes = latestMistakesOfUnit(u.unitId)
              return (
                <div key={u.unitId} className="overflow-hidden rounded-2xl border border-orange-100 bg-white">
                  <button
                    type="button"
                    onClick={() => setExpandedUnit(open ? null : u.unitId)}
                    aria-expanded={open}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm transition hover:bg-orange-50/40"
                  >
                    <span className="shrink-0 text-base" aria-hidden>
                      {u.courseEmoji || '📘'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-gray-800">{u.title}</div>
                      {u.courseName && <div className="truncate text-[11px] font-semibold text-gray-400">{u.courseName}</div>}
                    </div>
                    <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-black text-orange-600" title="Ошибок за все прохождения юнита">
                      {u.totalErrors} ✗
                    </span>
                    {open ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden />}
                  </button>
                  {open && (
                    <div className="border-t border-orange-50 bg-orange-50/30 px-3.5 py-2.5">
                      <AttemptMistakes rows={mistakes} />
                      {mistakes.length === 0 && (
                        <p className="text-[11px] font-semibold text-gray-400">
                          Разбора пока нет: он появится после следующего прохождения юнита (разборы ошибок пишутся с обновления).
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
