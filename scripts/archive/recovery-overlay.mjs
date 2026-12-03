#!/usr/bin/env node
// ─── Оверлей восстановления прогресса (эпоха 25–27 ноября) ─────────────────────
// ЧТО ЭТО: li потерял прогресс 27.11 (затирание базы), затем 30.11 деплой стёр
// и пересозданный прогресс. В зеркалах песочницы (/tmp/my-project/db/backups,
// снимки 26.11 19:xx и 27.11 05:xx) нашлись ПОЛНЫЕ строки той эпохи:
//   li       — xp 6555, лягушка «Галлина Пердушка Квакушк» (2 слова), булочки;
//   бубочки  — xp 361 / totalXp 1078, аватар гаара, булочки с подарком.
// Скрипт ПЕРЕНОСИТ эти строки в целевую базу:
//   node scripts/recovery-overlay.mjs <целевой.db> [--force]
//   --force — применить безусловно (разовая заливка в живую базу песочницы);
//   без него — только если целевая строка «беднее» восстановленной (totalXp
//   меньше), чтобы после деплоя-восстановления оверлей сам выключался и не
//   откатывал свежий прогресс игрока.
// АВТОРИЗАЦИЮ (passwordHash/Salt) НЕ ТРОГАЕМ — логины должны работать как есть.

import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'

const SRC_LI = '/tmp/my-project/db/backups/custom-2026-11-26-19.db'
const SRC_BUB = '/tmp/my-project/db/backups/custom-2026-11-27-05.db'
const SRC_FROG = '/tmp/my-project/db/backups/custom-2026-11-26-19.db'
// База с актуальной строкой-логином бубочек (для INSERT, если в цели её нет)
const AUTH_SOURCE_DB = process.env.RECOVERY_AUTH_SOURCE || '/tmp/prod-dump2.db'

const LI_ID = '7361d27c-1296-4c2f-8a01-db59d47391d6'
const BUB_USERNAME = 'бубочки галлины'
const BUB_RECOVERED_TOTAL_XP = 1078
const LI_RECOVERED_TOTAL_XP = 606

const targetPath = process.argv[2]
const force = process.argv.includes('--force')
if (!targetPath) {
  console.error('usage: node scripts/recovery-overlay.mjs <target.db> [--force]')
  process.exit(1)
}
for (const src of [SRC_LI, SRC_BUB, SRC_FROG]) {
  if (!fs.existsSync(src)) {
    console.error(`исходник эпохи недоступен: ${src}`)
    process.exit(1)
  }
}

const srcLi = new DatabaseSync(SRC_LI, { readonly: true })
const srcBub = new DatabaseSync(SRC_BUB, { readonly: true })
const srcFrog = new DatabaseSync(SRC_FROG, { readonly: true })
const target = new DatabaseSync(targetPath)
target.exec('PRAGMA busy_timeout = 8000')

let changes = 0
const log = (msg) => console.log(`[recovery] ${msg}`)

