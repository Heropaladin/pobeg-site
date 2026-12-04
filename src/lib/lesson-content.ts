// ─── Блочная модель юнита целиком (Notion/Stepik-стиль, «эталон Gemini») ───────
import type { IntroBody, QuizBody, TheoryBody, UnitDetail, VocabTestBody } from './types'
import { blocksOfBody, newBlockId } from './blocks'
// Весь контент юнита — один JSONB в колонке Unit.content:
//   { steps: [{ id, label, title, subtitle, completed, blocks: [...] }] }
// Шаги редактируются на ОДНОМ экране редактора (unit-content-editor.tsx),
// блоки перетаскиваются @dnd-kit, картинки/аудио грузятся в Supabase Storage
// (src/lib/media.ts) и хранятся ПРЯМОЙ публичной ссылкой (никаких base64/blob).
// Рендер в уроке ученика: blocks-view.tsx (LessonContentView).

// ── Блоки ──────────────────────────────────────────────────────────────────────

export type LessonBlockType = 'text' | 'badge_rule' | 'vocabulary' | 'quiz' | 'table' | 'media'

// Пример-фраза внутри плашки badge_rule: англ + рус + своя озвучка (mp3)
export interface BadgeExample {
  id: string
  en: string
  ru: string
  audioUrl: string
}

// Плашка правила: бейдж (am/is/are) + описание + примеры со спойлером перевода
export interface BadgeRuleItem {
  id: string
  badge: string
  description: string
  examples: BadgeExample[]
}

// Слово карточки словаря: транскрипция, перевод под спойлером, картинка и mp3
export interface VocabularyWord {
  id: string
  word: string
  transcription: string
  translation: string
  example: string
  imageUrl: string
  audioUrl: string
}

export interface QuizOption {
  id: string
  text: string
}

interface BlockBase {
  id: string
}

// Текст/Теория: обычный абзац с форматированием (html) или оранжевая врезка
export interface TextLessonBlock extends BlockBase {
  type: 'text'
  variant: 'standard' | 'callout'
  /** Заголовок врезки (только для variant = 'callout') */
  calloutTitle: string
  html: string
  /** Текст для синтеза речи (если нет своего mp3) */
  audioText: string
  /** mp3 автора — звучит вместо синтеза речи */
  audioUrl: string
}

// Бейджи + примеры: плашки am/is/are с фразами и спойлером перевода
export interface BadgeRuleBlock extends BlockBase {
  type: 'badge_rule'
  items: BadgeRuleItem[]
}

// Словарь: набор карточек слов с картинкой/аудио и спойлером перевода
export interface VocabularyBlock extends BlockBase {
  type: 'vocabulary'
  title: string
  words: VocabularyWord[]
}

// Мини-тест: вопрос (с картинкой/озвучкой), варианты, правильный, пояснение
export interface QuizLessonBlock extends BlockBase {
  type: 'quiz'
  question: string
  audioText: string
  audioUrl: string
  imageUrl: string
  /** Подсказка-спойлер для ученика */
  hint: string
  options: QuizOption[]
  /** id правильного варианта */
  correctOptionId: string
  explanation: string
}

// Таблица правил: шапка + строки (редактируется нормальным UI, не через «|»)
export interface TableLessonBlock extends BlockBase {
  type: 'table'
  headers: string[]
  rows: string[][]
}

// Медиа: картинка (загрузка drag&drop в Supabase) + подпись + аудиодорожка
export interface MediaLessonBlock extends BlockBase {
  type: 'media'
  imageUrl: string
  /** Путь объекта в бакете (справочно, показывается в редакторе) */
  storagePath: string
  caption: string
  audioText: string
  audioUrl: string
}

export type LessonBlock =
  | TextLessonBlock
  | BadgeRuleBlock
  | VocabularyBlock
  | QuizLessonBlock
  | TableLessonBlock
  | MediaLessonBlock

// ── Шаги и юнит ────────────────────────────────────────────────────────────────

export interface ContentStep {
  id: string
  /** Короткая плашка «Шаг 1» (пересчитывается автоматически) */
  label: string
  title: string
  subtitle: string
  completed: boolean
  blocks: LessonBlock[]
}

export interface UnitContent {
  steps: ContentStep[]
}

// ── Фабрика id ─────────────────────────────────────────────────────────────────

