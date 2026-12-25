// ─── Лестница языковых уровней (экзамены) ─────────────────────────────────────
// Схема из ТЗ: для каждой ступени CEFR (A1, A2, B1, B2, C1, C2) три экзамена:
// «пред-A1» (допуск к уровню), «A1-» (почти A1) и «A1» (полный уровень).
// У каждого изучаемого языка свой уровень игрока (PlayerLanguageLevel).

export interface LanguageLevelDef {
  code: string
  label: string
}

export const LANGUAGE_LEVELS: LanguageLevelDef[] = [
  { code: 'PRE_A1', label: 'Pre-A1' },
  { code: 'A1_MINUS', label: 'A1-' },
  { code: 'A1', label: 'A1' },
  { code: 'PRE_A2', label: 'Pre-A2' },
  { code: 'A2_MINUS', label: 'A2-' },
  { code: 'A2', label: 'A2' },
  { code: 'PRE_B1', label: 'Pre-B1' },
  { code: 'B1_MINUS', label: 'B1-' },
  { code: 'B1', label: 'B1' },
  { code: 'PRE_B2', label: 'Pre-B2' },
  { code: 'B2_MINUS', label: 'B2-' },
  { code: 'B2', label: 'B2' },
  { code: 'PRE_C1', label: 'Pre-C1' },
  { code: 'C1_MINUS', label: 'C1-' },
  { code: 'C1', label: 'C1' },
  { code: 'PRE_C2', label: 'Pre-C2' },
  { code: 'C2_MINUS', label: 'C2-' },
  { code: 'C2', label: 'C2' },
]

const LEVEL_INDEX = new Map(LANGUAGE_LEVELS.map((l, i) => [l.code, i]))

/** Позиция уровня в лестнице (−1 — неизвестный код) */
export function languageLevelRank(code: string): number {
  return LEVEL_INDEX.get(code) ?? -1
}

/** Человеческая подпись уровня: «Pre-A1», «B1-» … */
export function languageLevelLabel(code: string): string {
  return LANGUAGE_LEVELS.find((l) => l.code === code)?.label ?? ''
}

/** Код уровня по подписи (для редактора) */
export function languageLevelCodeOf(label: string): string {
  return LANGUAGE_LEVELS.find((l) => l.label === label)?.code ?? ''
}

/** Уровень выше текущего? (сравнение по рангу; неизвестные коды не повышают) */
export function isHigherLevel(candidate: string, current: string): boolean {
  return languageLevelRank(candidate) > languageLevelRank(current)
}
