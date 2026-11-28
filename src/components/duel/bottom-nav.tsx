'use client'

import { DEFAULT_NAV_BUTTONS, usePlayer, type NavButtonId } from '@/lib/player'
import { Settings } from 'lucide-react'

export type Tab = 'duels' | 'broccoli' | 'frog' | 'solo' | 'study' | 'top' | 'profile' | 'settings'

// Порядок обычных кнопок на панели задач. «Настройки» всегда в конце (скрывать
// нельзя — иначе в настройки не попасть), а пилюля «знакомы?» стоит СПРАВА ОТ
// Настроек, как просил игрок, и открывает панель друзей.
const NAV_ORDER: NavButtonId[] = ['duels', 'broccoli', 'frog', 'solo', 'study', 'top', 'profile']

interface BottomNavProps {
  active: Tab
  onTabChange: (tab: Tab) => void
  onOpenFriends: () => void
  friendsOnline: number // сколько друзей онлайн — лампочка на пилюле «знакомы?»
}

// Нижняя навигация. Кнопки настраиваются: видимость/имя/значок — в Настройках
// («Панель задач»), настройки хранятся на устройстве (zustand persist).
export function BottomNav({ active, onTabChange, onOpenFriends, friendsOnline }: BottomNavProps) {
  const navButtons = usePlayer((s) => s.settings.navButtons)
  const friendsBtn = navButtons.friends ?? DEFAULT_NAV_BUTTONS.friends
  const items = NAV_ORDER.filter((id) => navButtons[id]?.visible !== false).map((id) => ({
    id: id as Exclude<NavButtonId, 'friends'>,
    label: navButtons[id]?.label ?? DEFAULT_NAV_BUTTONS[id].label,
    icon: navButtons[id]?.icon ?? DEFAULT_NAV_BUTTONS[id].icon,
  }))
  const lampOn = friendsOnline > 0

  return (
    <nav
      aria-label="Основная навигация"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-orange-100 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <div className="nice-scroll mx-auto flex max-w-3xl items-stretch overflow-x-auto px-1">
        {items.map(({ id, label, icon }) => {
          const isActive = active === id
          return (
            <button
              key={id}
              onClick={() => onTabChange(id as Tab)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-w-[44px] flex-1 basis-0 flex-col items-center justify-center gap-0.5 py-1.5 text-[9px] font-bold transition sm:text-[10px] ${
                isActive ? 'text-teal-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              {isActive && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-teal-500" />}
              <span className="text-xl leading-none" aria-hidden>
                {icon}
              </span>
              <span className="max-w-[58px] truncate">{label}</span>
            </button>
          )
        })}

        {/* Настройки — всегда на панели */}
        <button
          onClick={() => onTabChange('settings')}
          aria-current={active === 'settings' ? 'page' : undefined}
          className={`relative flex min-w-[44px] flex-1 basis-0 flex-col items-center justify-center gap-0.5 py-1.5 text-[9px] font-bold transition sm:text-[10px] ${
            active === 'settings' ? 'text-teal-600' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          {active === 'settings' && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-teal-500" />}
          <Settings className="h-5 w-5" strokeWidth={active === 'settings' ? 2.5 : 2} aria-hidden />
          <span className="max-w-[58px] truncate">Настройки</span>
        </button>

        {/* «знакомы?» — пилюля с лягушкой (концепт-арт) справа от Настроек.
            Лампочка загорается, когда хотя бы один друг онлайн. */}
        {friendsBtn.visible !== false && (
          <button
            onClick={onOpenFriends}
            aria-label={`Панель «${friendsBtn.label}»: друзей онлайн — ${friendsOnline}`}
            className="relative mx-1.5 my-1 flex shrink-0 items-center gap-1.5 self-center rounded-full bg-teal-900 px-3 py-2 text-xs font-black text-white shadow-[0_4px_14px_-4px_rgba(13,84,73,0.6)] transition hover:bg-teal-800 active:scale-95"
          >
            <span className="text-xl leading-none" aria-hidden>
              {friendsBtn.icon}
            </span>
            <span className="max-w-[96px] truncate">{friendsBtn.label}</span>
            {/* Лампочка: тускло-серая, когда все офлайн; зелёная и светится, когда кто-то онлайн */}
            <span
              aria-hidden
              className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white transition ${
                lampOn ? 'animate-pulse bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.85)]' : 'bg-gray-300'
              }`}
            />
          </button>
        )}
      </div>
    </nav>
  )
}
