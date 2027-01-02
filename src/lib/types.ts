// Общие типы приложения «Битва за булочки Галлины»

export type QuestionType = 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
// READING — вопрос на чтение (текст/вывеска/диалог в prompt, понимание смысла).
// Тема = «секция экзамена»: practice/exam distribution строится по темам.
export type QuestionTopic = 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION' | 'READING'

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
  /** Экзамен юнита (4 секции × 9 вопросов): есть ли, сколько вопросов на попытке + статус игрока */
  exam?: { total: number; passed: boolean; attempts: number; bestPercent: number } | null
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
  /** WORD — слово из словаря юнита (идёт в тест слов); PHRASE — фраза-карточка вокабуляра */
  kind?: string
}

// Словарное слово курса для браузера слов (экспорт в Anki)
export interface CourseWordRow {
  id: string
  term: string
  translation: string
  transcription: string
  example: string
  audioUrl: string // путь к своему аудиофайлу ('' — озвучки нет, TTS в колоду не пишем)
}

// Ответ GET /api/courses/[id]/words: слова курса, сгруппированные по юнитам
export interface CourseWordsDto {
  course: { id: string; name: string; emoji: string }
  units: {
    id: string
    title: string
    subtitle: string
    words: CourseWordRow[]
  }[]
  // Папка «Вопросы курса»: предложения (kind QUESTION), снятые со словаря.
  // Слова — apple, cold, dog; предложения — «I'm scared of dogs» и т.п.
  sentences: {
    id: string
    title: string
    items: { id: string; term: string; translation: string; audioUrl: string }[]
  }[]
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
  /** Тег правила для адаптивных пулов (QUIZ с batchSize) — при ошибке показываем правило с этим тегом */
  ruleTag?: string
  /** Минимум слов ответа (0 — не проверять). Задача учителя в редакторе юнита */
  minWords?: number
  /** Обязательные слова через «|» (напр. "am|is|are"): достаточно одного целым словом */
  requiredTokens?: string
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
  /** Настройка практики юнита (учитель): лимит вопросов всего и по типам */
  practiceConfig?: UnitPracticeConfig | null
  /**
   * Блочный контент юнита целиком (JSONB Unit.content, Notion-стиль):
   * { steps: [{ id, label, title, subtitle, completed, blocks }] }.
   * Модель блоков — src/lib/lesson-content.ts. unknown без кругового импорта:
   * читают через normalizeUnitContent().
   */
  content?: unknown
  /** Соседи юнита по курсу (для кнопки «Следующий юнит» на экране завершения) */
  nextUnitId?: string | null
  prevUnitId?: string | null
}

// ─── Шаги урока (пошаговое прохождение) ────────────────────────────────────

export type LessonStepKind = 'INTRO' | 'THEORY' | 'QUIZ' | 'VOCABULARY' | 'VOCAB_TEST' | 'BLOCKS'

// Пример с переводом, тапабельный (озвучка)
export interface LessonExample {
  text: string
  translation?: string
  /** Аудио примера (mp3): тап играет файл автора, без файла — синтез речи */
  audioUrl?: string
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
  /** Аудио шага (mp3) — озвучка объяснения учителем */
  audioUrl?: string
  /**
   * Word-подобный текст шага: HTML из rich-text редактора (курсив, заливка,
   * цвет, списки). Рендерится в начале шага, перед секциями. В БД попадает
   * только после санитизации (lib/rich-text.ts).
   */
  html?: string
  /** Тапабельные примеры с озвучкой («английский | перевод») — редактируются в мастере шагов */
  examples?: LessonExample[]
}

export interface IntroBody {
  /** Чему научится ученик — раскрывается по кнопке на шаге «Обзор» */
  objectives: string[]
  /** Где применить эти знания в реальной жизни — раскрывается по второй кнопке */
  applications?: string[]
  /** Аудио шага (mp3) — озвучка обзора учителем */
  audioUrl?: string
}

// Карточка правила адаптивного квиза: показывается между раундами, если ученик ошибся
export interface QuizRule {
  /** Тег, связывающий вопрос (Question.ruleTag) с правилом */
  tag: string
  title: string
  /** Текст правила; фрагменты в **двойных звёздочках** выделяются жирным */
  text: string
  /** Короткие примеры «английский — перевод» */
  examples?: string[]
}

