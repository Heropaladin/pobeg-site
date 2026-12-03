#!/usr/bin/env node
// ─── Разовая миграция: SQLite (db/custom.db) → Supabase PostgreSQL ───────────
// Переносит ВСЕ таблицы с сохранением id (прогресс players ссылается на
// постоянные id юнитов). Idempotent: повторный запуск пропускает существующие
// строки (per-row skip on unique conflict).
//
// PlayerStats (критичная таблица прогресса): объединение двух источников —
//   1) db/custom.db (живая база песочницы, свежее),
//   2) новейший прод-снапшот db/remote-backups/prod-*.db.gz (эпоха 30.11) —
// побеждает строка с большим totalXp. Социальные таблицы (друзья/жопы/чат) —
// объединение union-skip. Остальное — из primary.
//
// Запуск: set -a && source .env && set +a && bun scripts/migrate-sqlite-to-pg.mjs

import { Database } from 'bun:sqlite'
import { gunzipSync } from 'node:zlib'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'

const PROJECT = '/home/z/my-project'
const PRIMARY_PATH = path.join(PROJECT, 'db', 'custom.db')
const BACKUPS_DIR = path.join(PROJECT, 'db', 'remote-backups')

const prisma = new PrismaClient()

// ── Helpers ──────────────────────────────────────────────────────────────────
function parseDate(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return new Date(v)
  let s = String(v).trim()
  if (!s) return null
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    s = s.replace(' ', 'T')
    if (s.includes('+00:00')) s = s.replace('+00:00', 'Z')
    else if (!/Z$|[+-]\d{2}:\d{2}$/.test(s)) s += 'Z'
  }
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

function parseJson(v, fallback = []) {
  if (v == null) return fallback
  if (typeof v === 'object') return v
  try {
    return JSON.parse(String(v))
  } catch {
    return fallback
  }
}

function parseBool(v) {
  if (v == null) return false
  return v === 1 || v === true || v === '1' || v === 'true'
}

function rows(sqlite, sql) {
  return sqlite.prepare(sql).all()
}

function newestBackup() {
  try {
    const files = readdirSync(BACKUPS_DIR)
      .filter((f) => f.startsWith('prod-') && f.endsWith('.db.gz'))
      .map((f) => {
        const full = path.join(BACKUPS_DIR, f)
        return { full, m: statSync(full).mtimeMs }
      })
      .sort((a, b) => b.m - a.m)
    return files[0]?.full ?? null
  } catch {
    return null
  }
}

