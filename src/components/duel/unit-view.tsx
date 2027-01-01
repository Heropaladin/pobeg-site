'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { useAuthState } from '@/lib/account'
import { useGodMode, isGodAccount } from '@/lib/god-mode'
import type { UnitDetail } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { LessonStepper } from './lesson-stepper'
import { UnitContentEditor } from './unit-content-editor'
import { QuestionBankEditor } from './question-bank-editor'
import { UnitExamEditor } from './unit-exam-editor'
import { Loader2, Pencil, Save } from 'lucide-react'

// Крошечный карандаш: «править этот блок прямо здесь» (god-режим)
function EditBtnUnit({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Править название юнита"
      title="Править название и подзаголовок юнита"
      className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-teal-50 hover:text-teal-500"
    >
      <Pencil className="h-4 w-4" aria-hidden />
    </button>
  )
}

interface UnitViewProps {
  unitId: string
  onBack: () => void
  onStartPractice: (courseId: string, unitId: string) => void
  onUnitDeleted: () => void
  // Переход к другому юниту курса (кнопка «Следующий юнит» на экране завершения)
  onNavigateUnit?: (unitId: string) => void
}

export function UnitView({ unitId, onBack, onStartPractice, onUnitDeleted, onNavigateUnit }: UnitViewProps) {
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [error, setError] = useState('')
  const { toast } = useToast()

  // Правка заголовка/подзаголовка юнита прямо в шапке (god-режим, ✏️ рядом с названием)
  const [metaEdit, setMetaEdit] = useState(false)
  const [metaForm, setMetaForm] = useState({ title: '', subtitle: '' })
  const [metaSaving, setMetaSaving] = useState(false)

  // God-режим: кнопка полного редактора юнита видна только владельцу (аккаунт Li)
  // при включённом переключателе — тот же паттерн, что в profile-view (godActive).
  // Переключатель включается сам при входе под Li (syncGodAutoEnable в app.tsx).
  const godEnabled = useGodMode((s) => s.enabled)
  const auth = useAuthState((s) => s.auth)
  const isGodAccountUser = isGodAccount(auth?.username)
  const godActive = godEnabled && isGodAccountUser
  const [editorOpen, setEditorOpen] = useState(false)
  // Вкладка страницы юнита: «Урок» / «Вопросы» (банк для практики/дуэлей —
  // настоящая страница, не модалка); «Редактор» открывает полноэкранный блочный
  // редактор, заменяя страницу целиком
  const [tab, setTab] = useState('lesson')

  const reload = useCallback(() => {
    api
      .getUnit(unitId)
      .then((res) => setUnit(res.unit))
      .catch(() => setError('Юнит не найден'))
  }, [unitId])

  useEffect(() => {
    reload()
  }, [reload])

  const saveUnitMeta = async () => {
    if (!metaForm.title.trim()) {
      toast({ title: 'Название юнита не может быть пустым', variant: 'destructive' })
      return
    }
    setMetaSaving(true)
    try {
      await api.updateUnitMeta(unitId, { title: metaForm.title.trim(), subtitle: metaForm.subtitle.trim() })
      toast({ title: 'Юнит сохранён' })
      setMetaEdit(false)
      reload()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось сохранить юнит', variant: 'destructive' })
    } finally {
      setMetaSaving(false)
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-10 text-center">
        <p className="font-semibold text-red-500">{error}</p>
        <Button onClick={onBack} variant="outline" className="mt-3 rounded-full">
          Назад
        </Button>
      </div>
    )
  }
  if (!unit) {
    return (
      <div className="grid place-items-center py-20 text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  // Полноэкранная замена контента юнита: блочный редактор «эталон Gemini» для
  // учителя (god-режим) — один экран, шаги+блоки инлайн, @dnd-kit, Supabase Storage
  if (editorOpen) {
    return (
      <UnitContentEditor
        unitId={unitId}
        onExit={() => {
          setEditorOpen(false)
          reload() // за время правки контент изменился — обновляем страницу юнита
        }}
      />
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <button onClick={onBack} className="mb-2 text-sm font-bold text-gray-400 hover:text-teal-600">
        ← К юнитам
      </button>
      {/* Компактная шапка юнита: раньше пилюля занимала пол-экрана (p-4, emoji 3xl,
          title-xl) — теперь одна аккуратная строка, место остаётся уроку */}
      <div className="mb-2.5 rounded-2xl border border-orange-100 bg-white px-3.5 py-2.5 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-orange-50 text-lg" aria-hidden>
            {unit.course.emoji}
          </span>
          <div className="min-w-0 flex-1">
            {metaEdit ? (
              <div className="space-y-1.5">
                <Input
                  value={metaForm.title}
                  onChange={(e) => setMetaForm({ ...metaForm, title: e.target.value })}
                  className="h-9 rounded-2xl font-black text-gray-900"
                  aria-label="Название юнита"
                />
                <Input
                  value={metaForm.subtitle}
                  onChange={(e) => setMetaForm({ ...metaForm, subtitle: e.target.value })}
                  placeholder="подзаголовок (на изучаемом языке)"
                  className="h-9 rounded-2xl"
                  aria-label="Подзаголовок юнита"
                />
                <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => void saveUnitMeta()} disabled={metaSaving} className="h-8 rounded-full bg-teal-500 px-3 text-xs font-black text-white hover:bg-teal-600">
                    {metaSaving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />} Сохранить
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setMetaEdit(false)} className="h-8 rounded-full px-3 text-xs font-black">
                    Отмена
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <h1 className="truncate text-sm font-black text-gray-900 sm:text-base">{unit.title}</h1>
                {unit.subtitle && <p className="truncate text-xs italic text-gray-400">{unit.subtitle}</p>}
              </>
            )}
          </div>
          {/* God-режим: ✏️ у заголовка юнита — править название/подзаголовок на месте */}
          {godActive && !metaEdit && (
            <EditBtnUnit
              onClick={() => {
                setMetaForm({ title: unit.title, subtitle: unit.subtitle })
                setMetaEdit(true)
              }}
            />
          )}
        </div>
      </div>

      {/* Вкладки юнита: «🛠 Редактор» открывает полноэкранный блочный редактор
          (Notion-стиль) и сам не переключается; «❓ Вопросы» — банк для
          практики/дуэлей отдельной страницей (без модалок в редакторе урока) */}
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (v === 'editor') setEditorOpen(true)
          else setTab(v)
        }}
      >
        {/* Плашки вкладок НЕ влезали в узкий экран телефона (4 × текст + значок):
            теперь это гибкая лента — сначала в одну строку, что не влезло,
            переносится на следующую строку. Всё видно сразу, без прокрутки */}
        <TabsList className="mb-3 flex h-auto w-full flex-wrap gap-1 rounded-2xl bg-orange-100/60 p-1">
          <TabsTrigger value="lesson" className="flex-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs font-black data-[state=active]:bg-white sm:text-sm">
            📘 Урок
          </TabsTrigger>
          {/* Редактор — только владельцу (аккаунт Li): правки контента закрыты другим игрокам */}
          {isGodAccountUser && (
            <TabsTrigger value="editor" className="flex-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs font-black data-[state=active]:bg-white sm:text-sm">
              🛠 Редактор
            </TabsTrigger>
          )}
          {isGodAccountUser && (
            <TabsTrigger value="questions" className="flex-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs font-black data-[state=active]:bg-white sm:text-sm">
              ❓ Вопросы
            </TabsTrigger>
          )}
          {isGodAccountUser && (
            <TabsTrigger value="exam" className="flex-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-xs font-black data-[state=active]:bg-white sm:text-sm">
              🎓 Экзамен
            </TabsTrigger>
          )}
        </TabsList>

        {/* ═══ УРОК: пошаговое прохождение с прогресс-шкалой ═══ */}
        <TabsContent value="lesson">
          <LessonStepper
            key={unit.id}
            unit={unit}
            onStartPractice={onStartPractice}
            onUnitChanged={reload}
            onBack={onBack}
            nextUnitId={unit.nextUnitId ?? null}
            onOpenUnit={onNavigateUnit}
          />
        </TabsContent>

        {/* ═══ БАНК ВОПРОСОВ (практика/дуэли): отдельная вкладка, правки сразу ═══ */}
        <TabsContent value="questions">
          <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
            <QuestionBankEditor
              unitId={unit.id}
              questions={unit.questions}
              practiceConfig={unit.practiceConfig ?? null}
              speechLang={unit.course.speechLang ?? 'en-US'}
              onChanged={reload}
            />
          </div>
        </TabsContent>

        {/* ═══ ЭКЗАМЕН ЮНИТА (god): 4 секции × 9 вопросов, пулы + пороги + кулдаун ═══ */}
        <TabsContent value="exam">
          <UnitExamEditor unitId={unit.id} unitTitle={unit.title} onChanged={reload} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

