import { NextRequest, NextResponse } from 'next/server'
import { readFile, stat } from 'fs/promises'
import path from 'path'
import { loadMediaFromDb } from '@/lib/server/storage'

// GET /api/media/<folder>/<name> — публичная раздача загруженных файлов уроков.
// Порядок: рантайм-хранилище uploads/ → легаси public/ → БД (media_files).
// Фолбэки пишутся в РАНТАЙМЕ, а в production Next.js не раздаёт файлы, появившиеся
// в public/ после сборки — раньше такие ссылки (/audio/x.mp3) отдавали 404 и
// «MP3 не заиграл». Диск Render эфемерный — файл после редеплоя пропадал; теперь
// недостающий файл добирается из БД (записан saveUpload/saveVocabularyMedia без
// ключей Supabase). Маршрут ПУБЛИЧНЫЙ: браузер грузит <audio>/<img> без god-заголовков.

const FOLDERS = new Set(['audio', 'images'])
// Имя файла: буквы/цифры любого алфавита (sanitizeName сохраняет кириллицу),
// пробел, точка, дефис, подчёркивание. «..» и слэши исключены — путь закрыт.
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,150}$/u

const CONTENT_TYPE: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
  '.flac': 'audio/flac',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ folder: string; name: string }> },
) {
  const { folder, name: rawName } = await params

  if (!FOLDERS.has(folder)) {
    return NextResponse.json({ error: 'Неизвестная папка' }, { status: 400 })
  }
  // Next может отдать параметр как закодированным (%20), так и декодированным:
  // пробуем декодировать, при ошибке (сырой «%») используем как есть
  let name = rawName
  try {
    name = decodeURIComponent(rawName)
  } catch {
    // оставляем как есть
  }
  if (!NAME_RE.test(name) || name.includes('..') || name.includes('/') || name.includes('\\')) {
    return NextResponse.json({ error: 'Плохое имя файла' }, { status: 400 })
  }

  const ext = path.extname(name).toLowerCase()
  const contentType = CONTENT_TYPE[ext]
  if (!contentType) {
    return NextResponse.json({ error: 'Неизвестный формат файла' }, { status: 400 })
  }

  // Сначала рантайм-хранилище uploads/, затем легаси public/
  const candidates = [
    path.join(process.cwd(), 'uploads', folder, name),
    path.join(process.cwd(), 'public', folder, name),
  ]
  for (const candidate of candidates) {
    try {
      const info = await stat(candidate)
      if (!info.isFile()) continue
      const data = await readFile(candidate)
      return new NextResponse(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(info.size),
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Accept-Ranges': 'none',
        },
      })
    } catch {
      // файла нет в этом месте — пробуем следующее
    }
  }

  // Последний источник — БД (media_files): файл пережил редеплои и записан без ключей Supabase
  const fromDb = await loadMediaFromDb(`${folder}/${name}`)
  if (fromDb && fromDb.bytes.length > 0) {
    return new NextResponse(new Uint8Array(fromDb.bytes), {
      status: 200,
      headers: {
        'Content-Type': fromDb.contentType || contentType,
        'Content-Length': String(fromDb.bytes.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Accept-Ranges': 'none',
      },
    })
  }

  return NextResponse.json({ error: 'Файл не найден' }, { status: 404 })
}