target.exec('BEGIN')
try {
  // ── li: UPDATE прогресс-полей по постоянному id ─────────────────────────────
  const li = target.prepare('SELECT id, username, totalXp, xp FROM PlayerStats WHERE id = ?').get(LI_ID)
  if (li) {
    if (force || Number(li.totalXp) < LI_RECOVERED_TOTAL_XP) {
      const row = srcLi.prepare('SELECT * FROM PlayerStats WHERE id = ?').get(LI_ID)
      if (row) {
        target
          .prepare(
            `UPDATE PlayerStats SET
              xp = ?, totalXp = ?, rating = ?, wins = ?, losses = ?, ties = ?,
              streak = ?, bestStreak = ?, bestSpeedrun = ?, weeklyPoints = ?, league = ?,
              owned = ?, avatar = ?, avatarGen = ?,
              studyStreak = ?, bestStudyStreak = ?, bips = ?, bunsEarned = ?,
              lastStudyDay = ?, tzOffsetMinutes = ?, unitsCompleted = ?, wordsLearned = ?, unitsDone = ?,
              weekStart = ?, mmr = ?, rankLeague = ?, rankDiv = ?, lp = ?,
              demotionShield = ?, promoBestOf = ?, promoWins = ?, promoLosses = ?, isTest = ?
             WHERE id = ?`,
          )
          .run(
            row.xp, row.totalXp, row.rating, row.wins, row.losses, row.ties,
            row.streak, row.bestStreak, row.bestSpeedrun, row.weeklyPoints, row.league,
            row.owned, row.avatar, row.avatarGen,
            row.studyStreak, row.bestStudyStreak, row.bips, row.bunsEarned,
            row.lastStudyDay, row.tzOffsetMinutes, row.unitsCompleted, row.wordsLearned, row.unitsDone,
            row.weekStart, row.mmr, row.rankLeague, row.rankDiv, row.lp,
            row.demotionShield, row.promoBestOf, row.promoWins, row.promoLosses, row.isTest,
            LI_ID,
          )
        changes++
        log(`li: прогресс восстановлен (xp ${row.xp}, totalXp ${row.totalXp}, owned ${row.owned})`)
      }
    } else {
      log(`li: цель уже богаче (totalXp ${li.totalXp} ≥ ${LI_RECOVERED_TOTAL_XP}) — пропуск`)
    }
  } else {
    log('li: строки нет в цели — не воскрешаем (только прогресс существующих)')
  }

  // ── бубочки: ищем по ЛОГИНУ (id менялся между эпохами) ──────────────────────
  const bub = target.prepare('SELECT id, username, totalXp FROM PlayerStats WHERE username = ?').get(BUB_USERNAME)
  let bubId = bub?.id
  if (bub) {
    if (force || Number(bub.totalXp) < BUB_RECOVERED_TOTAL_XP) {
      const row = srcBub.prepare('SELECT * FROM PlayerStats WHERE username = ?').get(BUB_USERNAME)
      if (row) {
        target
          .prepare(
            `UPDATE PlayerStats SET
              xp = ?, totalXp = ?, rating = ?, wins = ?, losses = ?, ties = ?,
              streak = ?, bestStreak = ?, bestSpeedrun = ?, weeklyPoints = ?, league = ?,
              owned = ?, avatar = ?, avatarGen = ?,
              studyStreak = ?, bestStudyStreak = ?, bips = ?, bunsEarned = ?,
              lastStudyDay = ?, tzOffsetMinutes = ?, unitsCompleted = ?, wordsLearned = ?, unitsDone = ?,
              weekStart = ?, mmr = ?, rankLeague = ?, rankDiv = ?, lp = ?,
              demotionShield = ?, promoBestOf = ?, promoWins = ?, promoLosses = ?, isTest = ?
             WHERE id = ?`,
          )
          .run(
            row.xp, row.totalXp, row.rating, row.wins, row.losses, row.ties,
            row.streak, row.bestStreak, row.bestSpeedrun, row.weeklyPoints, row.league,
            row.owned, row.avatar, row.avatarGen,
            row.studyStreak, row.bestStudyStreak, row.bips, row.bunsEarned,
            row.lastStudyDay, row.tzOffsetMinutes, row.unitsCompleted, row.wordsLearned, row.unitsDone,
            row.weekStart, row.mmr, row.rankLeague, row.rankDiv, row.lp,
            row.demotionShield, row.promoBestOf, row.promoWins, row.promoLosses, row.isTest,
            bub.id,
          )
        changes++
        log(`бубочки: прогресс восстановлен (xp ${row.xp}, totalXp ${row.totalXp}, owned ${row.owned})`)
      }
    } else {
      log(`бубочки: цель уже богаче (totalXp ${bub.totalXp} ≥ ${BUB_RECOVERED_TOTAL_XP}) — пропуск`)
    }
  } else {
    // В цели бубочек нет вовсе: нужна строка-логин из эталона (пароль 1234)
    let authRow = null
    try {
      const authDb = new DatabaseSync(AUTH_SOURCE_DB, { readonly: true })
      authRow = authDb.prepare('SELECT * FROM PlayerStats WHERE username = ?').get(BUB_USERNAME)
      authDb.close()
    } catch {
      // эталона нет под рукой
    }
    const row = srcBub.prepare('SELECT * FROM PlayerStats WHERE username = ?').get(BUB_USERNAME)
    if (row && authRow) {
      bubId = authRow.id
      target
        .prepare(
          `INSERT INTO PlayerStats
            (id, username, passwordHash, passwordSalt, name, avatar, avatarGen, xp, totalXp, rating,
             wins, losses, ties, streak, bestStreak, bestSpeedrun, weeklyPoints, league, owned,
             studyStreak, bestStudyStreak, bips, bunsEarned, lastStudyDay, tzOffsetMinutes,
             unitsCompleted, wordsLearned, unitsDone, weekStart, lastSeen, createdAt,
             mmr, rankLeague, rankDiv, lp, demotionShield, promoBestOf, promoWins, promoLosses, isTest)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          authRow.id, BUB_USERNAME, authRow.passwordHash, authRow.passwordSalt, row.name, row.avatar, row.avatarGen,
          row.xp, row.totalXp, row.rating, row.wins, row.losses, row.ties, row.streak, row.bestStreak,
          row.bestSpeedrun, row.weeklyPoints, row.league, row.owned, row.studyStreak, row.bestStudyStreak,
          row.bips, row.bunsEarned, row.lastStudyDay, row.tzOffsetMinutes, row.unitsCompleted, row.wordsLearned,
          row.unitsDone, row.weekStart, Date.now(), Date.now(), row.mmr, row.rankLeague, row.rankDiv, row.lp,
          row.demotionShield, row.promoBestOf, row.promoWins, row.promoLosses, row.isTest,
        )
      changes++
      log(`бубочки: аккаунт создан с прогрессом эпохи (id ${bubId}, пароль из эталона)`)
    } else {
      log('бубочки: нет ни строки в цели, ни эталона логина — пропуск')
    }
  }

  // ── Лягушки (INSERT OR REPLACE по playerId) ─────────────────────────────────
  if (bubId || bub) {
    for (const [srcDb, username] of [
      [srcFrog, 'li'],
      [srcFrog, BUB_USERNAME],
    ]) {
      const donor = srcDb
        .prepare(
          `SELECT f.* FROM FrogEscape f JOIN PlayerStats p ON p.id = f.playerId WHERE p.username = ?`,
        )
        .get(username)
      if (!donor) {
        log(`лягушка «${username}»: в исходнике не найдена — пропуск`)
        continue
      }
      const targetPlayerId = username === 'li' ? LI_ID : (bubId ?? bub?.id)
      if (!targetPlayerId) continue
      const cur = target.prepare('SELECT playerId FROM FrogEscape WHERE playerId = ?').get(targetPlayerId)
      if (cur && !force) {
        // не откатываем живую лягушку: в цели слова могли уже накормить
        log(`лягушка «${username}»: уже есть в цели — пропуск (не откатываем)`)
        continue
      }
      target
        .prepare(
          `INSERT OR REPLACE INTO FrogEscape
            (playerId, frogName, alive, dayNumber, dailyNorm, fedToday, totalWords, escapes, deaths,
             bestTotalWords, lastDayKey, tzOffsetMinutes, fedWords, createdAt, updatedAt)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          targetPlayerId, donor.frogName, donor.alive, donor.dayNumber, donor.dailyNorm, donor.fedToday,
          donor.totalWords, donor.escapes, donor.deaths, donor.bestTotalWords, donor.lastDayKey,
          donor.tzOffsetMinutes, donor.fedWords, donor.createdAt, Date.now(),
        )
      changes++
      log(`лягушка «${username}»: восстановлена («${donor.frogName}», слов ${donor.totalWords})`)
    }
  }

  // ── Булочки (INSERT OR REPLACE по id строки) ────────────────────────────────
  for (const [srcDb, username] of [
    [srcLi, 'li'],
    [srcBub, BUB_USERNAME],
  ]) {
    const donorPlayer = srcDb.prepare('SELECT id FROM PlayerStats WHERE username = ?').get(username)
    if (!donorPlayer) continue
    const targetPlayerId = username === 'li' ? LI_ID : (bubId ?? bub?.id)
    if (!targetPlayerId) continue
    const buns = srcDb.prepare('SELECT * FROM GalinasBun WHERE playerId = ?').all(donorPlayer.id)
    for (const b of buns) {
      target
        .prepare(
          `INSERT OR REPLACE INTO GalinasBun
            (id, playerId, "index", source, giftText, giftState, giftUpdatedAt, createdAt)
           VALUES (?,?,?,?,?,?,?,?)`,
        )
        .run(b.id, targetPlayerId, b.index, b.source, b.giftText, b.giftState, b.giftUpdatedAt, b.createdAt)
      changes++
    }
    if (buns.length) log(`булочки «${username}»: восстановлено слотов ${buns.length}`)
  }

  target.exec('COMMIT')
  log(`готово: изменений ${changes}${force ? ' (force)' : ''}`)
} catch (e) {
  target.exec('ROLLBACK')
  console.error('[recovery] откат: ', e instanceof Error ? e.message : e)
  process.exit(1)
} finally {
  srcLi.close()
  srcBub.close()
  srcFrog.close()
  target.close()
}
