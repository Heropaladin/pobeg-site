import { NextRequest, NextResponse } from 'next/server'
import { mkdir, writeFile } from 'fs/promises'
import path from 'path'
import { requireContentGod } from '@/lib/server/god'

// POST /api/audio/upload — приём аудиофайла (multipart/form-data, поле file).
// Сохраняем в public/audio/ и отдаём публичный путь для поля audioUrl
// (у слов и вопросов — «свой звук вместо синтеза речи»). Только god.

const AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.webm', '.flac'])
const MAX_BYTES = 15 * 1024 * 1024 // 15 МБ — с запасом для длинных предложений

// Транслитерируем «опасные» символы в имени, оставляем буквы/цифры/дефис
function sanitizeName(name: string): string {
  const base = name
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return base || 'audio'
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
      return NextResponse.json({ error: 'Файл больше 15 МБ' }, { status: 400 })
    }
    const ext = path.extname(file.name).toLowerCase()
    if (!AUDIO_EXT.has(ext)) {
      return NextResponse.json({ error: 'Нужен аудиофайл: mp3, wav, ogg, m4a, aac, webm' }, { status: 400 })
    }

    const dir = path.join(process.cwd(), 'public', 'audio')
    await mkdir(dir, { recursive: true })
    const filename = `${Date.now()}-${sanitizeName(path.basename(file.name, ext))}${ext}`
    const bytes = Buffer.from(await file.arrayBuffer())
    await writeFile(path.join(dir, filename), bytes)

    return NextResponse.json({ url: `/audio/${filename}` })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить аудио' }, { status: 500 })
  }
}
