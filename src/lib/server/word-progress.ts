import { db } from '@/lib/db'
import { applyPoints, punishLapse, type SrsFields, type SrsRating } from '@/lib/srs'

// ─── Единый прогресс слова: баллы/уровни из «Побега» и «ГалИНКИ» в одной таблице ──
// Список слов общий (глобальный словарь vocabulary), прогресс у каждого игрока
// свой (word_progress, @@unique playerId+vocabularyId) — другие игроки его не видят.
//
// Точки входа:
//   ensureWordStudied   — слово скормлено лягушке: появляется в прогрессе (серый → изучается)
//   creditWordRepeat    — верный повтор в «Побеге»: +1 балл (уровень растёт по порогам)
//   punishWordMistake   — ошибка в «Побеге»: ошибка учтена, шанс 50% уронить уровень
//   mirrorTrainerAnswer — ответ в тренажёре «ГалИНКИ»: SRS-поля колоды зеркалятся в прогресс
//   progressMapFor      — карта прогресса по списку слов (для словаря курса)
//
// Все записи НЕ фатальны: сбой синхронизации прогресса никогда не ломает игру
// (кормление/повторы/ответы работают и без него).

type ProgressRow = {
  masteryLevel: number
  levelProgress: number
  totalPoints: number
  srsInterval: number
  srsDue: Date | null
  corrects: number
  mistakes: number
}

function fieldsOf(row: Pick<ProgressRow, 'masteryLevel' | 'levelProgress' | 'srsInterval' | 'srsDue'>): SrsFields {
  return {
    masteryLevel: row.masteryLevel,
    levelProgress: row.levelProgress,
    srsInterval: row.srsInterval,
    srsDue: row.srsDue ? row.srsDue.getTime() : 0,
  }
}

// ── Резолвер: слово на изучаемом языке → запись глобального словаря ──────────────
// Приоритет: точное совпадение языка курса → легаси-записи без языка → любая.
// Ищем без учета регистра: игроки и юниты пишут слова с разной капитализацией.
async function resolveVocabularyId(lang: string, word: string): Promise<string | null> {
  const term = word.trim()
  if (!term) return null
  const candidates = await db.vocabulary
    .findMany({
      where: { word: { equals: term, mode: 'insensitive' } },
      select: { id: true, language: true },
      take: 5,
    })
    .catch(() => [])
  if (candidates.length === 0) return null
  const exact = candidates.find((v) => v.language === lang)
  return (exact ?? candidates.find((v) => !v.language) ?? candidates[0]).id
}

/** Записать новые SRS-поля в прогресс (create при отсутствии, иначе update). */
async function writeProgress(
  playerId: string,
  vocabularyId: string,
  next: SrsFields,
  patch: { pointsDelta?: number; correct?: boolean; mistake?: boolean; source?: string },
): Promise<void> {
  const data = {
    masteryLevel: next.masteryLevel,
    levelProgress: next.levelProgress,
    srsInterval: next.srsInterval,
    srsDue: next.srsDue > 0 ? new Date(next.srsDue) : null,
    ...(patch.pointsDelta ? { totalPoints: { increment: patch.pointsDelta } } : {}),
    ...(patch.correct ? { corrects: { increment: 1 } } : {}),
    ...(patch.mistake ? { mistakes: { increment: 1 } } : {}),
    ...(patch.source ? { lastSource: patch.source } : {}),
    lastAnswered: patch.correct || patch.mistake ? new Date() : undefined,
  }
  await db.wordProgress
    .upsert({
      where: { playerId_vocabularyId: { playerId, vocabularyId } },
      create: {
        playerId,
        vocabularyId,
        masteryLevel: next.masteryLevel,
        levelProgress: next.levelProgress,
        srsInterval: next.srsInterval,
        srsDue: next.srsDue > 0 ? new Date(next.srsDue) : null,
        totalPoints: patch.pointsDelta ?? 0,
        corrects: patch.correct ? 1 : 0,
        mistakes: patch.mistake ? 1 : 0,
        lastSource: patch.source ?? '',
        lastAnswered: patch.correct || patch.mistake ? new Date() : null,
      },
      update: data,
    })
    .catch(() => undefined)
}

/**
 * Слово скормлено лягушке (новое слово дня): попадает в прогресс с уровнем 1
 * и ближайшим повтором через 30 секунд — до первого повтора считается «пора».
 */
