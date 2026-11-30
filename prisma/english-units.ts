/**
 * Общий модуль сид-данных учебного контента: ТИПЫ.
 *
 * Раньше здесь жили «Юниты 2-4» (Еда и напитки / Семья / Путешествия) — самые
 * первые автосгенерированные юниты, которые владелец удалил вручную ещё до
 * 20.11. Они считались «данными сида» и восстанавливались при каждом пересеве.
 * Владелец подтвердил: это МУСОР, их место — надгробие ContentTombstone.
 * Теперь типы живут здесь, а контент юнитов — в профильных файлах:
 *
 *   prisma/english-units-1-3.ts    — юниты 1-3 (восстановлены из снапшота 27.11, с шагами урока)
 *   prisma/english-unit4.ts        — юнит 4 «I do / work / like etc. (present simple)»
 *   prisma/english-units-5-8.ts    — юниты 5-8 (don't/doesn't, do/does, continuous vs simple, have got)
 *   prisma/english-units-9-12.ts   — юниты 9-12 (was/were, past simple, past continuous)
 *   prisma/japanese-units.ts       — курс «Японский» (7 юнитов)
 *   prisma/spanish-unit0.ts        — испанский юнит 0 «Произношение»
 *   prisma/spanish-units-replacement.ts — испанские юниты 1-3 по учебнику
 */

// Слово из юнита. kind: 'WORD' — словарное слово (идёт в тест слов),
// 'PHRASE' — фраза-карточка вокабуляра. audioUrl — свой аудиофайл вместо TTS.
export type WordSeed = {
  term: string
  translation: string
  transcription?: string
  example?: string
  audioUrl?: string
  kind?: string
  order?: number
}

// Правило грамматики. examples — [{ text, translation }].
export type GrammarSeed = {
  title: string
  explanation: string
  examples?: { text: string; translation: string }[]
  order?: number
}

// Вопрос практики/дуэлей. type: MULTIPLE_CHOICE | TEXT_INPUT | LISTENING.
// topic: VOCABULARY | GRAMMAR | LISTENING | TRANSLATION.
export type QuestionSeed = {
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
  topic: 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION'
  prompt: string
  options?: string[]
  correctAnswer: string
  explanation: string
  audioText?: string
  audioUrl?: string
  imageUrl?: string
  ruleTag?: string
  minWords?: number
  requiredTokens?: string
}

// Шаг урока: kind INTRO | THEORY | QUIZ | VOCABULARY | VOCAB_TEST; body — JSON
// (структура в src/lib/types.ts: LessonStepBody). id сохраняем при экспорте
// из живой базы — чтобы шаги переживали пересевы с теми же идентификаторами.
export type StepSeed = {
  id?: string
  order?: number
  kind: string
  title: string
  subtitle?: string
  body?: unknown
}

// Юнит. id — ПОСТОЯННЫЙ идентификатор (прогресс игроков unitsDone ссылается
// на него; пересевы и деплои не должны менять идентификаторы юнитов).
export type UnitSeed = {
  id?: string
  title: string
  subtitle?: string
  order?: number // явный порядок; по умолчанию — позиция в массиве курса
  words: WordSeed[]
  grammar?: GrammarSeed[]
  questions: QuestionSeed[]
  steps?: StepSeed[]
}

// Курс — язык (или любой навык).
export type CourseSeed = {
  name: string
  emoji: string
  speechLang: string
  description: string
  order?: number
  units: UnitSeed[]
}
