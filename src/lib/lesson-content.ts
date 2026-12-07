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

export type LessonBlockType =
  | 'text'
  | 'badge_rule'
  | 'vocabulary'
  | 'quiz'
  | 'table'
  | 'media'
  | 'word_assembly'
  | 'infinite_drill'

// Пример-фраза внутри плашки badge_rule: англ + транскрипция + рус + своя озвучка (mp3).
// Поля можно заполнить вручную или кнопкой «Выбрать из словаря» — тогда приезжают
// и перевод, и транскрипция, и MP3, и картинка из Глобального словаря.
export interface BadgeExample {
  id: string
  en: string
  /** Транскрипция примера (например «амиго») — показывается в скобках, необязательная */
  transcription: string
  ru: string
  audioUrl: string
  /** Картинка-подсказка из словаря (необязательная, показывается ученику рядом с примером) */
  imageUrl: string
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

// ── Вопрос инлайн-теста (хранится ПРЯМО в JSONB блока, не в банке вопросов) ──────
// Банк вопросов остаётся только для практики/дуэлей; урок целиком самодостаточен.
export type QuizQuestionType = 'multiple_choice' | 'input'

export interface InlineQuizQuestion {
  id: string
  /** «Выбор варианта» (радио-кружок) или «Ввод текста» (перевод) */
  type: QuizQuestionType
  /** Текст вопроса: «Выберите правильный вариант», «Переведи: Я дома» */
  text: string
  /** Варианты ответа (только для multiple_choice), правильный = correctAnswer */
  options: string[]
  /**
   * Правильный ответ. Для multiple_choice — текст одного из вариантов;
   * для input — принятые ответы через «|» или «,» (засчитывается любой).
   */
  correctAnswer: string
  /** Подсказка-спойлер для ученика */
  hint: string
  /** Объяснение после ответа */
  explanation: string
  /** Картинка вопроса — прямая публичная ссылка Supabase Storage */
  imageUrl: string
  /** Озвучка: mp3 автора (audioUrl) или текст для синтеза речи (audioText) */
  audioText: string
  audioUrl: string
}

// Фабрика пустого вопроса («+ Добавить вопрос»)
export function newInlineQuizQuestion(type: QuizQuestionType): InlineQuizQuestion {
  return {
    id: newId('q'),
    type,
    text: '',
    options: type === 'multiple_choice' ? ['', ''] : [],
    correctAnswer: '',
    hint: '',
    explanation: '',
    imageUrl: '',
    audioText: '',
    audioUrl: '',
  }
}

// Ответ ученика к нормализации: регистр/ё/пробелы/конечная пунктуация не важны
function answerNorm(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/\s+/g, ' ')
    .replace(/[.!?…]+$/, '')
    .replace(/^[«'"]+|[»'"]+$/g, '')
    .trim()
}

/**
 * Принятые ответы input-вопроса: учитель пишет несколько вариантов через «|»
 * или «,» — засчитывается любой. Целая строка тоже в списке, чтобы ответ
 * с легитимной запятой («Yes, I am») не разбивался зря.
 */
export function quizAcceptedAnswers(q: Pick<InlineQuizQuestion, 'correctAnswer'>): string[] {
  const raw = q.correctAnswer.trim()
  if (!raw) return []
  const parts = raw
    .split(/[|,]/)
    .map((s) => answerNorm(s))
    .filter(Boolean)
  const whole = answerNorm(raw)
  if (whole && !parts.includes(whole)) parts.unshift(whole)
  return parts
}

/** Сверка ответа ученика с правильным (input): без учёта регистра/пунктуации */
export function quizInputIsCorrect(q: Pick<InlineQuizQuestion, 'correctAnswer'>, answer: string): boolean {
  const accepted = quizAcceptedAnswers(q)
  const given = answerNorm(answer)
  return accepted.length > 0 && given.length > 0 && accepted.includes(given)
}

/**
 * Вопрос можно решить (учитель заполнил его полностью):
 * MC — есть непустой правильный вариант и минимум два разных варианта;
 * input — есть хотя бы один принятый ответ.
 */
export function inlineQuestionAnswerable(q: InlineQuizQuestion): boolean {
  if (q.type === 'input') return q.correctAnswer.trim().length > 0
  const opts = q.options.map((o) => o.trim()).filter(Boolean)
  return opts.length >= 2 && opts.some((o) => o === q.correctAnswer.trim())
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

// Плашка правила: бейдж (am/is/are) + описание + примеры с переводом и озвучкой
// (перевод показывается СРАЗУ, без спойлера — примеры служат наглядным словарём урока)
export interface BadgeRuleBlock extends BlockBase {
  type: 'badge_rule'
  items: BadgeRuleItem[]
}

// Словарь: набор карточек слов с картинкой/аудио; перевод — под спойлером ИЛИ
// сразу виден (два вида блока: учитель выбирает в палитре «+ Добавить блок»)
export interface VocabularyBlock extends BlockBase {
  type: 'vocabulary'
  title: string
  /** Показ перевода: 'spoiler' — клик-спойлер (по умолчанию), 'visible' — перевод виден сразу */
  reveal?: 'spoiler' | 'visible'
  words: VocabularyWord[]
}

// Мини-тест: вопросы хранятся прямо в блоке (стопка карточек в редакторе):
// «Выбор варианта» (радио) и «Ввод текста» (перевод). Никаких ссылок на
// банк вопросов — урок самодостаточен в JSONB.
// penaltyQuestions — «штрафные» вопросы: при ошибке в обычном вопросе ученик
// проходит эти дополнительные, прежде чем двигаться дальше.
export interface QuizLessonBlock extends BlockBase {
  type: 'quiz'
  questions: InlineQuizQuestion[]
  penaltyQuestions: InlineQuizQuestion[]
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

// ── Тренажеры ─────────────────────────────────────────────────────────────────

// Сборка слова из букв: ученик кликает буквы из перемешанного пула и собирает
// слово в пустые клеточки. Клик по букве в слове возвращает её в пул.
// Слово собрано верно → зелёная галочка, озвучка, кнопка «Собрать заново».
export interface WordAssemblyBlock extends BlockBase {
  type: 'word_assembly'
  /** Целевое слово (например «gracias») */
  word: string
  /** Подсказка/перевод (например «Спасибо») */
  hint: string
  /** Опциональная картинка-подсказка (публичная ссылка Supabase Storage) */
  imageUrl: string
  /** mp3 слова; пусто — синтез речи по word (звучит при правильной сборке) */
  audioUrl: string
}

// Вопрос бесконечного тренажёра: предложение с пропуском «I ___ happy»,
// правильный ответ и варианты (в JSON — массив; учитель вводит через запятую)
export interface DrillItem {
  id: string
  sentence: string
  correct: string
  options: string[]
  /** Тема/категория («Present Simple») — по ней ученик фильтрует тренировку */
  topic: string
}

// Бесконечный тренажёр: экран выбора тем → бесконечный цикл вопросов
// (авто-переход через 0.6–1 с, без кнопок «Проверить»/«Далее»),
// фиксированная панель статистики внизу и «Завершить тренировку».
export interface InfiniteDrillBlock extends BlockBase {
  type: 'infinite_drill'
  title: string
  items: DrillItem[]
}

/** Вопрос тренажёра можно решать: есть пропуск, правильный ответ и ≥2 варианта, включая правильный */
export function drillItemAnswerable(item: DrillItem): boolean {
  const opts = item.options.map((o) => o.trim()).filter(Boolean)
  return (
    item.sentence.trim().length > 0 &&
    item.correct.trim().length > 0 &&
    opts.length >= 2 &&
    opts.includes(item.correct.trim())
  )
}

/** Темы тренажёра по порядку появления (уникальные, непустые) */
export function drillTopics(items: DrillItem[]): string[] {
  const out: string[] = []
  for (const it of items) {
    const t = it.topic.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

export type LessonBlock =
  | TextLessonBlock
  | BadgeRuleBlock
  | VocabularyBlock
  | QuizLessonBlock
  | TableLessonBlock
  | MediaLessonBlock
  | WordAssemblyBlock
  | InfiniteDrillBlock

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
            examples: [{ id: newId('ex'), en: '', transcription: '', ru: '', audioUrl: '', imageUrl: '' }],
          },
        ],
      }
    case 'vocabulary':
      return {
        id: newId('blk'),
        type: 'vocabulary',
        title: 'Новые слова для изучения',
        // Два вида блока (палитра «+ Добавить блок»): variant 'callout' — второй
        // вид «перевод виден сразу» (ученик не кликает спойлеры), 'standard' —
        // классический спойлер. Нормализация держит поле всегда заполненным.
        reveal: variant === 'callout' ? 'visible' : 'spoiler',
        // Карточки добавляются из Глобального словаря («+ Выбрать из словаря»):
        // MP3 грузится один раз в Supabase Storage и переиспользуется в уроках
        words: [],
      }
    case 'quiz': {
      return {
        id: newId('blk'),
        type: 'quiz',
        questions: [newInlineQuizQuestion('multiple_choice')],
        penaltyQuestions: [],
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
    case 'word_assembly':
      return { id: newId('blk'), type: 'word_assembly', word: '', hint: '', imageUrl: '', audioUrl: '' }
    case 'infinite_drill':
      return {
        id: newId('blk'),
        type: 'infinite_drill',
        title: 'Тренажер',
        items: [{ id: newId('d'), sentence: 'I ___ happy.', correct: '', options: ['', '', ''], topic: '' }],
      }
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

/** Нормализует вопрос теста из произвольного JSON (обычный или штрафной) */
function normalizeQuizQuestion(item: unknown): InlineQuizQuestion | null {
  const q = obj(item)
  if (!q) return null
  const type: QuizQuestionType = q.type === 'input' ? 'input' : 'multiple_choice'
  return {
    id: str(q.id, 60) || newId('q'),
    type,
    text: str(q.text, 2000),
    options: arr(q.options, (o) => (typeof o === 'string' ? o.slice(0, 500) : null)),
    correctAnswer: str(q.correctAnswer, 2000),
    hint: str(q.hint, 1000),
    explanation: str(q.explanation, 2000),
    imageUrl: str(q.imageUrl, 2000),
    audioText: str(q.audioText, 1000),
    audioUrl: str(q.audioUrl, 2000),
  }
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
              return { id: str(e.id, 60) || newId('ex'), en: str(e.en, 500), transcription: str(e.transcription, 200), ru: str(e.ru, 500), audioUrl: str(e.audioUrl, 2000), imageUrl: str(e.imageUrl, 2000) }
            }),
          }
        }),
      }
    case 'vocabulary':
      return {
        id,
        type: 'vocabulary',
        title: str(b.title, 300),
        // Старые юниты без поля — классический спойлер; поле всегда заполнено
        reveal: b.reveal === 'visible' ? 'visible' : 'spoiler',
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
      // Новый формат: стопка вопросов прямо в блоке (multiple_choice / input)
      const questions = arr(b.questions, normalizeQuizQuestion)
      // Штрафные вопросы (при ошибке — дополнительные вопросы ученику)
      const penaltyQuestions = arr(b.penaltyQuestions, normalizeQuizQuestion)
      // Легаси-блок (один вопрос полями блока) → превращаем в первый вопрос стопки:
      // старые юниты в JSONB продолжают открываться и работать без ручной конвертации
      if (questions.length === 0 && str(b.question, 2000).trim()) {
        const legacyOpts = arr(b.options, (o) => {
          const opt = obj(o)
          if (!opt) return null
          return { id: str(opt.id, 60), text: str(opt.text, 500) }
        })
        const legacyCorrectId = str(b.correctOptionId, 60)
        const correctText = legacyOpts.find((o) => o.id === legacyCorrectId)?.text ?? ''
        questions.push({
          id: newId('q'),
          type: 'multiple_choice',
          text: str(b.question, 2000),
          options: legacyOpts.map((o) => o.text),
          correctAnswer: correctText,
          hint: str(b.hint, 1000),
          explanation: str(b.explanation, 2000),
          imageUrl: str(b.imageUrl, 2000),
          audioText: str(b.audioText, 1000),
          audioUrl: str(b.audioUrl, 2000),
        })
      }
      return {
        id,
        type: 'quiz',
        questions,
        penaltyQuestions,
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
    case 'word_assembly':
      return {
        id,
        type: 'word_assembly',
        word: str(b.word, 300),
        hint: str(b.hint, 500),
        imageUrl: str(b.imageUrl, 2000),
        audioUrl: str(b.audioUrl, 2000),
      }
    case 'infinite_drill': {
      // Варианты в JSON — массив строк; на всякий случай принимаем и строку
      // «am, is, are» (учитель мог ввести варианты через запятую напрямую в JSON)
      const items = arr(b.items, (it) => {
        const d = obj(it)
        if (!d) return null
        const rawOptions = Array.isArray(d.options)
          ? d.options.map((o) => (typeof o === 'string' ? o.slice(0, 300) : ''))
          : typeof d.options === 'string'
            ? (d.options as string).split(',').map((o) => o.trim().slice(0, 300))
            : []
        return {
          id: str(d.id, 60) || newId('d'),
          sentence: str(d.sentence, 1000),
          correct: str(d.correct, 300),
          options: rawOptions,
          topic: str(d.topic, 200),
        }
      })
      return { id, type: 'infinite_drill', title: str(b.title, 300), items }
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
    .map((e) => ({ id: newId('ex'), en: e.text, transcription: '', ru: e.translation ?? '', audioUrl: e.audioUrl ?? '', imageUrl: '' }))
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
      // Legacy QUIZ-шаг был привязан к банку вопросов — урок больше не зависит
      // от банка: реально используемые вопросы копируем прямо в инлайн-блок теста
      const body = step.body as QuizBody
      const wanted = new Set(body.questionIds ?? [])
      const picked = unit.questions.filter((q) => wanted.has(q.id) || wanted.size === 0)
      const inline = picked
        .filter((q) => String(q.prompt ?? '').trim() && String(q.correctAnswer ?? '').trim())
        .map((q) => {
          const mc = q.type !== 'TEXT_INPUT'
          const options = mc
            ? (q.options ?? []).map((o) => String(o)).filter((o) => o.trim())
            : []
          return {
            id: newId('q'),
            type: (mc ? 'multiple_choice' : 'input') as QuizQuestionType,
            text: String(q.prompt ?? ''),
            options,
            correctAnswer: String(q.correctAnswer ?? ''),
            hint: '',
            explanation: String(q.explanation ?? ''),
            imageUrl: String(q.imageUrl ?? ''),
            audioText: String(q.audioText ?? ''),
            audioUrl: String(q.audioUrl ?? ''),
          }
        })
      if (inline.length) {
        blocks.push({ id: newId('blk'), type: 'quiz', questions: inline, penaltyQuestions: [] })
      } else {
        blocks.push({
          id: newId('blk'),
          type: 'text',
          variant: 'callout',
          calloutTitle: 'Проверка юнита',
          html: 'Добавьте сюда блок «Тест» и создайте вопросы прямо внутри него — банк вопросов больше не нужен для уроков.',
          audioText: '',
          audioUrl: '',
        })
      }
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
            items: [{ id: newId('b'), badge: '💬', description: 'Пример употребления', examples: [{ id: newId('ex'), en: b.text, transcription: '', ru: b.translation, audioUrl: b.audioUrl ?? '', imageUrl: '' }] }],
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
            questions: [
              {
                id: newId('q'),
                type: 'multiple_choice',
                text: b.question,
                options: b.options.map((o) => o.text),
                correctAnswer: b.options.find((o) => b.correctIds.includes(o.id))?.text ?? '',
                hint: '',
                explanation: b.explanation ?? '',
                imageUrl: '',
                audioText: '',
                audioUrl: '',
              },
            ],
            penaltyQuestions: [],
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
    step.blocks.some((b) => b.type === 'quiz' && b.questions.some(inlineQuestionAnswerable)),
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
  { type: 'badge_rule', title: 'Бейджи + Примеры', desc: 'Плашки (am/is/are) и фразы с переводом и озвучкой', icon: '🏷️', color: 'bg-teal-50 text-teal-600 border-teal-200' },
  { type: 'vocabulary', title: 'Карточки слов (Словарь)', desc: 'Карточки из Глобального словаря: слово, перевод, аудио и фото', icon: '📚', color: 'bg-sky-50 text-sky-600 border-sky-200' },
  { type: 'quiz', title: 'Тест (вопросы внутри блока)', desc: 'Несколько вопросов инлайн: выбор варианта и ввод перевода', icon: '🎯', color: 'bg-amber-50 text-amber-600 border-amber-200' },
  { type: 'table', title: 'Таблица правил', desc: 'Визуальная сетка строк и столбцов', icon: '📊', color: 'bg-indigo-50 text-indigo-600 border-indigo-200' },
  { type: 'media', title: 'Медиа (Фото / Аудио)', desc: 'Загрузка картинки и аудиоплеер', icon: '🖼️', color: 'bg-rose-50 text-rose-600 border-rose-200' },
  { type: 'word_assembly', title: 'Сборка слова из букв', desc: 'Ученик кликами собирает слово из перемешанных букв', icon: '🧩', color: 'bg-violet-50 text-violet-600 border-violet-200' },
  { type: 'infinite_drill', title: 'Бесконечный тренажер', desc: 'Выбор тем и бесконечный цикл вопросов со статистикой', icon: '⚡', color: 'bg-yellow-50 text-yellow-600 border-yellow-200' },
]

export const LESSON_BLOCK_LABEL: Record<LessonBlockType, string> = {
  text: 'Текст',
  badge_rule: 'Бейджи',
  vocabulary: 'Словарь',
  quiz: 'Тест',
  table: 'Таблица',
  media: 'Медиа',
  word_assembly: 'Сборка слова',
  infinite_drill: 'Тренажер',
}

/** Короткая сводка состава шага для структуры: «Текст · Тест ×2» */
export function lessonBlocksSummary(blocks: LessonBlock[]): string {
  if (!blocks.length) return 'пусто'
  const counts = new Map<LessonBlockType, number>()
  for (const b of blocks) counts.set(b.type, (counts.get(b.type) ?? 0) + 1)
  return [...counts.entries()].map(([t, n]) => (n > 1 ? `${LESSON_BLOCK_LABEL[t]} ×${n}` : LESSON_BLOCK_LABEL[t])).join(' · ')
}
