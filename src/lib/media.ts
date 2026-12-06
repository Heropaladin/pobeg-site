// ─── Загрузка медиа уроков в Supabase Storage (клиент) ─────────────────────────
// Правило эталона Gemini: при выборе файла картинка/аудио уезжают в Storage,
// в стейт блока сохраняется ПРЯМАЯ публичная ссылка (publicUrl) — файлы
// переживают перезагрузку страницы и редеплои Render. Никаких blob:-ссылок
// и никакого base64.
//
// Приоритет путей:
//  1) Клиентский Supabase SDK: supabase.storage.from(BUCKET).upload(...) +
//     getPublicUrl(...) — работает, если заданы NEXT_PUBLIC_SUPABASE_URL и
//     NEXT_PUBLIC_SUPABASE_ANON_KEY (бакет публичный).
//  2) Серверный эндпоинт /api/images/upload и /api/audio/upload (уже есть в
//     проекте, требует god-доступ): файл уезжает в тот же бакет сервисным
//     ключом и возвращает прямую публичную ссылку.
// Название бакета — ОДНА константа ниже (меняется в одном месте).

import { api } from './api'

/** Имя бакета Supabase Storage для медиа уроков (поменять здесь, если что) */
export const LESSON_MEDIA_BUCKET = 'lesson-media'

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

/** Доступен ли клиентский путь загрузки (нужны оба публичных env) */
export function clientStorageConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
}

export type MediaKind = 'image' | 'audio'

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|svg)$/i
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|webm|flac)$/i

/** Путь объекта в бакете: media/<папка>/<timestamp>-<имя> */
function objectPath(kind: MediaKind, filename: string): string {
  const safe = filename
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `media/${kind}/${Date.now()}-${safe || 'file'}`
}

// Клиент supabase-js создаётся лениво и один раз (нет env — нет и клиента)
let clientPromise: Promise<{
  upload: (path: string, file: File, opts: { contentType: string; cacheControl: string; upsert: boolean }) => Promise<{ error: { message: string } | null }>
}> | null = null

async function getClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const { createClient } = await import('@supabase/supabase-js')
      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
      const storage = supabase.storage.from(LESSON_MEDIA_BUCKET)
      return {
        upload: (path, file, opts) => storage.upload(path, file, opts) as unknown as Promise<{ error: { message: string } | null }>,
      }
    })()
  }
  return clientPromise
}

/** Публичная ссылка объекта бакета (эталон: getPublicUrl) */
function publicUrlOf(path: string): string {
  return `${SUPABASE_URL}/storage/v1/object/public/${LESSON_MEDIA_BUCKET}/${path}`
}

/** Проверяем, что публичная ссылка реально отдаёт файл (бакет мог быть приватным) */
async function publicUrlWorks(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' })
    return res.ok
  } catch {
    return false
  }
}

export interface UploadedMedia {
  /** Прямая публичная ссылка (её сохраняем в стейт блока и в JSONB) */
  url: string
  /** Путь объекта в бакете (справочно) */
  path: string
  /** Куда реально уехал файл */
  where: 'supabase' | 'server'
  /** false — файл в рантайм-хранилище сервера: живёт до редеплоя Render */
  permanent?: boolean
  /** Сверхлёгкая миниатюра (картинки словаря): для строк списков */
  thumbUrl?: string
}

/**
 * Загружает файл в Supabase Storage и возвращает публичную ссылку.
 * Клиентский SDK → при ошибке фолбэк на серверный god-эндпоинт (тот же бакет).
 */
