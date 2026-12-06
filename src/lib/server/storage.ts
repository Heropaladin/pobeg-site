import { mkdir, writeFile } from 'fs/promises'
import path from 'path'
import { db } from '@/lib/db'

// ─── Хранилище загружаемых медиафайлов ─────────────────────────────────────────
// Приоритет — Supabase Storage: файлы переживают редеплои на Render (диск там
// эфемерный), URL — прямая публичная ссылка на объект, никакого base64.
// Фолбэк — запись в public/<folder>/ (локальная разработка, песочница, а также
// Render без ключей: ссылка работает до первого пересоздания контейнера).
//
// Нужные env (добавить в Render → Environment):
//   SUPABASE_URL — напр. https://nljshahjkigjzahknvza.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY — service_role ключ проекта (Supabase → Settings → API)
// Допустим также NEXT_PUBLIC_SUPABASE_URL вместо SUPABASE_URL.

const BUCKET = 'lesson-media'

function supabaseBase(): string {
  const raw = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  return raw.replace(/\/+$/, '')
}

function serviceKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || ''
}

/** Настроено ли постоянное хранилище (Supabase Storage) */
export function supabaseStorageConfigured(): boolean {
  return Boolean(supabaseBase() && serviceKey())
}

// Бакет создаём один раз на процесс (публичный, для прямых ссылок на объекты)
let bucketReady: Promise<boolean> | null = null

function ensureBucket(base: string, key: string): Promise<boolean> {
  if (!bucketReady) {
    bucketReady = (async () => {
      try {
        const res = await fetch(`${base}/storage/v1/bucket`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: BUCKET, public: true, file_size_limit: 15728640 }),
        })
        // 200 — создан; 400/409 — уже существует
        return res.ok || res.status === 400 || res.status === 409
      } catch {
        return false
      }
    })()
    // При неудаче позволяем повторную попытку на следующей загрузке
    bucketReady.catch(() => {})
    bucketReady.then((ok) => {
      if (!ok) bucketReady = null
    })
  }
  return bucketReady
}

export interface SaveUploadOptions {
  buffer: Buffer
  /** Санитизированное имя файла с расширением (без временных префиксов) */
  filename: string
  /** MIME-тип файла (file.type из FormData) */
  contentType: string
  /** Подпапка: images | audio */
  folder: 'images' | 'audio'
}

export interface SavedUpload {
  url: string
  /** supabase — Storage; db — таблица media_files (Postgres); disk — uploads/ (раздаётся /api/media) */
  where: 'supabase' | 'db' | 'disk'
}

// ─── Медиа в БД (media_files): долговечный фолбэк без ключей Supabase ────────────
// Диск Render эфемерный — файл пропадал после редеплоя и /api/media отдавал 404
// («ни картинки, ни аудио»). Postgres (Supabase) переживает редеплои.

/** Лимит размера файла для хранения в БД (больше — только диск) */
const DB_MEDIA_LIMIT = 10 * 1024 * 1024

/** Записать байты в таблицу media_files по дисковому пути («audio/<имя>») */
export async function saveMediaToDb(objectPath: string, contentType: string, buffer: Buffer): Promise<boolean> {
  if (buffer.length > DB_MEDIA_LIMIT) return false
  try {
    await db.mediaFile.upsert({
      where: { path: objectPath },
      create: { path: objectPath, bytes: buffer, contentType: contentType || 'application/octet-stream', size: buffer.length },
      update: { bytes: buffer, contentType: contentType || 'application/octet-stream', size: buffer.length },
    })
    return true
  } catch {
    return false
  }
}

/** Прочитать байты из media_files (null — файла нет) */
export async function loadMediaFromDb(objectPath: string): Promise<{ bytes: Buffer; contentType: string; size: number } | null> {
  try {
    const row = await db.mediaFile.findUnique({ where: { path: objectPath } })
    if (!row) return null
    return { bytes: Buffer.from(row.bytes), contentType: row.contentType, size: row.size }
  } catch {
    return null
  }
}

/** Публичный URL объекта Supabase Storage */
function publicUrl(base: string, objectPath: string): string {
  return `${base}/storage/v1/object/public/${BUCKET}/${objectPath}`
}

/**
 * Проверяем, что публичная ссылка РЕАЛЬНО отдаёт файл: бакет мог быть создан
 * приватным, могли отвалиться права — тогда ссылка красивая, но браузер
 * получает 400/404 и «MP3 не заиграл». Гоняем GET прямо после загрузки.
 */
async function publicUrlWorks(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'GET', cache: 'no-store' })
    return res.ok
  } catch {
    return false
  }
}

/**
 * Сохраняет файл и возвращает публичный URL.
 * Сначала пробует Supabase Storage (с обязательной проверкой публичной ссылки —
 * приватный бакет не должен «молча» отдать битый URL); при любой ошибке
 * (нет ключей, сеть, бакет) — фолбэк на диск uploads/<folder>/, файл раздаётся
 * маршрутом /api/media/<folder>/<имя> (в production public/ на чтение новых
 * файлов не рассчитан — ссылки вида /audio/x.mp3 там 404).
 */
