import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── Статистика и история занятий (вкладки «Статистика» и «История» профиля) ───
// GET /api/player/study-stats?playerId=...
//
// ПРИВАТНОСТЬ (запрос учителя): чужую статистику и историю видит ТОЛЬКО сам
// игрок и god-аккаунт Li. В ИНТЕРФЕЙСЕ эти вкладки есть только в своём профиле
// (+ god-панель в чужом профиле), у других игроков их нет — чужой день/ошибки
// не подсмотреть. Уровень API соответствует остальным эндпоинтам чтения этого
// приложения (профиль/ладдер открыты по id), god-заголовки позволяют Li читать
// статистику любого ученика из панели правки.
//
// Данные:
//  • days — по календарным дням УЧЕНИКА (YYYY-MM-DD): время занятий (сердцебиения
//    StudyDayLog), попытки юнитов (UnitAttempt), верные/неверные ответы;
//  • events — недавние завершения уроков: юнит, курс, результат, «повтор»
//    (юнит уже был пройден раньше — попытка №2 и далее);
//  • totals — сводка: время всего, уникальные юниты, повторы, ошибки/верные,
//    процент верных, средних ошибок на юнит;
//  • unitErrors — накопленные ошибки юнитов (UnitProgress.totalErrors).

export const dynamic = 'force-dynamic'

