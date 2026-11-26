'use client'

import { Carrot, GraduationCap, Rabbit, Settings, Swords, Trophy, UserRound, Zap } from 'lucide-react'

export type Tab = 'duels' | 'broccoli' | 'frog' | 'solo' | 'study' | 'top' | 'profile' | 'settings'

const ITEMS: { id: Tab; label: string; icon: typeof Swords }[] = [
  { id: 'duels', label: 'Дуэли', icon: Swords },
  { id: 'broccoli', label: 'броуГалли', icon: Carrot },
  { id: 'frog', label: 'Побег', icon: Rabbit },
  { id: 'solo', label: 'Соло', icon: Zap },
  { id: 'study', label: 'Обучение', icon: GraduationCap },
  { id: 'top', label: 'Топ', icon: Trophy },
  { id: 'profile', label: 'Профиль', icon: UserRound },
  { id: 'settings', label: 'Настройки', icon: Settings },
]

interface BottomNavProps {
  active: Tab
  onTabChange: (tab: Tab) => void
}

// Нижняя навигация: Дуэли · броуГалли · Побег · Соло · Обучение · Топ · Профиль · Настройки
export function BottomNav({ active, onTabChange }: BottomNavProps) {
  return (
    <nav
      aria-label="Основная навигация"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-orange-100 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <div className="mx-auto grid max-w-3xl grid-cols-8">
        {ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = active === id
          return (
            <button
              key={id}
              onClick={() => onTabChange(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition ${
                isActive ? 'text-teal-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              {isActive && <span className="absolute top-0 h-0.5 w-10 rounded-full bg-teal-500" />}
              <Icon className="h-5 w-5" strokeWidth={isActive ? 2.5 : 2} />
              {label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
