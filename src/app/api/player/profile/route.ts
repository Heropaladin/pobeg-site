import { NextRequest, NextResponse } from 'next/server'
import { getPublicProfile } from '@/lib/server/players'

// GET /api/player/profile?id=... — публичный профиль игрока для просмотра другими
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!id) return NextResponse.json({ error: 'id игрока обязателен' }, { status: 400 })
  try {
    const data = await getPublicProfile(id)
    if (!data) return NextResponse.json({ error: 'Игрок не найден' }, { status: 404 })
    return NextResponse.json(data)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось загрузить профиль' },
      { status: 500 },
    )
  }
}
