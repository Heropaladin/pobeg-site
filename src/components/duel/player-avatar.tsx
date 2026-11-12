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
// fill — растянуть картинку на весь относительный контейнер (absolute inset-0);
// иначе className задаёт размер явно (например, inline h-6 w-6 в тексте).
export function AvatarView({
  avatar,
  className,
  fill = false,
}: {
  avatar: string
  className?: string
  fill?: boolean
}) {
  if (isImageAvatar(avatar)) {
    return (
      <NextImage
        src={avatar}
        alt=""
        width={96}
        height={96}
        className={
          fill
            ? `absolute inset-0 h-full w-full object-contain ${className ?? ''}`
            : `object-contain ${className ?? ''}`
        }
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
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-white/70 ${size} ${frameClassFor(frame)}`}
      aria-hidden
    >
      <AvatarView avatar={avatar} fill={isImageAvatar(avatar)} />
    </span>
  )
}