// ── Mappings: table → { model, map(row) } ────────────────────────────────────
// Порядок = порядок вставки (сначала родители, FK-цели).
const MAPPINGS = [
  ['Course', (r) => ({ id: r.id, name: r.name, emoji: r.emoji, speechLang: r.speechLang, description: r.description, order: r.order, createdAt: parseDate(r.createdAt) })],
  ['Unit', (r) => ({ id: r.id, courseId: r.courseId, title: r.title, subtitle: r.subtitle, order: r.order, createdAt: parseDate(r.createdAt) })],
  ['LessonStep', (r) => ({ id: r.id, unitId: r.unitId, order: r.order, kind: r.kind, title: r.title, subtitle: r.subtitle, body: parseJson(r.body, {}) })],
  ['Word', (r) => ({ id: r.id, unitId: r.unitId, term: r.term, translation: r.translation, transcription: r.transcription, example: r.example, audioUrl: r.audioUrl, kind: r.kind, order: r.order })],
  ['GrammarRule', (r) => ({ id: r.id, unitId: r.unitId, title: r.title, explanation: r.explanation, examples: parseJson(r.examples, []), order: r.order })],
  ['Question', (r) => ({ id: r.id, unitId: r.unitId, type: r.type, topic: r.topic, prompt: r.prompt, options: parseJson(r.options, null), correctAnswer: r.correctAnswer, explanation: r.explanation, audioText: r.audioText, audioUrl: r.audioUrl, imageUrl: r.imageUrl, ruleTag: r.ruleTag, minWords: r.minWords, requiredTokens: r.requiredTokens, createdAt: parseDate(r.createdAt) })],
  ['BroccoliList', (r) => ({ id: r.id, name: r.name, emoji: r.emoji, createdAt: parseDate(r.createdAt), updatedAt: parseDate(r.updatedAt) })],
  ['BroccoliWord', (r) => ({ id: r.id, listId: r.listId, term: r.term, translation: r.translation, altTranslations: r.altTranslations, order: r.order })],
  ['PlayerStats', (r) => ({
    id: r.id, username: r.username ?? null, passwordHash: r.passwordHash, passwordSalt: r.passwordSalt,
    name: r.name, avatar: r.avatar, avatarGen: r.avatarGen, xp: r.xp, totalXp: r.totalXp,
    rating: r.rating, wins: r.wins, losses: r.losses, ties: r.ties, streak: r.streak,
    bestStreak: r.bestStreak, bestSpeedrun: r.bestSpeedrun, weeklyPoints: r.weeklyPoints, league: r.league,
    owned: parseJson(r.owned, []), studyStreak: r.studyStreak, bestStudyStreak: r.bestStudyStreak,
    bips: r.bips, bunsEarned: r.bunsEarned, lastStudyDay: r.lastStudyDay, tzOffsetMinutes: r.tzOffsetMinutes,
    unitsCompleted: r.unitsCompleted, wordsLearned: r.wordsLearned, unitsDone: parseJson(r.unitsDone, []),
    weekStart: parseDate(r.weekStart) ?? new Date(), lastSeen: parseDate(r.lastSeen) ?? new Date(),
    createdAt: parseDate(r.createdAt) ?? new Date(),
    mmr: r.mmr, rankLeague: r.rankLeague, rankDiv: r.rankDiv, lp: r.lp, demotionShield: r.demotionShield,
    promoBestOf: r.promoBestOf, promoWins: r.promoWins, promoLosses: r.promoLosses,
    activityKey: r.activityKey, activityLabel: r.activityLabel, activityAt: parseDate(r.activityAt),
    isTest: parseBool(r.isTest),
  })],
  ['GalinasBun', (r) => ({ id: r.id, playerId: r.playerId, index: r.index, source: r.source, giftText: r.giftText, giftState: r.giftState, giftUpdatedAt: parseDate(r.giftUpdatedAt), createdAt: parseDate(r.createdAt) })],
  ['FrogEscape', (r) => ({
    playerId: r.playerId, frogName: r.frogName, alive: parseBool(r.alive), dayNumber: r.dayNumber,
    dailyNorm: r.dailyNorm, fedToday: r.fedToday, totalWords: r.totalWords, escapes: r.escapes,
    deaths: r.deaths, bestTotalWords: r.bestTotalWords, lastDayKey: r.lastDayKey,
    tzOffsetMinutes: r.tzOffsetMinutes, fedWords: parseJson(r.fedWords, []),
    godUnlocked: parseBool(r.godUnlocked), ritualQueue: parseJson(r.ritualQueue, []),
    ritualTotal: r.ritualTotal, ritualBurned: r.ritualBurned,
    createdAt: parseDate(r.createdAt) ?? new Date(), updatedAt: parseDate(r.updatedAt) ?? new Date(),
  })],
  ['DuelRivalDay', (r) => ({ id: r.id, pairKey: r.pairKey, day: r.day, aId: r.aId, bId: r.bId, aWins: r.aWins, bWins: r.bWins, beepGiven: r.beepGiven, beepAt: parseDate(r.beepAt), settledAt: parseDate(r.settledAt) })],
  ['DuelRivalry', (r) => ({ id: r.id, pairKey: r.pairKey, aId: r.aId, bId: r.bId, startedAt: parseDate(r.startedAt) ?? new Date(), lastDuelAt: parseDate(r.lastDuelAt) ?? new Date(), bunsA: r.bunsA, bunsB: r.bunsB, updatedAt: parseDate(r.updatedAt) ?? new Date() })],
  ['ShopAvatar', (r) => ({ id: r.id, url: r.url, name: r.name, price: r.price, imageData: r.imageData, createdAt: parseDate(r.createdAt) })],
  ['CustomAvatar', (r) => ({ id: r.id, url: r.url, imageData: r.imageData, createdAt: parseDate(r.createdAt) })],
  ['DeletedAccount', (r) => ({ id: r.id, username: r.username, name: r.name, deletedAt: parseDate(r.deletedAt) ?? new Date() })],
  ['ContentTombstone', (r) => ({ id: r.id, kind: r.kind, courseId: r.courseId, courseName: r.courseName, unitId: r.unitId, title: r.title, deletedAt: parseDate(r.deletedAt) ?? new Date() })],
  ['DbMeta', (r) => ({ id: r.id, value: r.value, createdAt: parseDate(r.createdAt) ?? new Date() })],
  ['FrogWordPair', (r) => ({ id: r.id, ru: r.ru, en: r.en, valid: parseBool(r.valid), note: r.note, createdAt: parseDate(r.createdAt) })],
  ['FriendLink', (r) => ({ id: r.id, playerId: r.playerId, friendId: r.friendId, createdAt: parseDate(r.createdAt) ?? new Date() })],
  ['JopaLink', (r) => ({ id: r.id, playerId: r.playerId, jopaId: r.jopaId, createdAt: parseDate(r.createdAt) ?? new Date() })],
  ['JopaRequest', (r) => ({ id: r.id, fromId: r.fromId, toId: r.toId, createdAt: parseDate(r.createdAt) ?? new Date() })],
  ['FriendRequest', (r) => ({ id: r.id, fromId: r.fromId, toId: r.toId, status: r.status, message: r.message, createdAt: parseDate(r.createdAt) ?? new Date() })],
  ['FriendMessage', (r) => ({ id: r.id, fromId: r.fromId, toId: r.toId, text: r.text, readAt: parseDate(r.readAt), editedAt: parseDate(r.editedAt), replyToId: r.replyToId ?? null, createdAt: parseDate(r.createdAt) ?? new Date() })],
]

