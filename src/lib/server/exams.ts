// ─── Серверная логика экзаменов на языковой уровень ───────────────────────────
// Допуск к экзамену: порог слов уровня minWordLevel+ (WordProgress) и закрытые
// обязательные юниты (UnitProgress.completed). Сдача (percent ≥ passPercent)
// повышает языковой уровень игрока (PlayerLanguageLevel, только вверх).

import { db } from '@/lib/db'
import { languageLevelLabel, languageLevelRank, isHigherLevel, LANGUAGE_LEVELS } from '@/lib/language-levels'

export interface ExamAdmission {
  wordsKnown: number
  minWords: number
  minWordLevel: number
  units: { id: string; title: string; done: boolean }[]
  missingUnits: string[]
  eligible: boolean
  /** Экзамен уже перекрыт текущим уровнем (сдавать не обязательно) */
  passedAlready: boolean
  /** Текущий уровень игрока на языке экзамена */
  myLevel: string
  myLevelLabel: string
  /** Подпись ПРЕДЫДУЩЕГО экзамена лестницы («Pre-A1» для A1-): допуск зависит только от него.
   *  Пусто — экзамен первый в лестнице, допуск открыт сразу. */
  prevLevelLabel: string
}

interface ExamLike {
  id: string
  language: string
  code: string
  title: string
  description: string
  unitIds: unknown
  minWords: number
  minWordLevel: number
  questionIds: unknown
  passPercent: number
  order: number
}

export interface ExamDto extends ExamLike {
  unitIdList: string[]
  questionCount: number
  admission: ExamAdmission
}

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []
}

/** Строки таблицы Exams → DTO с разобранными JSON-полями и допуском игрока */
export async function toExamDto(row: ExamLike, playerId: string | null): Promise<ExamDto> {
  const unitIdList = strArr(row.unitIds)
  const minWords = Math.max(0, Math.min(10_000, row.minWords))
  const minWordLevel = Math.max(1, Math.min(5, row.minWordLevel))

  // Допуск: сколько слов уровня minWordLevel+ знает игрок на языке экзамена
  let wordsKnown = 0
  let myLevel = ''
  const unitDone = new Set<string>()
  if (playerId) {
    const [wordsKnownAgg, units, lvl] = await Promise.all([
      db.wordProgress.count({
        where: { playerId, masteryLevel: { gte: minWordLevel }, vocabulary: { language: row.language } },
      }),
      db.unitProgress.findMany({
        where: { playerId, unitId: { in: unitIdList }, completed: true },
        select: { unitId: true },
      }),
      db.playerLanguageLevel.findUnique({
        where: { playerId_language: { playerId, language: row.language } },
        select: { level: true },
      }),
    ])
    wordsKnown = wordsKnownAgg
    for (const u of units) unitDone.add(u.unitId)
    myLevel = lvl?.level ?? ''
  }
  const units = unitIdList.map((id) => ({ id, title: '', done: unitDone.has(id) }))
  // Заголовки обязательных юнитов — одним запросом (нечего скрывать: юниты публичны)
  if (unitIdList.length > 0) {
    const unitRows = await db.unit.findMany({ where: { id: { in: unitIdList } }, select: { id: true, title: true } })
    const titles = new Map(unitRows.map((u) => [u.id, u.title]))
    for (const u of units) u.title = titles.get(u.id) ?? ''
  }
  const missingUnits = units.filter((u) => !u.done).map((u) => u.id)
  // ── Допуск: НЕ зависит от порогов слов и обязательных юнитов (жёстких требований
  // нет — они остались только подсказкой учителю при наборе вопросов). Допуск
  // открыт, если СДАН ПРЕДЫДУЩИЙ экзамен лестницы (уровень игрока не ниже него).
  // Pre-A1 — самый первый уровень: предыдущего нет, допуск открыт сразу.
  const myRank = languageLevelRank(myLevel)
  const examRank = languageLevelRank(row.code)
  const prevRank = examRank - 1
  const prevLevelLabel = prevRank >= 0 ? (LANGUAGE_LEVELS[prevRank]?.label ?? '') : ''
  const eligible = examRank <= 0 || (prevRank >= 0 && myRank >= prevRank)

  return {
    ...row,
    unitIdList,
    questionCount: strArr(row.questionIds).length,
    admission: {
      wordsKnown,
      minWords,
      minWordLevel,
      units,
      missingUnits,
      eligible,
      passedAlready: myRank >= examRank && examRank >= 0,
      myLevel,
      myLevelLabel: myLevel ? languageLevelLabel(myLevel) : '',
      prevLevelLabel,
    },
  }
}

/** Присвоить уровень игроку после сдачи (только вверх). Возвращает присвоенный код или null */
export async function awardLanguageLevel(playerId: string, language: string, code: string): Promise<string | null> {
  if (!isHigherLevel(code, '')) return null // неизвестный код — не присваиваем
  const existing = await db.playerLanguageLevel.findUnique({
    where: { playerId_language: { playerId, language } },
    select: { level: true },
  })
  const current = existing?.level ?? ''
  if (!isHigherLevel(code, current)) return null // уровень уже не ниже
  await db.playerLanguageLevel.upsert({
    where: { playerId_language: { playerId, language } },
    create: { playerId, language, level: code },
    update: { level: code },
  })
  return code
}
