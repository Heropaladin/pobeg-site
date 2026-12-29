import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { interactiveBlockTasks, unitLessonSteps } from '@/lib/lesson-content'

// ─── Завершение урока с СЕРВЕРНОЙ ПРОВЕРКОЙ ───────────────────────────────────
// POST /api/player/lesson-complete { playerId, unitId }
//
// Раньше «Завершить урок» работал чисто на клиенте: можно было чипсами шагов
// допрыгнуть до последнего шага и получить бипку, не проходя сам урок.
// Теперь бипка и отметка «урок пройден» ставятся ТОЛЬКО если сервер видит
// решёнными все задания урока (детальный прогресс LessonProgress):
//   • блочный шаг (Unit.content, формат gemini): все обычные задания шага
//     решены, очередь штрафных перепрохождений пуста (невостребованные
//     штрафные блоки не считаются — они выдаются только за ошибки);
//   • остальные шаги (legacy-уроки): у шага стоит флаг completed.
// Если хоть один шаг не доведён — { ok: false }: клиент не вызывает
// recordStudyDay, бипка не начисляется.
//
// Шаги юнита считаются той же функцией, что и страница урока (unitLessonSteps):
// блочный контент → шаги из БД → авто-сборка из материалов, поэтому «Урок пуст»
// не отвалится у юнитов с авто-шагами.

interface StoredStep {
  completed?: boolean
  solvedTasks?: string[]
  queue?: unknown
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { playerId?: unknown; unitId?: unknown } | null
    const playerId = String(body?.playerId ?? '').trim()
    const unitId = String(body?.unitId ?? '').trim()
    if (!playerId || !unitId) return NextResponse.json({ error: 'Нужны playerId и unitId' }, { status: 400 })

    const unit = await db.unit.findUnique({
      where: { id: unitId },
      include: {
        steps: { orderBy: [{ order: 'asc' }, { id: 'asc' }], select: { id: true, order: true, kind: true, title: true, subtitle: true, body: true } },
        words: { select: { id: true, term: true, translation: true } },
        grammar: { select: { id: true, title: true, explanation: true, examples: true } },
        questions: { select: { id: true } },
      },
    })
    if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })

    const steps = unitLessonSteps(unit)
    if (steps.length === 0) return NextResponse.json({ ok: false, error: 'Урок пуст' }, { status: 400 })

    const rows = await db.lessonProgress.findMany({ where: { playerId, unitId } })
    const byStep = new Map<string, StoredStep>()
    for (const r of rows) byStep.set(r.stepId, (r.data ?? {}) as StoredStep)

    const unsolved: string[] = []
    const unsolvedTitles: string[] = []
    for (const s of steps) {
      const stored = byStep.get(s.id)
      let solved = false
      if (s.kind === 'BLOCKS' && (s.body as { format?: string } | null)?.format === 'gemini') {
        // Блочный шаг «эталона Gemini»: проверяем по списку решаемых заданий
        // (без штрафных блоков) и пустой очереди перепрохождений
        const taskIds = interactiveBlockTasks((s.body as { blocks: import('@/lib/lesson-content').LessonBlock[] }).blocks)
          .filter((t) => !t.penalty)
          .flatMap((t) => t.taskIds)
        const solvedSet = Array.isArray(stored?.solvedTasks) ? new Set(stored!.solvedTasks!.map(String)) : new Set<string>()
        const tasksDone = taskIds.every((id) => solvedSet.has(id))
        // Очередь штрафных перепрохождений должна быть пуста: пока там что-то
        // лежит — шаг не доведён (есть неотработанные ошибки или штрафные)
        const queueEmpty = !Array.isArray(stored?.queue) || stored!.queue!.length === 0
        solved = tasksDone && queueEmpty
      } else {
        // Остальные шаги (THEORY/QUIZ/VOCAB_TEST/legacy-BLOCKS): флаг завершения
        solved = stored?.completed === true
      }
      if (!solved) {
        unsolved.push(s.id)
        // Название шага — чтобы клиент мог показать игроку, ЧТО именно не доведено
        unsolvedTitles.push(s.title || `Шаг ${unsolved.length}`)
      }
    }
    if (unsolved.length > 0) {
      return NextResponse.json(
        { ok: false, unsolved: unsolved.length, unsolvedTitles, error: 'Не все задания урока пройдены' },
        { status: 200 },
      )
    }

    // Всё пройдено: отмечаем юнит завершённым (completed не сбрасывается)
    await db.unitProgress.upsert({
      where: { playerId_unitId: { playerId, unitId } },
      create: { playerId, unitId, completed: true },
      update: { completed: true },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('lesson-complete error', e)
    return NextResponse.json({ error: 'Не удалось завершить урок' }, { status: 500 })
  }
}
