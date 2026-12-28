import { NextResponse } from 'next/server'
import { readdir } from 'fs/promises'
import path from 'path'

// GET /api/audio/list — список уже загруженных аудиофайлов (public/audio/).
// Нужен, чтобы в редакторе юнита выбрать звук из уже загруженных, не заливая заново.

const AUDIO_RE = /\.(mp3|wav|ogg|m4a|aac|webm|flac)$/i

export async function GET() {
  try {
    const dir = path.join(process.cwd(), 'public', 'audio')
    const entries = await readdir(dir)
    const files = entries
      .filter((f) => AUDIO_RE.test(f))
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .map((f) => ({ name: f, url: `/audio/${f}` }))
    return NextResponse.json({ files })
  } catch {
    return NextResponse.json({ files: [] })
  }
}
