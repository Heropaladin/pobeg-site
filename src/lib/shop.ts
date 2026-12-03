// Каталог магазина: премиум-аватары, рамки ника, победные анимации, наборы эмодзи.
// Покупается за XP (серверный кошелёк), владение хранится на сервере.

export type ShopItemType = 'avatar' | 'frame' | 'fx' | 'pack'

// Кастомная аватарка, опубликованная в магазине из god-режима (картинка в /public/avatars/custom/)
export interface CustomShopAvatar {
  id: string
  url: string
  name: string
  price: number
}

export interface ShopItem {
  id: string
  type: ShopItemType
  name: string
  price: number
  desc: string
  // avatar — сам эмодзи; frame — css-классы кольца; fx — css-класс анимации; pack — эмодзи-набор
  data: string
  preview: string
}

export const FRAME_STYLES: Record<string, { className: string; label: string }> = {
  'frame-none': { className: '', label: 'Без рамки' },
  // Рамка «Кошки» рисуется компонентом CatRing (котики ходят по кругу) — css-класс не нужен
  'frame-cats': { className: '', label: 'Кошки' },
  'frame-gold': {
    className: 'ring-[3px] ring-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.55)]',
    label: 'Золотая',
  },
  'frame-fire': {
    className:
      'ring-[3px] ring-orange-500 shadow-[0_0_12px_rgba(249,115,22,0.6)] bg-gradient-to-r from-orange-100 to-red-100',
    label: 'Огненная',
  },
  'frame-neon': {
    className:
      'ring-[3px] ring-teal-400 shadow-[0_0_14px_rgba(45,212,191,0.75)] animate-pulse-soft',
    label: 'Неон',
  },
}

export const FX_STYLES: Record<string, { label: string; emojiRain: string[] }> = {
  'fx-none': { label: 'Без анимации', emojiRain: [] },
  'fx-confetti': { label: 'Конфетти', emojiRain: ['🎉', '🎊', '✨', '🥳', '⭐', '🎈'] },
  'fx-fireworks': { label: 'Салют', emojiRain: ['🎆', '🎇', '💥', '✨', '🌟', '⚡'] },
}

export const BASE_EMOTES = ['👍', '🔥', '😅', '😱', '🤣', '😭', '💪', '🤝']
export const MEME_EMOTES = ['😎', '🤡', '💀', '🫠', '😈', '🐢', '🚀', '🧠']

// Возможные ставки на дуэль (XP с серверного кошелька, победитель забирает банк)
export const WAGER_OPTIONS = [0, 25, 50, 100, 200]

// Аватар-картинка? Эмодзи-аватары хранятся как символ, картинки — как путь к файлу в /public
export function isImageAvatar(avatar: string): boolean {
  return avatar.startsWith('/')
}

// Коллекционные аватары-картинки: порядок в магазине задаётся этим списком —
// Гаара (1000) идёт первой, затем Муми-тролль, Снусмумрик и Малышка Мю (по 500).
// Цена по умолчанию 500 XP, отдельные редкие — своя цена.
export const IMAGE_AVATARS: { id: string; path: string; name: string; price?: number }[] = [
  { id: 'img-gaara', path: '/avatars/gaara.png', name: 'Гаара', price: 1000 },
  { id: 'img-moomin', path: '/avatars/moomin2.png', name: 'Муми-тролль' },
  { id: 'img-snufkin', path: '/avatars/snufkin.png', name: 'Снусмумрик' },
  { id: 'img-little-my', path: '/avatars/little-my2.png', name: 'Малышка Мю' },
  { id: 'img-duck-girl', path: '/avatars/duck-girl.png', name: 'Девочка с утёнком' },
  { id: 'img-devil', path: '/avatars/devil.png', name: 'Демонёнок' },
  { id: 'img-footman', path: '/avatars/footman.png', name: 'Большая нога' },
  { id: 'img-rocker', path: '/avatars/rocker.png', name: 'На качалке' },
  { id: 'img-fluffy', path: '/avatars/fluffy.png', name: 'Пушистик' },
  { id: 'img-night-walker', path: '/avatars/night-walker.png', name: 'Ночной странник' },
]

export const IMAGE_AVATAR_PRICE = 500