let seq = 0
export function newId(prefix: string): string {
  seq += 1
  return `${prefix}-${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

// ── Фабрика блоков («+ Добавить блок») ────────────────────────────────────────

export function createLessonBlock(type: LessonBlockType, variant?: 'standard' | 'callout'): LessonBlock {
  switch (type) {
    case 'text':
      return variant === 'callout'
        ? { id: newId('blk'), type: 'text', variant: 'callout', calloutTitle: 'Главное правило проверки:', html: '<i>Введите текст важного правила или подсказки для ученика…</i>', audioText: '', audioUrl: '' }
        : { id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: 'Введите текст объяснения…', audioText: '', audioUrl: '' }
    case 'badge_rule':
      return {
        id: newId('blk'),
        type: 'badge_rule',
        items: [
          {
            id: newId('b'),
            badge: 'do',
            description: 'используется с I, you, we, they.',
            examples: [{ id: newId('ex'), en: '', ru: '', audioUrl: '' }],
          },
        ],
      }
    case 'vocabulary':
      return {
        id: newId('blk'),
        type: 'vocabulary',
        title: 'Новые слова для изучения',
        words: [{ id: newId('w'), word: '', transcription: '', translation: '', example: '', imageUrl: '', audioUrl: '' }],
      }
    case 'quiz': {
      const a = newId('opt')
      const b = newId('opt')
      return {
        id: newId('blk'),
        type: 'quiz',
        question: '',
        audioText: '',
        audioUrl: '',
        imageUrl: '',
        hint: '',
        options: [
          { id: a, text: '' },
          { id: b, text: '' },
        ],
        correctOptionId: b,
        explanation: '',
      }
    }
    case 'table':
      return {
        id: newId('blk'),
        type: 'table',
        headers: ['КТО?', 'ФОРМА', 'ПРИМЕР'],
        rows: [
          ['', '', ''],
          ['', '', ''],
        ],
      }
    case 'media':
      return { id: newId('blk'), type: 'media', imageUrl: '', storagePath: '', caption: '', audioText: '', audioUrl: '' }
  }
}

// ── Санитизация из JSON (БД может вернуть что угодно — пропускаем битое) ──────

function str(v: unknown, max = 8000): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

function arr<T>(v: unknown, map: (item: unknown, index: number) => T | null): T[] {
  if (!Array.isArray(v)) return []
  return v.map(map).filter((x): x is T => x !== null)
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

/** Нормализует блок из произвольного JSON (битые блоки пропускаются) */
export function normalizeLessonBlock(raw: unknown): LessonBlock | null {
  const b = obj(raw)
  if (!b) return null
  const id = str(b.id, 60) || newId('blk')
  switch (b.type) {
    case 'text': {
      const variant = b.variant === 'callout' ? 'callout' : 'standard'
      return {
        id,
        type: 'text',
        variant,
        calloutTitle: variant === 'callout' ? str(b.calloutTitle, 300) : '',
        html: str(b.html),
        audioText: str(b.audioText, 1000),
        audioUrl: str(b.audioUrl, 2000),
      }
    }
    case 'badge_rule':
      return {
        id,
        type: 'badge_rule',
        items: arr(b.items, (item) => {
          const it = obj(item)
          if (!it) return null
          return {
            id: str(it.id, 60) || newId('b'),
            badge: str(it.badge, 100),
            description: str(it.description, 1000),
            examples: arr(it.examples, (ex) => {
              const e = obj(ex)
              if (!e) return null
              return { id: str(e.id, 60) || newId('ex'), en: str(e.en, 500), ru: str(e.ru, 500), audioUrl: str(e.audioUrl, 2000) }
            }),
          }
        }),
      }
    case 'vocabulary':
      return {
        id,
        type: 'vocabulary',
        title: str(b.title, 300),
        words: arr(b.words, (w) => {
          const word = obj(w)
          if (!word) return null
          return {
            id: str(word.id, 60) || newId('w'),
            word: str(word.word, 300),
            transcription: str(word.transcription, 200),
            translation: str(word.translation, 500),
            example: str(word.example, 500),
            imageUrl: str(word.imageUrl, 2000),
            audioUrl: str(word.audioUrl, 2000),
          }
        }),
      }
    case 'quiz': {
      const options = arr(b.options, (o) => {
        const opt = obj(o)
        if (!opt) return null
        return { id: str(opt.id, 60) || newId('opt'), text: str(opt.text, 500) }
      })
      const ids = new Set(options.map((o) => o.id))
      const correct = str(b.correctOptionId, 60)
      return {
        id,
        type: 'quiz',
        question: str(b.question, 2000),
        audioText: str(b.audioText, 1000),
        audioUrl: str(b.audioUrl, 2000),
        imageUrl: str(b.imageUrl, 2000),
        hint: str(b.hint, 1000),
        options,
        correctOptionId: ids.has(correct) ? correct : '',
        explanation: str(b.explanation, 2000),
      }
    }
    case 'table': {
      const headers = arr(b.headers, (h) => (typeof h === 'string' ? h.slice(0, 300) : null))
      const rows = arr(b.rows, (r) =>
        Array.isArray(r)
          ? r.map((c) => (typeof c === 'string' ? c.slice(0, 300) : ''))
          : null,
      )
      return {
        id,
        type: 'table',
        headers: headers.length ? headers : ['', ''],
        rows: rows.map((r) => (r.length === headers.length ? r : [...r, ...headers.slice(r.length).map(() => '')])),
      }
    }
    case 'media':
      return {
        id,
        type: 'media',
        imageUrl: str(b.imageUrl, 2000),
        storagePath: str(b.storagePath, 500),
        caption: str(b.caption, 500),
        audioText: str(b.audioText, 1000),
        audioUrl: str(b.audioUrl, 2000),
      }
    default:
      return null
  }
}

/** Нормализует произвольный JSON в UnitContent (шаги без блоков → пустой массив) */
export function normalizeUnitContent(raw: unknown): UnitContent {
  const root = obj(raw)
  if (!root) return { steps: [] }
  const steps = arr(root.steps, (s, i) => {
    const step = obj(s)
    if (!step) return null
    return {
      id: str(step.id, 60) || newId('step'),
      label: str(step.label, 40) || `Шаг ${i + 1}`,
      title: str(step.title, 300),
      subtitle: str(step.subtitle, 300),
      completed: step.completed === true,
      blocks: arr(step.blocks, normalizeLessonBlock),
    }
  })
  return { steps }
}

// ── Конвертация legacy-шагов LessonStep → UnitContent (первое открытие редактора) ─

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Примеры legacy → плашки с примерами (badge_rule без бейджа-плашки) */
function examplesToBadgeBlock(items: { text: string; translation?: string; audioUrl?: string }[]): LessonBlock | null {
  const examples = items
    .filter((e) => String(e.text ?? '').trim())
    .map((e) => ({ id: newId('ex'), en: e.text, ru: e.translation ?? '', audioUrl: e.audioUrl ?? '' }))
  if (!examples.length) return null
  return { id: newId('blk'), type: 'badge_rule', items: [{ id: newId('b'), badge: '💬', description: 'Примеры употребления', examples }] }
}

/**
 * Собирает UnitContent из UnitDetail (legacy шаги, грамматика, слова, вопросы).
 * Используется при первом открытии редактора, если Unit.content ещё пуст:
 * учитель сразу видит свой урок в блоках и может перестроить его под новый формат.
 */
export function stepsToContent(unit: UnitDetail): UnitContent {
  const steps: ContentStep[] = []
  let n = 0
  const push = (title: string, subtitle: string, blocks: LessonBlock[]) => {
    n += 1
    steps.push({ id: newId('step'), label: `Шаг ${n}`, title, subtitle, completed: false, blocks })
  }

  // Сначала блочные шаги (BLOCKS) — их блоки конвертируются почти 1:1
  const legacyBlockSteps = unit.steps.filter((s) => s.kind === 'BLOCKS')
  const legacyOthers = unit.steps.filter((s) => s.kind !== 'BLOCKS')

  for (const step of legacyOthers) {
    const blocks: LessonBlock[] = []
    if (step.kind === 'INTRO') {
      const body = step.body as IntroBody
      const objectives = (body.objectives ?? []).filter((o) => String(o).trim())
      const applications = (body.applications ?? []).filter((o) => String(o).trim())
      if (objectives.length) {
        blocks.push({
          id: newId('blk'),
          type: 'text',
          variant: 'callout',
          calloutTitle: 'Чему вы научитесь',
          html: objectives.map((o) => `• ${escapeHtml(o)}`).join('<br/>'),
          audioText: '',
          audioUrl: '',
        })
      }
      if (applications.length) {
        blocks.push({
          id: newId('blk'),
          type: 'text',
          variant: 'standard',
          calloutTitle: '',
          html: `<b>Где применить эти знания:</b><br/>${applications.map((o) => `• ${escapeHtml(o)}`).join('<br/>')}`,
          audioText: '',
          audioUrl: '',
        })
      }
    } else if (step.kind === 'THEORY') {
      const body = step.body as TheoryBody
      const html = String(body.html ?? '').trim()
      if (html) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html, audioText: '', audioUrl: '' })
      const secs = body.sections ?? []
      for (const section of secs) {
        if (section.heading?.trim()) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: `<h2>${escapeHtml(section.heading.trim())}</h2>`, audioText: '', audioUrl: '' })
        for (const p of section.paragraphs ?? []) {
          if (p.trim()) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: `<p>${escapeHtml(p).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>')}</p>`, audioText: '', audioUrl: '' })
        }
        for (const bullet of section.bullets ?? []) {
          const lead = bullet.lead?.trim() ? `<b>${escapeHtml(bullet.lead.trim())}</b> — ` : ''
          const text = bullet.text?.trim() ? escapeHtml(bullet.text.trim()) : ''
          if (lead || text) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: `<p>${lead}${text}</p>`, audioText: '', audioUrl: '' })
          const ex = examplesToBadgeBlock(bullet.examples ?? [])
          if (ex) blocks.push(ex)
        }
        const secEx = examplesToBadgeBlock(section.examples ?? [])
        if (secEx) blocks.push(secEx)
        if (section.table?.headers?.length) {
          blocks.push({ id: newId('blk'), type: 'table', headers: section.table.headers, rows: section.table.rows ?? [] })
        }
        if (section.callout?.text?.trim()) {
          blocks.push({
            id: newId('blk'),
            type: 'text',
            variant: 'callout',
            calloutTitle: section.callout.title?.trim() ?? 'Важно запомнить',
            html: escapeHtml(section.callout.text.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>'),
            audioText: '',
            audioUrl: '',
          })
        }
      }
    } else if (step.kind === 'QUIZ') {
      // QUIZ-шаг — ссылки на банк вопросов; в блоках оставляем заглушку-плашку:
      // банк вопросов по-прежнему редактируется кнопкой «Вопросы» в редакторе
      const body = step.body as QuizBody
      const count = (body.questionIds ?? []).length
      blocks.push({
        id: newId('blk'),
        type: 'text',
        variant: 'callout',
        calloutTitle: 'Проверка юнита',
        html: `Этот шаг связан с банком вопросов (${count} шт.) — вопросы используются практикой и дуэлями. Правится кнопкой «Вопросы» в шапке редактора.`,
        audioText: '',
        audioUrl: '',
      })
    } else if (step.kind === 'VOCABULARY') {
      const vocab: VocabularyBlock = {
        id: newId('blk'),
        type: 'vocabulary',
        title: 'Слова и фразы юнита',
        words: unit.words.map((w) => ({
          id: newId('w'),
          word: w.term,
          transcription: w.transcription ?? '',
          translation: w.translation,
          example: w.example ?? '',
          imageUrl: '',
          audioUrl: w.audioUrl ?? '',
        })),
      }
      blocks.push(vocab)
    } else if (step.kind === 'VOCAB_TEST') {
      const body = step.body as VocabTestBody
      const count = (body.words ?? []).length || unit.words.length
      blocks.push({
        id: newId('blk'),
        type: 'text',
        variant: 'callout',
        calloutTitle: 'Тест на слова',
        html: `Шаг-тест на ${count} слов юнита остаётся в уроке ученика: он создаётся автоматически из словаря юнита.`,
        audioText: '',
        audioUrl: '',
      })
    }
    if (blocks.length) push(step.title, step.subtitle, blocks)
  }

  for (const step of legacyBlockSteps) {
    const blocks = blocksOfBody(step.body).map((b): LessonBlock | null => {
      switch (b.type) {
        case 'text':
          return { id: b.id, type: 'text', variant: 'standard', calloutTitle: '', html: `<p>${escapeHtml(b.content).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>')}</p>`, audioText: '', audioUrl: '' }
        case 'callout':
          return { id: b.id, type: 'text', variant: 'callout', calloutTitle: 'Важно запомнить', html: `<p>${escapeHtml(b.content).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>')}</p>`, audioText: '', audioUrl: '' }
        case 'table':
          return { id: b.id, type: 'table', headers: b.headers, rows: b.rows }
        case 'example':
          return {
            id: b.id,
            type: 'badge_rule',
            items: [{ id: newId('b'), badge: '💬', description: 'Пример употребления', examples: [{ id: newId('ex'), en: b.text, ru: b.translation, audioUrl: b.audioUrl ?? '' }] }],
          }
        case 'wordCard':
          return {
            id: b.id,
            type: 'vocabulary',
            title: 'Карточки слов',
            words: [{ id: newId('w'), word: b.word, transcription: b.transcription ?? '', translation: b.translation, example: '', imageUrl: b.imageUrl ?? '', audioUrl: b.audioUrl ?? '' }],
          }
        case 'quiz':
          return {
            id: b.id,
            type: 'quiz',
            question: b.question,
            audioText: '',
            audioUrl: '',
            imageUrl: '',
            hint: '',
            options: b.options.map((o) => ({ id: o.id, text: o.text })),
            correctOptionId: b.correctIds[0] ?? '',
            explanation: b.explanation ?? '',
          }
      }
    })
    const list = blocks.filter((b): b is LessonBlock => Boolean(b))
    if (list.length) push(step.title, step.subtitle, list)
    else push(step.title, step.subtitle, [])
  }

  // Совсем пустой юнит — один чистый шаг с текстом
  if (!steps.length) {
    push('Шаг 1. Новый раздел урока', 'Добавьте теорию, слова или мини-тест', [createLessonBlock('text')])
  }

  return { steps }
}

