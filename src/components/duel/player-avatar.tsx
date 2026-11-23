'use client'

import NextImage from 'next/image'
import type { CSSProperties } from 'react'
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

// ─── Рамка «Кошки»: котики ходят по кругу вокруг аватара ─────────────────────
// Контейнер медленно вращается (cat-orbit), каждый котик выровнен обратным
// вращением (cat-upright), чтобы не заваливался, и слегка подпрыгивает
// (cat-bob) — получается живая ходьба по кругу. Размер котиков задаётся в em
// и масштабируется вместе с аватаром (text-* из пропа size).
const CAT_RING_COUNT = 8

export function CatRing({ className = '' }: { className?: string }) {
  return (
    <span className={`cat-orbit pointer-events-none absolute inset-0 block text-[0.45em] leading-none ${className}`} aria-hidden>
      {Array.from({ length: CAT_RING_COUNT }, (_, i) => {
        const angle = (360 / CAT_RING_COUNT) * i
        return (
          <span key={i} className="absolute inset-0 block" style={{ transform: `rotate(${angle}deg)` }}>
            {/* котик стоит на верхней кромке контейнера — после поворота это точка на окружности */}
            <span className="absolute left-1/2 top-0 block" style={{ transform: 'translate(-50%, -50%)' }}>
              <span className="cat-upright block" style={{ '--cat-a': `${-angle}deg` } as CSSProperties}>
                <span className="cat-bob block">🐱</span>
              </span>
            </span>
          </span>
        )
      })}
    </span>
  )
}

// Аватар игрока с поддержкой купленных рамок из магазина
export function PlayerAvatar({ avatar, frame, size = 'h-12 w-12 text-3xl', title }: PlayerAvatarProps) {
  // Рамка из кошек: котики бегают по кругу снаружи, сам аватар — обычный круглый
  if (frame === 'frame-cats') {
    return (
      <span title={title} className={`relative grid shrink-0 place-items-center ${size}`} aria-hidden>
        <span className="absolute inset-0 grid place-items-center overflow-hidden rounded-full bg-white/70 ring-[3px] ring-orange-200">
          <AvatarView avatar={avatar} fill={isImageAvatar(avatar)} />
        </span>
        <span className="absolute -inset-[26%] z-10">
          <CatRing />
        </span>
      </span>
    )
  }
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
