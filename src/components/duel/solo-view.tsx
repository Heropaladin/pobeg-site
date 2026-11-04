'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { QuizSetupFields } from './quiz-setup-fields'
import { QuizRunner } from './quiz-runner'
import { api, distributionToPayload } from '@/lib/api'
import { usePlayer } from '@/lib/player'
import type { CourseWithUnits, GeneratedSet, QuestionTopic } from '@/lib/types'
import { Loader2, Zap } from 'lucide-react'

export interface SoloPreset {
  courseId: string
  unitIds: string[]
  key: number
}

interface SoloViewProps {
  preset: SoloPreset | null
  onPresetConsumed: () => void
}

// Вкладка «Соло»: настройка тренировки → вопросы → результаты
export function SoloView({ preset, onPresetConsumed }: SoloViewProps) {
  const settings = usePlayer((s) => s.settings)

  const [courses, setCourses] = useState<CourseWithUnits[] | null>(null)
  const [courseId, setCourseId] = useState('')
  const [unitIds, setUnitIds] = useState<string[]>([])
  const [total, setTotal] = useState(10)
  const [timer, setTimer] = useState(settings.soloTimer)
  const [dist, setDist] = useState<Partial<Record<QuestionTopic, number>>>({})
  const [genSet, setGenSet] = useState<GeneratedSet | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const autoStartRef = useRef(false)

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

  // Пресет со страницы юнита: выбрать и сразу начать
  useEffect(() => {
    if (!preset) return
    autoStartRef.current = true
    setCourseId(preset.courseId)
    setUnitIds(preset.unitIds)
    setGenSet(null)
    setError('')
  }, [preset])

  const generate = useCallback(
    async (cfgCourseId: string, cfgUnitIds: string[]) => {
      if (!cfgCourseId || !cfgUnitIds.length) return
      setLoading(true)
      setError('')
      try {
        const res = await api.generateQuestions({
          courseId: cfgCourseId,
          unitIds: cfgUnitIds,
          totalQuestions: total,
          timePerQuestion: timer,
          distribution: distributionToPayload(dist),
        })
        setGenSet(res)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Не удалось собрать вопросы')
      } finally {
        setLoading(false)
      }
    },
    [total, timer, dist],
  )

  // Автостарт после применения пресета (когда курсы уже загружены)
  useEffect(() => {
    if (!preset || !courses || loading || genSet) return
    if (!autoStartRef.current) return
    const course = courses.find((c) => c.id === preset.courseId)
    if (!course) return
    autoStartRef.current = false
    onPresetConsumed()
    void generate(preset.courseId, preset.unitIds)
  }, [preset, courses])

  const course = courses?.find((c) => c.id === courseId)

  const toggleUnit = (id: string) =>
    setUnitIds((prev) => (prev.includes(id) ? prev.filter((u) => u !== id) : [...prev, id]))

  const restart = () => {
    setGenSet(null)
    void generate(courseId, unitIds)
  }

  if (genSet) {
    return (
      <QuizRunner
        key={genSet.questions.map((q) => q.id).join('-')}
        title={`⚡ Соло: ${genSet.course.name}`}
        subtitle={genSet.units.map((u) => u.title).join(' · ')}
        questions={genSet.questions.map((q) => ({ ...q, speechLang: q.speechLang || genSet.course.speechLang }))}
        timePerQuestion={timer}
        soundOn
        speechRate={settings.speechRate}
        onExit={() => setGenSet(null)}
        onRestart={restart}
      />
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">⚡ Соло-практика</h1>
        <p className="text-sm text-gray-500">Тренируйтесь в своём темпе: лексика, грамматика, аудирование и перевод</p>
      </div>

      <div className="rounded-3xl border border-orange-100 bg-white p-4 sm:p-6 shadow-[0_10px_40px_-15px_rgba(0,0,0,0.15)]">
        <QuizSetupFields
          courses={courses}
          courseId={courseId}
          onCourseChange={(id) => {
            setCourseId(id)
            setUnitIds([])
          }}
          unitIds={unitIds}
          onToggleUnit={toggleUnit}
          onSelectAllUnits={(ids) => setUnitIds(ids)}
          total={total}
          onTotalChange={setTotal}
          totalOptions={[5, 10, 15, 20, 30]}
          distribution={dist}
          onDistributionChange={setDist}
        />

        {/* Таймер */}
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

        {error && (
          <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-600">
            {error}
          </div>
        )}

        <Button
          onClick={() => void generate(courseId, unitIds)}
          disabled={loading || !unitIds.length}
          className="mt-5 h-14 w-full rounded-2xl bg-orange-500 text-lg font-black shadow-lg shadow-orange-200 hover:bg-orange-600 disabled:opacity-50"
        >
          {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Zap className="mr-2 h-5 w-5" />}
          {loading ? 'Собираем вопросы…' : unitIds.length ? `Начать тренировку (${unitIds.length} ${unitIds.length === 1 ? 'юнит' : 'юн.'})` : 'Выберите юниты'}
        </Button>

        <p className="mt-3 text-center text-xs text-gray-400">
          ⭐ 100 очков за верный ответ + до 50 бонусом за скорость. За каждый верный ответ — 10 XP в профиль.
        </p>
      </div>

      {course && (
        <p className="mt-3 text-center text-xs text-gray-400">
          Озвучка аудирования: {course.speechLang} · синтез речи браузера
        </p>
      )}
    </div>
  )
}
