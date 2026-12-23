import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { normalizeLang } from '@/lib/langs'
import { progressMapFor } from '@/lib/server/word-progress'

// ─── GET /api/word-progress — единый прогресс слов курса у игрока ────────────────
// ?playerId=…&courseId=… → { progress: { [wordId]: { masteryLevel, levelProgress,
// totalPoints, srsDue, srsInterval, corrects, mistakes } } }
// Ключ — id слова юнита (Word.id), ровно те же id, что клиент рисует в словаре
// курса: строка слова → её прогресс (уровень/баллы/срок повтора/ошибки).
// Прогресс ЛИЧНЫЙ: берётся только для запрошенного playerId, чужой увидеть нельзя.
// Слова, которых нет в глобальном словаре (vocabulary), ключа не получают —
// клиент рисует их серыми («ещё не изучались»).
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim()
  const courseId = req.nextUrl.searchParams.get('courseId')?.trim()
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })
  if (!courseId) return NextResponse.json({ error: 'Укажите courseId' }, { status: 400 })

  try {
    const course = await db.course.findUnique({
      where: { id: courseId },
      select: { speechLang: true },
    })
    if (!course) return NextResponse.json({ error: 'Курс не найден' }, { status: 404 })
    const lang = normalizeLang(course.speechLang)

    // Слова курса (юнит → слова): id + термин для сопоставления со словарём
    const units = await db.unit.findMany({
      where: { courseId },
      select: { words: { select: { id: true, term: true } } },
    })
    const words = units.flatMap((u) => u.words).filter((w) => w.term.trim().length > 0)
    if (words.length === 0) return NextResponse.json({ progress: {} })

    // Термин → запись глобального словаря. Приоритет — запись языка курса,
    // затем легаси-записи без языка. Регистр не важен.
    const terms = [...new Set(words.map((w) => w.term.trim()))]
    const vocabRows = await db.vocabulary
      .findMany({
        where: { word: { in: terms, mode: 'insensitive' } },
        select: { id: true, word: true, language: true },
      })
      .catch(() => [])
    const vocabIdByLower = new Map<string, string>()
    for (const v of vocabRows) {
      const key = v.word.toLowerCase()
      if (!vocabIdByLower.has(key)) vocabIdByLower.set(key, v.id)
    }
    for (const v of vocabRows) {
      if (v.language === lang) vocabIdByLower.set(v.word.toLowerCase(), v.id)
    }

    const vocabIdOfWord = new Map<string, string>() // Word.id → Vocabulary.id
    for (const w of words) {
      const vid = vocabIdByLower.get(w.term.trim().toLowerCase())
      if (vid) vocabIdOfWord.set(w.id, vid)
    }

    const progressMap = await progressMapFor(playerId, [...new Set(vocabIdOfWord.values())])
    const progress: Record<string, Record<string, unknown>> = {}
    for (const [wordId, vid] of vocabIdOfWord) {
      const p = progressMap.get(vid)
      if (p) progress[wordId] = { ...p }
    }
    return NextResponse.json({ progress })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить прогресс слов' }, { status: 500 })
  }
}
