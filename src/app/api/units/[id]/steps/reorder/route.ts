import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

// ─── Порядок шагов урока (Task 2-a: редактор юнитов) ──────────────────────────

// POST /api/units/[id]/steps/reorder — { ids: string[] }
// ids сверху вниз: каждый шаг получает order = его индекс в массиве.
// Проверяем, что все id принадлежат этому юниту — иначе шаги чужого юнита
// случайно «переехали» бы в порядок текущего. Только god.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 100) : []
    if (!ids.length) {
      return NextResponse.json({ error: 'Передайте список id шагов' }, { status: 400 })
    }
    if (new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: 'В списке есть повторяющиеся id' }, { status: 400 })
    }

    const own = await db.lessonStep.findMany({ where: { unitId: id }, select: { id: true } })
    const ownIds = new Set(own.map((s) => s.id))
    const foreign = ids.filter((sid) => !ownIds.has(sid))
    if (foreign.length) {
      return NextResponse.json({ error: 'Некоторые шаги не принадлежат юниту' }, { status: 400 })
    }

    // Проставляем order = индекс в переданном списке
    await db.$transaction(ids.map((sid, index) => db.lessonStep.update({ where: { id: sid }, data: { order: index } })))
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось изменить порядок шагов' }, { status: 500 })
  }
}
