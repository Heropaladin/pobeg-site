import { db } from '@/lib/db'

// ─── Серверная логика тренажёров (времена английского / канна японского) ──────
// Пул предложений времён открыт КАЖДОМУ игроку (запрос: «все должны мочь
// добавлять свои вопросы, не только в гад моде»): карточка запоминает автора
// (authorId/authorName), свои карточки игрок правит/удаляет сам, god — любые.
// Статистика ответов (TrainerStat) копится у каждого игрока — ошибочные
// задания показываются чаще.

export interface TenseCardDto {
  id: string
  tense: string
  sentenceType: string
  ru: string
  en: string
  authorId: string | null
  authorName: string | null
}

export interface TrainerStatDto {
  key: string
  correct: number
  wrong: number
  lastWrongAt: string | null
  lastSeenAt: string | null
}

export function tenseCardDto(row: {
  id: string
  tense: string
  sentenceType: string
  ru: string
  en: string
  authorId?: string | null
  authorName?: string | null
}): TenseCardDto {
  return { id: row.id, tense: row.tense, sentenceType: row.sentenceType, ru: row.ru, en: row.en, authorId: row.authorId ?? null, authorName: row.authorName ?? null }
}

export async function listTenseCards(): Promise<TenseCardDto[]> {
  const rows = await db.tenseCard.findMany({ orderBy: [{ tense: 'asc' }, { sentenceType: 'asc' }, { createdAt: 'asc' }] })
  return rows.map(tenseCardDto)
}

const ALLOWED_TENSES = new Set([
  'present_simple', 'present_continuous', 'present_perfect', 'present_perfect_continuous',
  'past_simple', 'past_continuous', 'past_perfect', 'past_perfect_continuous',
  'future_simple', 'future_continuous', 'future_perfect', 'future_perfect_continuous',
])
const ALLOWED_TYPES = new Set(['affirmative', 'negative', 'question'])

function cleanRu(raw: string): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
}

export async function createTenseCard(params: {
  tense: string
  sentenceType: string
  ru: string
  en: string
  author?: { id: string; name: string } // добавлять может любой игрок — запоминаем автора
}): Promise<TenseCardDto> {
  const tense = String(params.tense ?? '').trim()
  const sentenceType = String(params.sentenceType ?? 'affirmative').trim()
  const ru = cleanRu(params.ru)
  const en = String(params.en ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!ALLOWED_TENSES.has(tense)) throw new Error('Неизвестное время')
  if (!ALLOWED_TYPES.has(sentenceType)) throw new Error('Неизвестный тип предложения')
  if (!ru) throw new Error('Русское предложение обязательно')
  if (!en) throw new Error('Английский перевод обязателен')
  const created = await db.tenseCard.upsert({
    where: { tense_sentenceType_ru: { tense, sentenceType, ru } },
    create: {
      tense,
      sentenceType,
      ru,
      en,
      authorId: params.author?.id ?? null,
      authorName: params.author?.name ?? null,
    },
    update: {
      en,
      // Автор перезаписывается только если запрос пришёл с автором
      ...(params.author ? { authorId: params.author.id, authorName: params.author.name } : {}),
    },
  })
  return tenseCardDto(created)
}

export async function updateTenseCard(params: { id: string; en?: string; ru?: string; tense?: string; sentenceType?: string }): Promise<TenseCardDto | null> {
  const row = await db.tenseCard.findUnique({ where: { id: params.id } })
  if (!row) return null
  const data: { en?: string; ru?: string; tense?: string; sentenceType?: string } = {}
  if (params.en !== undefined) data.en = String(params.en).replace(/\s+/g, ' ').trim().slice(0, 300)
  if (params.ru !== undefined) data.ru = cleanRu(params.ru)
  if (params.tense !== undefined && ALLOWED_TENSES.has(params.tense)) data.tense = params.tense
  if (params.sentenceType !== undefined && ALLOWED_TYPES.has(params.sentenceType)) data.sentenceType = params.sentenceType
  const updated = await db.tenseCard.update({ where: { id: row.id }, data })
  return tenseCardDto(updated)
}

export async function deleteTenseCard(id: string): Promise<boolean> {
  const row = await db.tenseCard.findUnique({ where: { id } })
  if (!row) return false
  await db.tenseCard.delete({ where: { id } })
  return true
}

// ── Статистика ответов (адаптивная повторяемость: ошибки — чаще) ──
export async function getTrainerStats(playerId: string, kind: string): Promise<TrainerStatDto[]> {
  const rows = await db.trainerStat.findMany({ where: { playerId, kind } })
  return rows.map((r) => ({
    key: r.key,
    correct: r.correct,
    wrong: r.wrong,
    lastWrongAt: r.lastWrongAt ? r.lastWrongAt.toISOString() : null,
    lastSeenAt: r.lastSeenAt ? r.lastSeenAt.toISOString() : null,
  }))
}

export async function recordTrainerAnswer(params: {
  playerId: string
  kind: string
  key: string
  correct: boolean
}): Promise<void> {
  const kind = String(params.kind ?? '').trim().slice(0, 32)
  const key = String(params.key ?? '').trim().slice(0, 200)
  const playerId = String(params.playerId ?? '').trim()
  if (!playerId || !kind || !key) return
  const now = new Date()
  const prev = await db.trainerStat.findUnique({
    where: { playerId_kind_key: { playerId, kind, key } },
  })
  if (!prev) {
    await db.trainerStat.create({
      data: {
        playerId,
        kind,
        key,
        correct: params.correct ? 1 : 0,
        wrong: params.correct ? 0 : 1,
        lastWrongAt: params.correct ? null : now,
        lastSeenAt: now,
      },
    })
    return
  }
  await db.trainerStat.update({
    where: { id: prev.id },
    data: {
      correct: params.correct ? { increment: 1 } : { increment: 0 },
      wrong: params.correct ? { increment: 0 } : { increment: 1 },
      lastWrongAt: params.correct ? prev.lastWrongAt : now,
      lastSeenAt: now,
    },
  })
}
