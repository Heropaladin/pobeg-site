// Разовая операция для «бубочки галлины»: выдать одноразовую отсрочку +1 час
// (судный день сегодня наступит на час позже — до 01:00 локального времени).
// Лягушка уже жива (проверено осмотром), бипка за сегодня уже начислена.
// Запуск: DATABASE_URL=<supabase> bun scripts/fix-bubochki.mts
import { godFrogAction } from '../src/lib/server/frog'
import { db } from '../src/lib/db'

async function main() {
  const playerId = '79bf0b3c-4ce7-4aa5-bbaa-ecbacec3d4c2'
  const frogId = 'frog_da79e8e0-e955-44ab-8a1f-db318c2e7c47'

  const before = await db.frogEscape.findUnique({ where: { id: frogId } })
  if (!before || before.playerId !== playerId) throw new Error('Лягушка не найдена')
  console.log('До:', JSON.stringify({ alive: before.alive, dayNumber: before.dayNumber, extendMinutes: before.extendMinutes, lastDayKey: before.lastDayKey, doneDayKey: before.doneDayKey }))

  if (before.alive) {
    // Одноразовая отсрочка: судный день на час позже; при ролловере снимется сама
    const res = await godFrogAction({ targetPlayerId: playerId, frogId, action: 'extend' })
    if (!res.ok) throw new Error(res.error)
    console.log('Отсрочка выдана: extendMinutes =', res.state.extendMinutes, '→ дедлайн сегодня 01:00 локального времени игрока')
  } else {
    const res = await godFrogAction({ targetPlayerId: playerId, frogId, action: 'resurrect' })
    if (!res.ok) throw new Error(res.error)
    console.log('Лягушка воскрешена мгновенно: alive =', res.state.alive, ', день', res.state.dayNumber)
  }

  const after = await db.frogEscape.findUnique({ where: { id: frogId } })
  console.log('После:', JSON.stringify({ alive: after?.alive, dayNumber: after?.dayNumber, extendMinutes: after?.extendMinutes }))

  const p = await db.playerStats.findUnique({ where: { id: playerId } })
  console.log('Бипки:', JSON.stringify({ bips: p?.bips, studyStreak: p?.studyStreak, lastStudyDay: p?.lastStudyDay }))
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
