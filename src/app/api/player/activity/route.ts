import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// POST /api/player/activity — текущая активность игрока (Task 2-b).
// Клиентский хук useActivity шлёт её при монтировании вьюхи (Побег, урок, дуэль,
// броуГалли) и затем раз в 60 секунд как сердцебиение. Список друзей показывает
// подпись «играет в Побег» / «учит Юнит 2…», пока активность свежая (< 15 мин).
//
// Тело: { playerId, key, label }
//   key   — машинный ключ активности: frog | study | duel | broccoli | quiz | '' (сброс)
//   label — человекочитаемая подпись, напр. «играет в Побег»
// key="" — сброс: label тоже чистим, activityAt гасим (у друзей станет activityFresh=false).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) {
      return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    }

    // Ограничения длины: key — короткий машинный ключ, label — подпись для карточки друга
    const key = String(body.key ?? '').slice(0, 32)
    const label = String(body.label ?? '').slice(0, 120)

    // Строку игрока НЕ создаём: сердцебиение приходит из вьюх, где профиль уже
    // синхронизирован (playerState). Чужой/несуществующий playerId — просто 404.
    const exists = await db.playerStats.findUnique({
      where: { id: playerId },
      select: { id: true },
    })
    if (!exists) {
      return NextResponse.json({ error: 'Профиль не найден' }, { status: 404 })
    }

    const now = new Date()
    await db.playerStats.update({
      where: { id: playerId },
      data: {
        activityKey: key,
        activityLabel: key ? label : '',
        // Пустая активность гасит штамп — друзья перестанут показывать подпись
        activityAt: key ? now : null,
        // Сердцебиение активности заодно подтверждает «был(а) онлайн»
        lastSeen: now,
      },
    })

    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось сохранить активность' },
      { status: 400 },
    )
  }
}
