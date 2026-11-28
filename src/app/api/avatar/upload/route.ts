import { NextRequest, NextResponse } from 'next/server'
import { mkdir, readdir, stat, unlink, writeFile } from 'fs/promises'
import type { Dirent } from 'fs'
import path from 'path'
import { db } from '@/lib/db'

// POST /api/avatar/upload — приём своей аватарки (multipart/form-data, поле file).
// Сохраняем в public/avatars/custom/ и отдаём публичный путь для профиля
// (god-режим: «загрузить свою картинку и надеть её аватаром»).
// Большую картинку уменьшаем сами: sharp сжимает до 512×512 (вписать, без
// увеличения маленьких), EXIF-поворот учитывается. GIF не трогаем — сжатие
// сломало бы анимацию.
// GET  — список уже загруженных аватарок (свежие первыми).
// DELETE (?url=/avatars/custom/<имя>) — удалить свою аватарку.

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const MAX_BYTES = 10 * 1024 * 1024 // 10 МБ — всё, что больше, уменьшится само
const AVATAR_MAX_SIDE = 512 // итоговый размер аватарки (квадрат вписывается целиком)
const CUSTOM_PUBLIC_DIR = '/avatars/custom/' // публичный префикс пути аватарки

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
      return NextResponse.json({ error: 'Файл больше 10 МБ' }, { status: 400 })
    }
    const ext = path.extname(file.name).toLowerCase()
    if (!IMAGE_EXT.has(ext)) {
      return NextResponse.json({ error: 'Нужна картинка: png, jpg, webp или gif' }, { status: 400 })
    }

    const dir = customAvatarsDir()
    await mkdir(dir, { recursive: true })
    const filename = `custom-${Date.now()}-${sanitizeName(path.basename(file.name, ext))}${ext}`
    const bytes = Buffer.from(await file.arrayBuffer())

    // Автоуменьшение: картинка больше 512px по большей стороне — сжимаем на сервере
    // (учитываем EXIF-поворот, маленькие не растягиваем). GIF пропускаем: перекодировка
    // убила бы анимацию. Не удалось сжать (битый файл, sharp недоступен) — сохраняем как есть.
    let payload: Buffer<ArrayBufferLike> = bytes
    try {
      if (ext !== '.gif') {
        const sharp = (await import('sharp')).default
        const shrunk = await sharp(bytes)
          .rotate() // по EXIF
          .resize(AVATAR_MAX_SIDE, AVATAR_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
          .toBuffer()
        if (shrunk.length > 0 && shrunk.length < bytes.length) payload = shrunk
      }
    } catch {
      // остаётся оригинал
    }
    await writeFile(path.join(dir, filename), payload)

    // Base64-копия в БД: файл на диске пропадает при пересоздании контейнера/базы
    // («постоянно скидываются аватарки»), а из копии GET-список сам восстанавливает файл
    try {
      await db.customAvatar.upsert({
        where: { url: `/avatars/custom/${filename}` },
        create: { url: `/avatars/custom/${filename}`, imageData: `data:${ext === '.gif' ? 'image/gif' : 'image/png'};base64,${payload.toString('base64')}` },
        update: { imageData: `data:${ext === '.gif' ? 'image/gif' : 'image/png'};base64,${payload.toString('base64')}` },
      })
    } catch {
      // БД недоступна — файл всё равно сохранён на диске
    }

    // Размеры картинки пригодятся в подсказке после загрузки, но не критичны:
    // если sharp не смог распарсить файл — отдаём ответ без width/height.
    const out: { url: string; size: number; width?: number; height?: number } = {
      url: `/avatars/custom/${filename}`,
      size: payload.length,
    }
    try {
      const sharp = (await import('sharp')).default
      const meta = await sharp(payload).metadata()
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
  await mkdir(dir, { recursive: true }).catch(() => undefined)

  // Самовосстановление: файлы пропали (пересоздали контейнер/базу), а base64-копии
  // в БД живы — пишем файлы обратно, чтобы аватарки не «скидывались» на 404
  try {
    const copies = await db.customAvatar.findMany()
    for (const copy of copies) {
      const filename = copy.url.startsWith('/avatars/custom/') ? path.basename(copy.url) : ''
      if (!filename || !IMAGE_EXT.has(path.extname(filename).toLowerCase()) || !copy.imageData) continue
      const filePath = path.join(dir, filename)
      if (!path.resolve(filePath).startsWith(path.resolve(dir) + path.sep)) continue
      const exists = await stat(filePath).then(() => true).catch(() => false)
      if (exists) continue
      const m = /^data:[^;,]+;base64,(.+)$/.exec(copy.imageData)
      if (!m) continue
      const bytes = Buffer.from(m[1], 'base64')
      if (bytes.length === 0 || bytes.length > MAX_BYTES) continue
      await writeFile(filePath, bytes).catch(() => undefined)
    }
  } catch {
    // БД недоступна — отдаём что есть на диске
  }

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
    // Файла больше нет — убираем и base64-копию из БД, и товар с этой картинкой
    // (страховка: god-панель убирает его сама, но второй god-сеанс мог
    // пропустить публикацию — иначе в магазине остался бы мёртвый товар).
    try {
      await db.customAvatar.deleteMany({ where: { url: `${CUSTOM_PUBLIC_DIR}${filename}` } })
    } catch {
      // БД недоступна — файл всё равно удалён, это главное
    }
    try {
      await db.shopAvatar.deleteMany({ where: { url: `${CUSTOM_PUBLIC_DIR}${filename}` } })
    } catch {
      // БД недоступна — файл всё равно удалён, это главное
    }
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить аватарку' }, { status: 500 })
  }
}
