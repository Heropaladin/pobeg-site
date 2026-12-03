import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hashPassword, normalizeUsername, validatePassword, verifyPassword } from '@/lib/server/auth'

// ─── Смена пароля аккаунта ───────────────────────────────────────────────────
// Требуется подтверждение старого пароля: без него новый не установить.
// POST { username, oldPassword, newPassword } → { ok, username }

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      username?: string
      oldPassword?: string
      newPassword?: string
    }

    const username = normalizeUsername(body.username ?? '')
    const oldPassword = String(body.oldPassword ?? '')
    const newPassword = String(body.newPassword ?? '')

    if (!username) {
      return NextResponse.json({ error: 'Укажите имя игрока' }, { status: 400 })
    }
    const invalid = validatePassword(newPassword)
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 })
    }
    if (oldPassword === newPassword) {
      return NextResponse.json({ error: 'Новый пароль совпадает со старым' }, { status: 400 })
    }

    const account = await db.playerStats.findUnique({ where: { username } })
    if (!account || !account.passwordHash) {
      return NextResponse.json({ error: 'Аккаунт с таким именем не найден' }, { status: 404 })
    }
    if (!verifyPassword(oldPassword, account.passwordSalt, account.passwordHash)) {
      return NextResponse.json({ error: 'Старый пароль неверный' }, { status: 401 })
    }

    const { salt, hash } = hashPassword(newPassword)
    await db.playerStats.update({
      where: { id: account.id },
      data: { passwordHash: hash, passwordSalt: salt, lastSeen: new Date() },
    })

    return NextResponse.json({ ok: true, username })
  } catch (error) {
    console.error('POST /api/auth/password failed:', error)
    return NextResponse.json({ error: 'Не удалось сменить пароль' }, { status: 500 })
  }
}
