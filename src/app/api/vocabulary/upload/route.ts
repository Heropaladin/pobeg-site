import path from 'path'
import { NextRequest, NextResponse } from 'next/server'
import { saveVocabularyMedia, vocabularyMediaExtOk, supabaseStorageConfigured } from '@/lib/server/storage'

// POST /api/vocabulary/upload — MP3/картинка слова Глобального словаря
// (multipart: file, word, kind=audio|image). Файл уезжает в Supabase Storage
// по пути из САМОГО СЛОВА — audio/vocabulary/hola.mp3 — поэтому повторная
// загрузка того же слова перезаписывает объект (upsert), а не плодит дубликаты.
// Без ключей сервиса — фолбэк на uploads/ (диск).
// Эндпоинт открыт всем игрокам: слова теперь создают и сами игроки (POST
// /api/vocabulary без god-гейта), им нужна и ручная озвучка/картинка.
// В урок block хранится только полученный audio_url — источников правды один.

const MAX_BYTES = 15 * 1024 * 1024 // 15 МБ

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const file = form.get('file')
    const word = String(form.get('word') ?? '').replace(/\s+/g, ' ').trim()
    const kind = String(form.get('kind') ?? 'audio') === 'image' ? 'image' : 'audio'
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Файл не передан (поле file)' }, { status: 400 })
    }
    if (!word) {
      return NextResponse.json({ error: 'Не передано слово (поле word)' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Файл больше 15 МБ' }, { status: 400 })
    }
    const ext = path.extname(file.name).toLowerCase()
    if (!vocabularyMediaExtOk(kind, ext)) {
      return NextResponse.json(
        {
          error:
            kind === 'audio'
              ? 'Нужен аудиофайл: mp3, wav, ogg, m4a, aac'
              : 'Нужна картинка: jpg, png, webp, gif',
        },
        { status: 400 },
      )
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    const { url, where } = await saveVocabularyMedia({
      buffer: bytes,
      word,
      kind,
      ext,
      contentType: file.type || (kind === 'audio' ? 'audio/*' : 'image/*'),
    })
    return NextResponse.json({ url, storage: where, permanent: where === 'supabase' || where === 'db' || supabaseStorageConfigured() })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить файл словаря' }, { status: 500 })
  }
}
