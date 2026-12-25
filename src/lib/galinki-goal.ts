// ─── Связка тренажёров «ГалИНКИ» одного юнита ─────────────────────────────────
// Тренажёры-задания (с целью «время»/«баллы»), вставленные в начало и конец
// юнита, делят статистику ответов: слова, с которыми ученик испытывал больше
// проблем (ошибки / мало набранных баллов), показываются во ВТОРОМ тренажёре
// чаще — они поднимаются в очередь SRS в первую очередь.
//
// Данные копятся В ТЕЧЕНИЕ юнита в localStorage (ключ на юнит):
//   { [слово]: { points, errors, corrects } }
// Очистка не нужна: статистика — только приоритет очереди, а «насколько слово
// проблемное» переоценивается на каждом ответе. SRS-прогресс самих слов живёт
// в общем снапшоте IndexedDB (один deckId на все goal-тренажёры юнита).

import type { SrsRating } from './srs'
import { RATING_POINTS } from './srs'

export interface GalinkiWordStat {
  /** Сумма очков за верные ответы в goal-тренажёрах юнита (easy +3 / good +2 / hard +1) */
  points: number
  /** Число ошибок («Не знаю», неверный выбор, опоздание) */
  errors: number
  /** Число верных ответов */
  corrects: number
}

const statsKey = (unitId: string) => `galinki-goal-stats:${unitId}`

/** Статистика ответов goal-тренажёров юнита (пусто — ещё никто не отвечал) */
export function loadGalinkiGoalStats(unitId: string): Record<string, GalinkiWordStat> {
  try {
    const raw = window.localStorage.getItem(statsKey(unitId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, GalinkiWordStat>
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed
  } catch {
    return {}
  }
}

/** Записать ответ в общую статистику юнита (вызывается на каждом ответе goal-тренажёра) */
export function recordGalinkiAnswer(unitId: string, word: string, rating: SrsRating): void {
  if (!unitId || !word.trim()) return
  try {
    const stats = loadGalinkiGoalStats(unitId)
    const prev = stats[word] ?? { points: 0, errors: 0, corrects: 0 }
    const next: GalinkiWordStat = {
      points: prev.points + (rating === 'again' ? 0 : RATING_POINTS[rating]),
      errors: prev.errors + (rating === 'again' ? 1 : 0),
      corrects: prev.corrects + (rating === 'again' ? 0 : 1),
    }
    stats[word] = next
    window.localStorage.setItem(statsKey(unitId), JSON.stringify(stats))
  } catch {
    /* приватный режим — приоритизация просто не работает */
  }
}

/**
 * Проблемные слова юнита по общей статистике: сначала те, где больше ошибок,
 * затем — где меньше набрано баллов. Возвращаются только слова с данными и
 * реальными трудностями (ошибка хотя бы раз, или набрано ≤2 очков).
 */
export function galinkiPriorityWords(unitId: string, words: string[]): string[] {
  const stats = loadGalinkiGoalStats(unitId)
  const problematic: { word: string; stat: GalinkiWordStat }[] = []
  for (const w of words) {
    const s = stats[w]
    if (!s) continue
    if (s.errors > 0 || s.points <= 2) problematic.push({ word: w, stat: s })
  }
  problematic.sort((a, b) => b.stat.errors - a.stat.errors || a.stat.points - b.stat.points)
  return problematic.map((p) => p.word)
}
