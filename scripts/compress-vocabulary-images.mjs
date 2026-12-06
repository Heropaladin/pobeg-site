// ─── Бэкфилл: пересжатие картинок словаря в лёгкие WebP ────────────────────────
// Запуск (из корня проекта): env -u DATABASE_URL -u DIRECT_URL node --env-file=.env scripts/compress-vocabulary-images.mjs
//
// Для каждого слова vocabulary с image_url: грузим исходные байты (media_files,
// диск или HTTP для абсолютных Supabase-ссылок), сжимаем sharp'ом в display
// (≤ ~15 КБ, ширина ≤ 640px) и thumb (≤ ~6 КБ, ширина ≤ 200px), пишем оба файла
// в media_files детерминированными путями images/vocabulary-<слово>.webp и
// images/vocabulary-<слово>.thumb.webp, обновляем image_url/image_thumb_url.
// Повторный запуск безопасен: слова с webp + thumb пропускаются.
// Тот же алгоритм использует god-маршрут POST /api/vocabulary/compress-images —
// этот скрипт нужен для разового запуска из песочницы без god-пароля.

import { PrismaClient } from '@prisma/client'
import sharp from 'sharp'

const db = new PrismaClient()

const DISPLAY = { maxWidth: 640, maxBytes: 15 * 1024 }
const THUMB = { maxWidth: 200, maxBytes: 6 * 1024 }

const qualities = [72, 60, 50, 40, 32]

async function encodeWebpToLimit(input, maxWidth, maxBytes) {
  let best = null
  let width = maxWidth
  for (let round = 0; round < 4; round++) {
    for (const q of qualities) {
      try {
        const out = await sharp(input)
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: q, effort: 4 })
          .toBuffer()
        if (!best || out.length < best.length) best = out
        if (out.length <= maxBytes) return out
      } catch {
        // битый кадр — пробуем следующее качество
      }
    }
    width = Math.round(width * 0.8)
    if (width < 120) break
  }
  return best
}

/** Имя объекта словаря из слова — та же нормализация, что saveVocabularyMedia */
function vocabularySlug(word) {
  const slug = word
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'slovo'
}

/** Исходные байты картинки: media_files/диск для /api/media/..., HTTP для абсолютных ссылок */
async function loadImageBytes(url) {
  try {
    if (url.startsWith('/')) {
      const decoded = decodeURIComponent(url)
      const m = decoded.match(/^\/api\/media\/(audio|images)\/(.+)$/)
      if (!m) return null
      const fromDb = await db.mediaFile.findUnique({ where: { path: `${m[1]}/${m[2]}` } })
      if (fromDb) return Buffer.from(fromDb.bytes)
      // файла нет в БД — пробуем диск (uploads/)
      const { readFile } = await import('node:fs/promises')
      const { join } = await import('node:path')
      for (const base of ['uploads', 'public']) {
        try {
          return await readFile(join(process.cwd(), base, m[1], m[2]))
        } catch {
          // не в этом месте
        }
      }
      return null
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

async function saveToDb(objectPath, buffer) {
  await db.mediaFile.upsert({
    where: { path: objectPath },
    create: { path: objectPath, bytes: buffer, contentType: 'image/webp', size: buffer.length },
    update: { bytes: buffer, contentType: 'image/webp', size: buffer.length },
  })
}

const words = await db.vocabulary.findMany({
  where: { imageUrl: { not: '' } },
  select: { id: true, word: true, imageUrl: true, imageThumbUrl: true },
  orderBy: { word: 'asc' },
})

console.log(`Слов с картинками: ${words.length}`)
let updated = 0
let skipped = 0
let failed = 0

for (const w of words) {
  try {
    if (w.imageThumbUrl && w.imageUrl.toLowerCase().endsWith('.webp')) {
      skipped++
      continue
    }
    const bytes = await loadImageBytes(w.imageUrl)
    if (!bytes || bytes.length < 1200) {
      failed++
      console.log(`  ✗ «${w.word}»: исходник недоступен (${w.imageUrl.slice(0, 60)}…)`)
      continue
    }
    const display = await encodeWebpToLimit(bytes, DISPLAY.maxWidth, DISPLAY.maxBytes)
    const thumb = await encodeWebpToLimit(bytes, THUMB.maxWidth, THUMB.maxBytes)
    if (!display) {
      failed++
      console.log(`  ✗ «${w.word}»: sharp не справился`)
      continue
    }
    const slug = vocabularySlug(w.word)
    const displayPath = `images/vocabulary-${slug}.webp`
    const thumbPath = `images/vocabulary-${slug}.thumb.webp`
    await saveToDb(displayPath, display)
    let thumbUrl = ''
    if (thumb) {
      await saveToDb(thumbPath, thumb)
      thumbUrl = `/api/media/images/${encodeURIComponent(`vocabulary-${slug}.thumb.webp`)}`
    }
    const displayUrl = `/api/media/images/${encodeURIComponent(`vocabulary-${slug}.webp`)}`
    await db.vocabulary.update({
      where: { id: w.id },
      data: { imageUrl: displayUrl, imageThumbUrl: thumbUrl },
    })
    updated++
    console.log(`  ✓ «${w.word}»: ${(bytes.length / 1024).toFixed(0)} КБ → ${(display.length / 1024).toFixed(1)} КБ + thumb ${(thumb ? thumb.length / 1024 : 0).toFixed(1)} КБ`)
  } catch (e) {
    failed++
    console.log(`  ✗ «${w.word}»: ${e.message}`)
  }
}

console.log(`Итог: сжато ${updated}, пропущено ${skipped}, ошибок ${failed}`)
await db.$disconnect()
