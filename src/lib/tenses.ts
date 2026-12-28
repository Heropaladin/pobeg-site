// ─── Метаданные 12 времён английского для тренажёра ───────────────────────────
// Ключи — значения TenseCard.tense в БД. Формулы показываются ученику по
// подсказке (Space), обязательные слова (requiredTokens) — проверка формулы:
// достаточно ОДНОГО из списка в ответе (краткие формы don't/doesn't раскрываются
// в do not/does not ещё на нормализации, поэтому списки короткие).

export type SentenceType = 'affirmative' | 'negative' | 'question'

export type TenseKey =
  | 'present_simple'
  | 'present_continuous'
  | 'present_perfect'
  | 'present_perfect_continuous'
  | 'past_simple'
  | 'past_continuous'
  | 'past_perfect'
  | 'past_perfect_continuous'
  | 'future_simple'
  | 'future_continuous'
  | 'future_perfect'
  | 'future_perfect_continuous'

export interface TenseMeta {
  key: TenseKey
  label: string // английское название («Present Simple»)
  ruLabel: string // русское пояснение («Настоящее простое»)
  group: 'present' | 'past' | 'future'
  // Формулы по типу предложения (показываются ученику по Space/переключателю)
  formula: Record<SentenceType, string>
  // Обязательные слова формулы (undefined — формула не содержит вспомогательных)
  requiredTokens?: Partial<Record<SentenceType, string[]>>
  color: string // цвет чипа времени (hex)
}

export const SENTENCE_TYPES: { key: SentenceType; label: string; short: string }[] = [
  { key: 'affirmative', label: 'Утверждение (+)', short: '+' },
  { key: 'negative', label: 'Отрицание (−)', short: '−' },
  { key: 'question', label: 'Вопрос (?)', short: '?' },
]

export const TENSES: TenseMeta[] = [
  {
    key: 'present_simple',
    label: 'Present Simple',
    ruLabel: 'Настоящее простое',
    group: 'present',
    formula: { affirmative: 'S + V(s)', negative: "S + don't/doesn't + V", question: 'Do/Does + S + V?' },
    requiredTokens: {
      negative: ["don't", "doesn't", 'do not', 'does not'],
      question: ['do', 'does'],
    },
    color: '#22c55e',
  },
  {
    key: 'present_continuous',
    label: 'Present Continuous',
    ruLabel: 'Настоящее длительное',
    group: 'present',
    formula: { affirmative: 'S + am/is/are + V-ing', negative: "S + am not/isn't/aren't + V-ing", question: 'Am/Is/Are + S + V-ing?' },
    requiredTokens: { affirmative: ['am', 'is', 'are'], negative: ['am', 'is', 'are'], question: ['am', 'is', 'are'] },
    color: '#f97316',
  },
  {
    key: 'present_perfect',
    label: 'Present Perfect',
    ruLabel: 'Настоящее завершённое',
    group: 'present',
    formula: { affirmative: 'S + have/has + V3', negative: "S + haven't/hasn't + V3", question: 'Have/Has + S + V3?' },
    requiredTokens: { affirmative: ['have', 'has'], negative: ['have', 'has'], question: ['have', 'has'] },
    color: '#eab308',
  },
  {
    key: 'present_perfect_continuous',
    label: 'Present Perfect Continuous',
    ruLabel: 'Настоящее завершённо-длительное',
    group: 'present',
    formula: { affirmative: 'S + have/has been + V-ing', negative: "S + haven't/hasn't been + V-ing", question: 'Have/Has + S + been + V-ing?' },
    requiredTokens: { affirmative: ['have been', 'has been'], negative: ['have', 'has'], question: ['have been', 'has been'] },
    color: '#84cc16',
  },
  {
    key: 'past_simple',
    label: 'Past Simple',
    ruLabel: 'Прошедшее простое',
    group: 'past',
    formula: { affirmative: 'S + V2', negative: "S + didn't + V", question: 'Did + S + V?' },
    requiredTokens: { negative: ["didn't", 'did not', 'did'], question: ['did'] },
    color: '#3b82f6',
  },
  {
    key: 'past_continuous',
    label: 'Past Continuous',
    ruLabel: 'Прошедшее длительное',
    group: 'past',
    formula: { affirmative: 'S + was/were + V-ing', negative: "S + wasn't/weren't + V-ing", question: 'Was/Were + S + V-ing?' },
    requiredTokens: { affirmative: ['was', 'were'], negative: ['was', 'were'], question: ['was', 'were'] },
    color: '#6366f1',
  },
  {
    key: 'past_perfect',
    label: 'Past Perfect',
    ruLabel: 'Прошедшее завершённое',
    group: 'past',
    formula: { affirmative: 'S + had + V3', negative: "S + hadn't + V3", question: 'Had + S + V3?' },
    requiredTokens: { affirmative: ['had'], negative: ['had'], question: ['had'] },
    color: '#8b5cf6',
  },
  {
    key: 'past_perfect_continuous',
    label: 'Past Perfect Continuous',
    ruLabel: 'Прошедшее завершённо-длительное',
    group: 'past',
    formula: { affirmative: 'S + had been + V-ing', negative: "S + hadn't been + V-ing", question: 'Had + S + been + V-ing?' },
    requiredTokens: { affirmative: ['had been'], negative: ['had'], question: ['had been'] },
    color: '#a855f7',
  },
  {
    key: 'future_simple',
    label: 'Future Simple',
    ruLabel: 'Будущее простое',
    group: 'future',
    formula: { affirmative: 'S + will + V', negative: "S + won't + V", question: 'Will + S + V?' },
    requiredTokens: { affirmative: ['will'], negative: ['will'], question: ['will'] },
    color: '#14b8a6',
  },
  {
    key: 'future_continuous',
    label: 'Future Continuous',
    ruLabel: 'Будущее длительное',
    group: 'future',
    formula: { affirmative: 'S + will be + V-ing', negative: "S + won't be + V-ing", question: 'Will + S + be + V-ing?' },
    requiredTokens: { affirmative: ['will be'], negative: ['will'], question: ['will be'] },
    color: '#06b6d4',
  },
  {
    key: 'future_perfect',
    label: 'Future Perfect',
    ruLabel: 'Будущее завершённое',
    group: 'future',
    formula: { affirmative: 'S + will have + V3', negative: "S + won't have + V3", question: 'Will + S + have + V3?' },
    requiredTokens: { affirmative: ['will have'], negative: ['will'], question: ['will have'] },
    color: '#0ea5e9',
  },
  {
    key: 'future_perfect_continuous',
    label: 'Future Perfect Continuous',
    ruLabel: 'Будущее завершённо-длительное',
    group: 'future',
    formula: { affirmative: 'S + will have been + V-ing', negative: "S + won't have been + V-ing", question: 'Will + S + have been + V-ing?' },
    requiredTokens: { affirmative: ['will have been'], negative: ['will'], question: ['will have been'] },
    color: '#0891b2',
  },
]

export const TENSE_BY_KEY = new Map<string, TenseMeta>(TENSES.map((t) => [t.key, t]))

export function tenseMeta(key: string): TenseMeta | undefined {
  return TENSE_BY_KEY.get(key)
}

export function sentenceTypeLabel(type: string): string {
  return SENTENCE_TYPES.find((t) => t.key === type)?.label ?? type
}

export function sentenceTypeShort(type: string): string {
  return SENTENCE_TYPES.find((t) => t.key === type)?.short ?? '?'
}
