'use client'

// ─── Кнопка-тумблер GOD MODE ────────────────────────────────────────────────────
// По умолчанию — встроенный вид по концепт-арту:
//   • тусклая (выключен): тёмная плашка, серый текст, серый тумблер;
//   • включённая: неоновая рамка (голубой + золотой), светящийся текст «GOD MODE»,
//     снежинки и звёздочки, тумблер загорается бирюзовым.
// КАСТОМИЗАЦИЯ (Настройки → «Кастомизация оформления»): если игрок загрузил
// свои картинки godOn/godOff — рисуем ИХ целиком вместо встроенного дизайна
// (запрос учителя: «я дал 2 конкретные картинки — просто взять и вставить»).
// Используется в меню кнопки баг-репорта (главная активация) и в шапке
// god-панели профиля (быстрое выключение/включение на месте).

import { usePlayer } from '@/lib/player'
import { useThemePrefs } from '@/lib/theme-prefs'
import { AvatarView } from './player-avatar'
import { isImageAvatar } from '@/lib/shop'

export function GodModeToggleRow({
  enabled,
  onToggle,
  compact = false,
  title,
}: {
  enabled: boolean
  onToggle: () => void
  /** Компактный вариант для шапки god-панели: меньше текст и отступы */
  compact?: boolean
  /** Своя подсказка (title) вместо стандартной */
  title?: string
}) {
  const theme = useThemePrefs()
  const custom = enabled ? theme.godOn : theme.godOff

  // Своя картинка: заменяет весь дизайн целиком (обе картинки от пользователя)
  if (custom) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="GOD MODE: включить или выключить"
        title={title ?? (enabled ? 'GOD MODE включён — нажмите, чтобы выключить' : 'GOD MODE выключен — нажмите, чтобы включить')}
        onClick={onToggle}
        className={`block transition active:scale-[0.98] ${compact ? 'max-w-[220px]' : ''}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={custom} alt={enabled ? 'GOD MODE включён' : 'GOD MODE выключен'} className="h-auto w-full rounded-2xl" />
      </button>
    )
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label="GOD MODE: включить или выключить"
      title={title ?? (enabled ? 'GOD MODE включён — нажмите, чтобы выключить' : 'GOD MODE выключен — нажмите, чтобы включить')}
      onClick={onToggle}
      className={`godmode-btn ${enabled ? 'godmode-on' : ''} ${compact ? 'godmode-compact' : ''}`}
    >
      {/* Декор: снежинки и звёздочки появляются во включённом режиме */}
      <span aria-hidden className="godmode-decor godmode-decor-1">❄</span>
      <span aria-hidden className="godmode-decor godmode-decor-2">✦</span>
      <span aria-hidden className="godmode-decor godmode-decor-3">❄</span>
      <span aria-hidden className="godmode-decor godmode-decor-4">✦</span>
      <span className="godmode-avatar" aria-hidden>
        <GodModeAvatar />
      </span>
      <span className="godmode-text">GOD MODE</span>
      <span className="godmode-pill" aria-hidden>
        <span className="godmode-knob" />
      </span>
    </button>
  )
}

// Аватар в кружке концепт-арта: аватар текущего игрока
function GodModeAvatar() {
  const avatar = usePlayer((s) => s.profile.avatar)
  return <AvatarView avatar={avatar} fill={isImageAvatar(avatar)} className="h-10 w-10 text-lg" />
}
