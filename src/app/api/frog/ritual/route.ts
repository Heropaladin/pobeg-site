import { NextRequest, NextResponse } from 'next/server'
import { frogRitualAction } from '@/lib/server/frog'

// POST /api/frog/ritual — обряд воскрешения погибшей лягушки.
// action 'start'  — начать обряд: слова словаря погибшего забега перемешиваются,
//                   игроку они предлагаются по одному (вразнобой и в разные стороны).
// action 'answer' — ответ на текущее слово: верный — слово спасено, ошибочный —
//                   слово сгорает навсегда. Когда очередь пуста — лягушка воскрешается,
//                   день забега вычисляется из оставшихся слов.
// action 'cancel' — прервать обряд (спасённое/сгоревшее уже учтены; лягушка ждёт
//                   нового обряда или рестарта забега).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const action = String(body.action ?? '')
    if (action !== 'start' && action !== 'answer' && action !== 'cancel') {
      return NextResponse.json({ error: 'Неизвестное действие обряда' }, { status: 400 })
    }
    const result = await frogRitualAction({
      playerId,
      frogId: body.frogId ? String(body.frogId) : undefined,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      tzOffset: body.tzOffset !== undefined && Number.isFinite(Number(body.tzOffset)) ? Number(body.tzOffset) : undefined,
      action,
      answer: body.answer !== undefined ? String(body.answer) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Обряд не удался' },
      { status: 500 },
    )
  }
}
