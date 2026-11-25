import { NextRequest, NextResponse } from 'next/server'
import { mkdir, readdir, stat, unlink, writeFile } from 'fs/promises'
import type { Dirent } from 'fs'
import path from 'path'

// POST /api/avatar/upload — приём своей аватарки (multipart/form-data, поле file).
// Сохраняем в public/avatars/custom/ и отдаём публичный путь для профиля
// (god-режим: «загрузить свою картинку и надеть её аватаром»).
// GET  — список уже загруженных аватарок (свежие первыми).
// DELETE (?url=/avatars/custom/<имя>) — удалить свою аватарку.

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const MAX_BYTES = 3 * 1024 * 1024 // 3 МБ — аватарке большего не нужно

// Одна запись в списке аватарок (совпадает с ответом GET)
interface CustomAvatar {
  url: string
  size: number
  mtime: string
}

// Транслитерируем «опасные» символы в имени, оставляем буквы/цифры/дефис
function sanitizeName(name: string): string {
  const base = name
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return base || 'avatar'
}

function customAvatarsDir(): string {
  return path.join(process.cwd(), 'public', 'avatars', 'custom')
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Файл не передан (поле file)' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Файл больше 3 МБ' }, { status: 400 })
    }
    const ext = path.extname(file.name).toLowerCase()
    if (!IMAGE_EXT.has(ext)) {
      return NextResponse.json({ error: 'Нужна картинка: png, jpg, webp или gif' }, { status: 400 })
    }

    const dir = customAvatarsDir()
    await mkdir(dir, { recursive: true })
    const filename = `custom-${Date.now()}-${sanitizeName(path.basename(file.name, ext))}${ext}`
    const bytes = Buffer.from(await file.arrayBuffer())
    await writeFile(path.join(dir, filename), bytes)

    // Размеры картинки пригодятся в подсказке после загрузки, но не критичны:
    // если sharp не смог распарсить файл — отдаём ответ без width/height.
    const out: { url: string; size: number; width?: number; height?: number } = {
      url: `/avatars/custom/${filename}`,
      size: bytes.length,
    }
    try {
      const sharp = (await import('sharp')).default
      const meta = await sharp(bytes).metadata()
      if (typeof meta.width === 'number') out.width = meta.width
      if (typeof meta.height === 'number') out.height = meta.height
    } catch {
      // размеры недоступны — не критично
    }

    return NextResponse.json(out)
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить аватарку' }, { status: 500 })
  }
}

export async function GET() {
  const dir = customAvatarsDir()
  let entries: Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    // Папки ещё нет — ни одной аватарки не загружено
    return NextResponse.json({ avatars: [] as CustomAvatar[] })
  }

  const avatars = (
    await Promise.all(
      entries
        .filter((e) => e.isFile() && IMAGE_EXT.has(path.extname(e.name).toLowerCase()))
        .map(async (e): Promise<CustomAvatar | null> => {
          const st = await stat(path.join(dir, e.name)).catch(() => null)
          if (!st) return null
          return {
            url: `/avatars/custom/${e.name}`,
            size: st.size,
            mtime: st.mtime.toISOString(),
          }
        }),
    )
  ).filter((a): a is CustomAvatar => a !== null)

  // Свежие первыми (ISO-строки сортируются лексикографически верно)
  avatars.sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0))
  return NextResponse.json({ avatars })
}

export async function DELETE(req: NextRequest) {
  try {
    const raw = req.nextUrl.searchParams.get('url') ?? ''
    // Защита от path traversal: допускаем только пути нашей папки, работаем
    // с базовым именем файла и проверяем, что итоговый путь не выйдет наружу.
    const filename = raw.startsWith('/avatars/custom/') ? path.basename(raw) : ''
    if (!filename || !IMAGE_EXT.has(path.extname(filename).toLowerCase())) {
      return NextResponse.json({ error: 'Некорректный url аватарки' }, { status: 400 })
    }
    const dir = customAvatarsDir()
    const filePath = path.join(dir, filename)
    if (!path.resolve(filePath).startsWith(path.resolve(dir) + path.sep)) {
      return NextResponse.json({ error: 'Некорректный url аватарки' }, { status: 400 })
    }

    try {
      await unlink(filePath)
    } catch (err) {
      // Файла уже нет — удалять нечего, считаем успехом; остальное — наружу
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err
    }
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить аватарку' }, { status: 500 })
  }
}
