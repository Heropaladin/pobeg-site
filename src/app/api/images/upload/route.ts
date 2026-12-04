import { NextRequest, NextResponse } from 'next/server'
import { mkdir, writeFile } from 'fs/promises'
import path from 'path'
import { requireContentGod } from '@/lib/server/god'

// POST /api/images/upload — приём картинки (multipart/form-data, поле file).
// Сохраняем в public/images/ и отдаём публичный путь для поля imageUrl
// (карточки слов в блочном редакторе и т.п.). Только god.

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

    const dir = path.join(process.cwd(), 'public', 'images')
    await mkdir(dir, { recursive: true })
    const filename = `${Date.now()}-${sanitizeName(path.basename(file.name, ext))}${ext}`
    const bytes = Buffer.from(await file.arrayBuffer())
    await writeFile(path.join(dir, filename), bytes)

    return NextResponse.json({ url: `/images/${filename}` })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить картинку' }, { status: 500 })
  }
}
