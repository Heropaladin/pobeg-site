// ─── Экзамен юнита: серверная логика ──────────────────────────────────────────
// 4 секции фиксированного порядка (Аудирование → Чтение → Лексика → Грамматика),
// в каждой — ПУЛ вопросов учителя (план 30–40), на попытку берётся pick (9) из
// пула. Итого экзамен = 36 вопросов (4 × 9).
//
// АНТИ-ПОВТОР: вопросы для новой попытки выбираются так, чтобы ученик видел
// раньше не показанные; если «свежих» меньше нужного — добираем те, что
// выпадали РЕЖЕ ВСЕГО (по счётчику появлений в отправленных попытках игрока).
//
// ПОРОГИ СДАЧИ (по умолчанию): общий 80% (36 × 0.8 = 28.8 → минимум 29/36)
// И каждая секция не ниже minCorrect: Аудирование 5/9, Чтение/Лексика/
// Грамматика 6/9. Провал любой секции = экзамен не сдан.
//
// КУЛДАУН: 1-я и 2-я попытки — без КД; 3-я — через час после 2-й; 4-я и далее —
// через 6 часов. Сданная попытка обнуляет счётчик: пересдача по желанию —
// всегда без КД.

import { isTextAnswerCorrect } from '@/lib/answer-match'

// ─── Определения секций (порядок фиксированный) ───────────────────────────────

export const UNIT_EXAM_SECTIONS = [
  { key: 'listening', title: 'Аудирование', icon: '🎧', defaultMinCorrect: 5 },
  { key: 'reading', title: 'Чтение', icon: '📖', defaultMinCorrect: 6 },
  { key: 'vocabulary', title: 'Лексика', icon: '📚', defaultMinCorrect: 6 },
  { key: 'grammar', title: 'Грамматика', icon: '🧩', defaultMinCorrect: 6 },
] as const

export type UnitExamSectionKey = (typeof UNIT_EXAM_SECTIONS)[number]['key']

export const SECTION_KEYS: UnitExamSectionKey[] = UNIT_EXAM_SECTIONS.map((s) => s.key)

export function sectionDef(key: string) {
  return UNIT_EXAM_SECTIONS.find((s) => s.key === key)
}

export function sectionTitle(key: string): string {
  return sectionDef(key)?.title ?? key
}

// ─── Модель вопроса/секции (сходится с JSONB в UnitExam.sections) ─────────────

export interface UnitExamQuestion {
  id: string
  /** Текст задания (что делать / вопрос) */
  prompt: string
  /** Чтение: короткий текст, вывеска, диалог — показывается над вопросом */
  passage: string
  /** Аудирование: mp3 (приоритет; нет файла — синтез речи по audioText) */
  audioUrl: string
  /** Аудирование: текст для синтеза речи (фолбэк mp3) */
  audioText: string
  /** choice — выбор варианта; text — ручной ввод (мягкая проверка эталона) */
  mode: 'choice' | 'text'
  /** Варианты ответа (mode=choice), 2–6 */
  options: string[]
  /** Эталон: mode=choice — текст правильного варианта; mode=text — с «|»-вариантами */
  answer: string
  /** Пояснение — показывается в разборе после попытки */
  explanation: string
}

export interface UnitExamSection {
  key: UnitExamSectionKey
  /** Сколько вопросов берётся из пула на попытку (9) */
  pick: number
  /** Минимум верных для зачёта секции (аудирование 5, остальные 6) */
  minCorrect: number
  /** Пул вопросов учителя (план 30–40) */
  questions: UnitExamQuestion[]
}

// ─── Нормализация ответов ─────────────────────────────────────────────────────

function normalizeChoice(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Верность ответа: choice — точное совпадение варианта; text — мягкое сравнение эталона («|»-варианты, регистр/пунктуация не важны) */
export function isExamAnswerCorrect(given: string, q: UnitExamQuestion): boolean {
  if (q.mode === 'choice') {
    return normalizeChoice(given).length > 0 && normalizeChoice(given) === normalizeChoice(q.answer)
  }
  return isTextAnswerCorrect(given, q.answer)
}

// ─── Санитизация конфига от учителя (god POST) ────────────────────────────────

const QUESTION_LIMITS = {
  prompt: 500,
  passage: 2500,
  audio: 600,
  option: 200,
  answer: 400,
  explanation: 1000,
  maxOptions: 6,
  maxQuestionsPerSection: 80,
}

function cleanStr(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max)
}

