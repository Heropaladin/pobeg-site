import { NextRequest, NextResponse } from 'next/server'
import { FrogError, frogRepeatAction } from '@/lib/server/frog'

// POST /api/frog/repeat — ежедневное повторение слов из списка (повторная
// часть рациона «Побега»). Лягушка сама предлагает слово (проблемные — чаще),
// игрок вводит перевод; op:
//   • 'answer' — ответ на предъявленное слово (верный — повтор засчитан и слово
//     показывается реже; ошибка — повтор не засчитан, лягушка даёт ДРУГОЕ слово);
//   • 'skip'   — пропустить слово без штрафа (дать другое);
//   • 'next'   — предъявить слово (после перезагрузки/устаревшего клиента).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    const op = body.op === 'answer' || body.op === 'skip' || body.op === 'next' ? body.op : 'next'
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const result = await frogRepeatAction({
      playerId,
      frogId: body.frogId ? String(body.frogId) : undefined,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      tzOffset: body.tzOffset !== undefined && Number.isFinite(Number(body.tzOffset)) ? Number(body.tzOffset) : undefined,
      op,
      answer: body.answer !== undefined ? String(body.answer) : undefined,
    })
    return NextResponse.json(result)
  } catch (e) {
    if (e instanceof FrogError) {
      return NextResponse.json({ error: e.message }, { status: 400 })
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось повторить слово' },
      { status: 500 },
    )
  }
}