const TABLES = MAPPINGS.map(([t]) => t)

// ── Load sources ─────────────────────────────────────────────────────────────
console.log('[mig] открываю primary:', PRIMARY_PATH)
const primary = new Database(PRIMARY_PATH, { readonly: true })

let snapshotPath = null
try {
  snapshotPath = newestBackup()
  console.log('[mig] новейший прод-снапшот:', snapshotPath ?? 'нет')
} catch (e) {
  console.warn('[mig] не удалось перечислить бэкапы:', e?.message ?? e)
}

let snapshot = null
if (snapshotPath) {
  const gz = readFileSync(snapshotPath)
  const plain = gunzipSync(gz)
  const tmp = '/tmp/prod-snapshot-mig.db'
  writeFileSync(tmp, plain)
  snapshot = new Database(tmp, { readonly: true })
}

function tableRows(sqlite, table) {
  if (!sqlite) return []
  try {
    const q = table === 'FriendMessage'
      ? 'SELECT * FROM FriendMessage ORDER BY (CASE WHEN replyToId IS NULL THEN 0 ELSE 1 END)'
      : `SELECT * FROM "${table}"`
    return rows(sqlite, q)
  } catch (e) {
    console.warn(`[mig] ${table}: таблица не читается (${e?.message ?? e})`)
    return []
  }
}

