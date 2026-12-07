// ─── Блочная модель урока (Notion-стиль, legacy) ────────────────────────────────
// Контент шага урока (kind = 'BLOCKS') — упорядоченный массив блоков.
// Хранится в LessonStep.body как { blocks: ContentBlock[] } (см. prisma/schema.prisma).
// Новый редактор юнита целиком (шаги+блоки в Unit.content JSONB, «эталон Gemini»)
// — src/lib/lesson-content.ts + src/components/duel/unit-content-editor.tsx;
// рендер в уроке: blocks-view.tsx (StepBlocksView роутит legacy/новый формат).

import type { QuestionItem, TheoryBody, IntroBody, QuizBody, LessonExample } from './types'

// ── Типы блоков ────────────────────────────────────────────────────────────────

export type BlockType = 'text' | 'callout' | 'table' | 'example' | 'wordCard' | 'quiz'

/** Заливка блока (настройки блока). '' — без заливки (белый) */
export type BlockColor = '' | 'cream' | 'teal' | 'green' | 'orange' | 'amber' | 'rose' | 'gray'

export interface BlockBase {
  /** Стабильный id блока внутри шага (генерируем на клиенте) */
  id: string
  type: BlockType
  /** Цвет заливки из настроек блока (пусто — обычный фон) */
  color?: BlockColor
}

// Текст: заголовок H1/H2 или абзац; фрагменты в **двойных звёздочках** — жирный
export interface TextBlock extends BlockBase {
  type: 'text'
  variant: 'h1' | 'h2' | 'p'
  content: string
}

// Врезка (callout): иконка-эмодзи + текст на цветной заливке
export interface CalloutBlock extends BlockBase {
  type: 'callout'
  icon: string
  content: string
}

// Таблица: шапка + строки, редактируется нормальным UI (не через «|»)
export interface TableBlock extends BlockBase {
  type: 'table'
  headers: string[]
  rows: string[][]
}

// Пример употребления: фраза на изучаемом языке + перевод + озвучка
export interface ExampleBlock extends BlockBase {
  type: 'example'
  text: string
  translation: string
  /** mp3 автора; пусто — синтез речи по text */
  audioUrl?: string
}

// Карточка слова: слово на изучаемом языке + перевод + картинка + озвучка
export interface WordCardBlock extends BlockBase {
  type: 'wordCard'
  word: string
  translation: string
  transcription?: string
  /** Ссылка или загруженная картинка (/images/…) */
  imageUrl?: string
  /** mp3 автора; пусто — синтез речи по word */
  audioUrl?: string
}

export interface QuizOption {
  id: string
  text: string
}

// Тест/вопрос внутри урока: вопрос + варианты + правильный ответ + пояснение
export interface QuizBlock extends BlockBase {
  type: 'quiz'
  question: string
  /** false — один ответ (радио), true — несколько (чекбоксы) */
  multiple: boolean
  options: QuizOption[]
  /** id правильных вариантов */
  correctIds: string[]
  /** Пояснение после проверки */
  explanation?: string
}

export type ContentBlock = TextBlock | CalloutBlock | TableBlock | ExampleBlock | WordCardBlock | QuizBlock

/** Body шага kind='BLOCKS' */
export interface BlocksBody {
  blocks: ContentBlock[]
}

// ── Иконки/подписи для меню «Добавить блок» и структуры юнита ─────────────────

export const BLOCK_MENU: { type: BlockType; label: string; hint: string; icon: string }[] = [
  { type: 'text', label: 'Текст', hint: 'Заголовок или абзац', icon: '🅃' },
  { type: 'callout', label: 'Врезка', hint: 'Совет на цветной плашке', icon: '💡' },
  { type: 'table', label: 'Таблица', hint: 'Шапка и строки', icon: '▦' },
  { type: 'example', label: 'Пример', hint: 'Фраза + перевод + озвучка', icon: '🔊' },
  { type: 'wordCard', label: 'Карточка слова', hint: 'Слово + картинка + звук', icon: '🗂' },
  { type: 'quiz', label: 'Тест', hint: 'Вопрос с вариантами', icon: '✅' },
]

export const BLOCK_LABEL: Record<BlockType, string> = {
  text: 'Текст',
  callout: 'Врезка',
  table: 'Таблица',
  example: 'Пример',
  wordCard: 'Карточка',
  quiz: 'Тест',
}

