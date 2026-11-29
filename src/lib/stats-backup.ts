'use client'

// ─── Защита профиля игрока от сброса серверной базы ──────────────────────────
// При деплое серверная база пересоздаётся: XP-кошелёк, бипки, стрики, ранг,
// булочки Галлины и их желания пропадают. Снапшот серверной статистики хранится
// в localStorage и заливается обратно на сервер (/api/player/restore), если
// серверная строка профиля пересоздана ПОСЛЕ последнего бэкапа или сменилась
// «эпоха» базы — верные признаки того, что база была сброшена.

import type { ServerStats } from './player'

const STATS_KEY = 'galina:player-stats-v1'
// Бэкап желаний булочек хранится ПО ИГРОКУ (карта): на одном устройстве могут
// по очереди входить разные аккаунты — желания нельзя смешивать.
const BUNS_KEY = 'galina:player-buns-v2'
const LEGACY_BUNS_KEY = 'galina:player-buns-v1'
// Копии купленных аватарок магазина (с картинками) — для восстановления товара
// и файла картинки после сброса базы (файлы public/ уезжают с деплоем).
const SHOP_AVATARS_KEY = 'galina:shop-avatars-v1'

export interface BunBackup {
  index: number
  giftText: string
  giftState: string // WISH | RECEIVED
}

interface StatsBackup {
  v: 1
  savedAt: string
  savedServerMs?: number // серверное время снятия бэкапа (stats.serverNowMs) — не зависит от часов устройства
  dbEpoch?: string // «эпоха» базы на момент бэкапа: сменилась — база пересоздавалась
  lastStudyDay: string
  stats: ServerStats
}

// Товар магазина с копией картинки: восстанавливается после сброса базы,
// чтобы купленная аватарка снова и отображалась, и была доступна другим.
export interface ShopAvatarBackup {
  id: string
  url: string
  name: string
  price: number
  imageData: string // data URL картинки (base64) — пустая строка, если копии нет
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage недоступен (или переполнен копиями картинок) — работаем без бэкапа
  }
}

// Запомнить снапшот серверной статистики (вызывается после каждого успешного
// ответа /api/player/state — бэкап всегда свежий)
export function captureStatsBackup(stats: ServerStats): void {
  if (!stats || typeof stats.id !== 'string' || !stats.id) return
  const serverNowMs = Math.floor(Number(stats.serverNowMs) || 0)
  const prev = readJson<StatsBackup>(STATS_KEY)
  // Серверные часы надёжнее клиентских. Если ответ без serverNowMs (spend/earn и
  // другие старые эндпоинты) — наследуем штамп предыдущего бэкапа: иначе покупка,
  // сделанная между двумя playerState, «обезглавит» бэкап и не переживёт деплой.
  const carried = Math.floor(Number(prev?.savedServerMs) || 0)
  const stamp = serverNowMs > 0 ? serverNowMs : carried > 0 ? carried : undefined
  // Эпоху базы наследуем так же: только /api/player/state отдаёт dbEpoch, а
  // earn/spend/duel-ответы снимают бэкап без него — эпоха базы за это время
  // смениться не могла (она меняется только при перезаливке файла БД).
  const prevEpoch = String(prev?.dbEpoch ?? '')
  const epoch = String(stats.dbEpoch ?? '') || prevEpoch
  const backup: StatsBackup = {
    v: 1,
    savedAt: new Date().toISOString(),
    savedServerMs: stamp,
    dbEpoch: epoch,
    lastStudyDay: String(stats.lastStudyDay ?? ''),
    stats,
  }
  writeJson(STATS_KEY, backup)
}

export function readStatsBackup(): StatsBackup | null {
  const backup = readJson<StatsBackup>(STATS_KEY)
  if (!backup || backup.v !== 1 || !backup.stats) return null
  return backup
}

