'use client'

// ─── Защита «Моих списков» от сброса серверной базы ──────────────────────────
// Приложение периодически обновляется (деплой), и серверная база пересоздаётся
// из снапшота — пользовательские списки слов при этом пропадают.
// Решение: полный снапшот списков (со всеми словами и вариантами переводов)
// хранится в localStorage браузера и автоматически восстанавливается на сервере,
// когда подтверждено, что база пересоздавалась.
//
// Как отличаем «базу пересоздали» от «игрок сам удалил список»: в бэкапе
// хранится «эпоха» базы (случайный id из /api/db-epoch, живёт в одной строке БД).
// Эпоха сменилась — файл БД пересоздавался, восстанавливаем всё из бэкапа.
// Эпоха та же — база живая: удаления считаются намеренными, бэкап просто
// обновляется актуальным состоянием.
//
// Историческая ошибка (из-за неё пропадали списки): раньше capture безусловно
// перезаписывал бэкап текущим состоянием сервера. Если capture снимался в момент,
// когда сервер уже потерял данные, а восстановить их не удавалось (например,
// API отдавал 500 сразу после деплоя) — бэкап заменялся пустотой и «списки
// исчезали навсегда». Теперь capture никогда не удаляет слова из бэкапа:
// при любых сомнениях данные объединяются, а не заменяются.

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
  epoch: string // «эпоха» базы на момент бэкапа ('' — старый бэкап без эпохи)
  lists: BackupList[]
}

const BACKUP_KEY = 'galina:broccoli-lists-v1'

function readBackup(): BroccoliBackup | null {
  try {
    const raw = window.localStorage.getItem(BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as BroccoliBackup
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.lists)) return null
    return { ...parsed, epoch: String(parsed.epoch ?? '') }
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

async function fetchDbEpoch(): Promise<string> {
  try {
    const res = await api.getDbEpoch()
    return String(res.epoch ?? '')
  } catch {
    return '' // сервер недоступен — эпоху узнать не удалось
  }
}

// Снять бэкап с текущего состояния сервера. Никогда не теряет слова:
// если сервер отдал МЕНЬШЕ, чем лежало в бэкапе (база потеряла данные,
// а восстановление ещё не прошло) — бэкап объединяется, а не заменяется.
export async function captureBroccoliBackup(): Promise<void> {
  try {
    const [listsRes, epoch] = await Promise.all([
      api.getBroccoliLists(),
      fetchDbEpoch(),
    ])
    const server: BackupList[] = []
    for (const summary of listsRes.lists) {
      try {
        const detail = await api.getBroccoliList(summary.id)
        server.push({
          name: detail.list.name,
          emoji: detail.list.emoji,
          words: detail.list.words.map(detailToWord),
        })
      } catch {
        // список исчез между запросами — пропускаем
      }
    }
    if (!epoch) return // не смогли подтвердить эпоху — не трогаем бэкап

    const prev = readBackup()
    const base = { v: 1 as const, savedAt: new Date().toISOString(), epoch, lists: server }
    if (!prev) {
      writeBackup(base)
      return
    }

    if (prev.epoch && prev.epoch !== epoch) {
      // База пересоздавалась после прошлого бэкапа: слова, которых ещё нет
      // на сервере (восстановление могло не пройти), оставляем в бэкапе.
      writeBackup(mergeBackups(prev, base))
      return
    }
    if (sameOrRicher(server, prev.lists)) {
      // База живая и содержит всё, что было в бэкапе (или больше) —
      // обновляем бэкап актуальным состоянием (удаления слово-в-слово честны).
      writeBackup(base)
      return
    }
    if (prev.epoch === epoch) {
      // Сервер беднее бэкапа, но база точно та же — значит слова удалил сам игрок.
      // Честно синхронизируем удаление (иначе удалённое «воскресало» бы после сбоя).
      writeBackup(base)
      return
    }
    // Сервер беднее бэкапа, эпоха не подтверждена (старый бэкап без эпохи):
    // скорее всего восстановление в процессе. Объединяем — прежние слова не теряем.
    writeBackup(mergeBackups(prev, base))
  } catch {
    // сервер недоступен — оставляем прежний бэкап
  }
}

// true — серверный снапшот содержит не меньше списков и слов, чем бэкап
function sameOrRicher(server: BackupList[], backup: BackupList[]): boolean {
  const byName = new Map(server.map((l) => [normName(l.name), l]))
  for (const bl of backup) {
    const found = byName.get(normName(bl.name))
    if (!found || found.words.length < bl.words.length) return false
  }
  return server.length >= backup.length
}

// Объединение: серверные списки и слова приоритетны, недостающее добирается из бэкапа
function mergeBackups(prev: BroccoliBackup, next: BroccoliBackup): BroccoliBackup {
  const byName = new Map<string, BackupList>()
  for (const l of prev.lists) byName.set(normName(l.name), { ...l, words: [...l.words] })
  for (const l of next.lists) {
    const existing = byName.get(normName(l.name))
    if (!existing) {
      byName.set(normName(l.name), { ...l, words: [...l.words] })
      continue
    }
    const have = new Set(existing.words.map((w) => normTerm(w.term)))
    for (const w of l.words) if (!have.has(normTerm(w.term))) existing.words.push(w)
    if (l.emoji) existing.emoji = l.emoji
  }
  return { v: 1, savedAt: next.savedAt, epoch: next.epoch, lists: [...byName.values()] }
}

export interface BroccoliRestoreReport {
  restored: number // списков пересоздано целиком
  merged: number // в живые списки добавлено недостающих слов
}

let restoreInFlight: Promise<BroccoliRestoreReport | null> | null = null

// Восстановить списки из бэкапа, если база пересоздавалась (эпоха сменилась).
// Вызывается при старте приложения и при открытии мини-игры; параллельные
// вызовы схлопываются в один. Ничего не делает, если сервер в порядке.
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
    const epoch = await fetchDbEpoch()
    if (!epoch) return null // сервер недоступен — попробуем при следующем запуске
    // Подтверждённый сброс: эпоха сменилась относительно бэкапа. Старые бэкапы
    // без эпохи (до введения механизма) восстановлению не подлежат — чтобы
    // случайно не «воскресить» то, что игрок удалил давным-давно.
    const dbReset = Boolean(backup.epoch) && backup.epoch !== epoch
    if (!dbReset) return null // база живая — удаления намеренные, ничего не трогаем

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
        // Список пропал при пересоздании базы — восстанавливаем целиком со всеми словами
        try {
          await api.createBroccoliList({
            name: bl.name,
            emoji: bl.emoji,
            words: bl.words.map(wordPayload),
          })
          restored += 1
          dirty = true
        } catch {
          // не удалось — бэкап сохранён, попробуем при следующем запуске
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
          // не удалось — бэкап сохранён, попробуем при следующем запуске
        }
      }
    }

    if (dirty) {
      // после успешного восстановления бэкап можно перезаписать свежим состоянием
      await captureBroccoliBackup()
    }
    return restored + merged > 0 ? { restored, merged } : null
  })()
  try {
    return await restoreInFlight
  } finally {
    restoreInFlight = null
  }
}
