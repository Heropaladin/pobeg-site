import { Progress } from '@/components/ui/progress'
import {
  LP_MAX,
  type PromoState,
  divisionLabel,
  promoLossesAllowed,
  promoWinsNeeded,
  rankShortName,
  rankedLeagueInfo,
} from '@/lib/ranked'

// ── Бейдж ранга: «🥉 Бронза II» (+ метка промо-серии) ────────────────────────

export function RankBadge({
  league,
  division,
  promo,
  size = 'sm',
  className = '',
}: {
  league: number
  division: number
  promo?: PromoState | null
  size?: 'sm' | 'lg'
  className?: string
}) {
  const info = rankedLeagueInfo(league)
  const label = size === 'lg' ? `${info.name} · ${divisionLabel(division)}` : `${info.short} ${divisionLabel(division)}`
  const pad = size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-[11px]'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-black ${info.badge} ${pad} ${className}`}
      title={promo ? 'Идёт промо-серия' : undefined}
    >
      <span aria-hidden>{info.icon}</span>
      {label}
      {promo && (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-white/70 px-1.5 text-[10px] text-gray-700">
          🎖 промо {promo.wins}-{promo.losses}
        </span>
      )}
    </span>
  )
}

// ── Прогресс ранга: шкала LP 0..100 или счёт промо-серии ─────────────────────

export function RankProgress({
  league,
  division,
  lp,
  promo,
  demotionShield,
  compact = false,
}: {
  league: number
  division: number
  lp: number
  promo?: PromoState | null
  demotionShield?: number
  compact?: boolean
}) {
  const shield = demotionShield ?? 0

  if (promo) {
    const needed = promoWinsNeeded(promo.bestOf)
    const allowed = promoLossesAllowed(promo.bestOf)
    const nextRankIdx = league * 4 + division + 1
    const nextLeague = Math.floor(nextRankIdx / 4)
    const nextDiv = nextRankIdx % 4
    return (
      <div className={compact ? 'w-full' : ''}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-black text-purple-600">
            🎖 Промо Bo{promo.bestOf}: {promo.wins}-{promo.losses}
          </span>
          <span className="text-[10px] font-bold text-gray-400">
            нужно {needed} победы · лимит поражений {allowed}
          </span>
        </div>
        <Progress value={(promo.wins / needed) * 100} className="mt-1.5 h-2.5 bg-gray-100 [&>div]:bg-purple-500" />
        <p className="mt-1 text-[11px] font-semibold text-gray-400">
          При успехе — переход в {rankShortName(nextLeague, nextDiv)}
        </p>
      </div>
    )
  }

  const toPromo = Math.max(0, LP_MAX - lp)
  return (
    <div className={compact ? 'w-full' : ''}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-black text-orange-500">{lp} LP</span>
        <span className="text-[10px] font-bold text-gray-400">
          {toPromo > 0 ? `до промо-серии ${toPromo} LP` : '100 LP — вершина лиги'}
        </span>
      </div>
      <Progress value={Math.min(100, lp)} className="mt-1.5 h-2.5 bg-gray-100 [&>div]:bg-orange-400" />
      {shield > 0 && (
        <p className="mt-1 text-[11px] font-semibold text-teal-600">🛡 Щит от понижения: {shield} дуэли</p>
      )}
    </div>
  )
}
