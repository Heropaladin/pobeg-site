'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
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
import { AVATARS, levelFromXp, usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { Save, Trophy } from 'lucide-react'

export function ProfileView() {
  const profile = usePlayer((s) => s.profile)
  const updateProfile = usePlayer((s) => s.updateProfile)
  const resetProgress = usePlayer((s) => s.resetProgress)
  const [name, setName] = useState(profile.name)
  const { toast } = useToast()

  const { level, progress, inLevel, need } = levelFromXp(profile.xp)
  const soloAccuracy = profile.soloTotal > 0 ? Math.round((profile.soloCorrect / profile.soloTotal) * 100) : null

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">👤 Профиль</h1>
      </div>

      {/* Аватар и уровень */}
      <div className="mb-3 rounded-3xl border border-orange-100 bg-white p-5 text-center shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]">
        <div
          className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-orange-100 text-6xl ring-4 ring-orange-200"
          aria-hidden
        >
          {profile.avatar}
        </div>
        <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1 text-xs font-black text-teal-600">
          <Trophy className="h-3.5 w-3.5" /> Уровень {level} · {profile.xp} XP
        </div>
        <div className="mx-auto mt-2 max-w-xs">
          <Progress value={progress * 100} className="h-2.5 bg-orange-100 [&>div]:bg-teal-500" />
          <div className="mt-1 text-[11px] font-bold text-gray-400">
            до уровня {level + 1}: {need - inLevel} XP
          </div>
        </div>

        <div className="mt-4 grid grid-cols-8 gap-1">
          {AVATARS.map((a) => (
            <button
              key={a}
              onClick={() => updateProfile({ avatar: a })}
              aria-label={`Выбрать аватар ${a}`}
              className={`grid h-10 place-items-center rounded-xl text-2xl transition ${
                profile.avatar === a ? 'bg-teal-100 ring-2 ring-teal-400' : 'hover:bg-orange-50'
              }`}
            >
              {a}
            </button>
          ))}
        </div>

        <div className="mx-auto mt-4 flex max-w-sm items-end gap-2">
          <div className="flex-1 space-y-1.5 text-left">
            <Label className="font-bold text-gray-700">Имя игрока</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} className="h-11 rounded-2xl" />
          </div>
          <Button
            onClick={() => {
              updateProfile({ name: name.trim() || 'Игрок' })
              toast({ title: 'Профиль сохранён' })
            }}
            className="h-11 rounded-2xl bg-teal-500 font-black hover:bg-teal-600"
          >
            <Save className="mr-1 h-4 w-4" /> Сохранить
          </Button>
        </div>
      </div>

      {/* Статистика */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Дуэлей" value={profile.duelsPlayed} emoji="⚔️" />
        <StatCard label="Побед" value={profile.duelsWon} emoji="🏆" />
        <StatCard label="Тренировок" value={profile.soloSessions} emoji="⚡" />
        <StatCard label="Точность соло" value={soloAccuracy === null ? '—' : `${soloAccuracy}%`} emoji="🎯" />
      </div>

      <div className="mt-4 rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
        XP начисляется за верные ответы в соло (+10) и за дуэли (+100 за победу, +30 за участие). Профиль хранится в этом
        браузере.
      </div>

      <div className="mt-4 text-center">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" className="rounded-full text-xs font-bold text-gray-300 hover:text-red-500">
              Сбросить статистику
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Сбросить прогресс?</AlertDialogTitle>
              <AlertDialogDescription>
                XP, статистика дуэлей и тренировок обнулятся. Имя и аватар останутся.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction onClick={resetProgress} className="bg-red-500 hover:bg-red-600">
                Сбросить
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}

function StatCard({ label, value, emoji }: { label: string; value: number | string; emoji: string }) {
  return (
    <div className="rounded-3xl border border-orange-100 bg-white p-4 text-center shadow-sm">
      <div className="text-2xl" aria-hidden>
        {emoji}
      </div>
      <div className="mt-1 text-2xl font-black text-gray-900">{value}</div>
      <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{label}</div>
    </div>
  )
}