export interface QuizBody {
  /** id вопросов юнита, которые входят в проверку */
  questionIds: string[]
  intro?: string
  /**
   * Адаптивный пул: размер раунда (например 5). Ученик отвечает на batchSize вопросов;
   * если есть ошибки — показываем правила и даём новый раунд из похожих, но других вопросов.
   * Без batchSize — все вопросы подряд, как раньше.
   */
  batchSize?: number
  /** Правила для показа между раундами (по ошибкам раунда) */
  rules?: QuizRule[]
}

export interface VocabularyBody {
  intro?: string
}

// Тест на изучение слов (шаг VOCAB_TEST): слова с равнозначными вариантами перевода.
// Стоит между теорией и заданиями: ученик сначала знакомится со словами,
// затем проходит тест (раунды по 5 вопросов), чтобы слова в заданиях не были неожиданными.
export interface VocabWord {
  /** id слова в таблице Word (для учёта «освоено 43 из 72 слов»); у legacy-слов из body его нет */
  id?: string
  term: string // слово на изучаемом языке
  translations: string[] // все равнозначные переводы («пол», «этаж» — засчитывается любой)
}

export interface VocabTestBody {
  intro?: string
  words: VocabWord[]
}

/**
 * Блочный шаг (Notion-стиль): контент — упорядоченный массив блоков
 * (текст, врезка, таблица, пример, карточка слова, тест). Модель блоков
 * и конвертеры legacy-шагов — см. src/lib/blocks.ts.
 */
export interface BlocksBody {
  blocks: import('./blocks').ContentBlock[]
}

/**
 * Шаг из блочного контента юнита целиком («эталон Gemini», Unit.content JSONB):
 * блоки новой модели (text | badge_rule | vocabulary | quiz | table | media) —
 * см. src/lib/lesson-content.ts. Рендер — LessonContentView (blocks-view.tsx).
 */
export interface ContentStepsBody {
  blocks: import('./lesson-content').LessonBlock[]
  format: 'gemini'
}

export type LessonStepBody = TheoryBody | IntroBody | QuizBody | VocabularyBody | VocabTestBody | BlocksBody | ContentStepsBody

export interface LessonStepItem {
  id: string
  order: number
  kind: LessonStepKind
  title: string
  subtitle: string
  body: LessonStepBody
  /** Короткая плашка шага из блочного контента («Шаг 1») — для чипсов урока */
  label?: string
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
  ruleTag?: string
  /** Требования к текстовому ответу (Task 2-a): приходят из полей вопроса */
  minWords?: number
  requiredTokens?: string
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
  READING: 'Чтение',
}

export const TOPIC_ICONS: Record<QuestionTopic, string> = {
  VOCABULARY: '📖',
  GRAMMAR: '🧩',
  LISTENING: '🔊',
  TRANSLATION: '✍️',
  READING: '📕',
}

export const TYPE_LABELS: Record<QuestionType, string> = {
  MULTIPLE_CHOICE: 'Варианты',
  TEXT_INPUT: 'Ввод ответа',
  LISTENING: 'Аудирование',
}

// Лиги и дивизионы переехали в рейтинговую систему: см. src/lib/ranked.ts
// (RANKED_LEAGUES, rankShortName, RankBadge в src/components/duel/rank-badge.tsx)

// Настройки генерации (соло и дуэли)
export interface QuizConfig {
  courseId: string
  unitIds: string[]
  totalQuestions: number
  timePerQuestion: number // 0 — без таймера
  distribution: Partial<Record<QuestionTopic, number>>
}

// ─── Настройка практики юнита (задаёт учитель в редакторе юнита) ─────────────
// Сколько вопросов какого типа (секция экзамена) выдаёт практика юнита.
// Пример: { total: 30, bySection: { listening: 9, reading: 9, vocabulary: 9,
// grammar: 3 } }. Ученик может выйти за лимит кнопкой «все вопросы из пула».
export interface UnitPracticeConfig {
  /** Общий лимит вопросов на практику (0/absent — без общего лимита) */
  total?: number
  /** Лимит по типам (секциям): сколько вопросов каждой темы в практике */
  bySection?: Partial<Record<'listening' | 'reading' | 'vocabulary' | 'grammar', number>>
}

// ─── Пользовательские списки слов для «броуГалли» ─────────────────────

export interface BroccoliListSummary {
  id: string
  name: string
  emoji: string
  wordsCount: number
  createdAt: string
  updatedAt: string
}

export interface BroccoliListDetail extends BroccoliListSummary {
  words: { id: string; term: string; translation: string; altTranslations: string }[]
}
