import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'
import { saveVocabularyMedia, loadMediaFromDb } from '@/lib/server/storage'
import { compressVocabularyImage } from '@/lib/server/image-compress'

export const runtime = 'nodejs'

// ─── Пересжатие картинок словаря (god-режим) ──────────────────────────────────
// POST /api/vocabulary/compress-images — все слова с картинкой получают лёгкие
// WebP-варианты: display ≤ ~15 КБ (640px, показ после ответа в «ГалИНКИ») и
// thumb ≤ ~6 КБ (200px, миниатюры списков). Старые тяжёлые кадры (100–300 КБ
// с Pixabay) грузились слишком долго.
//
// Байты берём по сохранённому image_url: относительный /api/media/... — из
// media_files/диска, абсолютный (Supabase Storage) — по HTTP. Результат
// сохраняется детерминированными путями images/vocabulary/<слово>.webp и
// <слово>.thumb.webp (upsert), imageUrl/imageThumbUrl обновляются в БД.
// Повторный запуск безопасен: уже сжатые (webp + thumb) слова пропускаются.

/** Скачать исходные байты картинки по сохранённой ссылке */
async function loadImageBytes(url: string, origin: string): Promise<Buffer | null> {
  try {
    if (url.startsWith('/')) {
      // /api/media/images/<имя> → БД (media_files), туда же пишут фолбэки
      const decoded = decodeURIComponent(url)
      const m = decoded.match(/^\/api\/media\/(audio|images)\/(.+)$/)
      if (m) {
        const fromDb = await loadMediaFromDb(`${m[1]}/${m[2]}`)
        if (fromDb && fromDb.bytes.length > 0) return fromDb.bytes
      }
      return null
    }
    const target = /^https?:\/\//.test(url) ? url : new URL(url, origin).toString()
    const res = await fetch(target, { signal: AbortSignal.timeout(20000), cache: 'no-store' })
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  try {
    const words = await db.vocabulary.findMany({
      where: { imageUrl: { not: '' } },
      select: { id: true, word: true, imageUrl: true, imageThumbUrl: true },
      orderBy: { word: 'asc' },
    })

    let updated = 0
    let skipped = 0
    let failed = 0
    const errors: string[] = []

    for (const w of words) {
      try {
        // Уже сжато (display .webp + thumb есть) — повторный запуск не тратит время
        if (w.imageThumbUrl && w.imageUrl.toLowerCase().endsWith('.webp')) {
          skipped++
          continue
        }
        const bytes = await loadImageBytes(w.imageUrl, req.nextUrl.origin)
        if (!bytes || bytes.length < 1200) {
          failed++
          errors.push(`«${w.word}»: исходный файл недоступен`)
          continue
        }
        const { display, thumb } = await compressVocabularyImage(bytes)
        if (display.length === 0) {
          failed++
          errors.push(`«${w.word}»: не удалось обработать картинку`)
          continue
        }
        const savedDisplay = await saveVocabularyMedia({
          buffer: display,
          word: w.word,
          kind: 'image',
          ext: '.webp',
          contentType: 'image/webp',
        })
        let thumbUrl = ''
        if (thumb.length > 0) {
          const savedThumb = await saveVocabularyMedia({
            buffer: thumb,
            word: w.word,
            kind: 'image',
            ext: '.thumb.webp',
            contentType: 'image/webp',
          })
          thumbUrl = savedThumb.url
        }
        await db.vocabulary.update({
          where: { id: w.id },
          data: { imageUrl: savedDisplay.url, imageThumbUrl: thumbUrl },
        })
        updated++
      } catch (e) {
        failed++
        errors.push(`«${w.word}»: ${e instanceof Error ? e.message : 'ошибка сжатия'}`)
      }
    }

    return NextResponse.json({ total: words.length, updated, skipped, failed, errors: errors.slice(0, 10) })
  } catch {
    return NextResponse.json({ error: 'Не удалось пересжать картинки' }, { status: 500 })
  }
}
