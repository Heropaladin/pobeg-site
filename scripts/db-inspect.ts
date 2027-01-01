/**
 * Осмотр БД: игрок «Бубочки Галины» (бипки/стрик), японские слова со странными
 * переводами, колоды. Запуск: bun scripts/db-inspect.ts
 */
import { Client } from 'pg'

const fs = require('fs')
if (!process.env.DATABASE_URL) {
  const env = fs.readFileSync('.env', 'utf8')
  const m = env.match(/DATABASE_URL="([^"]+)"/)
  if (m) process.env.DATABASE_URL = m[1]
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()

  // 1. Игрок Бубочки Галины
  const players = await client.query(
    `SELECT id, name, username, xp, "totalXp", "studyStreak", "bestStudyStreak", bips, "bunsEarned",
            "lastStudyDay", "tzOffsetMinutes", "lastSeen", "unitsDone", "isTest"
     FROM "PlayerStats" WHERE name ILIKE '%бубочки%' OR username ILIKE '%бубочки%' OR name ILIKE '%галл%'`,
  )
  console.log('=== PLAYERS ===')
  for (const p of players.rows) console.log(JSON.stringify(p, null, 2))

  // 2. Японские слова со «странными» переводами (не кириллица)
  const weird = await client.query(
    `SELECT id, word, translation, transcription, language, folder, created_at
     FROM vocabulary
     WHERE language = 'ja'
       AND translation <> ''
       AND translation !~* '[а-яё]'
     ORDER BY created_at DESC`,
  )
  console.log(`=== JA words with non-Cyrillic translations: ${weird.rows.length} ===`)
  for (const r of weird.rows) {
    console.log(`  ${r.word}  →  «${r.translation}»  [${r.transcription}] folder=${r.folder} ${r.created_at}`)
  }

  const totalJa = await client.query(`SELECT count(*) FROM vocabulary WHERE language='ja'`)
  console.log('total ja vocabulary:', totalJa.rows[0].count)

  // 3. Колоды
  const decks = await client.query(
    `SELECT d.id, d.name, d.language, d."userId", p.name AS owner, count(di.id) AS items
     FROM decks d LEFT JOIN deck_items di ON di.deck_id = d.id
     LEFT JOIN "PlayerStats" p ON p.id = d."userId"
     GROUP BY d.id, p.name ORDER BY d.created_at DESC LIMIT 30`,
  )
  console.log('=== DECKS ===')
  for (const d of decks.rows) console.log(`  ${d.name} [${d.language}] owner=${d.owner} items=${d.items} id=${d.id}`)

  await client.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