export const BLOCK_EMOJI: Record<BlockType, string> = {
  text: '🅃',
  callout: '💡',
  table: '▦',
  example: '🔊',
  wordCard: '🗂',
  quiz: '✅',
}

// Цвета заливки (настройки блока) — фирменная гамма: крем/бирюза/зелень/оранж
export const BLOCK_COLORS: { value: BlockColor; label: string; swatch: string }[] = [
  { value: '', label: 'Белый', swatch: 'bg-white border border-gray-200' },
  { value: 'cream', label: 'Кремовый', swatch: 'bg-orange-50' },
  { value: 'teal', label: 'Бирюзовый', swatch: 'bg-teal-50' },
  { value: 'green', label: 'Зелёный', swatch: 'bg-green-50' },
  { value: 'orange', label: 'Оранжевый', swatch: 'bg-orange-100' },
  { value: 'amber', label: 'Жёлтый', swatch: 'bg-amber-50' },
  { value: 'rose', label: 'Розовый', swatch: 'bg-rose-50' },
  { value: 'gray', label: 'Серый', swatch: 'bg-gray-100' },
]

/** Класс заливки для контейнера блока */
export function blockBgClass(color?: BlockColor): string {
  switch (color) {
    case 'cream':
      return 'bg-orange-50'
    case 'teal':
      return 'bg-teal-50'
    case 'green':
      return 'bg-green-50'
    case 'orange':
      return 'bg-orange-100'
    case 'amber':
      return 'bg-amber-50'
    case 'rose':
      return 'bg-rose-50'
    case 'gray':
      return 'bg-gray-100'
    default:
      return ''
  }
}

// ── Фабрика блоков ─────────────────────────────────────────────────────────────

