'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TOPIC_ICONS, TOPIC_LABELS, type CourseWithUnits, type QuestionTopic } from '@/lib/types'

const TOPICS: QuestionTopic[] = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

// Сумма раскладки по темам: если > 0, итоговое количество вопросов равно ей
export function distributionSum(distribution: Partial<Record<QuestionTopic, number>>): number {
  return Object.values(distribution).reduce((acc, v) => acc + (Number(v) || 0), 0)
}

// 1 вопрос / 2 вопроса / 5 вопросов
function plural(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'вопрос'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'вопроса'
  return 'вопросов'
}

interface QuizSetupFieldsProps {
  courses: CourseWithUnits[] | null
  courseId: string
  onCourseChange: (id: string) => void
  unitIds: string[]
  onToggleUnit: (id: string) => void
  onSelectAllUnits: (ids: string[]) => void
  total: number
  onTotalChange: (n: number) => void
  totalOptions: number[]
  totalLabel?: string
  distribution: Partial<Record<QuestionTopic, number>>
  onDistributionChange: (d: Partial<Record<QuestionTopic, number>>) => void
  /** Сколько всего вопросов в выбранных юнитах — для кнопки «Все N» одним кликом */
  maxAvailable: number
}

// Общая часть настроек соло-практики и дуэли
export function QuizSetupFields({
  courses,
  courseId,
  onCourseChange,
  unitIds,
  onToggleUnit,
  onSelectAllUnits,
  total,
  onTotalChange,
  totalOptions,
  totalLabel = 'Сколько вопросов',
  distribution,
  onDistributionChange,
  maxAvailable,
}: QuizSetupFieldsProps) {
  const course = courses?.find((c) => c.id === courseId)
  const units = course?.units ?? []
  const hasAnyQuestions = units.some((u) => u.questionsCount > 0)
  const distSum = distributionSum(distribution)

  // «Равномерно по каждой теме»: показываем число в поле ввода только когда
  // все четыре темы имеют одинаковое ненулевое значение.
  const topicValues = TOPICS.map((t) => distribution[t] ?? 0)
  const evenValue =
    distSum > 0 && topicValues.every((v) => v === topicValues[0]) ? String(topicValues[0]) : ''
  const setEvenCount = (n: number) => {
    if (n > 0) {
      // Одно число → во все четыре поля автоматически ставится оно же.
      // Раскладка уедет в duel:create и оба игрока получат одинаковый набор.
      onDistributionChange({ VOCABULARY: n, GRAMMAR: n, LISTENING: n, TRANSLATION: n })
    } else {
      onDistributionChange({})
    }
  }

  return (
    <div className="space-y-5">
      {/* Курс */}
      <div className="space-y-1.5">
        <Label className="font-bold text-gray-700">Курс</Label>
        <Select value={courseId} onValueChange={onCourseChange}>
          <SelectTrigger className="h-12 rounded-2xl border-2 border-orange-100 bg-white font-bold">
            <SelectValue placeholder="Выберите курс" />
          </SelectTrigger>
          <SelectContent>
            {(courses ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.emoji} {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Юниты */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="font-bold text-gray-700">Юниты (вопросы возьмутся из выбранных)</Label>
          {units.length > 1 && (
            <button
              type="button"
              onClick={() =>
                onSelectAllUnits(unitIds.length === units.filter((u) => u.questionsCount > 0).length ? [] : units.filter((u) => u.questionsCount > 0).map((u) => u.id))
              }
              className="text-xs font-bold text-teal-600 hover:underline"
            >
              {unitIds.length === units.filter((u) => u.questionsCount > 0).length ? 'Снять все' : 'Выбрать все'}
            </button>
          )}
        </div>
        {units.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/40 p-4 text-center text-sm text-gray-500">
            В этом курсе пока нет юнитов. Создайте их во вкладке «Обучение».
          </div>
        ) : !hasAnyQuestions ? (
          <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/40 p-4 text-center text-sm text-gray-500">
            В юнитах этого курса пока нет вопросов. Добавьте их в редакторе юнита.
          </div>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto rounded-2xl border-2 border-orange-100 bg-white p-3">
            {units.map((u) => {
              const disabled = u.questionsCount === 0
              return (
                <label
                  key={u.id}
                  className={`flex items-center gap-3 rounded-xl px-2 py-2 ${disabled ? 'opacity-40' : 'cursor-pointer hover:bg-teal-50/50'}`}
                >
                  <Checkbox
                    checked={unitIds.includes(u.id)}
                    onCheckedChange={() => !disabled && onToggleUnit(u.id)}
                    disabled={disabled}
                    className="h-5 w-5 data-[state=checked]:border-teal-500 data-[state=checked]:bg-teal-500"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-gray-800">{u.title}</span>
                    {u.subtitle && <span className="block truncate text-xs text-gray-400">{u.subtitle}</span>}
                  </span>
                  <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-500">
                    {u.questionsCount} вопр.
                  </span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {/* Количество вопросов */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="font-bold text-gray-700">{totalLabel}</Label>
          <span className="text-xs font-semibold text-gray-400">
            {maxAvailable > 0 ? `в выбранных юнитах: ${maxAvailable}` : 'выберите юниты выше'}
          </span>
        </div>
        {distSum > 0 ? (
          <div className="rounded-2xl border-2 border-teal-200 bg-teal-50 px-4 py-3 text-sm font-black text-teal-800">
            🎯 Итого из раскладки: {distSum} вопросов — количество задаётся полями «по темам» ниже
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {totalOptions.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onTotalChange(n)}
                  className={`h-11 min-w-14 rounded-full border-2 px-4 font-black transition ${
                    total === n
                      ? 'border-teal-500 bg-teal-500 text-white'
                      : 'border-orange-100 bg-white text-gray-700 hover:border-teal-300'
                  }`}
                >
                  {n}
                </button>
              ))}
              {/* Все вопросы выбранных юнитов одним кликом */}
              <button
                type="button"
                disabled={maxAvailable === 0}
                onClick={() => onTotalChange(maxAvailable)}
                title={
                  maxAvailable > 0
                    ? `Взять все ${maxAvailable} ${plural(maxAvailable)} из выбранных юнитов`
                    : 'Сначала выберите юниты'
                }
                className={`h-11 rounded-full border-2 px-4 font-black transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  maxAvailable > 0 && total === maxAvailable
                    ? 'border-orange-500 bg-orange-500 text-white'
                    : 'border-orange-200 bg-white text-orange-600 hover:border-orange-400'
                }`}
              >
                Все{maxAvailable > 0 ? ` ${maxAvailable}` : ''}
              </button>
            </div>
            {maxAvailable > 0 && total > maxAvailable && (
              <p className="text-xs font-semibold text-amber-600">
                В выбранных юнитах только {maxAvailable} {plural(maxAvailable)} — столько и пойдёт в тест
              </p>
            )}
          </>
        )}
      </div>

      {/* Раскладка по темам */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Label className="font-bold text-gray-700">Вопросов по темам (0 = равномерно)</Label>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-gray-400">равномерно по</span>
            <Input
              type="number"
              min={0}
              max={30}
              value={evenValue}
              onChange={(e) => {
                const v = Math.max(0, Math.min(30, Math.floor(Number(e.target.value) || 0)))
                setEvenCount(v)
              }}
              placeholder="0"
              className="h-9 w-16 rounded-xl border-orange-100 text-center font-black"
              aria-label="Одинаковое количество вопросов на каждую тему"
            />
            <span className="text-xs font-bold text-gray-400">темам</span>
            <button
              type="button"
              onClick={() => onDistributionChange({})}
              className="ml-1 text-xs font-bold text-teal-600 hover:underline"
            >
              Равномерно
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TOPICS.map((t) => (
            <div key={t} className="rounded-2xl border-2 border-orange-100 bg-white p-2 text-center">
              <div className="mb-1 text-xs font-bold text-gray-600">
                {TOPIC_ICONS[t]} {TOPIC_LABELS[t]}
              </div>
              <Input
                type="number"
                min={0}
                max={30}
                value={distribution[t] ?? 0}
                onChange={(e) => {
                  const v = Math.max(0, Math.min(30, Math.floor(Number(e.target.value) || 0)))
                  onDistributionChange({ ...distribution, [t]: v })
                }}
                className="h-10 rounded-xl border-orange-100 text-center font-black"
                aria-label={`Вопросов по теме ${TOPIC_LABELS[t]}`}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-400">
          Например: 5 лексики + 5 грамматики + 5 аудирования — вопросы перемешаются. Введите число в поле «равномерно по темам» — во все четыре поля автоматически подставится одинаковое значение. Нули = темы распределятся равномерно автоматически. Чтобы взять все вопросы юнита (лексика, грамматика и аудирование вместе), нажмите кнопку «Все N» выше.
        </p>
      </div>
    </div>
  )
}
