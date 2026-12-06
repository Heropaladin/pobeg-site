import { NextRequest, NextResponse } from 'next/server'
import path from 'path'
import { requireContentGod } from '@/lib/server/god'
import { saveUpload, supabaseStorageConfigured } from '@/lib/server/storage'

// POST /api/images/upload — приём картинки (multipart/form-data, поле file).
// Файл уезжает в Supabase Storage (если заданы SUPABASE_URL и
// SUPABASE_SERVICE_ROLE_KEY) и возвращает ПРЯМОЙ публичный URL — переживает
// редеплои на Render. Без ключей — фолбэк на public/images/ (локальная работа).
// Отдаём публичный путь для поля imageUrl (карточки слов в блочном редакторе).
// Только god.

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'])
const MAX_BYTES = 5 * 1024 * 1024 // 5 МБ — картинки карточек компактные

// Транслитерируем «опасные» символы в имени, оставляем буквы/цифры/дефис
function sanitizeName(name: string): string {
  const base = name
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return base || 'image'
}

export async function POST(req: NextRequest) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  try {
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Файл не передан (поле file)' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Картинка больше 5 МБ' }, { status: 400 })
    }
    const ext = path.extname(file.name).toLowerCase()
    if (!IMAGE_EXT.has(ext)) {
      return NextResponse.json({ error: 'Нужна картинка: jpg, png, webp, gif, svg' }, { status: 400 })
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    const { url, where } = await saveUpload({
      buffer: bytes,
      filename: `${sanitizeName(path.basename(file.name, ext))}${ext}`,
      contentType: file.type || 'image/*',
      folder: 'images',
    })

    return NextResponse.json({ url, storage: where, permanent: where === 'supabase' || where === 'db' || supabaseStorageConfigured() })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить картинку' }, { status: 500 })
  }
}
