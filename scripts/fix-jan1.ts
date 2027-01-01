/**
 * Правки данных на 1 января (запрос учителя):
 *  1) Чистка мусорных японских слов из словаря (в тесте «Японский тест 30.12.26»
 *     они давали странные варианты «school-Live!», «saint Onii-san» и пустые):
 *       - «おはよう» с пустым переводом — ЧИНИМ (доброе утро / ohayou);
 *       - «がこう», «がっこう — gakkou», «おにいさん — oniisan», «おかあさん — okaasan» —
 *         слово с вклеенной транскрипцией или опечатка + мусорный перевод — УДАЛЯЕМ
 *         (в колоде есть нормальные пары がっこう/おかあさん/おにいさん);
 *  2) Возврат бипок «Бубочки Галлины»: 31.12 она не смогла закрыть день из-за
 *     сбоев сервера — серия «умерла», бипки показывались нулём. Ставим
 *     lastStudyDay=2026-12-31, стрик/бипки 17 (16 + компенсация потерянного дня).
 *  3) Системное сообщение игроку на следующий вход (DbMeta sysmsg:<playerId>).
 *
 * Запуск: DATABASE_URL="..." bun scripts/fix-jan1.ts
 */
import { Client } from 'pg'

const fs = require('fs')
if (!process.env.DATABASE_URL) {
  const env = fs.readFileSync('.env', 'utf8')
  const m = env.match(/DATABASE_URL="([^"]+)"/)
  if (m) process.env.DATABASE_URL = m[1]
}

const PLAYER_ID = '79bf0b3c-4ce7-4aa5-bbaa-ecbacec3d4c2' // Бубочки Галлины
const SYSMSG_KEY = `sysmsg:${PLAYER_ID}`
const SYSMSG_TEXT = 'Это у тебя что под носом? Так это же твои бипки, не теряй их больше, с новым годом 🙂'

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()

  // ── 1а. Чиним おはよう (пустой перевод) ──
  const fixed = await client.query(
    `UPDATE vocabulary SET translation = $1, transcription = $2
     WHERE language = 'ja' AND word = $3 AND translation = ''
     RETURNING id, word, translation`,
    ['доброе утро (утреннее приветствие)', 'ohayou', 'おはよう'],
  )
  console.log('repaired おはよう:', fixed.rows)

  // ── 1б. Удаляем мусорные строки (deck_items/word_progress снесутся каскадом) ──
  const junkWords = ['がこう', 'がっこう — gakkou', 'おにいさん — oniisan', 'おかあさん — okaasan']
  const check = await client.query(
    `SELECT id, word FROM vocabulary WHERE language='ja' AND word = ANY($1)`,
    [junkWords],
  )
  console.log('junk rows found:', check.rows)
  if (check.rows.length === junkWords.length) {
    const del = await client.query(
      `DELETE FROM vocabulary WHERE language='ja' AND word = ANY($1) RETURNING word`,
      [junkWords],
    )
    console.log('deleted:', del.rows.map((r) => r.word))
  } else {
    console.log('ABORT delete: состав мусорных строк не совпал с ожиданием — проверь вручную')
  }

  // ── 2. Возврат бипок ──
  const bip = await client.query(
    `UPDATE "PlayerStats"
     SET "studyStreak" = 17,
         bips = 17,
         "bestStudyStreak" = GREATEST("bestStudyStreak", 17),
         "lastStudyDay" = '2026-12-31'
     WHERE id = $1
     RETURNING id, name, "studyStreak", bips, "bestStudyStreak", "lastStudyDay"`,
    [PLAYER_ID],
  )
  console.log('bips restored:', bip.rows)

  // ── 3. Системное сообщение на следующий вход ──
  const msg = await client.query(
    `INSERT INTO "DbMeta" (id, value, "createdAt")
     VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value
     RETURNING id`,
    [SYSMSG_KEY, SYSMSG_TEXT],
  )
  console.log('system message queued:', msg.rows)

  // Контроль колоды после чистки
  const deckItems = await client.query(
    `SELECT v.word, v.translation FROM deck_items di JOIN vocabulary v ON v.id = di.vocabulary_id
     WHERE di.deck_id = 'cmy9l3tpk0002gr0v14c6jhh6' ORDER BY di.created_at`,
  )
  console.log(`deck items after cleanup (${deckItems.rows.length}):`)
  for (const r of deckItems.rows) console.log(`  ${r.word} → «${r.translation}»`)

  await client.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