export async function saveUpload(opts: SaveUploadOptions): Promise<SavedUpload> {
  const base = supabaseBase()
  const key = serviceKey()

  if (base && key) {
    const ok = await ensureBucket(base, key)
    if (ok) {
      const objectPath = `${opts.folder}/${Date.now()}-${opts.filename}`
      try {
        const res = await fetch(`${base}/storage/v1/object/${BUCKET}/${objectPath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': opts.contentType || 'application/octet-stream',
            'x-upsert': 'true',
          },
          body: new Uint8Array(opts.buffer),
        })
        if (res.ok) {
          const url = publicUrl(base, objectPath)
          // Ссылка должна реально открываться (бакет мог оказаться приватным)
          if (await publicUrlWorks(url)) {
            return { url, where: 'supabase' }
          }
        }
        // 400 «Bucket already exists» из-за гонки — повтор бакета не нужен,
        // но загрузить объект можно: одна повторная попытка после задержки
        if (res.status >= 500 || res.status === 401 || res.status === 403) {
          throw new Error(`storage ${res.status}`)
        }
        // 4xx по объекту (имя/лимит) — пробуем ещё раз один раз с новым именем
        const retryPath = `${opts.folder}/${Date.now()}-r-${opts.filename}`
        const retry = await fetch(`${base}/storage/v1/object/${BUCKET}/${retryPath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': opts.contentType || 'application/octet-stream',
            'x-upsert': 'true',
          },
          body: new Uint8Array(opts.buffer),
        })
        if (retry.ok) {
          const url = publicUrl(base, retryPath)
          if (await publicUrlWorks(url)) {
            return { url, where: 'supabase' }
          }
        }
      } catch {
        // сеть/ключи — падаем в диск ниже
      }
    }
  }

  // ── Фолбэк 1: БД (media_files) — долговечно на Render без ключей Supabase ──
  const dir = path.join(process.cwd(), 'uploads', opts.folder)
  const filename = `${Date.now()}-${opts.filename}`
  const dbPath = `${opts.folder}/${filename}`
  if (await saveMediaToDb(dbPath, opts.contentType, opts.buffer)) {
    return { url: `/api/media/${opts.folder}/${encodeURIComponent(filename)}`, where: 'db' }
  }

  // ── Фолбэк 2: диск (uploads/) + публичная раздача через /api/media/... ──
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, filename), opts.buffer)
  return { url: `/api/media/${opts.folder}/${encodeURIComponent(filename)}`, where: 'disk' }
}

// ─── Медиа Глобального словаря: путь из САМОГО СЛОВА ──────────────────────────
// audio/vocabulary/hola.mp3 — детерминированный путь: то же слово перезаписывает
// свой файл (x-upsert), поэтому MP3 не дублируется в бакете при переиспользовании.

/** Имя объекта словаря из слова: «¿Qué tal?» → «que-tal» (буквы/цифры, строчные) */
export function vocabularySlug(word: string): string {
  const slug = word
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'slovo'
}

const VOCAB_AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac'])
const VOCAB_IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif'])

export function vocabularyMediaExtOk(kind: 'audio' | 'image', ext: string): boolean {
  return kind === 'audio' ? VOCAB_AUDIO_EXT.has(ext) : VOCAB_IMAGE_EXT.has(ext)
}

export interface SaveVocabularyOptions {
  buffer: Buffer
  /** Слово словаря — из него формируется путь объекта */
  word: string
  kind: 'audio' | 'image'
  /** Расширение с точкой, строчное («.mp3») */
  ext: string
  contentType: string
}

/**
 * Сохраняет MP3/картинку слова словаря в объект audio/vocabulary/<слово>.<ext>
 * (или images/vocabulary/…) с upsert: то же слово → тот же путь → перезапись,
 * никакого размножения файлов. Фолбэк — диск uploads/<folder>/ (как у saveUpload).
 */
export async function saveVocabularyMedia(opts: SaveVocabularyOptions): Promise<SavedUpload> {
  const slug = vocabularySlug(opts.word)
  const objectPath = `${opts.kind === 'audio' ? 'audio' : 'images'}/vocabulary/${slug}${opts.ext}`
  const base = supabaseBase()
  const key = serviceKey()

  if (base && key) {
    const ok = await ensureBucket(base, key)
    if (ok) {
      try {
        const res = await fetch(`${base}/storage/v1/object/${BUCKET}/${objectPath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': opts.contentType || 'application/octet-stream',
            'x-upsert': 'true',
          },
          body: new Uint8Array(opts.buffer),
        })
        if (res.ok) {
          const url = publicUrl(base, objectPath)
          if (await publicUrlWorks(url)) {
            return { url, where: 'supabase' }
          }
        }
      } catch {
        // сеть/ключи — фолбэк на диск ниже
      }
    }
  }

  // ── Фолбэк 1: БД (media_files) — путь и URL те же, что и у диска: то же слово
  // → тот же объект (upsert), при появлении ключей Supabase Storage перезапишет ──
  const folder = opts.kind === 'audio' ? 'audio' : 'images'
  const filename = `vocabulary-${slug}${opts.ext}`
  if (await saveMediaToDb(`${folder}/${filename}`, opts.contentType, opts.buffer)) {
    return { url: `/api/media/${folder}/${encodeURIComponent(filename)}`, where: 'db' }
  }

  // ── Фолбэк 2: диск, раздача через /api/media/<folder>/<name> ──
  const dir = path.join(process.cwd(), 'uploads', folder)
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, filename), opts.buffer)
  return { url: `/api/media/${folder}/${encodeURIComponent(filename)}`, where: 'disk' }
}
