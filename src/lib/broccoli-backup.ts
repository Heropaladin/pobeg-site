'use client'

// ─── Защита «Моих списков» от сброса серверной базы ──────────────────────────
// Приложение периодически обновляется (деплой), и серверная база пересоздаётся
// из снапшота — пользовательские списки слов при этом пропадают.
// Решение: полный снапшот списков (со всеми словами и вариантами переводов)
// хранится в localStorage браузера и автоматически восстанавливается на сервере,
// если после обновления списки или слова пропали.
// Источник истины при восстановлении — бэкап браузера.

import { api } from './api'

export interface BackupWord {
  term: string
  translation: string
  altTranslations: string
}

export interface BackupList {
  name: string
  emoji: string
  words: BackupWord[]
}

interface BroccoliBackup {
  v: 1
  savedAt: string
  lists: BackupList[]
}

const BACKUP_KEY = 'galina:broccoli-lists-v1'

function readBackup(): BroccoliBackup | null {
  try {
    const raw = window.localStorage.getItem(BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as BroccoliBackup
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.lists)) return null
    return parsed
  } catch {
    return null
  }
}

function writeBackup(backup: BroccoliBackup): void {
  try {
    window.localStorage.setItem(BACKUP_KEY, JSON.stringify(backup))
  } catch {
    // localStorage недоступен — работаем без бэкапа
  }
}

// Сопоставление списков при восстановлении — по названию (id после пересоздания меняется)
function normName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function normTerm(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, ' ')
}

// Слово в формате API: все варианты одной строкой «больной, болен» —
// сервер сам разложит их на translation + altTranslations
function wordPayload(w: BackupWord): { term: string; translation: string } {
  const alts = String(w.altTranslations ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
  return { term: w.term, translation: [w.translation, ...alts].filter(Boolean).join(', ') }
}

function detailToWord(w: { term: string; translation: string; altTranslations?: string }): BackupWord {
  return { term: w.term, translation: w.translation, altTranslations: String(w.altTranslations ?? '') }
}

// Обновить бэкап актуальным состоянием сервера (списки + все слова каждого списка)
export async function captureBroccoliBackup(): Promise<void> {
  try {
    const res = await api.getBroccoliLists()
    const lists: BackupList[] = []
    for (const summary of res.lists) {
      try {
        const detail = await api.getBroccoliList(summary.id)
        lists.push({
          name: detail.list.name,
          emoji: detail.list.emoji,
          words: detail.list.words.map(detailToWord),
        })
      } catch {
        // список исчез между запросами — пропускаем
      }
    }
    writeBackup({ v: 1, savedAt: new Date().toISOString(), lists })
  } catch {
    // сервер недоступен — оставляем прежний бэкап
  }
}

export interface BroccoliRestoreReport {
  restored: number // списков пересоздано целиком
  merged: number // в живые списки добавлено недостающих слов
}

let restoreInFlight: Promise<BroccoliRestoreReport | null> | null = null

// Восстановить списки из бэкапа, если на сервере их не хватает.
// Вызывается при старте мини-игры «БРОкколи диета»; параллельные вызовы
// схлопываются в один. Ничего не делает, если сервер в порядке.
export async function restoreBroccoliLists(): Promise<BroccoliRestoreReport | null> {
  if (typeof window === 'undefined') return null
  if (restoreInFlight) return restoreInFlight
  restoreInFlight = (async () => {
    const backup = readBackup()
    if (!backup || backup.lists.length === 0) {
      // Бэкапа ещё нет — запоминаем текущее состояние сервера как стартовый бэкап
      await captureBroccoliBackup()
      return null
    }
    let server: Awaited<ReturnType<typeof api.getBroccoliLists>>['lists']
    try {
      server = (await api.getBroccoliLists()).lists
    } catch {
      return null // сервер недоступен — попробуем при следующем запуске
    }
    const byName = new Map(server.map((l) => [normName(l.name), l]))
    let restored = 0
    let merged = 0
    let dirty = false

    for (const bl of backup.lists) {
      const found = byName.get(normName(bl.name))
      if (!found) {
        // Список пропал с сервера — пересоздаём целиком со всеми словами
        try {
          await api.createBroccoliList({
            name: bl.name,
            emoji: bl.emoji,
            words: bl.words.map(wordPayload),
          })
          restored += 1
          dirty = true
        } catch {
          // пропускаем неудачный список, продолжаем остальные
        }
        continue
      }
      if (found.wordsCount < bl.words.length) {
        // Список жив, но слов меньше — добираем недостающие из бэкапа
        try {
          const detail = await api.getBroccoliList(found.id)
          const have = new Set(detail.list.words.map((w) => normTerm(w.term)))
          const missing = bl.words.filter((w) => !have.has(normTerm(w.term)))
          if (missing.length > 0) {
            const combined = [
              ...detail.list.words.map((w) => ({
                term: w.term,
                translation: [w.translation, ...String(w.altTranslations ?? '').split('|')]
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .join(', '),
              })),
              ...missing.map(wordPayload),
            ]
            await api.updateBroccoliList(found.id, { words: combined })
            merged += 1
            dirty = true
          }
        } catch {
          // пропускаем
        }
      }
    }

    if (dirty) await captureBroccoliBackup()
    return restored + merged > 0 ? { restored, merged } : null
  })()
  try {
    return await restoreInFlight
  } finally {
    restoreInFlight = null
  }
}
