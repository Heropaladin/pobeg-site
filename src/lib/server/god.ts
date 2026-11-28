import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { normalizeUsername, verifyPassword } from './auth'

// ─── Проверка прав владельца (god-режим) ─────────────────────────────────────
// Единая точка доступа-контроля для god-операций и правок КОНТЕНТА курсов
// (курсы/юниты/слова/вопросы/грамматика/шаги/аудио/импорт). Учётные данные
// аккаунта Li передаются в заголовках x-god-user / x-god-pass — клиент
// (src/lib/api.ts) прикладывает их к каждому мутирующему контент-запросу
// автоматически из тихого входа. Сервер сверяет пароль со scrypt-хешем в БД,
// поэтому подделать заголовки без пароля нельзя.
//
// Почему контент закрыт: правки юнитов — инструмент владельца курса. Игроки
// читают и проходят уроки как раньше, но курсоры «Создать/Удалить/Править»
// на сервере для них закрыты — чужие правки не потеряют материал.

export const GOD_USERNAME = 'li'

// Авторизован ли запрос как god (аккаунт Li). Учётные данные: заголовки
// x-god-user/x-god-pass либо поля body (bodyUsername/bodyPassword).
export async function isAuthorizedGod(req: NextRequest, bodyUsername?: unknown, bodyPassword?: unknown): Promise<boolean> {
  const username = normalizeUsername(String(bodyUsername ?? req.headers.get('x-god-user') ?? ''))
  const password = String(bodyPassword ?? req.headers.get('x-god-pass') ?? '')
  if (username !== GOD_USERNAME || !password) return false
  try {
    const row = await db.playerStats.findUnique({
      where: { username },
      select: { passwordHash: true, passwordSalt: true },
    })
    if (!row?.passwordHash || !row?.passwordSalt) return false
    return verifyPassword(password, row.passwordSalt, row.passwordHash)
  } catch {
    return false
  }
}

// 403-ответ для правок контента: объясняем, что нужно войти владельцем
export function contentEditForbidden() {
  return NextResponse.json(
    { error: 'Правки контента доступны только владельцу (god-режим аккаунта Li). Войдите как Li — правки примутся сами.' },
    { status: 403 },
  )
}

// Короткий гейт: «если не god — сразу 403». Для однострочного вызова в роутах.
export async function requireContentGod(req: NextRequest): Promise<NextResponse | null> {
  return (await isAuthorizedGod(req)) ? null : contentEditForbidden()
}