// Признак сброса базы. Три независимых сигнала:
// 1) серверная строка создана ПОЗЖЕ бэкапа — база пересоздавалась с нуля
//    (классический деплой с пустой базой);
// 2) сменилась «эпоха» базы (DbMeta) — самый надёжный: деплой перезаливает
//    файл БД целиком, и в заехавшей копии могут оказаться строки, обманывающие
//    штампы (свежий lastSeen дев-строки, старый createdAt).
//    ПРИМЕЧАНИЕ: прежний сигнал 2 (клиентский «lastSeen строки старше бэкапа»)
//    удалён — он был главной причиной рассинхрона двух вкладок: клиент сравнивал
//    штамп, снятый ДО своего запроса, с бэкапом, который параллельная вкладка
//    обновила позже — проверка ложно «откатывала базу» и restore перезаписывал
//    живую статистику устаревшим бэкапом. Проверка «замороженной строки» теперь
//    делается ТОЛЬКО на сервере по его собственному штампу (restore/route.ts).
// Запас 90 с — на задержки запросов и разницу часов клиент/сервер (сравниваем
// только серверные штампы, клиентские часы в расчёт не идут).
export function shouldRestoreStats(stats: ServerStats): boolean {
  const backup = readStatsBackup()
  if (!backup) return false

  // Сигнал 2: эпоха базы сменилась с момента бэкапа
  const backupEpoch = String(backup.dbEpoch ?? '')
  const statsEpoch = String(stats.dbEpoch ?? '')
  if (backupEpoch && statsEpoch && backupEpoch !== statsEpoch) return true

  // Сигнал 3: строка жива и эпоха та же, но серверный lastSeen строки (снятый
  // ДО этого запроса, самим сервером) сильно старше серверного штампа бэкапа —
  // базу откатили к старой копии файла (прошлый снимок тома/проекта). Эпоха при
  // этом НЕ меняется (маркер ездит вместе с файлом), сигнал 1 не срабатывает
  // (createdAt старый) — а данные на неделю назад. Сверяем только серверные
  // штампы: клиентские часы в расчёт не идут, гонка вкладок исчезла (штамп
  // rowLastSeenMs снимает сервер до обработки запроса).
  const savedServerMs = Math.floor(Number(backup.savedServerMs) || 0)
  const rowLastSeenMs = Math.floor(Number(stats.rowLastSeenMs) || 0)
  if (savedServerMs > 0 && rowLastSeenMs > 0 && rowLastSeenMs < savedServerMs - 90_000) return true

  // Сигнал 1: строка пересоздана после бэкапа
  if (!stats.createdAt) return false
  const createdMs = Date.parse(stats.createdAt)
  const savedMs = Date.parse(backup.savedAt)
  if (!Number.isFinite(createdMs) || !Number.isFinite(savedMs)) return false
  return createdMs > savedMs + 2000
}

// ─── Бэкап желаний булочек (по игроку) ───────────────────────────────────────

interface BunsBackupMap {
  v: 2
  players: Record<string, BunBackup[]>
}

function readBunsMap(): Record<string, BunBackup[]> {
  const map = readJson<BunsBackupMap>(BUNS_KEY)
  if (map && map.v === 2 && map.players && typeof map.players === 'object') return map.players
  // Миграция старого общего бэкапа: он принадлежал тому игроку, чей
  // статистический бэкап лежит рядом (раньше ключ был один на устройство).
  const legacy = readJson<BunBackup[]>(LEGACY_BUNS_KEY)
  if (Array.isArray(legacy) && legacy.length > 0) {
    const owner = readStatsBackup()?.stats?.id
    if (owner) {
      const players = { [owner]: legacy }
      writeJson(BUNS_KEY, { v: 2, players } satisfies BunsBackupMap)
      return players
    }
  }
  return {}
}

function writeBunsMap(playerId: string, buns: BunBackup[]): void {
  const players = readBunsMap()
  players[playerId] = buns
  writeJson(BUNS_KEY, { v: 2, players } satisfies BunsBackupMap)
}

// Запомнить склад булочек (с желаниями) — вызывается после ответов /api/player/buns
// (слоты 1–4) и /api/player/rivalry (булочки за соперничество, 1000+), а также
// сразу после правки желания. Защита от «самоуничтожения» бэкапа: если сервер
// только что потерял данные (деплой) и отдал пустые желания, прежний бэкап
// желаний НЕ затираем — объединяем по номеру слота, предпочитая непустые тексты.
export function captureBunsBackup(playerId: string, buns: { index: number; giftText: string; giftState: string }[]): void {
  if (!playerId || !Array.isArray(buns)) return
  const slim = buns
    .filter((b) => b && Number.isFinite(b.index))
    .map((b) => ({ index: Math.floor(b.index), giftText: String(b.giftText ?? ''), giftState: String(b.giftState ?? 'WISH') }))
  const prev = readBunsBackup(playerId)
  if (prev.length > 0 && slim.length > 0) {
    const merged = new Map(prev.map((b) => [b.index, { ...b }]))
    for (const b of slim) {
      const old = merged.get(b.index)
      if (!old) {
        merged.set(b.index, b)
        continue
      }
      // берём более «богатый» вариант: серверный, если он не пустее прежнего
      if (b.giftText.trim().length >= old.giftText.trim().length) merged.set(b.index, b)
    }
    writeBunsMap(playerId, [...merged.values()].sort((a, b) => a.index - b.index))
    return
  }
  writeBunsMap(playerId, slim.sort((a, b) => a.index - b.index))
}

