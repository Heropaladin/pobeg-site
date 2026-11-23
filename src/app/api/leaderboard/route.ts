import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { effectiveBunsEarned, effectiveStudyStreak } from '@/lib/server/players'

// GET /api/leaderboard?mode=ranked|rating|xp|bips|bipsBest|units|words — таблица лидеров
const MODES = ['ranked', 'rating', 'xp', 'bips', 'bipsBest', 'units', 'words'] as const

export async function GET(req: NextRequest) {
  const requested = req.nextUrl.searchParams.get('mode') ?? 'ranked'
  const mode = ((MODES as readonly string[]).includes(requested) ? requested : 'ranked') as (typeof MODES)[number]

  const orderBy: Record<string, object[]> = {
    xp: [{ totalXp: 'desc' as const }, { wins: 'desc' as const }],
    rating: [{ rating: 'desc' as const }, { wins: 'desc' as const }],
    // Бипки: текущая серия учёбы (сбрасывается при пропуске дня)…
    // сортируем по ЭФФЕКТИВНОМУ стрику в памяти ниже: игрок, который не заходил
    // и пропустил дни, не должен висеть в топе по устаревшему значению из БД
    bips: [{ studyStreak: 'desc' as const }, { bestStudyStreak: 'desc' as const }],
    // …и рекорд: стрик мог сорваться, но лучшая серия осталась
    bipsBest: [{ bestStudyStreak: 'desc' as const }, { studyStreak: 'desc' as const }],
    units: [{ unitsCompleted: 'desc' as const }, { wordsLearned: 'desc' as const }],
    words: [{ wordsLearned: 'desc' as const }, { unitsCompleted: 'desc' as const }],
    // Ранговый ладдер: лига → дивизион → LP → скрытый mmr
    ranked: [{ rankLeague: 'desc' as const }, { rankDiv: 'desc' as const }, { lp: 'desc' as const }, { mmr: 'desc' as const }, { wins: 'desc' as const }],
  }

  // Для «Бипок» берём расширенный пул (топ-150 по сырой серии из БД) и
  // пересортировываем по эффективному стрику — пропущенные дни обнуляют место.
  const take = mode === 'bips' ? 150 : 50

  const players = await db.playerStats.findMany({
    // Показываем только тех, кто уже проявил активность (иначе на доске шум из «пустых» профилей)
    where: {
      OR: [
        { rating: { gt: 0 } },
        { totalXp: { gt: 0 } },
        { lp: { gt: 0 } },
        { mmr: { gt: 0 } },
        { bips: { gt: 0 } },
        { bestStudyStreak: { gt: 0 } },
        { unitsCompleted: { gt: 0 } },
        { wordsLearned: { gt: 0 } },
      ],
    },
    orderBy: orderBy[mode] ?? orderBy.ranked,
    take,
  })

  // Гигиена БД: если у кого-то из выборки стрик «просрочен» (человек не заходил,
  // последний учебный день старше вчерашнего) — обнуляем серию прямо в базе.
  // Так бипки скидываются, даже если игрок больше никогда не откроет приложение:
  // ни один путь (ладдер, профиль, восстановление) не увидит устаревшее значение.
  // bips/bestStudyStreak/bunsEarned не трогаем — они не сбрасываются по правилам.
  const staleIds = players
    .filter((p) => (Number(p.studyStreak) || 0) > 0 && effectiveStudyStreak(p) === 0)
    .map((p) => p.id)
  if (staleIds.length > 0) {
    await db.playerStats.updateMany({
      where: { id: { in: staleIds } },
      data: { studyStreak: 0, lastStudyDay: '' },
    })
  }

  // Вкладка «Бипки» (текущая серия): оставляем только живые стрики — у кого серия
  // слетела из-за пропущенного дня, место в списке не занимают (их рекорд виден
  // во вкладке «Рекорд бипок»). Так человек, который не заходит, не висит в топе.
  let board = players
  if (mode === 'bips') {
    board = players
      .filter((p) => effectiveStudyStreak(p) > 0)
      .sort((a, b) => effectiveStudyStreak(b) - effectiveStudyStreak(a) || b.bestStudyStreak - a.bestStudyStreak)
      .slice(0, 50)
  }

  // Булочки Галлины у лидеров: заработанные булочки (не сбрасываются при обрыве стрика)
  const bunsById = new Map(board.map((p) => [p.id, effectiveBunsEarned(p)]))

  return NextResponse.json({
    mode,
    players: board.map((p, i) => {
      const promoBestOf = Number(p.promoBestOf) || 0
      return {
        rank: i + 1,
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        xp: p.xp,
        totalXp: p.totalXp,
        rating: p.rating,
        wins: p.wins,
        losses: p.losses,
        ties: p.ties,
        duels: p.wins + p.losses + p.ties,
        streak: p.streak,
        bestStreak: p.bestStreak,
        bestSpeedrun: p.bestSpeedrun,
        league: p.rankLeague, // совместимость со старыми клиентами
        rankLeague: p.rankLeague,
        rankDiv: p.rankDiv,
        lp: p.lp,
        mmr: p.mmr,
        demotionShield: p.demotionShield,
        promo: promoBestOf === 3 || promoBestOf === 5 ? { bestOf: promoBestOf, wins: p.promoWins, losses: p.promoLosses } : null,
        // эффективный стрик: пропущенный день обнуляет серию даже без захода игрока
        studyStreak: effectiveStudyStreak(p),
        bestStudyStreak: p.bestStudyStreak,
        bips: p.bips,
        unitsCompleted: p.unitsCompleted,
        wordsLearned: p.wordsLearned,
        bunsCount: bunsById.get(p.id) ?? 0,
        lastSeen: p.lastSeen,
      }
    }),
  })
}
