import { NextRequest, NextResponse } from 'next/server'
import { normalizeUsername, verifyPassword } from '@/lib/server/auth'
import { decodeGodHeaderValue } from '@/lib/server/god'
import { db } from '@/lib/db'
import { storageDiagnostics } from '@/lib/server/db-persistence'

// ─── /api/system/storage — диагностика хранилища ─────────────────────────────
//
// Почему это важно: игрок видит «в предпросмотре одни данные, в обычной вкладке
// другие» и «аккаунт откатился до нуля». Почти всегда причина — среда: песочница
// (предпросмотр) и прод — РАЗНЫЕ базы, а внутри прод-контейнера живая база
// может лежать в каталоге, который переживает не всё. Этот эндпоинт честно
// показывает, куда сервер пишет данные прямо сейчас.
//
// Ответ (без god-доступа): { env, serverTime } — метка среды для бейджа.
// Ответ (god — учётные данные Li в заголовках x-god-user/x-god-pass, как у
// /api/player/god): + полный разбор: путь живой базы, записываемость каталога,
// число игроков, состояние зеркал (есть/записываемо).

const GOD_USERNAME = 'li'

async function isAuthorizedGod(req: NextRequest): Promise<boolean> {
  // Заголовки приходят в base64 (b64:…, кириллический пароль в raw-виде ронял
  // fetch на клиенте) — декодируем так же, как src/lib/server/god.ts
  const username = normalizeUsername(decodeGodHeaderValue(String(req.headers.get('x-god-user') ?? '')))
  const password = decodeGodHeaderValue(String(req.headers.get('x-god-pass') ?? ''))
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

export async function GET(req: NextRequest) {
  // Метка среды: дев-сервер песочницы — development, прод-контейнер — production.
  const env = process.env.NODE_ENV === 'production' ? 'prod' : 'sandbox'
  const base = { env, serverTime: new Date().toISOString() }

  const god = await isAuthorizedGod(req)
  if (!god) return NextResponse.json(base)

  try {
    const diag = await storageDiagnostics()
    return NextResponse.json({ ...base, god: true, ...diag })
  } catch (e) {
    return NextResponse.json(
      { ...base, god: true, error: e instanceof Error ? e.message : 'диагностика не удалась' },
      { status: 500 },
    )
  }
}
