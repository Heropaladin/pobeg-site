'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { QuizSetupFields } from './quiz-setup-fields'
import { QuizRunner } from './quiz-runner'
import { SpeedrunRunner } from './speedrun-runner'
import { api, distributionToPayload } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import type { CourseWithUnits, GeneratedSet, QuestionTopic, QuizQuestion, UnitPracticeConfig } from '@/lib/types'
import { formatAnswer } from '@/lib/utils'
import { BookX, Loader2, Timer, Zap } from 'lucide-react'

export interface SoloPreset {
  courseId: string
  unitIds: string[]
  key: number
}

type SoloMode = 'classic' | 'sprint' | 'mistakes'

interface SoloViewProps {
  preset: SoloPreset | null
  onPresetConsumed: () => void
}

const SPRINT_TOTAL = 50 // подбираем с запасом: за 60 секунд столько не решить

// Вкладка «Соло»: режимы (классика / спринт / ошибки) → вопросы → результаты
export function SoloView({ preset, onPresetConsumed }: SoloViewProps) {
  const settings = usePlayer((s) => s.settings)
  const mistakes = usePlayer((s) => s.mistakes)
  const profile = usePlayer((s) => s.profile)
  // Умная выдача вопросов: сервер учитывает прогресс конкретного игрока
  const playerId = usePlayer((s) => s.profile.id)

  const [mode, setMode] = useState<SoloMode>('classic')
  const [courses, setCourses] = useState<CourseWithUnits[] | null>(null)
  const [courseId, setCourseId] = useState('')
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [total, setTotal] = useState(10)
  const [timer, setTimer] = useState(settings.soloTimer)
  const [dist, setDist] = useState<Partial<Record<QuestionTopic, number>>>({})
  const [runSet, setRunSet] = useState<{ questions: QuizQuestion[]; title: string; subtitle: string; key: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const autoStartRef = useRef(false)

  // ── Учительские лимиты практики юнита (пресет с ОДНИМ юнитом) ──────────────
  // unitCfg — настройка из GET /api/units/[id] (Unit.practiceConfig):
  // сколько вопросов каких тем даёт практика и есть ли общий лимит.
  // presetDist/presetTotal — применённая версия (раскладка по темам + общий лимит);
  // их подхватывает автостарт и кнопка «Начать тренировку». Кнопка «Все вопросы
  // из пула» снимает лимиты и даёт весь пул юнита.
  const [unitCfg, setUnitCfg] = useState<UnitPracticeConfig | null>(null)
  const [presetDist, setPresetDist] = useState<Partial<Record<QuestionTopic, number>> | null>(null)
  const [presetTotal, setPresetTotal] = useState<number | null>(null)
  // Ожидание GET /api/units/[id]: автостарт не должен начаться раньше ответа.
  // Ref блокирует автостарт синхронно (state обновляется только к перерисовке),
  // state в deps эффекта автостарта перезапускает его после ответа.
  const [cfgPending, setCfgPending] = useState(false)
  const cfgPendingRef = useRef(false)

  const clearTeacherLimits = () => {
    setUnitCfg(null)
    setPresetDist(null)
    setPresetTotal(null)
  }

  // Раскладка секций → темы: listening→LISTENING, reading→READING,
  // vocabulary→VOCABULARY (на сервере bucket включает и TRANSLATION), grammar→GRAMMAR.
  // Нули и пустые поля не попадают в раскладку. total>0 — общий лимит.
  const applyUnitPracticeConfig = (cfg: UnitPracticeConfig | null) => {
    setUnitCfg(cfg)
    if (cfg) {
      const bs = cfg.bySection ?? {}
      const mapped: Partial<Record<QuestionTopic, number>> = {}
      if ((bs.listening ?? 0) > 0) mapped.LISTENING = bs.listening
      if ((bs.reading ?? 0) > 0) mapped.READING = bs.reading
      if ((bs.vocabulary ?? 0) > 0) mapped.VOCABULARY = bs.vocabulary
      if ((bs.grammar ?? 0) > 0) mapped.GRAMMAR = bs.grammar
      setPresetDist(Object.keys(mapped).length ? mapped : null)
      const t = cfg.total ?? 0
      setPresetTotal(t > 0 ? t : null)
    } else {
      setPresetDist(null)
      setPresetTotal(null)
    }
    cfgPendingRef.current = false
    setCfgPending(false)
  }

  // Текст плашки «Настройка учителя»: «30 вопросов · Аудирование 9, Лексика 21»
  const unitCfgText = useMemo(() => {
    if (!unitCfg) return ''
    const t = unitCfg.total ?? 0
    const bs = unitCfg.bySection ?? {}
    const bits: string[] = []
    if ((bs.listening ?? 0) > 0) bits.push(`Аудирование ${bs.listening}`)
    if ((bs.reading ?? 0) > 0) bits.push(`Чтение ${bs.reading}`)
    if ((bs.vocabulary ?? 0) > 0) bits.push(`Лексика ${bs.vocabulary}`)
    if ((bs.grammar ?? 0) > 0) bits.push(`Грамматика ${bs.grammar}`)
    const secs = bits.length ? ` · ${bits.join(', ')}` : ''
    return `${t > 0 ? `${t} вопросов` : 'без общего лимита'}${secs}`
  }, [unitCfg])

  // Всего вопросов в выбранных юнитах — для кнопки «Все N» (взять всё одним кликом)
  const maxAvailable = useMemo(() => {
    const course = courses?.find((c) => c.id === courseId)
    if (!course || !unitIds.length) return 0
    return course.units
      .filter((u) => unitIds.includes(u.id))
      .reduce((acc, u) => acc + u.questionsCount, 0)
  }, [courses, courseId, unitIds])

  useEffect(() => {
    let alive = true
    api
      .getCourses()
      .then((res) => {
        if (!alive) return
        setCourses(res.courses)
        setCourseId((cur) => cur || res.courses[0]?.id || '')
      })
      .catch(() => setError('Не удалось загрузить курсы'))
    return () => {
      alive = false
    }
  }, [])

  // Пресет со страницы юнита: выбрать и сразу начать классику.
  // Для пресета с одним юнитом дополнительно подтягиваем настройку практики
  // (лимиты, заданные учителем) и применяем её к автостарту.
  useEffect(() => {
    if (!preset) return
    autoStartRef.current = true
    setMode('classic')
    setCourseId(preset.courseId)
    setUnitIds(preset.unitIds)
    setRunSet(null)
    setError('')
    if (preset.unitIds.length === 1) {
      cfgPendingRef.current = true
      setCfgPending(true)
      let alive = true
      api
        .getUnit(preset.unitIds[0])
        .then((res) => {
          if (!alive) return
          applyUnitPracticeConfig(res.unit.practiceConfig ?? null)
        })
        .catch(() => {
          if (!alive) return
          applyUnitPracticeConfig(null) // юнит не загрузился — стартуем без лимитов
        })
      return () => {
        alive = false
      }
    }
    cfgPendingRef.current = false
    setCfgPending(false)
    clearTeacherLimits()
  }, [preset])

  const generate = useCallback(
    async (
      cfgCourseId: string,
      cfgUnitIds: string[],
      cfgTotal: number,
      cfgTimer: number,
      cfgDist?: Partial<Record<QuestionTopic, number>>,
    ) => {
      if (!cfgCourseId || !cfgUnitIds.length) return
      setLoading(true)
      setError('')
      try {
        // Если задана раскладка по темам — итог равен сумме раскладки, а не общему лимиту
        const useDist = cfgDist ?? dist
        const distSum = Object.values(useDist).reduce((acc, v) => acc + (Number(v) || 0), 0)
        const effectiveTotal = distSum > 0 ? Math.min(200, distSum) : cfgTotal
        const res: GeneratedSet = await api.generateQuestions({
          courseId: cfgCourseId,
          unitIds: cfgUnitIds,
          totalQuestions: effectiveTotal,
          timePerQuestion: cfgTimer,
          distribution: distributionToPayload(useDist),
          // Умная выдача: ошибки → новые → давно не показывавшиеся вопросы
          playerId,
        })
        setRunSet({
          questions: res.questions.map((q) => ({ ...q, speechLang: q.speechLang || res.course.speechLang })),
          title: mode === 'sprint' ? `⏱ Спринт 60с: ${res.course.name}` : `⚡ Соло: ${res.course.name}`,
          subtitle: res.units.map((u) => u.title).join(' · '),
          key: res.questions.map((q) => q.id).join('-'),
        })
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Не удалось собрать вопросы')
      } finally {
        setLoading(false)
      }
    },
    [dist, mode, playerId],
  )

  // Спринт: случайные юниты текущего курса, с запасом вопросов
  const startSprint = useCallback(() => {
    if (!courseId) {
      setError('Выберите курс')
      return
    }
    const course = courses?.find((c) => c.id === courseId)
    const ids = course?.units.map((u) => u.id) ?? []
    if (!ids.length) {
      setError('В курсе пока нет юнитов с вопросами')
      return
    }
    void generate(courseId, ids, SPRINT_TOTAL, 10)
  }, [courseId, courses, generate])

  // Работа над ошибками: вопросы по сохранённым id
  const startMistakes = useCallback(async () => {
    if (!mistakes.length) return
    setLoading(true)
    setError('')
    try {
      const res = await api.getQuestionsByIds(mistakes.map((m) => m.qid))
      if (!res.questions.length) {
        setError('Вопросы из списка ошибок больше не существуют. Список очищен.')
        usePlayer.getState().mistakes.forEach((m) => usePlayer.getState().clearMistake(m.qid))
        return
      }
      const valid = new Set(res.questions.map((q) => q.id))
      // вычищаем несуществующие вопросы из списка
      for (const m of mistakes) if (!valid.has(m.qid)) usePlayer.getState().clearMistake(m.qid)
      setRunSet({
        questions: res.questions.map((q) => ({ ...q, speechLang: q.speechLang || 'es-ES' })),
        title: '🩹 Работа над ошибками',
        subtitle: `${res.questions.length} вопросов, в которых вы ошибались`,
        key: `mistakes-${Date.now()}`,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить вопросы')
    } finally {
      setLoading(false)
    }
  }, [mistakes])

  // Автостарт после применения пресета (когда курсы загружены и настройка
  // практики юнита подтянута — cfgPending снимается после ответа getUnit)
  useEffect(() => {
    if (!preset || !courses || loading || runSet || cfgPending || cfgPendingRef.current) return
    if (!autoStartRef.current) return
    const course = courses.find((c) => c.id === preset.courseId)
    if (!course) return
    autoStartRef.current = false
    onPresetConsumed()
    // Учительские лимиты: раскладка по темам + общий лимит (если заданы)
    void generate(preset.courseId, preset.unitIds, presetTotal ?? total, timer, presetDist ?? undefined)
  }, [preset, courses, cfgPending, presetDist, presetTotal])

  // «Продолжить» при учительских лимитах: ученик хочет ВСЕ вопросы юнита —
  // снимаем лимиты (обычные total/dist) и стартуем с полным пулом
  const startAllFromPool = () => {
    clearTeacherLimits()
    void generate(courseId, unitIds, Math.max(1, maxAvailable), timer)
  }

  const restart = () => {
    setRunSet(null)
    if (mode === 'mistakes') void startMistakes()
    else if (mode === 'sprint') startSprint()
    else void generate(courseId, unitIds, presetTotal ?? total, timer, presetDist ?? undefined)
  }

  const modes: { id: SoloMode; label: string; icon: typeof Zap; hint: string; disabled?: boolean }[] = useMemo(
    () => [
      { id: 'classic', label: 'Классика', icon: Zap, hint: 'обычная тренировка по выбранным юнитам' },
      { id: 'sprint', label: 'Спринт 60с', icon: Timer, hint: 'максимум ответов за 60 секунд, без права на ошибку' },
      {
        id: 'mistakes',
        label: `Ошибки${mistakes.length ? ` (${mistakes.length})` : ''}`,
        icon: BookX,
        hint: 'ваши ошибки из дуэлей и тренировок',
        disabled: !mistakes.length,
      },
    ],
    [mistakes.length],
  )

  if (runSet) {
    if (mode === 'sprint') {
      return (
        <SpeedrunRunner
          key={runSet.key}
          questions={runSet.questions}
          soundOn={settings.sound}
          speechRate={settings.speechRate}
          onExit={() => setRunSet(null)}
          onRestart={restart}
        />
      )
    }
    return (
      <QuizRunner
        key={runSet.key}
        title={runSet.title}
        subtitle={runSet.subtitle}
        questions={runSet.questions}
        timePerQuestion={mode === 'mistakes' ? timer : timer}
        soundOn
        speechRate={settings.speechRate}
        onExit={() => setRunSet(null)}
        onRestart={restart}
      />
    )
  }

  const course = courses?.find((c) => c.id === courseId)

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">⚡ Соло-практика</h1>
        <p className="text-sm text-gray-500">Тренировка в своём темпе, спринт и работа над ошибками</p>
      </div>

      {/* Режимы */}
      <div className="mb-4 grid grid-cols-3 gap-2">
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={m.disabled}
            onClick={() => {
              setMode(m.id)
              setError('')
            }}
            title={m.disabled ? 'Пока нет сохранённых ошибок' : m.hint}
            className={`flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl border-2 p-2 text-center transition disabled:cursor-not-allowed disabled:opacity-40 ${
              mode === m.id
                ? 'border-teal-500 bg-teal-50 text-teal-700 shadow-sm'
                : 'border-orange-100 bg-white text-gray-600 hover:border-teal-300'
            }`}
          >
            <m.icon className="h-5 w-5" />
            <span className="text-xs font-black leading-tight">{m.label}</span>
          </button>
        ))}
      </div>
      <p className="mb-4 text-center text-[11px] font-semibold text-gray-400">
        {modes.find((m) => m.id === mode)?.hint}
        {profile.bestSpeedrun > 0 && mode === 'sprint' && ` · ваш рекорд: ${profile.bestSpeedrun}`}
      </p>

      {mode !== 'mistakes' && (
        <div className="rounded-3xl border border-orange-100 bg-white p-4 sm:p-6 shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <QuizSetupFields
            courses={courses}
            courseId={courseId}
            onCourseChange={(id) => {
              clearTeacherLimits() // ручной выбор курса — учительские лимиты юнита больше не действуют
              setCourseId(id)
              setUnitIds([])
            }}
            unitIds={unitIds}
            onToggleUnit={(id) => {
              clearTeacherLimits() // ручной выбор юнитов — лимиты снимаются
              const next = unitIds.includes(id) ? unitIds.filter((u) => u !== id) : [...unitIds, id]
              setUnitIds(next)
              // Клампим итог: нельзя выбрать больше вопросов, чем есть в выбранных юнитах
              const avail = (courses?.find((c) => c.id === courseId)?.units ?? [])
                .filter((u) => next.includes(u.id))
                .reduce((acc, u) => acc + u.questionsCount, 0)
              if (avail > 0) setTotal((t) => Math.min(t, avail))
            }}
            onSelectAllUnits={(ids) => {
              clearTeacherLimits() // ручной выбор юнитов — лимиты снимаются
              setUnitIds(ids)
              const avail = (courses?.find((c) => c.id === courseId)?.units ?? [])
                .filter((u) => ids.includes(u.id))
                .reduce((acc, u) => acc + u.questionsCount, 0)
              if (avail > 0) setTotal((t) => Math.min(t, avail))
            }}
            total={total}
            onTotalChange={setTotal}
            totalOptions={[5, 10, 15, 20, 30]}
            distribution={mode === 'sprint' ? {} : dist}
            onDistributionChange={setDist}
            maxAvailable={maxAvailable}
          />

          {mode === 'classic' && (
            <div className="mt-5 space-y-1.5">
              <Label className="font-bold text-gray-700">Таймер на вопрос</Label>
              <Select
                value={String(timer)}
                onValueChange={(v) => {
                  setTimer(Number(v))
                  usePlayer.getState().updateSettings({ soloTimer: Number(v) })
                }}
              >
                <SelectTrigger className="h-12 rounded-2xl border-2 border-orange-100 bg-white font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Без таймера</SelectItem>
                  <SelectItem value="15">15 секунд (+бонус за скорость)</SelectItem>
                  <SelectItem value="25">25 секунд (+бонус за скорость)</SelectItem>
                  <SelectItem value="40">40 секунд (+бонус за скорость)</SelectItem>
                  <SelectItem value="60">60 секунд (+бонус за скорость)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-600">
              {error}
            </div>
          )}

          {mode === 'classic' && (
            <div className="mt-5 space-y-2">
              {/* Учительская настройка практики этого юнита (пришла с пресетом) */}
              {unitCfg && (
                <div className="rounded-2xl bg-orange-50 p-3 text-sm font-semibold text-orange-800">
                  🧑‍🏫 Настройка учителя: {unitCfgText}
                </div>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  onClick={() => void generate(courseId, unitIds, presetTotal ?? total, timer, presetDist ?? undefined)}
                  disabled={loading || !unitIds.length}
                  className="h-14 w-full flex-1 rounded-2xl bg-orange-500 text-lg font-black shadow-lg shadow-orange-200 hover:bg-orange-600 disabled:opacity-50"
                >
                  {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Zap className="mr-2 h-5 w-5" />}
                  {loading ? 'Собираем вопросы…' : unitIds.length ? `Начать тренировку (${unitIds.length} ${unitIds.length === 1 ? 'юнит' : 'юн.'})` : 'Выберите юниты'}
                </Button>
                {/* Побег из лимитов: пройти все вопросы пула юнита одним прогоном */}
                {unitCfg && (
                  <Button
                    onClick={startAllFromPool}
                    variant="outline"
                    disabled={loading || maxAvailable === 0}
                    className="h-14 w-full shrink-0 rounded-2xl border-2 border-teal-200 bg-white px-4 text-sm font-black text-teal-700 hover:border-teal-400 hover:bg-teal-50 disabled:opacity-50 sm:w-auto"
                  >
                    Все вопросы из пула ({maxAvailable})
                  </Button>
                )}
              </div>
            </div>
          )}

          {mode === 'sprint' && (
            <>
              <div className="mt-4 rounded-2xl bg-orange-50 p-3 text-xs font-semibold text-orange-800">
                ⏱ 60 секунд на всё. Ошибка или таймаут (10с на вопрос) — спринт сразу заканчивается. +5 XP за каждый
                верный ответ. Вопросы берутся из всех юнитов курса.
              </div>
              <Button
                onClick={startSprint}
                disabled={loading || !courseId}
                className="mt-4 h-14 w-full rounded-2xl bg-orange-500 text-lg font-black shadow-lg shadow-orange-200 hover:bg-orange-600 disabled:opacity-50"
              >
                {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Timer className="mr-2 h-5 w-5" />}
                {loading ? 'Собираем вопросы…' : 'Старт спринта!'}
              </Button>
            </>
          )}

          {mode === 'classic' && (
            <p className="mt-3 text-center text-xs text-gray-400">
              ⭐ 100 очков за верный ответ + до 50 бонусом за скорость. За каждый верный ответ — 10 XP на кошелёк.
            </p>
          )}
        </div>
      )}

      {mode === 'mistakes' && (
        <div className="rounded-3xl border border-orange-100 bg-white p-4 sm:p-6 shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
          <p className="text-sm font-semibold text-gray-600">
            Здесь собираются все вопросы, в которых вы ошиблись в дуэлях и тренировках. Верный ответ убирает вопрос из
            списка. Ошибок сейчас: <b>{mistakes.length}</b>
          </p>
          {mistakes.length > 0 && (
            <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {mistakes.slice(0, 30).map((m) => (
                <div key={m.qid} className="rounded-xl bg-gray-50 px-3 py-2 text-xs">
                  <div className="truncate font-bold text-gray-700">{m.prompt}</div>
                  <div className="mt-0.5 text-teal-600">
                    верно: <b>{formatAnswer(m.correct)}</b>
                    {m.your && <span className="ml-2 text-red-400">вы: {m.your}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-600">
              {error}
            </div>
          )}
          <Button
            onClick={() => void startMistakes()}
            disabled={loading || !mistakes.length}
            className="mt-4 h-14 w-full rounded-2xl bg-teal-500 text-lg font-black shadow-lg shadow-teal-200 hover:bg-teal-600 disabled:opacity-50"
          >
            {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <BookX className="mr-2 h-5 w-5" />}
            {loading ? 'Загружаем…' : `Отработать ошибки (${mistakes.length})`}
          </Button>
        </div>
      )}

      {course && mode !== 'mistakes' && (
        <p className="mt-3 text-center text-xs text-gray-400">
          Озвучка аудирования: {course.speechLang} · синтез речи браузера
        </p>
      )}
    </div>
  )
}
