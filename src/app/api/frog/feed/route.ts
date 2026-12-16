import { NextRequest, NextResponse } from 'next/server'
import { enqueueFrogFeed, pollFrogFeed, FrogError } from '@/lib/server/frog'

// ─── /api/frog/feed — очередь кормления «Побега» ─────────────────────────────
//
// POST — сдать пары слов в очередь. Ответ МГНОВЕННЫЙ (<секунда): пары проходят
// только лёгкие локальные правила (мусор/повтор/рацион/мертвая лягушка) и
// становятся строками FrogWordCheck (PENDING). Тяжёлая проверка словаря идёт
// ФОНОВО (воркер frog-check-worker.ts): батчами по 10 пар один LLM-запрос,
// офлайн-фолбэк Викисловарь. Пока слова проверяются — игрок вводит новые.
// Правильные пары воркер докармливает лягушке сам (+2 XP за слово),
// неправильные висят в очереди с понятной ошибкой.
// Стороны пары в ЛЮБОМ порядке: { a: 'книга', b: 'book' } === { a: 'book', b: 'книга' }.
//
// GET ?playerId=…&frogId=… — статусы очереди + свежее состояние лягушки
// (клиент поллит раз в 2 секунды, пока очередь не пуста).

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const pairsRaw = Array.isArray(body.pairs) ? body.pairs : []
    const pairs = pairsRaw
      .map((p: unknown) => {
        const rec = (p ?? {}) as Record<string, unknown>
        return { a: String(rec.a ?? rec.ru ?? ''), b: String(rec.b ?? rec.en ?? rec.word ?? '') }
      })
      .filter((p: { a: string; b: string }) => p.a.trim() || p.b.trim())
    if (pairs.length === 0) {
      return NextResponse.json({ error: 'Передай хотя бы одну пару { a, b }' }, { status: 400 })
    }
    const result = await enqueueFrogFeed({
      playerId,
      frogId: body.frogId ? String(body.frogId) : undefined,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      pairs,
      tzOffset: body.tzOffset !== undefined && Number.isFinite(Number(body.tzOffset)) ? Number(body.tzOffset) : undefined,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Не удалось скормить слова'
    return NextResponse.json(
      { error: message },
      { status: e instanceof FrogError ? 400 : 500 },
    )
  }
}

export async function GET(req: NextRequest) {
  try {
    const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const frogId = req.nextUrl.searchParams.get('frogId')?.trim() ?? undefined
    const tzRaw = req.nextUrl.searchParams.get("tzOffset")
    const result = await pollFrogFeed({
      playerId,
      frogId: frogId || undefined,
      tzOffset: tzRaw !== null && Number.isFinite(Number(tzRaw)) ? Number(tzRaw) : undefined,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось получить очередь проверки' },
      { status: 500 },
    )
  }
}