let blockSeq = 0
export function newBlockId(): string {
  blockSeq += 1
  return `b${Date.now().toString(36)}${blockSeq.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function newOptionId(): string {
  return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function createBlock(type: BlockType): ContentBlock {
  switch (type) {
    case 'text':
      return { id: newBlockId(), type: 'text', variant: 'p', content: '' }
    case 'callout':
      return { id: newBlockId(), type: 'callout', icon: '💡', content: '', color: 'orange' }
    case 'table':
      return { id: newBlockId(), type: 'table', headers: ['', ''], rows: [['', '']] }
    case 'example':
      return { id: newBlockId(), type: 'example', text: '', translation: '', audioUrl: '' }
    case 'wordCard':
      return { id: newBlockId(), type: 'wordCard', word: '', translation: '', transcription: '', imageUrl: '', audioUrl: '' }
    case 'quiz': {
      const a = newOptionId()
      const b = newOptionId()
      return { id: newBlockId(), type: 'quiz', question: '', multiple: false, options: [{ id: a, text: '' }, { id: b, text: '' }], correctIds: [a], explanation: '' }
    }
  }
}

// ── Чтение/санитизация блоков из JSON (body шага может быть любым legacy) ─────

function str(v: unknown, max = 8000): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

function pickColor(v: unknown): BlockColor {
  const s = typeof v === 'string' ? v : ''
  return (BLOCK_COLORS.some((c) => c.value === s) ? s : '') as BlockColor
}

/** Нормализует произвольный JSON в массив блоков (пропускает битые элементы) */
export function normalizeBlocks(raw: unknown): ContentBlock[] {
  if (!Array.isArray(raw)) return []
  const out: ContentBlock[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const b = item as Record<string, unknown>
    const id = str(b.id, 60) || newBlockId()
    switch (b.type) {
      case 'text': {
        const variant = b.variant === 'h1' || b.variant === 'h2' ? b.variant : 'p'
        out.push({ id, type: 'text', variant, content: str(b.content), color: pickColor(b.color) })
        break
      }
      case 'callout':
        out.push({ id, type: 'callout', icon: str(b.icon, 8) || '💡', content: str(b.content), color: pickColor(b.color) })
        break
      case 'table': {
        const headers = Array.isArray(b.headers) ? b.headers.map((h) => str(h, 300)) : []
        const rows = Array.isArray(b.rows)
          ? b.rows
              .filter((r) => Array.isArray(r))
              .map((r) => (r as unknown[]).map((c) => str(c, 300)))
          : []
        out.push({ id, type: 'table', headers: headers.length ? headers : ['', ''], rows, color: pickColor(b.color) })
        break
      }
      case 'example':
        out.push({ id, type: 'example', text: str(b.text, 500), translation: str(b.translation, 500), audioUrl: str(b.audioUrl, 500), color: pickColor(b.color) })
        break
      case 'wordCard':
        out.push({
          id,
          type: 'wordCard',
          word: str(b.word, 300),
          translation: str(b.translation, 500),
          transcription: str(b.transcription, 200),
          imageUrl: str(b.imageUrl, 2000),
          audioUrl: str(b.audioUrl, 500),
          color: pickColor(b.color),
        })
        break
      case 'quiz': {
        // ПУСТЫЕ варианты НЕ выбрасываем: их вводит учитель в редакторе —
        // фильтр по непустому тексту делается на рендере (blocks-view.tsx)
        const options = Array.isArray(b.options)
          ? (b.options as Record<string, unknown>[])
              .filter((o) => o && typeof o === 'object')
              .map((o) => ({ id: str(o.id, 60) || newOptionId(), text: str(o.text, 300) }))
          : []
        const ids = new Set(options.map((o) => o.id))
        const correctIds = Array.isArray(b.correctIds) ? (b.correctIds as unknown[]).map((x) => str(x, 60)).filter((x) => ids.has(x)) : []
        out.push({
          id,
          type: 'quiz',
          question: str(b.question, 2000),
          multiple: b.multiple === true,
          options,
          correctIds,
          explanation: str(b.explanation, 2000),
          color: pickColor(b.color),
        })
        break
      }
    }
  }
  return out
}

/** Блоки шага: из body любого формата — BLOCKS даёт массив, legacy даёт [] */
export function blocksOfBody(body: unknown): ContentBlock[] {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return normalizeBlocks((body as Record<string, unknown>).blocks)
  }
  return []
}

/** Есть ли в шаге интерактивные задания, блокирующие «Дальше» в уроке:
 *  тест-блок с заполненным вопросом или сборка слова (пока слово не собрано
 *  верно — шаг нельзя перепрыгнуть). Понимает оба формата: legacy-блоки
 *  (correctIds) и «эталон Gemini» (Unit.content, правильный ответ — correctOptionId). */
export function hasGateBlocks(body: unknown): boolean {
  if (body && typeof body === 'object' && (body as { format?: string }).format === 'gemini') {
    const blocks = ((body as { blocks?: unknown[] }).blocks ?? []) as {
      type?: string
      word?: string
      questions?: { text?: string; type?: string; correctAnswer?: string; options?: unknown[] }[]
      options?: { text?: string }[]
      correctOptionId?: string
    }[]
    return blocks.some((b) => {
      // Сборка слова: блокирует «Дальше», если слово задано (ученику нужно
      // собрать его верно — сборка сообщает наверх о своём состоянии)
      if (b.type === 'word_assembly') return String(b.word ?? '').trim().length > 0
      if (b.type !== 'quiz') return false
      // новый формат: вопрос с правильным ответом (MC с ≥2 вариантами или input)
      const questions = Array.isArray(b.questions) ? b.questions : []
      for (const q of questions) {
        const correct = String(q.correctAnswer ?? '').trim()
        if (!correct) continue
        if (q.type === 'input') return true
        const opts = (Array.isArray(q.options) ? q.options : [])
          .map((o) => String(o ?? '').trim())
          .filter(Boolean)
        if (opts.length >= 2 && opts.includes(correct)) return true
      }
      // легаси: один вопрос полями блока
      return (
        (b.options ?? []).some((o) => String(o.text ?? '').trim()) && Boolean(b.correctOptionId)
      )
    })
  }
  return blocksOfBody(body).some((b) => b.type === 'quiz')
}

/** Короткая сводка состава шага для структуры юнита: «Текст · Врезка · Тест» */
export function blocksSummary(body: unknown): string {
  const blocks = blocksOfBody(body)
  if (!blocks.length) return 'пусто'
  const counts = new Map<BlockType, number>()
  for (const b of blocks) counts.set(b.type, (counts.get(b.type) ?? 0) + 1)
  return [...counts.entries()].map(([t, n]) => (n > 1 ? `${BLOCK_LABEL[t]} ×${n}` : BLOCK_LABEL[t])).join(' · ')
}

// ── Конвертация legacy-шагов в блоки (кнопка «Преобразовать в блоки») ─────────

function examplesToBlocks(list: LessonExample[] | undefined): ContentBlock[] {
  return (list ?? [])
    .filter((e) => String(e.text ?? '').trim())
    .map((e) => ({ id: newBlockId(), type: 'example' as const, text: e.text, translation: e.translation ?? '', audioUrl: e.audioUrl ?? '' }))
}

/** Убирает HTML-теги из Word-подобного текста (абзацы → строки) */
function htmlToPlain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** THEORY → блоки: секции (абзацы, списки, врезка, таблица) + примеры + html */
export function theoryToBlocks(body: TheoryBody): ContentBlock[] {
  const out: ContentBlock[] = []
  const html = String((body as { html?: string }).html ?? '').trim()
  if (html) {
    const plain = htmlToPlain(html)
    if (plain) out.push({ id: newBlockId(), type: 'text', variant: 'p', content: plain })
  }
  for (const ex of body.examples ?? []) {
    if (String(ex.text ?? '').trim()) out.push({ id: newBlockId(), type: 'example', text: ex.text, translation: ex.translation ?? '', audioUrl: ex.audioUrl ?? '' })
  }
  for (const section of body.sections ?? []) {
    if (section.heading?.trim()) out.push({ id: newBlockId(), type: 'text', variant: 'h2', content: section.heading.trim() })
    for (const p of section.paragraphs ?? []) {
      if (p.trim()) out.push({ id: newBlockId(), type: 'text', variant: 'p', content: p.trim() })
    }
    for (const bullet of section.bullets ?? []) {
      const lead = bullet.lead?.trim() ? `**${bullet.lead.trim()}**` : ''
      const text = [lead, bullet.text?.trim()].filter(Boolean).join(' — ')
      if (text) out.push({ id: newBlockId(), type: 'text', variant: 'p', content: `• ${text}` })
      out.push(...examplesToBlocks(bullet.examples))
    }
    out.push(...examplesToBlocks(section.examples))
    if (section.table?.headers?.length) {
      out.push({ id: newBlockId(), type: 'table', headers: section.table.headers, rows: section.table.rows ?? [] })
    }
    if (section.callout?.text?.trim()) {
      out.push({ id: newBlockId(), type: 'callout', icon: '💡', content: [section.callout.title?.trim(), section.callout.text.trim()].filter(Boolean).join('\n'), color: 'orange' })
    }
  }
  return out
}

/** INTRO → блоки: цели и применение списком */
export function introToBlocks(body: IntroBody): ContentBlock[] {
  const out: ContentBlock[] = []
  if (body.objectives?.some((o) => o.trim())) {
    out.push({ id: newBlockId(), type: 'text', variant: 'h2', content: 'Чему вы научитесь' })
    for (const o of body.objectives) {
      if (o.trim()) out.push({ id: newBlockId(), type: 'text', variant: 'p', content: `• ${o.trim()}` })
    }
  }
  if (body.applications?.some((o) => o.trim())) {
    out.push({ id: newBlockId(), type: 'text', variant: 'h2', content: 'Где применить эти знания' })
    for (const o of body.applications) {
      if (o.trim()) out.push({ id: newBlockId(), type: 'text', variant: 'p', content: `• ${o.trim()}` })
    }
  }
  return out
}

/**
 * QUIZ-шаг (ссылки на банк вопросов) → блоки теста.
 * MULTIPLE_CHOICE/LISTENING с вариантами → полноценные тест-блоки,
 * вопросы с вводом ответа → абзац-заглушка с эталоном (данные не теряются).
 */
export function quizStepToBlocks(body: QuizBody, byId: Map<string, QuestionItem>): { blocks: ContentBlock[]; skipped: number } {
  const out: ContentBlock[] = []
  let skipped = 0
  for (const qid of body.questionIds ?? []) {
    const q = byId.get(qid)
    if (!q) {
      skipped += 1
      continue
    }
    const options = (q.options ?? []).filter((o) => String(o).trim())
    if ((q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING') && options.length >= 2) {
      const ids = options.map(() => newOptionId())
      const correct = q.correctAnswer.trim().toLowerCase()
      const correctIdx = options.findIndex((o) => o.trim().toLowerCase() === correct)
      out.push({
        id: newBlockId(),
        type: 'quiz',
        question: q.prompt,
        multiple: false,
        options: options.map((text, i) => ({ id: ids[i], text: text.trim() })),
        correctIds: correctIdx >= 0 ? [ids[correctIdx]] : [],
        explanation: q.explanation ?? '',
      })
    } else {
      skipped += 1
      out.push({
        id: newBlockId(),
        type: 'text',
        variant: 'p',
        content: `✏️ Вопрос с вводом ответа: «${q.prompt}» — эталон: ${q.correctAnswer}`,
      })
    }
  }
  return { blocks: out, skipped }
}
