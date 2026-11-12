'use client'

import NextImage from 'next/image'
import { frameClassFor, isImageAvatar } from '@/lib/shop'

interface PlayerAvatarProps {
  avatar: string
  frame?: string
  size?: string
  title?: string
}

// Содержимое аватара: эмодзи-строка или картинка-аватар (путь в /public).
// className применяется только к картинке (размер/вписывание).
export function AvatarView({ avatar, className }: { avatar: string; className?: string }) {
  if (isImageAvatar(avatar)) {
    return (
      <NextImage
        src={avatar}
        alt=""
        width={96}
        height={96}
        className={`object-contain ${className ?? ''}`}
        aria-hidden
      />
    )
  }
  return <>{avatar}</>
}

// Аватар игрока с поддержкой купленных рамок из магазина
export function PlayerAvatar({ avatar, frame, size = 'h-12 w-12 text-3xl', title }: PlayerAvatarProps) {
  return (
    <span
      title={title}
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-white/70 ${size} ${frameClassFor(frame)}`}
      aria-hidden
    >
      <AvatarView avatar={avatar} className={isImageAvatar(avatar) ? 'h-full w-full' : undefined} />
    </span>
  )
}
