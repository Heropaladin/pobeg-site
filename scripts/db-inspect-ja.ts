/**
 * Полный осмотр японской лексики и колоды «Японский тест 30.12.26».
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

  const all = await client.query(
    `SELECT id, word, translation, transcription, language, folder, created_at
     FROM vocabulary WHERE language = 'ja' ORDER BY created_at ASC`,
  )
  console.log(`=== ALL JA vocabulary (${all.rows.length}) ===`)
  for (const r of all.rows) {
    console.log(`  ${r.word}  →  «${r.translation}»  [${r.transcription}] folder="${r.folder}" ${r.created_at.toISOString().slice(0, 16)}`)
  }

  // Колоды Li с ja
  const deckId = 'cmy9l3tpk0002gr0v14c6jhh6'
  const items = await client.query(
    `SELECT di.id, v.word, v.translation, v.transcription, di.mastery_level AS "masteryLevel"
     FROM deck_items di JOIN vocabulary v ON v.id = di.vocabulary_id
     WHERE di.deck_id = $1 ORDER BY di.created_at ASC`,
    [deckId],
  )
  console.log(`=== Deck «Японский тест 30.12.26» items (${items.rows.length}) ===`)
  for (const r of items.rows) {
    console.log(`  ${r.word}  →  «${r.translation}»  [${r.transcription}] lvl=${r.masteryLevel}`)
  }

  // Кто создал эти слова (folder пустой) — есть ли ещё «мусорные» словарные записи на других языках?
  const latin = await client.query(
    `SELECT id, word, translation, language, created_at FROM vocabulary
     WHERE translation ~ '[A-Za-z]{3,}' AND language IN ('ja','es','en','de','fr')
     ORDER BY created_at DESC LIMIT 30`,
  )
  console.log(`=== translations containing Latin words (${latin.rows.length}) ===`)
  for (const r of latin.rows) {
    console.log(`  [${r.language}] ${r.word}  →  «${r.translation}»  ${r.created_at.toISOString().slice(0, 16)}`)
  }

  await client.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
