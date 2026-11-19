// Общие типы приложения «Битва за булочки Галлины»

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
  audioUrl: string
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
  audioUrl: string
  imageUrl: string
  /** Язык озвучки курса — приходит из /api/questions/by-ids */
  speechLang?: string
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
  steps: LessonStepItem[]
}

// ─── Шаги урока (пошаговое прохождение) ────────────────────────────────────

export type LessonStepKind = 'INTRO' | 'THEORY' | 'QUIZ' | 'VOCABULARY'

// Пример с переводом, тапабельный (озвучка)
export interface LessonExample {
  text: string
  translation?: string
}

// Структура THEORY-шага: набор секций (абзацы, списки, примеры, таблица, врезка)
export interface TheorySection {
  heading?: string
  /** Абзацы; фрагменты в **двойных звёздочках** выделяются жирным */
  paragraphs?: string[]
  /** Пункты с выделенным началом: lead «am», text — описание + examples */
  bullets?: { lead: string; text: string; examples?: LessonExample[] }[]
  examples?: LessonExample[]
  table?: { headers: string[]; rows: string[][] }
  callout?: { title?: string; text: string }
}

export interface TheoryBody {
  sections: TheorySection[]
}

export interface IntroBody {
  /** Чему научится ученик — раскрывается по кнопке на шаге «Обзор» */
  objectives: string[]
  /** Где применить эти знания в реальной жизни — раскрывается по второй кнопке */
  applications?: string[]
}

export interface QuizBody {
  /** id вопросов юнита, которые входят в проверку */
  questionIds: string[]
  intro?: string
}

export interface VocabularyBody {
  intro?: string
}

export type LessonStepBody = TheoryBody | IntroBody | QuizBody | VocabularyBody

export interface LessonStepItem {
  id: string
  order: number
  kind: LessonStepKind
  title: string
  subtitle: string
  body: LessonStepBody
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
  audioUrl?: string | null
  speechLang: string
  imageUrl?: string | null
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

// Лиги: игрок переходит в следующий дивизион по итогам недели (150+ очков)
export interface LeagueInfo {
  id: number
  name: string
  icon: string
  badge: string // css-классы бейджа
}

export const LEAGUES: LeagueInfo[] = [
  { id: 0, name: 'Бронзовая лига', icon: '🥉', badge: 'bg-amber-100 text-amber-700' },
  { id: 1, name: 'Серебряная лига', icon: '🥈', badge: 'bg-gray-200 text-gray-600' },
  { id: 2, name: 'Золотая лига', icon: '🥇', badge: 'bg-yellow-100 text-yellow-700' },
  { id: 3, name: 'Магическая лига', icon: '🔮', badge: 'bg-purple-100 text-purple-700' },
]

export function leagueInfo(id: number): LeagueInfo {
  return LEAGUES[Math.max(0, Math.min(LEAGUES.length - 1, Math.floor(id || 0)))]
}

// Настройки генерации (соло и дуэли)
export interface QuizConfig {
  courseId: string
  unitIds: string[]
  totalQuestions: number
  timePerQuestion: number // 0 — без таймера
  distribution: Partial<Record<QuestionTopic, number>>
}