interface AttemptRow {
  id: string
  unitId: string
  correct: number
  wrong: number
  percent: number
  mistakes: unknown // Json: [{ prompt, your, correct }] — разбор ошибок попытки
  createdAt: Date
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })

  // god-запрос (заголовки Li) — разрешаем читать статистику любого ученика;
  // обычный запрос — только свой playerId (клиент сам передаёт свой id).
  const god = await isAuthorizedGod(req)
  const player = await db.playerStats.findUnique({
    where: { id: playerId },
    select: { id: true, tzOffsetMinutes: true },
  })
  if (!player) return NextResponse.json({ error: 'Профиль не найден' }, { status: 404 })

  try {
    // Часовой пояс ученика: дни считаем по его календарю (как бипки), а не по UTC
    const tzRaw = Math.floor(Number(player.tzOffsetMinutes) || 0)
    const tz = Math.max(-840, Math.min(840, Number.isFinite(tzRaw) ? tzRaw : 0))
    const dayOf = (d: Date) => {
      const local = new Date(d.getTime() - tz * 60_000)
      const y = local.getUTCFullYear()
      const m = String(local.getUTCMonth() + 1).padStart(2, '0')
      const day = String(local.getUTCDate()).padStart(2, '0')
      return `${y}-${m}-${day}`
    }

    const [logRows, attempts, progressRows] = await Promise.all([
      db.studyDayLog.findMany({ where: { playerId }, orderBy: { day: 'desc' }, take: 120 }),
      db.unitAttempt.findMany({
        where: { playerId },
        orderBy: { createdAt: 'desc' },
        take: 400,
        select: { id: true, unitId: true, correct: true, wrong: true, percent: true, mistakes: true, createdAt: true },
      }) as Promise<AttemptRow[]>,
      db.unitProgress.findMany({ where: { playerId, totalErrors: { gt: 0 } }, select: { unitId: true, totalErrors: true } }),
    ])

    // Названия юнитов и курсов — один общий запрос (названия для событий и ошибок)
    const unitIds = [...new Set([...attempts.map((a) => a.unitId), ...progressRows.map((p) => p.unitId)])]
    const units = unitIds.length
      ? await db.unit.findMany({
          where: { id: { in: unitIds } },
          select: { id: true, title: true, course: { select: { name: true, emoji: true } } },
        })
      : []
    const unitInfo = new Map(units.map((u) => [u.id, { title: u.title, courseName: u.course.name, courseEmoji: u.course.emoji }]))

    // Повтор = попытка юнита ПОСЛЕ первой (юнит уже был пройден раньше).
    // Идём от старых к новым: первая встреча юнита — зачёт, дальше — повторы.
    const chronological = [...attempts].reverse()
    const seen = new Set<string>()
    const repeatFlags = new Map<string, boolean>() // attempt.id → repeat
    const unitAttemptsCount = new Map<string, number>()
    for (const a of chronological) {
      const isRepeat = seen.has(a.unitId)
      repeatFlags.set(a.id, isRepeat)
      seen.add(a.unitId)
      unitAttemptsCount.set(a.unitId, (unitAttemptsCount.get(a.unitId) ?? 0) + 1)
    }

    // ── Дни: время занятий + попытки ──
    const daysMap = new Map<string, { day: string; seconds: number; attempts: number; repeats: number; correct: number; wrong: number }>()
    const bump = (day: string) => {
      let d = daysMap.get(day)
      if (!d) {
        d = { day, seconds: 0, attempts: 0, repeats: 0, correct: 0, wrong: 0 }
        daysMap.set(day, d)
      }
      return d
    }
    for (const l of logRows) {
      const d = bump(l.day)
      d.seconds += l.seconds
    }
    for (const a of attempts) {
      const d = bump(dayOf(a.createdAt))
      d.attempts += 1
      d.correct += a.correct
      d.wrong += a.wrong
      if (repeatFlags.get(a.id)) d.repeats += 1
    }
    const days = [...daysMap.values()].sort((x, y) => y.day.localeCompare(x.day))

    // ── Сводка ──
    const totalSeconds = logRows.reduce((s, l) => s + l.seconds, 0)
    const totalCorrect = attempts.reduce((s, a) => s + a.correct, 0)
    const totalWrong = attempts.reduce((s, a) => s + a.wrong, 0)
    const answered = totalCorrect + totalWrong
    const unitsUnique = seen.size
    const repeats = attempts.length - unitsUnique

    // ── Ошибки юнитов (UnitProgress.totalErrors — копятся за все прохождения) ──
    const unitErrors = progressRows
      .map((p) => ({
        unitId: p.unitId,
        title: unitInfo.get(p.unitId)?.title ?? 'Юнит',
        courseName: unitInfo.get(p.unitId)?.courseName ?? '',
        courseEmoji: unitInfo.get(p.unitId)?.courseEmoji ?? '',
        totalErrors: p.totalErrors,
      }))
      .sort((x, y) => y.totalErrors - x.totalErrors)
      .slice(0, 15)

    return NextResponse.json({
      god, // клиент показывает god-секцию статистики в чужом профиле только при true
      days,
      events: attempts.slice(0, 300).map((a) => {
        const info = unitInfo.get(a.unitId)
        // Разбор ошибок попытки: [{ prompt, your, correct }] — клик по плашке
        // юнита в «Истории» разворачивает список (что ответил, что правильно)
        let mistakes: { prompt: string; your: string; correct: string }[] = []
        if (Array.isArray(a.mistakes)) {
          mistakes = (a.mistakes as unknown[])
            .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
            .slice(0, 40)
            .map((m) => ({
              prompt: String(m.prompt ?? '').slice(0, 300),
              your: String(m.your ?? '').slice(0, 300),
              correct: String(m.correct ?? '').slice(0, 300),
            }))
            .filter((m) => m.prompt)
        }
        return {
          id: a.id,
          day: dayOf(a.createdAt),
          at: a.createdAt.toISOString(),
          unitId: a.unitId,
          unitTitle: info?.title ?? 'Юнит',
          courseName: info?.courseName ?? '',
          courseEmoji: info?.courseEmoji ?? '',
          correct: a.correct,
          wrong: a.wrong,
          percent: a.percent,
          repeat: repeatFlags.get(a.id) ?? false,
          mistakes,
        }
      }),
      totals: {
        seconds: totalSeconds,
        attempts: attempts.length,
        units: unitsUnique,
        repeats,
        correct: totalCorrect,
        wrong: totalWrong,
        percent: answered > 0 ? Math.round((totalCorrect / answered) * 100) : null,
        avgWrongPerUnit: unitsUnique > 0 ? Math.round((totalWrong / unitsUnique) * 10) / 10 : null,
      },
      unitErrors,
    })
  } catch (e) {
    console.error('[study-stats]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось загрузить статистику' }, { status: 500 })
  }
}
