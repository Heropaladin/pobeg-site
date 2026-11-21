import { NextRequest, NextResponse } from 'next/server'
import { authAccount, AuthError } from '@/lib/server/auth'

// POST /api/auth/account — единая точка входа для аккаунтов игроков.
// mode 'link' — создать аккаунт для текущего профиля устройства (или войти,
//   если имя занято и пароль совпал). mode 'login' — вход с другого устройства.
// Ответ несёт playerId серверного профиля: клиент переключается на него,
// и весь прогресс (XP, бипки, булочки, ранг) продолжает жить в одном профиле.

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const mode = body.mode === 'login' ? 'login' : 'link'
    const result = await authAccount({
      username: String(body.username ?? ''),
      password: String(body.password ?? ''),
      mode,
      playerId: body.playerId ? String(body.playerId) : undefined,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    const err = e as AuthError
    const status = typeof err?.status === 'number' ? err.status : 400
    if (status >= 500) console.error('[auth/account] failed:', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось выполнить вход' },
      { status },
    )
  }
}