function cleanQuestion(raw: unknown): UnitExamQuestion | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = cleanStr(r.id, 60) || `q_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
  const prompt = cleanStr(r.prompt, QUESTION_LIMITS.prompt)
  const answer = cleanStr(r.answer, QUESTION_LIMITS.answer)
  const mode: 'choice' | 'text' = r.mode === 'text' ? 'text' : 'choice'
  const options = (Array.isArray(r.options) ? r.options : [])
    .map((o) => cleanStr(o, QUESTION_LIMITS.option))
    .filter((o) => o.length > 0)
    .slice(0, QUESTION_LIMITS.maxOptions)
  if (!prompt || !answer) return null
  if (mode === 'choice' && options.length < 2) return null
  return {
    id,
    prompt,
    passage: cleanStr(r.passage, QUESTION_LIMITS.passage),
    audioUrl: cleanStr(r.audioUrl, QUESTION_LIMITS.audio),
    audioText: cleanStr(r.audioText, QUESTION_LIMITS.audio),
    mode,
    options,
    answer,
    explanation: cleanStr(r.explanation, QUESTION_LIMITS.explanation),
  }
}

/** JSONB sections → валидированный массив секций в ФИКСИРОВАННОМ порядке; секции без вопросов сохраняются (пустые пулы — валидное состояние редактора) */
export function sanitizeSections(raw: unknown): UnitExamSection[] {
  const arr = Array.isArray(raw) ? raw : []
  const byKey = new Map<string, Record<string, unknown>>()
  for (const item of arr.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const key = String(r.key ?? '').trim()
    if (key) byKey.set(key, r)
  }
  return UNIT_EXAM_SECTIONS.map((def) => {
    const r = byKey.get(def.key) ?? {}
    const pickRaw = Number(r.pick)
    const minRaw = Number(r.minCorrect)
    const questions = (Array.isArray(r.questions) ? r.questions : [])
      .map(cleanQuestion)
      .filter((q): q is UnitExamQuestion => q !== null)
      .slice(0, QUESTION_LIMITS.maxQuestionsPerSection)
    // Убираем дубликаты id (копипаст вопроса дважды)
    const seen = new Set<string>()
    const unique = questions.filter((q) => {
      if (seen.has(q.id)) return false
      seen.add(q.id)
      return true
    })
    return {
      key: def.key,
      pick: Number.isFinite(pickRaw) ? Math.min(20, Math.max(1, Math.round(pickRaw))) : 9,
      minCorrect: Number.isFinite(minRaw) ? Math.min(20, Math.max(0, Math.round(minRaw))) : def.defaultMinCorrect,
      questions: unique,
    }
  })
}

/** Разбор JSONB из БД в типизированный конфиг (без перестройки порядка) */
export function parseSections(raw: unknown): UnitExamSection[] {
  if (!Array.isArray(raw)) return []
  const out: UnitExamSection[] = []
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const key = String(r.key ?? '')
    if (!SECTION_KEYS.includes(key as UnitExamSectionKey)) continue
    const def = sectionDef(key)
    const pickRaw = Number(r.pick)
    const minRaw = Number(r.minCorrect)
    const questions = (Array.isArray(r.questions) ? r.questions : [])
      .map(cleanQuestion)
      .filter((q): q is UnitExamQuestion => q !== null)
    out.push({
      key: key as UnitExamSectionKey,
      pick: Number.isFinite(pickRaw) ? Math.min(20, Math.max(1, Math.round(pickRaw))) : 9,
      minCorrect: Number.isFinite(minRaw) ? Math.min(20, Math.max(0, Math.round(minRaw))) : def?.defaultMinCorrect ?? 6,
      questions,
    })
  }
  return out
}

// ─── Выбор вопросов: анти-повтор + «реже всего выпадавшие» ────────────────────

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Пул → need вопросов: сначала ни разу не показанные (перемешанные),
 * затем — по возрастанию числа появлений в прошлых попытках (внутри
 * одинакового счётчика порядок случайный).
 */
export function pickExamQuestions(pool: UnitExamQuestion[], need: number, usage: Map<string, number>): UnitExamQuestion[] {
  if (pool.length === 0 || need <= 0) return []
  const unused = shuffle(pool.filter((q) => (usage.get(q.id) ?? 0) === 0))
  const groups = new Map<number, UnitExamQuestion[]>()
  for (const q of pool) {
    const c = usage.get(q.id) ?? 0
    if (c <= 0) continue
    const list = groups.get(c) ?? []
    list.push(q)
    groups.set(c, list)
  }
  const rest = [...groups.keys()]
    .sort((a, b) => a - b)
    .flatMap((c) => shuffle(groups.get(c) ?? []))
  return [...unused, ...rest].slice(0, need)
}

// ─── Кулдаун попыток ──────────────────────────────────────────────────────────

export const COOLDOWN_MS = { none: 0, third: 3600_000, next: 21_600_000 }

export interface ExamAttemptLite {
  passed: boolean
  createdAt: Date
  /** Процент попытки (для bestPercent) */
  percent?: number
}

export interface AttemptGate {
  /** Начинать ли новую попытку прямо сейчас */
  canStart: boolean
  /** Сколько осталось ждать (мс; 0 — ждать не надо) */
  cooldownRemainingMs: number
  /** Человеческая подпись ожидания ('' — ожидания нет) */
  cooldownLabel: string
  /** Номер СЛЕДУЮЩЕЙ попытки (1 — первая) */
  nextAttemptNumber: number
  /** Подряд неудачных попыток после последней сданной */
  failedStreak: number
  /** Всего отправленных попыток */
  attempts: number
  /** Есть ли уже сданный экзамен */
  passed: boolean
  /** Лучший результат, % */
  bestPercent: number
  /** ISO последней отправленной попытки (null — попыток не было) */
  lastAttemptAt: string | null
}

export function cooldownLabelFor(ms: number): string {
  if (ms <= 0) return ''
  const minutes = Math.ceil(ms / 60_000)
  if (minutes < 60) return `${minutes} мин`
  // Часы считаем от ОКРУГЛЕННЫХ минут: раньше «59 мин 59 с» (осталось чуть
  // меньше часа) показывалось как «0 ч» — часы брались от сырых миллисекунд.
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (m === 0) return `${h} ч`
  return `${h} ч ${m} мин`
}

/**
 * Врата следующей попытки по истории отправленных попыток.
 * Кулдаун считается по ПОДРЯД ИДУЩИМ НЕУДАЧАМ с последней сдачи:
 *  ни одной/одна неудача → без КД (1-я и 2-я попытки);
 *  две подряд → 3-я попытка через 1 ч;
 *  три и больше → 4-я и далее через 6 ч.
 * СДАННАЯ попытка обнуляет счётчик: пересдача по желанию — всегда без КД.
 */
export function nextAttemptGate(attempts: ExamAttemptLite[], now = Date.now()): AttemptGate {
  const sorted = [...attempts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  const submitted = sorted.length
  const last = sorted[submitted - 1] ?? null
  let failedStreak = 0
  for (let i = submitted - 1; i >= 0; i--) {
    if (sorted[i].passed) break
    failedStreak++
  }
  const nextNumber = submitted + 1
  let cooldownMs = COOLDOWN_MS.none
  if (last && !last.passed) {
    if (failedStreak === 2) cooldownMs = COOLDOWN_MS.third
    else if (failedStreak >= 3) cooldownMs = COOLDOWN_MS.next
  }
  const elapsed = last ? now - last.createdAt.getTime() : Number.POSITIVE_INFINITY
  const remaining = cooldownMs > 0 && elapsed < cooldownMs ? cooldownMs - elapsed : 0
  const bestPercent = sorted.reduce((acc, a) => Math.max(acc, a.percent ?? 0), 0)
  return {
    canStart: remaining <= 0,
    cooldownRemainingMs: remaining,
    cooldownLabel: cooldownLabelFor(remaining),
    nextAttemptNumber: nextNumber,
    failedStreak,
    attempts: submitted,
    passed: sorted.some((a) => a.passed),
    bestPercent,
    lastAttemptAt: last ? last.createdAt.toISOString() : null,
  }
}

// ─── Проверка порогов ─────────────────────────────────────────────────────────

export interface SectionStat {
  key: UnitExamSectionKey
  title: string
  correct: number
  total: number
  minCorrect: number
  passed: boolean
}

/** Сдан ли экзамен: общий процент ≥ passPercent И каждая непустая секция ≥ minCorrect */
export function computeVerdict(stats: SectionStat[], total: number, correct: number, passPercent: number): { percent: number; passed: boolean } {
  const percent = total > 0 ? Math.round((correct / total) * 100) : 0
  const overallOk = percent >= passPercent
  const sectionsOk = stats.every((s) => s.total === 0 || s.correct >= s.minCorrect)
  return { percent, passed: total > 0 && overallOk && sectionsOk }
}

// ─── Вопрос для ученика: без эталона и пояснения ──────────────────────────────

export interface ExamQuestionPublic {
  id: string
  prompt: string
  passage: string
  audioUrl: string
  audioText: string
  mode: 'choice' | 'text'
  options: string[]
}

export function toPublicQuestion(q: UnitExamQuestion): ExamQuestionPublic {
  return {
    id: q.id,
    prompt: q.prompt,
    passage: q.passage,
    audioUrl: q.audioUrl,
    audioText: q.audioText,
    mode: q.mode,
    options: q.options,
  }
}

/** Сколько вопросов реально уйдёт на попытку: min(pick, размер пула), но ≥ 1 при непустом пуле */
export function effectivePick(section: UnitExamSection): number {
  if (section.questions.length === 0) return 0
  return Math.min(section.pick, section.questions.length)
}
