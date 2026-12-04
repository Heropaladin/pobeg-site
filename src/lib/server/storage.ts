import { mkdir, writeFile } from 'fs/promises'
import path from 'path'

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
  /** supabase — постоянное хранилище; disk — файл в public/ */
  where: 'supabase' | 'disk'
}

/** Публичный URL объекта Supabase Storage */
function publicUrl(base: string, objectPath: string): string {
  return `${base}/storage/v1/object/public/${BUCKET}/${objectPath}`
}

/**
 * Сохраняет файл и возвращает публичный URL.
 * Сначала пробует Supabase Storage; при любой ошибке (нет ключей, сеть,
 * бакет) — фолбэк на диск public/<folder>/, чтобы загрузка не ломалась.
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
          return { url: publicUrl(base, objectPath), where: 'supabase' }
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
          return { url: publicUrl(base, retryPath), where: 'supabase' }
        }
      } catch {
        // сеть/ключи — падаем в диск ниже
      }
    }
  }

  // ── Фолбэк: диск ──
  const dir = path.join(process.cwd(), 'public', opts.folder)
  await mkdir(dir, { recursive: true })
  const filename = `${Date.now()}-${opts.filename}`
  await writeFile(path.join(dir, filename), opts.buffer)
  return { url: `/${opts.folder}/${filename}`, where: 'disk' }
}
