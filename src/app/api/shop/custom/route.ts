import { NextRequest, NextResponse } from 'next/server'
import { readFile, stat } from 'fs/promises'
import path from 'path'
import { db } from '@/lib/db'

// ─── Кастомные аватарки в магазине (god-режим) ────────────────────────────────
// God публикует загруженную картинку из public/avatars/custom/ как товар магазина
// с ценой в XP: другие игроки покупают её и носят как обычный аватар-картинку.
// При публикации в БД кладётся base64-копия картинки (imageData): после сброса
// базы (деплой) файлы public/ пропадают вместе с пакетом, и купившие игроки
// восстанавливают товар и картинку из своего клиентского бэкапа.
// GET    — список опубликованных (для вкладки «Аватары» в магазине);
// POST   — опубликовать { url, name?, price? };
// PATCH  — править цену/название { id, name?, price? };
// DELETE — убрать из магазина ?id=… (файл картинки не удаляется — купившие
//          продолжают носить аватар).

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const CUSTOM_PREFIX = '/avatars/custom/'

function clampPrice(v: unknown): number {
  const n = Math.floor(Number(v) || 0)
  return Math.max(1, Math.min(1_000_000, n))
}

function clampName(v: unknown): string {
  return String(v ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 40)
}

// Проверить, что url — картинка из нашей папки (защита от path traversal) и файл жив
async function validateCustomUrl(raw: string): Promise<string | null> {
  if (!raw.startsWith(CUSTOM_PREFIX)) return null
  const filename = path.basename(raw)
  if (!filename || !IMAGE_EXT.has(path.extname(filename).toLowerCase())) return null
  const dir = path.join(process.cwd(), 'public', 'avatars', 'custom')
  const filePath = path.join(dir, filename)
  if (!path.resolve(filePath).startsWith(path.resolve(dir) + path.sep)) return null
  try {
    const st = await stat(filePath)
    return st.isFile() ? `${CUSTOM_PREFIX}${filename}` : null
  } catch {
    return null
  }
}

// base64-копия картинки из public/avatars/custom/ (data URL) для хранения в БД.
// Не удалось прочитать файл — возвращаем пустую строку: товар публикуется без
// копии, восстановление картинки тогда невозможно (не критично).
async function readImageDataUrl(raw: string): Promise<string> {
  const url = await validateCustomUrl(raw)
  if (!url) return ''
  const filename = path.basename(url)
  try {
    const dir = path.join(process.cwd(), 'public', 'avatars', 'custom')
    const bytes = await readFile(path.join(dir, filename))
    const mime = filename.endsWith('.png')
      ? 'image/png'
      : filename.endsWith('.webp')
        ? 'image/webp'
        : filename.endsWith('.gif')
          ? 'image/gif'
          : 'image/jpeg'
    return `data:${mime};base64,${bytes.toString('base64')}`
  } catch {
    return ''
  }
}

export async function GET() {
  try {
    const items = await db.shopAvatar.findMany({ orderBy: { createdAt: 'desc' } })
    return NextResponse.json({
      items: items.map((s) => ({ id: s.id, url: s.url, name: s.name, price: s.price })),
    })
  } catch {
    return NextResponse.json({ items: [] })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const url = await validateCustomUrl(String(body.url ?? ''))
    if (!url) {
      return NextResponse.json({ error: 'Нужна загруженная картинка из «Своих аватарок» (путь /avatars/custom/)' }, { status: 400 })
    }
    const name = clampName(body.name) || 'Кастомный аватар'
    const price = clampPrice(body.price)
    const imageData = await readImageDataUrl(url)
    const existing = await db.shopAvatar.findUnique({ where: { url } })
    const item = existing
      ? await db.shopAvatar.update({ where: { url }, data: { name, price, ...(imageData ? { imageData } : {}) } })
      : await db.shopAvatar.create({ data: { url, name, price, imageData } })
    return NextResponse.json({ item: { id: item.id, url: item.url, name: item.name, price: item.price } })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось опубликовать аватарку' },
      { status: 400 },
    )
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const id = String(body.id ?? '')
    if (!id) return NextResponse.json({ error: 'id обязателен' }, { status: 400 })
    const data: { name?: string; price?: number } = {}
    if (body.name !== undefined) data.name = clampName(body.name) || 'Кастомный аватар'
    if (body.price !== undefined) data.price = clampPrice(body.price)
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Нет полей для правки' }, { status: 400 })
    }
    const item = await db.shopAvatar.update({ where: { id }, data })
    return NextResponse.json({ item: { id: item.id, url: item.url, name: item.name, price: item.price } })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось изменить аватарку' },
      { status: 400 },
    )
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id') ?? ''
    if (!id) return NextResponse.json({ error: 'Укажите id' }, { status: 400 })
    // deleteMany вместо delete: товара может уже не быть — файл аватарки удалили
    // с другого сеанса, и сервер сам убрал его из магазина. Тогда повторный
    // «Убрать» не должен ронять клиент ошибкой — считаем успехом (идемпотентность).
    const res = await db.shopAvatar.deleteMany({ where: { id } })
    return NextResponse.json({ ok: true, removed: res.count })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось убрать аватарку из магазина' },
      { status: 400 },
    )
  }
}