// ── UnitContent → шаги урока ученика (kind = 'BLOCKS') ─────────────────────────

/**
 * Превращает блочный контент юнита в LessonStepItem[] для страницы урока:
 * каждый шаг становится BLOCKS-шагом с body { blocks, format: 'gemini' }.
 * Рендер — LessonContentView (blocks-view.tsx), блокировка «Дальше» — по тест-блокам.
 */
export function contentToStepItems(content: UnitContent): import('./types').LessonStepItem[] {
  return content.steps.map((step, i) => ({
    id: step.id,
    order: i,
    kind: 'BLOCKS' as const,
    title: step.title || step.label,
    subtitle: step.subtitle,
    label: step.label,
    body: { blocks: step.blocks, format: 'gemini' } as import('./types').ContentStepsBody,
  }))
}

/** Есть ли в контенте юнита отвечаемые тест-блоки (для блокировки «Дальше») */
export function contentHasAnswerableQuiz(content: UnitContent): boolean {
  return content.steps.some((step) =>
    step.blocks.some(
      (b) =>
        b.type === 'quiz' &&
        b.options.some((o) => o.text.trim()) &&
        b.options.some((o) => o.text.trim() && o.id === b.correctOptionId),
    ),
  )
}

// ── Метки блоков для меню «Добавить блок» и структуры ──────────────────────────

