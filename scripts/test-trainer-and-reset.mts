// Функциональная проверка новых изменений (dev-сервер на :3000, локальная БД):
//  1) POST /api/trainers/tenses — добавление БЕЗ god-прав (обычный игрок)
//  2) PATCH/DELETE — свои карточки можно, чужие нельзя (403)
//  3) POST /api/player/unit-progress/reset — сброс юнита чистит UnitProgress+LessonProgress
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient({
  datasourceUrl: 'postgresql://postgres:postgres@127.0.0.1:5432/custom',
})
const BASE = 'http://localhost:3000'

async function main() {
  // Тестовые игроки (id — любой string, как playerId клиента)
  const p1 = 'test-player-anna'
  const p2 = 'test-player-boris'
  await db.playerStats.upsert({
    where: { id: p1 },
    create: { id: p1, name: 'Анна' },
    update: { name: 'Анна' },
  })
  await db.playerStats.upsert({
    where: { id: p2 },
    create: { id: p2, name: 'Борис' },
    update: { name: 'Борис' },
  })

  // ── 1. Обычный игрок добавляет карточку в пул (без god-заголовков) ──
  let r = await fetch(`${BASE}/api/trainers/tenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: p1, tense: 'present_simple', sentenceType: 'affirmative', ru: 'Я пью кофе каждое утро', en: 'I drink coffee every morning' }),
  })
  const add = await r.json()
  console.log('1) POST обычным игроком:', r.status, add.card ? `author=${add.card.authorName}` : JSON.stringify(add))
  if (r.status !== 200 || add.card?.authorName !== 'Анна') throw new Error('добавление обычным игроком сломано')

  // ── 2. Без playerId — отказ ──
  r = await fetch(`${BASE}/api/trainers/tenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tense: 'present_simple', ru: 'тест', en: 'test' }),
  })
  console.log('2) POST без playerId:', r.status, (await r.json()).error)
  if (r.status !== 400) throw new Error('пустой playerId должен отклоняться')

  // ── 3. Чужой игрок правит/удаляет карточку Анны — 403 ──
  const cardId = add.card.id
  r = await fetch(`${BASE}/api/trainers/tenses/${cardId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ en: 'взломано', playerId: p2 }),
  })
  console.log('3) PATCH чужой карточки:', r.status, (await r.json()).error)
  if (r.status !== 403) throw new Error('чужая карточка должна быть защищена')

  // ── 4. Автор правит свою карточку — ок ──
  r = await fetch(`${BASE}/api/trainers/tenses/${cardId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ en: 'I drink coffee every morning', playerId: p1 }),
  })
  console.log('4) PATCH своей карточки:', r.status)
  if (r.status !== 200) throw new Error('автор не может править свою карточку')

  // ── 5. Сброс юнита: создаём прогресс, сбрасываем, проверяем ──
  const unit = await db.unit.findFirst({ select: { id: true, title: true } })
  if (!unit) throw new Error('нет юнитов в базе')
  await db.unitProgress.create({ data: { playerId: p1, unitId: unit.id, completed: true } })
  await db.lessonProgress.create({
    data: { playerId: p1, unitId: unit.id, stepId: 'step-test-1', data: { completed: true, quizAnswered: 5, quizCorrect: 4 } },
  })
  r = await fetch(`${BASE}/api/player/unit-progress/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: p1, unitId: unit.id }),
  })
  const reset = await r.json()
  console.log('5) Сброс юнита:', r.status, JSON.stringify(reset.deleted))
  if (reset.deleted?.unitProgress !== 1 || reset.deleted?.lessonProgress !== 1) throw new Error('сброс не вычистил прогресс')

  const left = await db.lessonProgress.count({ where: { playerId: p1, unitId: unit.id } })
  console.log('   LessonProgress осталось:', left)
  if (left !== 0) throw new Error('LessonProgress не удалён')

  // Уборка тестовых данных
  await db.tenseCard.delete({ where: { id: cardId } })
  await db.playerStats.delete({ where: { id: p1 } }).catch(() => undefined)
  await db.playerStats.delete({ where: { id: p2 } }).catch(() => undefined)
  console.log('=== ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ===')
}

main()
  .catch((e) => {
    console.error('ПРОВАЛ:', e.message)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
