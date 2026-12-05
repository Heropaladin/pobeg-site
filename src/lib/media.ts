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
