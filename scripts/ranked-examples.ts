// Примеры расчёта рейтинговой системы лиг и дивизионов.
// Запуск: bun scripts/ranked-examples.ts
// Использует ту же чистую логику, что и сервер (src/lib/ranked.ts).
import {
  applyDuelResult,
  expectedScore,
  lpForLoss,
  lpForWin,
  mmrDeltaFor,
  rankShortName,
  targetMmr,
  type DuelOutcome,
  type RankedState,
} from '../src/lib/ranked'

const line = '─'.repeat(78)

function state(partial: Partial<RankedState>): RankedState {
  return {
    mmr: 0,
    league: 0,
    division: 0,
    lp: 0,
    winStreak: 0,
    demotionShieldGames: 0,
    promo: null,
    ...partial,
  }
}

function outcomeRu(o: DuelOutcome): string {
  return o === 'win' ? 'ПОБЕДА' : o === 'loss' ? 'ПОРАЖЕНИЕ' : 'НИЧЬЯ'
}

function play(title: string, s: RankedState, outcome: DuelOutcome, oppMmr: number): RankedState {
  const exp = expectedScore(s.mmr, oppMmr)
  const target = targetMmr(s.league, s.division)
  const offset = s.mmr - target
  console.log(line)
  console.log(`▸ ${title}`)
  console.log(
    `  Игрок: ${rankShortName(s.league, s.division)} · ${s.lp} LP · mmr ${s.mmr}` +
      `${s.promo ? ` · промо Bo${s.promo.bestOf} (${s.promo.wins}-${s.promo.losses})` : ''}` +
      `${s.demotionShieldGames ? ` · 🛡 щит ${s.demotionShieldGames}` : ''}`,
  )
  console.log(
    `  Соперник: mmr ${oppMmr} · expected = 1/(1+10^(((${oppMmr}−${s.mmr})/400))) = ${exp.toFixed(3)}` +
      ` · зазор mmr↔ранга: ${offset >= 0 ? '+' : ''}${offset}`,
  )
  const r = applyDuelResult(s, outcome, oppMmr)
  const d = r.delta
  console.log(
    `  ${outcomeRu(outcome)}: mmr ${s.mmr} → ${r.next.mmr} (${d.mmrDelta >= 0 ? '+' : ''}${d.mmrDelta}) · ` +
      `LP ${d.lpBefore} → ${d.lpAfter} (${d.lpDelta >= 0 ? '+' : ''}${d.lpDelta})`,
  )
  console.log(
    `  Итог: ${rankShortName(r.next.league, r.next.division)} · ${r.next.lp} LP` +
      `${r.next.promo ? ` · промо Bo${r.next.promo.bestOf} (${r.next.promo.wins}-${r.next.promo.losses})` : ''}` +
      `${r.next.demotionShieldGames ? ` · 🛡 щит ${r.next.demotionShieldGames}` : ''}` +
      `${d.promoted ? ' · 🏆 ПОВЫШЕНИЕ' : ''}${d.demoted ? ' · 📉 Понижение' : ''}` +
      `${d.promoStarted ? ` · 🎖 Старт серии Bo${d.promoStarted.bestOf}` : ''}` +
      `${d.promoFinished === 'lost' ? ' · серия провалена' : ''}` +
      `${d.shieldUsed ? ` · щит спас (осталось ${d.shieldGamesLeft})` : ''}`,
  )
  return r.next
}

console.log('\n═══ РЕЙТИНГОВАЯ СИСТЕМА «ЛИГИ И ДИВИЗИОНЫ» — ПРИМЕРЫ РАСЧЁТА ═══')
console.log('K=10 (Эло), победа: 0…5 LP (база 3), поражение: 1…4 LP (база 2),')
console.log('ранг = лига × 4 + дивизион, targetMmr = 100 × индекс ранга.\n')

// 1. Равный соперник ---------------------------------------------------------
play(
  '1. Равный соперник (Бронза I, mmr 300 против mmr 300)',
  state({ league: 0, division: 3, lp: 40, mmr: 300 }),
  'win',
  300,
)
play(
  '1a. То же, но поражение',
  state({ league: 0, division: 3, lp: 40, mmr: 300 }),
  'loss',
  300,
)
console.log(`  Проверка LP вручную: lpForWin(0.500, 0) = ${lpForWin(0.5, 0)}; lpForLoss(0.500) = ${lpForLoss(0.5)}`)

// 2. Соперник заметно слабее -------------------------------------------------
play(
  '2. Соперник слабее на 400 mmr (Серебро I, mmr 700 против mmr 300)',
  state({ league: 1, division: 3, lp: 60, mmr: 700 }),
  'win',
  300,
)
play(
  '2a. То же, но поражение — штраф выше базового',
  state({ league: 1, division: 3, lp: 60, mmr: 700 }),
  'loss',
  300,
)
console.log(
  `  Проверка: lpForWin(0.909, 0) = ${lpForWin(0.909, 0)}; lpForLoss(0.909) = ${lpForLoss(0.909)}; mmr win = ${mmrDeltaFor(700, 300, 1)}`,
)