export async function uploadLessonMedia(file: File, kind: MediaKind): Promise<UploadedMedia> {
  const looksImage = IMAGE_EXT.test(file.name) || file.type.startsWith('image/')
  const looksAudio = AUDIO_EXT.test(file.name) || file.type.startsWith('audio/')
  const resolvedKind: MediaKind = kind === 'image' || looksImage ? 'image' : looksAudio ? 'audio' : kind
  if (!looksImage && !looksAudio) {
    throw new Error(resolvedKind === 'image' ? 'Нужна картинка: jpg, png, webp, gif, svg' : 'Нужен аудиофайл: mp3, wav, ogg, m4a')
  }

  // ── 1) Клиентский Supabase SDK (publicUrl по эталону) ──
  if (clientStorageConfigured()) {
    const path = objectPath(resolvedKind, file.name)
    try {
      const client = await getClient()
      const { error } = await client.upload(path, file, {
        contentType: file.type || 'application/octet-stream',
        cacheControl: '3600',
        upsert: false,
      })
      const url = publicUrlOf(path)
      // Ссылка обязана открываться в браузере: приватный бакет отдаёт 400/404 —
      // считаем такую загрузку неудачей и уезжаем на серверный путь (тот же бакет,
      // service-ключ) или дальше на фолбэк, чтобы «динамик» гарантированно звучал
      if (!error && (await publicUrlWorks(url))) {
        return { url, path, where: 'supabase' }
      }
      // 403/4xx бакета или битая ссылка — не ломаем загрузку, пробуем серверный путь
    } catch {
      // сеть/ключи — пробуем серверный путь
    }
  }

  // ── 2) Серверный эндпоинт проекта (service_role, тот же бакет) ──
  const uploaded = resolvedKind === 'image' ? await api.uploadImage(file) : await api.uploadAudio(file)
  return { url: uploaded.url, path: uploaded.url, where: 'server', permanent: uploaded.permanent }
}

// ─── Медиа Глобального словаря ────────────────────────────────────────────────
// Путь объекта строится из САМОГО СЛОВА (audio/vocabulary/hola.mp3): повторная
// загрузка того же слова перезаписывает файл (upsert) — дубликатов в бакете нет,
// а в урок уходит только публичная ссылка (audio_url).

const VOCAB_AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac)$/i
const VOCAB_IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i

/** Имя объекта словаря из слова: «¿Qué tal?» → «que-tal» (как на сервере) */
function vocabularySlug(word: string): string {
  const slug = word
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'slovo'
}

/**
 * Загружает MP3/картинку слова словаря:
 *  1) клиентский SDK → audio/vocabulary/<слово>.<ext> (upsert: true) + getPublicUrl;
 *  2) фолбэк — /api/vocabulary/upload (service_role, тот же путь/бакет).
 *
 * Картинки перед загрузкой сжимаются прямо в браузере (canvas → WebP): display
 * ≤ ~15 КБ для крупного показа и thumb ≤ ~6 КБ для строк списков — тяжёлые
 * кадры с телефона (5 МБ) грузились в тренировке слишком долго.
 */