export function readBunsBackup(playerId: string): BunBackup[] {
  if (!playerId) return []
  const players = readBunsMap()
  return Array.isArray(players[playerId]) ? players[playerId] : []
}

// Дописать одну булочку в бэкап (сразу после успешной правки желания): правка,
// сделанная прямо перед деплоем, больше не потеряется до следующего GET.
export function captureBunBackupOne(playerId: string, bun: { index: number; giftText: string; giftState: string }): void {
  if (!playerId || !bun || !Number.isFinite(bun.index)) return
  const current = readBunsBackup(playerId)
  captureBunsBackup(playerId, [...current, bun])
}

// ─── Бэкап купленных аватарок магазина (с картинками) ────────────────────────

// Запомнить товары с копиями картинок (объединяем по id, предпочитая варианты
// с непустой картинкой). Вызывается после загрузки каталога магазина.
export function captureShopAvatarsBackup(items: ShopAvatarBackup[]): void {
  if (!Array.isArray(items)) return
  const slim = items.filter((i) => i && typeof i.id === 'string' && i.id && typeof i.url === 'string' && i.url)
  if (slim.length === 0) return
  const prev = readJson<ShopAvatarBackup[]>(SHOP_AVATARS_KEY)
  const merged = new Map<string, ShopAvatarBackup>()
  for (const item of Array.isArray(prev) ? prev : []) {
    if (item && typeof item.id === 'string') merged.set(item.id, item)
  }
  for (const item of slim) {
    const old = merged.get(item.id)
    // старый вариант с картинкой ценнее новый без неё (в localStorage экономим)
    if (!old || (item.imageData && (!old.imageData || item.imageData.length > old.imageData.length))) {
      merged.set(item.id, { ...item, imageData: item.imageData || old?.imageData || '' })
    }
  }
  writeJson(SHOP_AVATARS_KEY, [...merged.values()])
}

export function readShopAvatarsBackup(): ShopAvatarBackup[] {
  const items = readJson<ShopAvatarBackup[]>(SHOP_AVATARS_KEY)
  return Array.isArray(items) ? items.filter((i) => i && typeof i.id === 'string' && i.id) : []
}

// ─── Бэкап СВОЕЙ загруженной аватарки (картинка в base64) ─────────────────────
// Кастомный аватар живёт файлом в public/avatars/custom/ + строкой CustomAvatar.
// Оба места уезжают с деплоем: строка профиля хранит url, но картинка по нему
// не открывается — «аватарка слетела». Храним base64-копию в localStorage и
// возвращаем её серверу в /api/player/restore (поле myAvatar).

const MY_AVATAR_KEY = 'galina:my-avatar-v1'

export interface MyAvatarBackup {
  playerId: string
  url: string
  imageData: string // data:…;base64,
}

export function readMyAvatarBackup(playerId: string): MyAvatarBackup | null {
  const b = readJson<MyAvatarBackup>(MY_AVATAR_KEY)
  if (!b || b.playerId !== playerId || !b.url || !b.imageData) return null
  return b
}

// Сразу после загрузки (клиент знает data URL из кропа) — без сетевого запроса
export function captureMyAvatarBackupFromDataUrl(playerId: string, url: string, imageData: string): void {
  if (!playerId || !url || !imageData) return
  writeJson(MY_AVATAR_KEY, { playerId, url, imageData })
}

// Из url (после playerState): скачиваем файл и храним копию. Скачиваем только
// если url сменился — обычный синк не гоняет картинку туда-сюда.
let myAvatarFetchInFlight: Promise<void> | null = null

export function captureMyAvatarBackupFromUrl(playerId: string, url: string): Promise<void> {
  if (!playerId || !url.startsWith('/avatars/custom/') || typeof window === 'undefined') return Promise.resolve()
  const stored = readJson<MyAvatarBackup>(MY_AVATAR_KEY)
  if (stored?.playerId === playerId && stored.url === url && stored.imageData) return Promise.resolve()
  if (myAvatarFetchInFlight) return myAvatarFetchInFlight
  myAvatarFetchInFlight = (async () => {
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) return
      const blob = await res.blob()
      if (blob.size === 0 || blob.size > 4 * 1024 * 1024) return // огромный файл не храним
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(new Error('read error'))
        reader.readAsDataURL(blob)
      })
      if (dataUrl.startsWith('data:')) captureMyAvatarBackupFromDataUrl(playerId, url, dataUrl)
    } catch {
      // файл недоступен (сорван запрос/404) — попробуем при следующем синке
    } finally {
      myAvatarFetchInFlight = null
    }
  })()
  return myAvatarFetchInFlight
}