// 3. Соперник заметно сильнее ------------------------------------------------
play(
  '3. Соперник сильнее на 400 mmr (Бронза I, mmr 300 против mmr 700)',
  state({ league: 0, division: 3, lp: 40, mmr: 300 }),
  'win',
  700,
)
play(
  '3a. То же, но поражение — щадящий штраф',
  state({ league: 0, division: 3, lp: 40, mmr: 300 }),
  'loss',
  700,
)
console.log(
  `  Проверка: lpForWin(0.091, 0) = ${lpForWin(0.091, 0)}; lpForLoss(0.091) = ${lpForLoss(0.091)}; mmr loss = ${mmrDeltaFor(300, 700, 0)}`,
)

// 3б. Согласование mmr с рангом ----------------------------------------------
play(
  '3б. mmr выше targetMmr ранга (+100): рост LP быстрее',
  state({ league: 0, division: 0, lp: 10, mmr: 100 }), // Бронза IV, targetMmr 0
  'win',
  100,
)
play(
  '3в. mmr ниже targetMmr ранга (−100): рост LP медленнее',
  state({ league: 0, division: 3, lp: 10, mmr: 200 }), // Бронза I, targetMmr 300
  'win',
  200,
)

// 4. Выход на 100 LP → старт промо -------------------------------------------
play(
  '4. 98 LP + победа над равным → 100 LP → старт промо-серии Bo3 (дивизион III)',
  state({ league: 0, division: 1, lp: 98, mmr: 150 }),
  'win',
  150,
)

// 5. Промо Bo3 (повышение дивизиона) ------------------------------------------
console.log(line)
console.log('▸ 5. Промо-серия Bo3 (Бронза III → Бронза II): нужно 2 победы, лимит 2 поражений')
let s5 = state({ league: 0, division: 1, lp: 100, mmr: 180, promo: { bestOf: 3, wins: 0, losses: 0 } })
s5 = play('  Матч 1 — победа', s5, 'win', 170)
s5 = play('  Матч 2 — поражение (mmr всё равно честно обновляется)', s5, 'loss', 190)
s5 = play('  Матч 3 — победа → серия пройдена', s5, 'win', 185)
console.log(`  После повышения: ${rankShortName(s5.league, s5.division)}, ${s5.lp} LP, щит ${s5.demotionShieldGames}`)

// 6. Промо Bo5 (переход в новую лигу) ------------------------------------------
console.log(line)
console.log('▸ 6. Промо-серия Bo5 (Бронза I → Серебро IV): нужно 3 победы, лимит 3 поражений')
let s6 = state({ league: 0, division: 3, lp: 100, mmr: 340, promo: { bestOf: 5, wins: 0, losses: 0 } })
s6 = play('  Матч 1 — победа', s6, 'win', 330)
s6 = play('  Матч 2 — победа', s6, 'win', 350)
s6 = play('  Матч 3 — поражение', s6, 'loss', 360)
s6 = play('  Матч 4 — победа → серия пройдена (3-1)', s6, 'win', 345)
console.log(`  После повышения: ${rankShortName(s6.league, s6.division)}, ${s6.lp} LP, щит ${s6.demotionShieldGames}`)

console.log(line)
console.log('▸ 6а. Провал Bo5 (3 поражения) — остаёмся в ранге с 80 LP')
let s6a = state({ league: 0, division: 3, lp: 100, mmr: 340, promo: { bestOf: 5, wins: 1, losses: 2 } })
s6a = play('  Матч 4 — поражение (третье) → серия закрыта', s6a, 'loss', 360)
console.log(`  После провала: ${rankShortName(s6a.league, s6a.division)}, ${s6a.lp} LP`)

// 7. Падение на 0 LP -----------------------------------------------------------
console.log(line)
console.log('▸ 7. Поражения на 0 LP: щит → щит → понижение → дно лестницы')
let s7 = state({ league: 0, division: 2, lp: 0, mmr: 220, demotionShieldGames: 2 }) // Бронза II
s7 = play('  Поражение на 0 LP — тратится 1 игра щита', s7, 'loss', 220)
s7 = play('  Ещё поражение на 0 LP — щит исчерпан', s7, 'loss', 220)
s7 = play('  Ещё поражение на 0 LP без щита — понижение (lp = 85)', s7, 'loss', 220)
s7 = play('  Поражение в Бронзе IV на 0 LP — дно, ниже не понижаем', state({ league: 0, division: 0, lp: 0, mmr: 20 }), 'loss', 20)

// 8. Ничья ----------------------------------------------------------------------
play(
  '8. Ничья с равным: mmr по Эло (score 0.5), LP не меняются',
  state({ league: 0, division: 2, lp: 45, mmr: 220 }),
  'tie',
  220,
)

console.log(line)
console.log('Готово. Все сценарии — чистые вызовы applyDuelResult из src/lib/ranked.ts.')
