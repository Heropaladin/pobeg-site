// Общие типы приложения «Языковые дуэли»

export type QuestionType = 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
export type QuestionTopic = 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION'

export interface CourseInfo {
  id: string
  name: string
  emoji: string
  speechLang: string
  description: string
}

export interface UnitInfo {
  id: string
  title: string
  subtitle: string
  order: number
  wordsCount: number
  grammarCount: number
  questionsCount: number
}

export interface CourseWithUnits extends CourseInfo {
  units: UnitInfo[]
}

export interface WordItem {
  id: string
  term: string
  translation: string
  transcription: string
  example: string
}

export interface GrammarExample {
  text: string
  translation: string
}

export interface GrammarItem {
  id: string
  title: string
  explanation: string
  examples: GrammarExample[]
}

export interface QuestionItem {
  id: string
  type: QuestionType
  topic: QuestionTopic
  prompt: string
  options: string[] | null
  correctAnswer: string
  explanation: string
  audioText: string
}

export interface UnitDetail {
  id: string
  title: string
  subtitle: string
  courseId: string
  course: Pick<CourseInfo, 'id' | 'name' | 'emoji' | 'speechLang'>
  words: WordItem[]
  grammar: GrammarItem[]
  questions: QuestionItem[]
}

// Вопрос в практике/дуэли (для дуэли correctAnswer приходит только после ответа)
export interface QuizQuestion {
  id: string
  index?: number
  type: QuestionType
  topic: QuestionTopic
  prompt: string
  options: string[] | null
  audioText: string
  speechLang: string
  correctAnswer?: string
  explanation?: string
}

export interface GeneratedSet {
  course: CourseInfo
  units: { id: string; title: string }[]
  questions: QuizQuestion[]
}

export const TOPIC_LABELS: Record<QuestionTopic, string> = {
  VOCABULARY: 'Лексика',
  GRAMMAR: 'Грамматика',
  LISTENING: 'Аудирование',
  TRANSLATION: 'Перевод',
}

export const TOPIC_ICONS: Record<QuestionTopic, string> = {
  VOCABULARY: '📖',
  GRAMMAR: '🧩',
  LISTENING: '🔊',
  TRANSLATION: '✍️',
}

export const TYPE_LABELS: Record<QuestionType, string> = {
  MULTIPLE_CHOICE: 'Варианты',
  TEXT_INPUT: 'Ввод ответа',
  LISTENING: 'Аудирование',
}

// Настройки генерации (соло и дуэли)
export interface QuizConfig {
  courseId: string
  unitIds: string[]
  totalQuestions: number
  timePerQuestion: number // 0 — без таймера
  distribution: Partial<Record<QuestionTopic, number>>
}