// Каталог премиум-аватарок: разные цены — от доступных до коллекционных
export const AVATAR_ITEMS: { emoji: string; price: number }[] = [
  { emoji: '🦖', price: 100 },
  { emoji: '🦋', price: 100 },
  { emoji: '🐝', price: 100 },
  { emoji: '🐿️', price: 100 },
  { emoji: '🤡', price: 100 },
  { emoji: '🐉', price: 150 },
  { emoji: '🦈', price: 150 },
  { emoji: '🐺', price: 150 },
  { emoji: '🦅', price: 150 },
  { emoji: '🐬', price: 150 },
  { emoji: '🐐', price: 150 },
  { emoji: '🦚', price: 150 },
  { emoji: '🦇', price: 150 },
  { emoji: '🐍', price: 150 },
  { emoji: '👻', price: 200 },
  { emoji: '🎃', price: 200 },
  { emoji: '🤖', price: 250 },
  { emoji: '👽', price: 250 },
  { emoji: '🐲', price: 250 },
  { emoji: '🧙', price: 300 },
  { emoji: '🧛', price: 300 },
]

export const SHOP_ITEMS: ShopItem[] = [
  // Аватарки: одна общая сортировка по убыванию цены (стабильная — порядок внутри
  // одинаковой цены сохраняется): Гаара (1000) → Муми-тролль, Снусмумрик, Малышка Мю
  // и остальные картинки за 500 → эмодзи-аватары от дорогих к дешёвым.
  ...( [
    ...AVATAR_ITEMS.map(({ emoji, price }) => ({
      id: `avatar-${emoji}`,
      type: 'avatar' as const,
      name: `Аватар ${emoji}`,
      price,
      desc: 'Аватар для профиля и дуэлей — можно менять в любой момент',
      data: emoji,
      preview: emoji,
    })),
    ...IMAGE_AVATARS.map(({ id, path, name, price }) => ({
      id,
      type: 'avatar' as const,
      name,
      price: price ?? IMAGE_AVATAR_PRICE,
      desc: 'Коллекционный аватар-картинка для профиля и дуэлей — можно менять в любой момент',
      data: path,
      preview: path,
    })),
  ].sort((a, b) => b.price - a.price)),
  {
    id: 'frame-gold',
    type: 'frame',
    name: 'Золотая рамка',
    price: 150,
    desc: 'Золотое сияние вокруг аватара — видно в профиле и сопернику в дуэли',
    data: 'frame-gold',
    preview: '🖼️',
  },
  {
    id: 'frame-fire',
    type: 'frame',
    name: 'Огненная рамка',
    price: 250,
    desc: 'Аватар в языках пламени — видно в профиле и сопернику в дуэли',
    data: 'frame-fire',
    preview: '🔥',
  },
  {
    id: 'frame-neon',
    type: 'frame',
    name: 'Неоновая рамка',
    price: 400,
    desc: 'Пульсирующий неон вокруг аватара — видно в профиле и сопернику в дуэли',
    data: 'frame-neon',
    preview: '💎',
  },
  {
    id: 'frame-cats',
    type: 'frame',
    name: 'Рамка из кошек',
    price: 2000,
    desc: 'Котики ходят по кругу вокруг аватара — видно в профиле и сопернику в дуэли',
    data: 'frame-cats',
    preview: '🐱',
  },
  {
    id: 'fx-confetti',
    type: 'fx',
    name: 'Конфетти',
    price: 200,
    desc: 'Если победил в дуэли — на экране итогов падает дождь из праздничных эмодзи 🎉🎊🥳. При ничьей и поражении анимации нет',
    data: 'fx-confetti',
    preview: '🎊',
  },
  {
    id: 'fx-fireworks',
    type: 'fx',
    name: 'Салют',
    price: 350,
    desc: 'Если победил в дуэли — экран итогов взрывается салютом 🎆🎇💥⚡. При ничьей и поражении анимации нет',
    data: 'fx-fireworks',
    preview: '🎆',
  },
  {
    id: 'pack-meme',
    type: 'pack',
    name: 'Мем-набор',
    price: 100,
    desc: 'Мемные эмодзи-реакции 😎🤡💀 во время дуэли — в дополнение к обычным 👍🔥😅',
    data: 'pack-meme',
    preview: '🎭',
  },
]

// Событие «каталог магазина изменился»: god-панель публикует/правит/убирает
// товары — магазин в профиле перечитывает список без перезагрузки страницы
export function notifyShopAvatarsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('shop-avatars-changed'))
}

export function frameClassFor(frameId: string | undefined): string {
  if (!frameId) return ''
  return FRAME_STYLES[frameId]?.className ?? ''
}

export function emotesForPlayer(ownedItems: string[]): string[] {
  return ownedItems.includes('pack-meme') ? [...BASE_EMOTES, ...MEME_EMOTES] : BASE_EMOTES
}
