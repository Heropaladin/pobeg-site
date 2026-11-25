'use client'

// ─── Панель god-режима ────────────────────────────────────────────────────────
// Прописать игроку любые XP / бипки / стрик учёбы. Показывается в своём профиле
// и в чужих профилях, пока god-режим включён в «Настройках». В чужом профиле
// дополнительно: метка «тестовый профиль» (попадает под кнопку уборки) и кнопка
// удаления профиля с подтверждением.

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { api } from '@/lib/api'
import type { ServerStats } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { FlaskConical, Loader2, Trash2, Zap } from 'lucide-react'

export interface GodInitial {
  xp: number
  totalXp: number
  bips: number
  studyStreak: number // «сырой» стрик (studyStreakRaw), не эффективный
}

function toInt(v: string): number {
  const n = Math.floor(Number(v) || 0)
  return Number.isFinite(n) ? Math.max(0, n) : 0
}

export function GodEditPanel({
  playerId,
  displayName,
  initial,
  showDanger = false,
  isTest = false,
  onStatsApplied,
  onDeleted,
}: {
  playerId: string
  displayName: string
  initial: GodInitial
  // В чужом профиле: переключатель «тестовый» + удаление профиля
  showDanger?: boolean
  isTest?: boolean
  onStatsApplied?: (stats: ServerStats) => void
  onDeleted?: () => void
}) {
  const { toast } = useToast()
  const [xp, setXp] = useState(String(initial.xp))
  const [totalXp, setTotalXp] = useState(String(initial.totalXp))
  const [bips, setBips] = useState(String(initial.bips))
  const [streak, setStreak] = useState(String(initial.studyStreak))
  const [busy, setBusy] = useState(false)
  const [testFlag, setTestFlag] = useState(isTest)

  // Данные профиля обновились (после применения или перезагрузки диалога) —
  // синхронизируем поля, но не трогаем те, что пользователь только что правит
  useEffect(() => {
    setXp(String(initial.xp))
    setTotalXp(String(initial.totalXp))
    setBips(String(initial.bips))
    setStreak(String(initial.studyStreak))
  }, [initial.xp, initial.totalXp, initial.bips, initial.studyStreak])

  const apply = async () => {
    setBusy(true)
    try {
      const res = await api.godEdit({
        playerId,
        xp: toInt(xp),
        totalXp: toInt(totalXp),
        bips: toInt(bips),
        studyStreak: toInt(streak),
      })
      onStatsApplied?.(res.stats)
      toast({
        title: '🧪 God-режим: применено',
        description: `«${displayName}»: кошелёк ${toInt(xp)} XP, всего ${toInt(totalXp)} XP, бипок ${toInt(bips)}, стрик ${toInt(streak)}.`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось применить god-правку',
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const toggleTest = async (v: boolean) => {
    setTestFlag(v)
    try {
      await api.godEdit({ playerId, isTest: v })
      toast({
        title: v ? 'Помечен как тестовый' : 'Снята метка тестового',
        description: `«${displayName}» ${v ? 'теперь удаляется кнопкой «Удалить тестовые»' : 'больше не тестовый профиль'}.`,
      })
    } catch (e) {
      setTestFlag(!v)
      toast({
        title: e instanceof Error ? e.message : 'Не удалось изменить метку',
        variant: 'destructive',
      })
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      const res = await api.godDeletePlayer(playerId)
      toast({ title: 'Профиль удалён', description: `«${displayName}» — удалено записей: ${res.deleted}.` })
      onDeleted?.()
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось удалить профиль', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-3xl border-2 border-dashed border-purple-300 bg-purple-50/60 p-4">
      <div className="flex items-center gap-2">
        <FlaskConical className="h-4 w-4 text-purple-600" aria-hidden />
        <div className="text-sm font-black text-purple-900">🧪 God-режим — правка профиля</div>
      </div>
      <p className="mt-1 text-[11px] font-semibold text-purple-700/80">
        Пропишите любые значения и нажмите «Применить»: они сохранятся на сервере. Стрик учёбы ставится «сырым» —
        булочки на складе разблокируются по нему автоматически.
      </p>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">💰 XP-кошелёк</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={xp}
            onChange={(e) => setXp(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="XP-кошелёк"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">🏆 Всего XP (уровень)</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={totalXp}
            onChange={(e) => setTotalXp(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="Всего XP"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">⚡ Бипок всего</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={bips}
            onChange={(e) => setBips(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="Бипок всего"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-bold text-gray-500">📅 Стрик учёбы</Label>
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={streak}
            onChange={(e) => setStreak(e.target.value)}
            className="h-10 rounded-2xl bg-white"
            aria-label="Стрик учёбы"
          />
        </div>
      </div>

      <Button
        onClick={() => void apply()}
        disabled={busy}
        className="mt-3 h-11 w-full rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
      >
        {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Zap className="mr-1 h-4 w-4" />}
        Применить к «{displayName}»
      </Button>

      {showDanger && (
        <div className="mt-3 border-t border-purple-200 pt-3">
          <div className="flex items-center justify-between rounded-2xl bg-white px-3 py-2.5">
            <div className="min-w-0 pr-2">
              <div className="text-xs font-black text-gray-900">Тестовый профиль</div>
              <div className="text-[11px] font-semibold text-gray-400">
                Такие профили удаляются одной кнопкой в настройках
              </div>
            </div>
            <Switch checked={testFlag} onCheckedChange={(v) => void toggleTest(v)} aria-label="Тестовый профиль" />
          </div>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                disabled={busy}
                className="mt-2 h-11 w-full rounded-2xl border-red-200 font-black text-red-600 hover:bg-red-50"
              >
                <Trash2 className="mr-1 h-4 w-4" /> Удалить профиль «{displayName}»
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="rounded-3xl">
              <AlertDialogHeader>
                <AlertDialogTitle>Удалить профиль «{displayName}»?</AlertDialogTitle>
                <AlertDialogDescription>
                  Будут удалены XP, бипки, булочки с желаниями и дуэльная статистика этого профиля. Отменить нельзя.
                  Настоящие игроки останутся в списке.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void remove()}
                  className="rounded-full bg-red-600 font-black text-white hover:bg-red-700"
                >
                  <Trash2 className="mr-1 h-4 w-4" /> Удалить
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  )
}
