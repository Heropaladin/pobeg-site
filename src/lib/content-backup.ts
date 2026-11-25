'use client'

// ─── Защита контента курсов (юниты/слова/грамматика/вопросы) от сброса базы ────
// Каждый деплой пакует локальную копию db/custom.db и заменяет ею базу сервера:
// правки контента, сделанные в задеплоенном приложении (редактор юнитов), при
// этом пропадают. Решение — как у «Моих списков» (broccoli-backup): полный
// снапшот контента (export со всеми постоянными id) хранится в localStorage и
// автоматически восстанавливается на сервере, когда «эпоха» базы сменилась.
//
// Отличие от списков брокколи: у контента есть стабильные id — восстановление
// идёт по ним через /api/content/restore (upsert), поэтому правки слов
// поднимаются именно в свои юниты, а новые юниты из нового деплоя не удаляются.
//
// Снапшот снимается: при старте приложения и после каждой правки контента
// (хук setContentChangedHook в api.ts → notifyContentChanged, с debounce).

import { setContentChangedHook } from './api'
import { api } from './api'

// Регистрируем хук: после каждой успешной правки контента (курсы/юниты/слова/
// грамматика/вопросы) api.ts вызовет notifyContentChanged → снапшот с debounce.
// Модуль загружается вместе с корневым App — хук живёт всё время сессии.
setContentChangedHook(notifyContentChanged)

export interface BackupWord {
  id: string
  term: string
  translation: string
  transcription: string
  example: string
  audioUrl: string
  kind: string
  order: number
}

export interface BackupGrammar {
  id: string
  title: string
  explanation: string
  examples: { text: string; translation: string }[]
  order: number
}

export interface BackupQuestion {
  id: string
  type: string
  topic: string
  prompt: string
  options: string[] | null
  correctAnswer: string
  explanation: string
  audioText: string
  audioUrl: string
  imageUrl: string
  ruleTag: string
}

export interface BackupUnit {
  id: string
  title: string
  subtitle: string
  order: number
  words: BackupWord[]
  grammar: BackupGrammar[]
  questions: BackupQuestion[]
}

export interface BackupCourse {
  id: string
  name: string
  emoji: string
  speechLang: string
  description: string
  order: number
  units: BackupUnit[]
}

interface ContentBackup {
  v: 1
  savedAt: string
  epoch: string // «эпоха» базы на момент снапшота ('' — старый снапшот без эпохи)
  courses: BackupCourse[]
}

export interface ContentRestoreStats {
  courses: { created: number; updated: number }
  units: { created: number; updated: number }
  words: { created: number; updated: number; deleted: number }
  grammar: { created: number; updated: number; deleted: number }
  questions: { created: number; updated: number; deleted: number }
}

const BACKUP_KEY = 'galina:content-v1'
const MAX_SNAPSHOT_CHARS = 4_500_000 // страховка от переполнения localStorage

function readBackup(): ContentBackup | null {
  try {
    const raw = window.localStorage.getItem(BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ContentBackup
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.courses)) return null
    return { ...parsed, epoch: String(parsed.epoch ?? '') }
  } catch {
    return null
  }
}

function writeBackup(backup: ContentBackup): void {
  try {
    const raw = JSON.stringify(backup)
    if (raw.length > MAX_SNAPSHOT_CHARS) return // слишком большой контент — не рискуем квотой
    window.localStorage.setItem(BACKUP_KEY, raw)
  } catch {
    // localStorage недоступен/переполнен — работаем без бэкапа
  }
}

async function fetchDbEpoch(): Promise<string> {
  try {
    const res = await api.getDbEpoch()
    return String(res.epoch ?? '')
  } catch {
    return '' // сервер недоступен — эпоху узнать не удалось
  }
}

// Приводим ответ /api/export к форме бэкапа (поля могут отсутствовать)
function normalizeCourses(raw: unknown): BackupCourse[] {
  if (!Array.isArray(raw)) return []
  const courses: BackupCourse[] = []
  for (const c of raw as Record<string, unknown>[]) {
    if (typeof c?.id !== 'string' || !c.id) continue
    const units: BackupUnit[] = Array.isArray(c.units)
      ? (c.units as Record<string, unknown>[]).map((u) => ({
          id: String(u?.id ?? ''),
          title: String(u?.title ?? ''),
          subtitle: String(u?.subtitle ?? ''),
          order: Number(u?.order) || 0,
          words: (Array.isArray(u?.words) ? (u.words as Record<string, unknown>[]) : []).map((w) => ({
            id: String(w?.id ?? ''),
            term: String(w?.term ?? ''),
            translation: String(w?.translation ?? ''),
            transcription: String(w?.transcription ?? ''),
            example: String(w?.example ?? ''),
            audioUrl: String(w?.audioUrl ?? ''),
            kind: String(w?.kind ?? 'WORD'),
            order: Number(w?.order) || 0,
          })),
          grammar: (Array.isArray(u?.grammar) ? (u.grammar as Record<string, unknown>[]) : []).map((g) => ({
            id: String(g?.id ?? ''),
            title: String(g?.title ?? ''),
            explanation: String(g?.explanation ?? ''),
            examples: (Array.isArray(g?.examples) ? (g.examples as Record<string, unknown>[]) : []).map((e) => ({
              text: String(e?.text ?? ''),
              translation: String(e?.translation ?? ''),
            })),
            order: Number(g?.order) || 0,
          })),
          questions: (Array.isArray(u?.questions) ? (u.questions as Record<string, unknown>[]) : []).map((q) => ({
            id: String(q?.id ?? ''),
            type: String(q?.type ?? ''),
            topic: String(q?.topic ?? ''),
            prompt: String(q?.prompt ?? ''),
            options: Array.isArray(q?.options) ? (q.options as string[]).map(String) : null,
            correctAnswer: String(q?.correctAnswer ?? ''),
            explanation: String(q?.explanation ?? ''),
            audioText: String(q?.audioText ?? ''),
            audioUrl: String(q?.audioUrl ?? ''),
            imageUrl: String(q?.imageUrl ?? ''),
            ruleTag: String(q?.ruleTag ?? ''),
          })),
        }))
      : []
    courses.push({
      id: c.id,
      name: String(c?.name ?? ''),
      emoji: String(c?.emoji ?? '🌍'),
      speechLang: String(c?.speechLang ?? 'es-ES'),
      description: String(c?.description ?? ''),
      order: Number(c?.order) || 0,
      units: units.filter((u) => u.id && u.title),
    })
  }
  return courses.filter((c) => c.id && c.name)
}

