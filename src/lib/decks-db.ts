'use client'

// ─── IndexedDB-кэш колод «ГалИНКИ» (Local-First) ───────────────────────────────
// Тренировка должна отвечать мгновенно: при запуске колода целиком (слова +
// SRS-параметры + пул дистракторов) снимается в IndexedDB браузера. Вся логика
// (таймеры, шаги, смена карточек) работает на клиенте, обновления SRS уходят
// на сервер в фоне (оптимистичные обновления). Если сеть пропала — играем из
// кэша: ответы применяются локально, на следующем запуске серверная правда
// подтянет недостающее.
//
// Хранилище: база «galinki-db», стор «deck-snapshots», ключ — id колоды.

export interface DeckSnapshotItem {
  id: string
  masteryLevel: number
  levelProgress: number
  srsInterval: number // секунды (≥ 86 400 — «Повторение»)
  srsDue: number // epoch ms
  word: string
  translation: string
  transcription: string
  audioUrl: string
  imageUrl: string
}

export interface DeckSnapshot {
  deckId: string
  name: string
  language: string
  fetchedAt: number
  items: DeckSnapshotItem[]
  /** Пул переводов того же языка для дистракторов (id нужен, чтобы исключить совпадения) */
  pool: { id: string; translation: string }[]
}

const DB_NAME = 'galinki-db'
const STORE = 'deck-snapshots'
const VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен'))
      return
    }
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Не удалось открыть IndexedDB'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB: ошибка транзакции'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB: транзакция прервана'))
  })
}

/** Сохранить снапшот колоды (перезаписывает прежний целиком) */
export async function saveDeckSnapshot(snapshot: DeckSnapshot): Promise<void> {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(snapshot, snapshot.deckId)
    await txDone(tx)
    db.close()
  } catch {
    // кэш — не критично: без IndexedDB тренировка работает прямо из памяти
  }
}

/** Загрузить сохранённый снапшот (null — нет кэша) */
export async function loadDeckSnapshot(deckId: string): Promise<DeckSnapshot | null> {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(deckId)
    const result: unknown = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB: чтение не удалось'))
    })
    db.close()
    return (result as DeckSnapshot | null) ?? null
  } catch {
    return null
  }
}

/** Точечная правка SRS-полей одной карточки в сохранённом снапшоте */
export async function patchDeckSnapshotItem(
  deckId: string,
  itemId: string,
  patch: Pick<DeckSnapshotItem, 'masteryLevel' | 'levelProgress' | 'srsInterval' | 'srsDue'>,
): Promise<void> {
  try {
    const snapshot = await loadDeckSnapshot(deckId)
    if (!snapshot) return
    const item = snapshot.items.find((i) => i.id === itemId)
    if (item) Object.assign(item, patch)
    snapshot.fetchedAt = Date.now()
    await saveDeckSnapshot(snapshot)
  } catch {
    // игнорируем — снапшот вспомогательный
  }
}

/** Удалить снапшот колоды (колода удалена на сервере) */
export async function deleteDeckSnapshot(deckId: string): Promise<void> {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(deckId)
    await txDone(tx)
    db.close()
  } catch {
    // игнорируем
  }
}