export async function uploadVocabularyMedia(
  file: File,
  word: string,
  kind: MediaKind,
  opts?: { /** Суффикс имени объекта (thumb: '.thumb') — чтобы не перезаписать display */
    filenameSuffix?: string },
): Promise<UploadedMedia> {
  const looksAudio = AUDIO_EXT.test(file.name) || file.type.startsWith('audio/')
  const looksImage = IMAGE_EXT.test(file.name) || file.type.startsWith('image/')
  const resolvedKind: MediaKind = kind === 'image' || looksImage ? 'image' : looksAudio ? 'audio' : kind
  if (!looksImage && !looksAudio) {
    throw new Error(resolvedKind === 'image' ? 'Нужна картинка: jpg, png, webp, gif' : 'Нужен аудиофайл: mp3, wav, ogg, m4a')
  }

  const extMatch = VOCAB_AUDIO_EXT.exec(file.name) ?? VOCAB_IMAGE_EXT.exec(file.name)
  const ext = (extMatch?.[0] ?? (resolvedKind === 'audio' ? '.mp3' : '.jpg')).toLowerCase()

  // ── Сжатие картинок в браузере: display ≤ ~15 КБ (640px) + thumb ≤ ~6 КБ ──
  // Не получилось (старый браузер/битый кадр) — грузим исходник как есть
  let payload: Blob = file
  let payloadExt = ext
  let payloadType = file.type || 'application/octet-stream'
  let thumbBlob: Blob | null = null
  if (resolvedKind === 'image') {
    const compressed = await compressImageInBrowser(file)
    if (compressed) {
      payload = compressed.display
      payloadExt = '.webp'
      payloadType = 'image/webp'
      thumbBlob = compressed.thumb
    }
  }

  const suffix = opts?.filenameSuffix ?? ''
  const path = `${resolvedKind === 'audio' ? 'audio' : 'images'}/vocabulary/${vocabularySlug(word + suffix)}${payloadExt}`
  const payloadName = `${vocabularySlug(word + suffix)}${payloadExt}`
  const payloadFile = new File([payload], payloadName, { type: payloadType })

  // ── 1) Клиентский Supabase SDK (путь из слова, upsert перезаписывает файл) ──
  if (clientStorageConfigured()) {
    try {
      const client = await getClient()
      const { error } = await client.upload(path, payloadFile, {
        contentType: payloadType,
        cacheControl: '3600',
        upsert: true,
      })
      const url = publicUrlOf(path)
      if (!error && (await publicUrlWorks(url))) {
        // Миниатюра — вторым объектом images/vocabulary/<слово>-thumb.webp
        // (не критично: нет миниатюры → списки покажут display, он тоже ≤15 КБ)
        let thumbUrl: string | undefined
        if (thumbBlob) {
          try {
            const thumbPath = `images/vocabulary/${vocabularySlug(word + '.thumb')}.webp`
            const thumbFile = new File([thumbBlob], `${vocabularySlug(word + '.thumb')}.webp`, { type: 'image/webp' })
            const thumbError = await (await getClient()).upload(thumbPath, thumbFile, {
              contentType: 'image/webp',
              cacheControl: '3600',
              upsert: true,
            })
            if (!thumbError.error && (await publicUrlWorks(publicUrlOf(thumbPath)))) {
              thumbUrl = publicUrlOf(thumbPath)
            }
          } catch {
            // миниатюра не удалась — не ломаем основную загрузку
          }
        }
        return { url, path, where: 'supabase', thumbUrl }
      }
    } catch {
      // сеть/ключи — пробуем серверный путь
    }
  }

  // Миниатюра для серверного пути: слово с суффиксом «.thumb» → отдельный объект
  // (маршрут строит путь из слова: images/vocabulary-<слово>-thumb.webp)
  const uploadThumbServer = async (): Promise<string | undefined> => {
    if (!thumbBlob) return undefined
    try {
      const thumbName = `${vocabularySlug(word + '.thumb')}.webp`
      const form = new FormData()
      form.append('file', new File([thumbBlob], thumbName, { type: 'image/webp' }))
      form.append('word', `${word}.thumb`)
      form.append('kind', 'image')
      const thumbRes = await fetch('/api/vocabulary/upload', {
        method: 'POST',
        body: form,
        headers: api.godAuthHeaders(),
      })
      const thumbData: unknown = await thumbRes.json().catch(() => ({}))
      if (thumbRes.ok) return (thumbData as { url?: string }).url
    } catch {
      return undefined
    }
    return undefined
  }

  // ── 2) Серверный эндпоинт словаря (service_role, тот же путь) ──
  const form = new FormData()
  form.append('file', payloadFile)
  form.append('word', word)
  form.append('kind', resolvedKind)
  const res = await fetch('/api/vocabulary/upload', {
    method: 'POST',
    body: form,
    headers: api.godAuthHeaders(),
  })
  const data: unknown = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = (data as { error?: string })?.error || `Ошибка ${res.status}`
    throw new Error(msg)
  }
  const uploaded = data as { url: string; storage?: string; permanent?: boolean }
  const thumbUrl = await uploadThumbServer()
  return { url: uploaded.url, path: uploaded.url, where: 'server', permanent: uploaded.permanent, thumbUrl }
}

/**
 * Сжимает картинку в браузере (canvas → WebP): display ≤ ~15 КБ (ширина ≤ 640)
 * и thumb ≤ ~6 КБ (ширина ≤ 200). null — браузер не умеет (старый Safari и т.п.).
 */
async function compressImageInBrowser(file: File): Promise<{ display: Blob; thumb: Blob } | null> {
  try {
    if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') return null
    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      bitmap = await createImageBitmap(file)
    }
    const qualities = [0.72, 0.6, 0.5, 0.4, 0.3]
    const encode = async (maxWidth: number, maxBytes: number): Promise<Blob | null> => {
      let best: Blob | null = null
      let width = Math.min(bitmap.width, maxWidth)
      for (let round = 0; round < 4; round++) {
        const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width))
        for (const q of qualities) {
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) return best
          ctx.drawImage(bitmap, 0, 0, width, height)
          const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', q))
          if (!blob) continue
          if (!best || blob.size < best.size) best = blob
          if (blob.size <= maxBytes) return best
        }
        width = Math.round(width * 0.8)
        if (width < 120) break
      }
      return best
    }
    const [display, thumb] = await Promise.all([encode(640, 15 * 1024), encode(200, 6 * 1024)])
    bitmap.close()
    if (!display) return null
    return thumb ? { display, thumb } : { display, thumb: display }
  } catch {
    return null
  }
}
