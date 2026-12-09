// ─── Разовый скрипт: «в» → «б» в русских транскрипциях испанских слов ─────────
// ПРОБЛЕМА: звука [в] в испанском нет — буквы B и V произносятся как [б]
// («la vaca» = [ла бака], «el vino» = [эль бино]). Часть старых слов собрана
// с ошибочной транскрипцией («ла вака») — от локального конвертера и от LLM.
//
// ЧТО ДЕЛАЕТ: идёт по базе и в поле transcription заменяет «в»→«б», «В»→«Б»:
//   1) Vocabulary (глобальный словарь) с language = 'es';
//   2) Word (слова юнитов) курсов, у которых speechLang начинается с 'es'
//      (у Word нет своего поля language — язык наследуется от курса).
//
// ПРАВИЛО БЕЗОПАСНОСТИ: меняем ТОЛЬКО слова, у которых в самом слове есть
// буква b или v (именно они могли дать «в»). Русский перевод не трогаем
// («vino» = «вино» — в переводе «в» законна, правило касается только поля
// transcription). Слова с «в» в транскрипции, но без b/v в термине (например
// «whisky» → «виски») НЕ меняем — они выводятся списком на ручную проверку.
//
// Запуск: bun run scripts/fix-spanish-transcriptions.ts
// Скрипт идемпотентный: повторный запуск ничего не меняет.

import { PrismaClient } from '@prisma/client'
import { readFileSync } from 'fs'
import { join } from 'path'
import { fixSpanishRuTranscription } from '../src/lib/transcribe'

// ── Загрузка DATABASE_URL: shell может подсовывать старый локальный file:… ──
// Приложение работает с Supabase Postgres (см. .env) — берём оттуда.
function resolveDatabaseUrl(): string {
  if (process.env.DATABASE_URL?.startsWith('postgres')) return process.env.DATABASE_URL
  for (const p of [join(import.meta.dir, '..', '.env'), join(process.cwd(), '.env')]) {
    try {
      const env = readFileSync(p, 'utf8')
      const m = env.match(/^DATABASE_URL="(postgres[^"]+)"/m)
      if (m) return m[1]
    } catch {
      // файла нет — пробуем следующий путь
    }
  }
  throw new Error('DATABASE_URL не найден: ни в process.env, ни в .env')
}
process.env.DATABASE_URL = resolveDatabaseUrl()

const db = new PrismaClient()

interface FixResult {
  fixed: number
  skippedNoBv: { word: string; transcription: string }[]
}

async function fixVocabulary(): Promise<FixResult> {
  const rows = await db.vocabulary.findMany({
    where: { language: 'es', transcription: { not: '' } },
    select: { id: true, word: true, transcription: true },
  })
  const result: FixResult = { fixed: 0, skippedNoBv: [] }
  for (const row of rows) {
    if (!/[вВ]/.test(row.transcription)) continue
    // Меняем только там, где «в» могла прийти от букв B/V самого слова
    if (!/[bv]/i.test(row.word)) {
      result.skippedNoBv.push({ word: row.word, transcription: row.transcription })
      continue
    }
    const next = fixSpanishRuTranscription(row.transcription)
    if (next === row.transcription) continue
    await db.vocabulary.update({ where: { id: row.id }, data: { transcription: next } })
    console.log(`  словарь: «${row.word}»: [${row.transcription}] → [${next}]`)
    result.fixed++
  }
  return result
}

async function fixUnitWords(): Promise<FixResult> {
  // У Word нет поля language — язык курса определяем по speechLang («es-ES» и т.п.)
  const rows = await db.word.findMany({
    where: {
      transcription: { not: '' },
      unit: { course: { speechLang: { startsWith: 'es' } } },
    },
    select: { id: true, term: true, transcription: true },
  })
  const result: FixResult = { fixed: 0, skippedNoBv: [] }
  for (const row of rows) {
    if (!/[вВ]/.test(row.transcription)) continue
    if (!/[bv]/i.test(row.term)) {
      result.skippedNoBv.push({ word: row.term, transcription: row.transcription })
      continue
    }
    const next = fixSpanishRuTranscription(row.transcription)
    if (next === row.transcription) continue
    await db.word.update({ where: { id: row.id }, data: { transcription: next } })
    console.log(`  юнит: «${row.term}»: [${row.transcription}] → [${next}]`)
    result.fixed++
  }
  return result
}

async function main() {
  console.log('Исправление испанских транскрипций: «в» → «б» (буквы B/V)\n')
  const vocab = await fixVocabulary()
  console.log(`\nСловарь (Vocabulary, language='es'): исправлено ${vocab.fixed}`)
  if (vocab.skippedNoBv.length) {
    console.log(`  Пропущены (в термине нет b/v — проверить вручную): ${vocab.skippedNoBv.length}`)
    for (const s of vocab.skippedNoBv.slice(0, 20)) console.log(`    · «${s.word}»: [${s.transcription}]`)
  }

  const words = await fixUnitWords()
  console.log(`\nСлова юнитов (Word, испанские курсы): исправлено ${words.fixed}`)
  if (words.skippedNoBv.length) {
    console.log(`  Пропущены (в термине нет b/v — проверить вручную): ${words.skippedNoBv.length}`)
    for (const s of words.skippedNoBv.slice(0, 20)) console.log(`    · «${s.word}»: [${s.transcription}]`)
  }

  console.log('\nГотово.')
  await db.$disconnect()
}

main().catch((e) => {
  console.error('Скрипт упал:', e)
  process.exit(1)
})
