'use client'

import { frameClassFor } from '@/lib/shop'

interface PlayerAvatarProps {
  avatar: string
  frame?: string
  size?: string
  title?: string
}

// Аватар игрока с поддержкой купленных рамок из магазина
export function PlayerAvatar({ avatar, frame, size = 'h-12 w-12 text-3xl', title }: PlayerAvatarProps) {
  return (
    <span
      title={title}
      className={`grid shrink-0 place-items-center rounded-full bg-white/70 ${size} ${frameClassFor(frame)}`}
      aria-hidden
    >
      {avatar}
    </span>
  )
}