export const LESSON_BLOCK_TYPES: {
  type: LessonBlockType
  variant?: 'standard' | 'callout'
  title: string
  desc: string
  icon: string
  color: string
}[] = [
  { type: 'text', variant: 'standard', title: 'Текст / Теория', desc: 'Абзац с форматированием и озвучкой', icon: '📝', color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { type: 'text', variant: 'callout', title: 'Важное правило (Врезка)', desc: 'Оранжевый акцентный блок для правил', icon: '⚡', color: 'bg-orange-50 text-orange-600 border-orange-200' },
  { type: 'badge_rule', title: 'Бейджи + Примеры', desc: 'Плашки (am/is/are) и фразы со спойлером', icon: '🏷️', color: 'bg-teal-50 text-teal-600 border-teal-200' },
  { type: 'vocabulary', title: 'Карточки слов (Словарь)', desc: 'Слово, транскрипция, фото, аудио и спойлер', icon: '📚', color: 'bg-sky-50 text-sky-600 border-sky-200' },
  { type: 'quiz', title: 'Мини-тест (Квиз)', desc: 'Варианты ответов, подсказка и фото', icon: '🎯', color: 'bg-amber-50 text-amber-600 border-amber-200' },
  { type: 'table', title: 'Таблица правил', desc: 'Визуальная сетка строк и столбцов', icon: '📊', color: 'bg-indigo-50 text-indigo-600 border-indigo-200' },
  { type: 'media', title: 'Медиа (Фото / Аудио)', desc: 'Загрузка картинки и аудиоплеер', icon: '🖼️', color: 'bg-rose-50 text-rose-600 border-rose-200' },
]

export const LESSON_BLOCK_LABEL: Record<LessonBlockType, string> = {
  text: 'Текст',
  badge_rule: 'Бейджи',
  vocabulary: 'Словарь',
  quiz: 'Тест',
  table: 'Таблица',
  media: 'Медиа',
}

/** Короткая сводка состава шага для структуры: «Текст · Тест ×2» */
export function lessonBlocksSummary(blocks: LessonBlock[]): string {
  if (!blocks.length) return 'пусто'
  const counts = new Map<LessonBlockType, number>()
  for (const b of blocks) counts.set(b.type, (counts.get(b.type) ?? 0) + 1)
  return [...counts.entries()].map(([t, n]) => (n > 1 ? `${LESSON_BLOCK_LABEL[t]} ×${n}` : LESSON_BLOCK_LABEL[t])).join(' · ')
}