// Слияние при смене эпохи: сервер пересоздан и, возможно, беднее бэкапа —
// всё, что есть в бэкапе, остаётся (по id), серверное добавляет новое.
function mergeCourses(prev: BackupCourse[], server: BackupCourse[]): BackupCourse[] {
  const byId = new Map<string, BackupCourse>()
  for (const c of prev) byId.set(c.id, c)
  for (const c of server) {
    const existing = byId.get(c.id)
    if (!existing) {
      byId.set(c.id, c)
      continue
    }
    const units = new Map(existing.units.map((u) => [u.id, u]))
    for (const u of c.units) if (!units.has(u.id)) units.set(u.id, u)
    byId.set(c.id, { ...c, units: [...units.values()] })
  }
  return [...byId.values()]
}

// Снять снапшот контента с текущего состояния сервера. При смене эпохи
// объединяем с прежним снапшотом (данные не теряем даже при сбойном восстановлении).
export async function captureContentBackup(): Promise<void> {
  try {
    const [exported, epoch] = await Promise.all([api.exportData(), fetchDbEpoch()])
    if (!epoch) return // не подтвердили эпоху — не трогаем бэкап
    const server = normalizeCourses((exported as { courses?: unknown })?.courses)
    const prev = readBackup()
    const base: ContentBackup = { v: 1, savedAt: new Date().toISOString(), epoch, courses: server }
    if (!prev) {
      writeBackup(base)
      return
    }
    if (prev.epoch && prev.epoch !== epoch) {
      // База пересоздавалась после прошлого снапшота — берём всё ценное из прежнего
      writeBackup({ ...base, courses: mergeCourses(prev.courses, server) })
      return
    }
    // База живая (та же эпоха): сервер авторитетен — правки и удаления честные
    writeBackup(base)
  } catch {
    // сервер недоступен — оставляем прежний снапшот
  }
}

// Хук для api.ts: после успешной правки контента — снапшот (с debounce)
let captureTimer: ReturnType<typeof setTimeout> | null = null
export function notifyContentChanged(): void {
  if (typeof window === 'undefined') return
  if (captureTimer) clearTimeout(captureTimer)
  captureTimer = setTimeout(() => {
    captureTimer = null
    void captureContentBackup()
  }, 2000)
}

export interface ContentRestoreReport {
  stats: ContentRestoreStats
  changed: boolean // действительно ли что-то восстановлено
}

let restoreInFlight: Promise<ContentRestoreReport | null> | null = null

// Восстановить контент из снапшота, если база пересоздавалась (эпоха сменилась).
// Вызывается при старте приложения; параллельные вызовы схлопываются в один.
export async function restoreContent(): Promise<ContentRestoreReport | null> {
  if (typeof window === 'undefined') return null
  if (restoreInFlight) return restoreInFlight
  restoreInFlight = (async () => {
    const backup = readBackup()
    if (!backup || backup.courses.length === 0) {
      // Снапшота ещё нет — фиксируем текущее состояние сервера как стартовый
      await captureContentBackup()
      return null
    }
    const epoch = await fetchDbEpoch()
    if (!epoch) return null // сервер недоступен — попробуем при следующем запуске
    const dbReset = Boolean(backup.epoch) && backup.epoch !== epoch
    if (!dbReset) return null // база живая — правки на месте, восстанавливать нечего

    try {
      const res = await api.restoreContent({ courses: backup.courses })
      const stats = res.stats
      const changed =
        stats.courses.created + stats.courses.updated +
        stats.units.created + stats.units.updated +
        stats.words.created + stats.words.updated + stats.words.deleted +
        stats.grammar.created + stats.grammar.updated + stats.grammar.deleted +
        stats.questions.created + stats.questions.updated + stats.questions.deleted > 0
      if (changed) {
        // Успешное восстановление: перезаписываем снапшот свежим состоянием
        // (эпоха уже совпадает — capture пройдёт по «живой» ветке)
        await captureContentBackup()
      }
      return { stats, changed }
    } catch {
      // Не удалось — снапшот сохранён, повторим при следующем запуске
      return null
    }
  })()
  try {
    return await restoreInFlight
  } finally {
    restoreInFlight = null
  }
}
