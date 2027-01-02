import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// POST /api/words/bulk-kind — массовая смена типа словарных записей (только god).
// Главная задача — ПЕРЕНОС ПРЕДЛОЖЕНИЙ ИЗ СЛОВАРЯ В ВОПРОСЫ (запрос учителя:
// «слова это apple, cold, dog, а предложения — "I'm scared of dogs", "Steve is
// ill"; добавь функцию переноса из словаря в вопросы»). Записи не удаляются:
// им меняется kind, словарь курса их больше не показывает, а папка «Вопросы» —
// показывает. Обратный перенос — kind 'WORD' (одно слово) или 'PHRASE'.
const KINDS = new Set(['WORD', 'PHRASE', 'QUESTION'])

export async function POST(req: NextRequest) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const kind = String(body.kind ?? '')
    if (!KINDS.has(kind)) {
      return NextResponse.json({ error: 'kind должен быть WORD, PHRASE или QUESTION' }, { status: 400 })
    }
    const ids = Array.isArray(body.ids)
      ? [...new Set(body.ids.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 40))].slice(0, 500)
      : []
    if (ids.length === 0) {
      return NextResponse.json({ error: 'Не переданы id слов' }, { status: 400 })
    }
    const res = await db.word.updateMany({ where: { id: { in: ids } }, data: { kind } })
    return NextResponse.json({ ok: true, updated: res.count })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось перенести записи' },
      { status: 500 },
    )
  }
}