export async function ensureWordStudied(playerId: string, lang: string, word: string): Promise<void> {
  try {
    const vocabularyId = await resolveVocabularyId(lang, word)
    if (!vocabularyId) return // слова нет в глобальном словаре — прогресса не будет
    const existing = await db.wordProgress
      .findUnique({ where: { playerId_vocabularyId: { playerId, vocabularyId } }, select: { id: true } })
      .catch(() => null)
    if (existing) return // прогресс уже есть — кормление ничего не меняет
    const next = applyPoints({ masteryLevel: 1, levelProgress: 0, srsInterval: 0, srsDue: 0 }, 0, Date.now())
    // только что скормленное: srsDue через 30 сек (RELEARN_DELAY из applySrs('again'))
    await writeProgress(playerId, vocabularyId, { ...next, srsDue: Date.now() + 30_000 }, { source: 'frog' })
  } catch {
    // прогресс не критичен для кормления
  }
}

/** Верный повтор в «Побеге»: +1 балл (повтор = 1 очко; большие награды — в тренажёре). */
export async function creditWordRepeat(playerId: string, lang: string, word: string): Promise<void> {
  try {
    const vocabularyId = await resolveVocabularyId(lang, word)
    if (!vocabularyId) return
    const row = await db.wordProgress
      .findUnique({ where: { playerId_vocabularyId: { playerId, vocabularyId } } })
      .catch(() => null)
    const base = row
      ? fieldsOf(row)
      : { masteryLevel: 1, levelProgress: 0, srsInterval: 0, srsDue: 0 }
    const next = applyPoints(base, 1, Date.now())
    await writeProgress(playerId, vocabularyId, next, { pointsDelta: 1, correct: true, source: 'frog' })
  } catch {
    // прогресс не критичен для повтора
  }
}

/** Ошибка в «Побеге»: ошибка учтена, шанс 50% уронить уровень (lapseDrop — заранее брошенный жребий). */
export async function punishWordMistake(
  playerId: string,
  lang: string,
  word: string,
  lapseDrop?: boolean,
): Promise<void> {
  try {
    const vocabularyId = await resolveVocabularyId(lang, word)
    if (!vocabularyId) return
    const row = await db.wordProgress
      .findUnique({ where: { playerId_vocabularyId: { playerId, vocabularyId } } })
      .catch(() => null)
    if (!row) return // ещё не изучалось (прогресса нет) — ронять нечего
    const next = punishLapse(fieldsOf(row), lapseDrop)
    await writeProgress(playerId, vocabularyId, next, { mistake: true, source: 'frog' })
  } catch {
    // прогресс не критичен для повтора
  }
}

/**
 * Ответ в тренажёре «ГалИНКИ»: сервер уже применил applySrs к карточке колоды —
 * те же SRS-поля зеркалим в единый прогресс (+баллы по скорости: 1–3, провал 0).
 */
export async function mirrorTrainerAnswer(
  playerId: string,
  vocabularyId: string,
  next: SrsFields,
  rating: SrsRating,
): Promise<void> {
  try {
    const points = rating === 'again' ? 0 : rating === 'hard' ? 1 : rating === 'good' ? 2 : 3
    await writeProgress(playerId, vocabularyId, next, {
      pointsDelta: points,
      correct: rating !== 'again',
      mistake: rating === 'again',
      source: 'galinki',
    })
  } catch {
    // прогресс не критичен для тренажёра
  }
}

/** DTO прогресса для словаря курса (клиент считает статусы сам через word-status.ts). */
export interface WordProgressDto {
  masteryLevel: number
  levelProgress: number
  totalPoints: number
  srsDue: string | null // ISO (null — не изучалось)
  srsInterval: number
  corrects: number
  mistakes: number
}

/** Карта прогресса игрока по записям глобального словаря. */
export async function progressMapFor(
  playerId: string,
  vocabularyIds: string[],
): Promise<Map<string, WordProgressDto>> {
  if (vocabularyIds.length === 0) return new Map()
  const rows: (ProgressRow & { vocabularyId: string })[] = await db.wordProgress
    .findMany({
      where: { playerId, vocabularyId: { in: vocabularyIds } },
      select: {
        vocabularyId: true,
        masteryLevel: true,
        levelProgress: true,
        totalPoints: true,
        srsInterval: true,
        srsDue: true,
        corrects: true,
        mistakes: true,
      },
    })
    .catch(() => [])
  const map = new Map<string, WordProgressDto>()
  for (const r of rows) {
    map.set(r.vocabularyId, {
      masteryLevel: r.masteryLevel,
      levelProgress: r.levelProgress,
      totalPoints: r.totalPoints,
      srsInterval: r.srsInterval,
      srsDue: r.srsDue ? r.srsDue.toISOString() : null,
      corrects: r.corrects,
      mistakes: r.mistakes,
    })
  }
  return map
}

export { resolveVocabularyId }
