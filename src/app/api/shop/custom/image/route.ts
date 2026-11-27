import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'fs/promises'
import path from 'path'
import { db } from '@/lib/db'

// GET /api/shop/custom/image?id=… — base64-копия картинки аватарки из БД.
// Нужна клиенту для защитного бэкапа купленных аватарок: после сброса базы
// (деплой) файлы public/ пропадают, и картинку восстанавливаем из localStorage.
// Если товар был опубликован до появления копий (imageData пуст), копию снимаем
// с файла на диске прямо здесь и сразу вписываем в строку товара — последующие
// запросы уже берут её из БД.

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const CUSTOM_PREFIX = '/avatars/custom/'

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!id) {
    return NextResponse.json({ error: 'Укажите id' }, { status: 400 })
  }
  try {
    const item = await db.shopAvatar.findUnique({ where: { id } })
    if (!item) return NextResponse.json({ dataUrl: '' })
    if (item.imageData) return NextResponse.json({ dataUrl: item.imageData })

    // Копии в БД нет — снимаем с файла (для товаров, опубликованных раньше)
    const filename = path.basename(item.url)
    if (!item.url.startsWith(CUSTOM_PREFIX) || !filename || !IMAGE_EXT.has(path.extname(filename).toLowerCase())) {
      return NextResponse.json({ dataUrl: '' })
    }
    const dir = path.join(process.cwd(), 'public', 'avatars', 'custom')
    let dataUrl = ''
    try {
      const bytes = await readFile(path.join(dir, filename))
      const mime = filename.endsWith('.png')
        ? 'image/png'
        : filename.endsWith('.webp')
          ? 'image/webp'
          : filename.endsWith('.gif')
            ? 'image/gif'
            : 'image/jpeg'
      dataUrl = `data:${mime};base64,${bytes.toString('base64')}`
    } catch {
      return NextResponse.json({ dataUrl: '' })
    }
    try {
      await db.shopAvatar.update({ where: { id }, data: { imageData: dataUrl } })
    } catch {
      // не удалось вписать копию в БД — всё равно отдаём клиенту
    }
    return NextResponse.json({ dataUrl })
  } catch {
    return NextResponse.json({ dataUrl: '' })
  }
}