// ── PlayerStats merge: побеждает больший totalXp ─────────────────────────────
const primaryPlayers = tableRows(primary, 'PlayerStats')
const snapshotPlayers = tableRows(snapshot, 'PlayerStats')
const merged = new Map()
for (const p of primaryPlayers) merged.set(p.id, { row: p, src: 'primary' })
for (const p of snapshotPlayers) {
  const cur = merged.get(p.id)
  if (!cur) merged.set(p.id, { row: p, src: 'snapshot' })
  else if (Number(p.totalXp ?? 0) > Number(cur.row.totalXp ?? 0)) merged.set(p.id, { row: p, src: 'snapshot (totalXp больше)' })
}
const playerRows = [...merged.values()]
console.log(`[mig] PlayerStats: primary=${primaryPlayers.length}, snapshot=${snapshotPlayers.length}, merged=${playerRows.length}`)
const snapshotOnlyPlayers = new Set(playerRows.filter((x) => x.src !== 'primary').map((x) => x.row.id))

// ── Insert ───────────────────────────────────────────────────────────────────
const inserted = {}
const skipped = {}

async function insertRows(table, list, label) {
  inserted[table] = inserted[table] ?? 0
  skipped[table] = skipped[table] ?? 0
  const mapping = MAPPINGS.find(([t]) => t === table)?.[1]
  const mapped = []
  for (const raw of list) {
    try {
      mapped.push(mapping(raw))
    } catch (e) {
      console.warn(`[mig] ${table}: строка ${raw?.id ?? '?'} не смапилась: ${e?.message ?? e}`)
      skipped[table]++
    }
  }
  // Пакетная вставка (пулер латентный — построчно было бы часами).
  // skipDuplicates глотает повторы (идемпотентность перезапуска), FK-ошибки
  // всего пакета → фолбэк на построчную вставку этого пакета.
  const CH = 100
  for (let i = 0; i < mapped.length; i += CH) {
    const chunk = mapped.slice(i, i + CH)
    try {
      const res = await prisma[model(table)].createMany({ data: chunk, skipDuplicates: true })
      inserted[table] += res.count
      skipped[table] += chunk.length - res.count
    } catch {
      for (const data of chunk) {
        try {
          await prisma[model(table)].create({ data })
          inserted[table]++
        } catch (e) {
          const code = e?.code ?? ''
          if (code !== 'P2002' && code !== 'P2003') {
            console.warn(`[mig] ${table}: строка не вставлена: ${e?.message?.slice(0, 140) ?? e}`)
          }
          skipped[table]++
        }
      }
    }
  }
  console.log(`[mig] ${label ?? table}: вставлено ${inserted[table]}, пропущено ${skipped[table]}`)
}

// prisma-модель: PlayerStats → playerStats, FriendMessage → friendMessage и т.д.
const model = (t) => t.charAt(0).toLowerCase() + t.slice(1)

async function run() {
  for (const [table] of MAPPINGS) {
    if (table === 'PlayerStats') {
      await insertRows(table, playerRows.map((x) => x.row), `PlayerStats (merged)`)
      continue
    }
    if (['GalinasBun', 'FrogEscape'].includes(table)) {
      // primary целиком + снапшот-строки игроков, которых нет в primary
      const primRows = tableRows(primary, table)
      const snapRows = tableRows(snapshot, table).filter((r) => snapshotOnlyPlayers.has(r.playerId))
      await insertRows(table, [...primRows, ...snapRows], `${table} (primary + snapshot-only игроки)`)
      continue
    }
    if (['FriendLink', 'JopaLink', 'JopaRequest', 'FriendRequest', 'FriendMessage', 'ContentTombstone'].includes(table)) {
      // union: primary first, затем строки снапшота (conflict → skip)
      const primRows = tableRows(primary, table)
      await insertRows(table, primRows, `${table} (primary)`)
      const snapRows = tableRows(snapshot, table)
      if (snapRows.length) await insertRows(table, snapRows, `${table} (snapshot-union)`)
      continue
    }
    await insertRows(table, tableRows(primary, table), `${table}`)
  }

  // Итог: фактические счётчики в Postgres
  console.log('\n[mig] === ИТОГ В POSTGRES ===')
  for (const [table] of MAPPINGS) {
    const count = await prisma[model(table)].count()
    console.log(`  ${table}: ${count}`)
  }
}

run()
  .catch((e) => {
    console.error('[mig] ФАТАЛЬНО:', e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
