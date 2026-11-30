import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'fs'
import path from 'path'
import { gzipSync } from 'zlib'
import { resolvedDatabasePath } from '@/lib/db'

// ─── Пушер прод-базы в workspace песочницы ────────────────────────────────────
// КАК ДАННЫЕ ПРОДА ПЕРЕЖИВАЮТ ДЕПЛОЙ (полный круг):
//   1. Прод каждые 10 минут: VACUUM INTO → gzip → POST в песочницу
//      (src/app/api/system/remote-backup).
//   2. Песочница кладёт копию в workspace: db/remote-backups/prod-….db.gz.
//   3. Платформа собирает деплой-пакет ИЗ WORKSPACE — свежий прод-бэкап едет
//      в пакете (build-скрипт копирует db/remote-backups в standalone).
//   4. Новый контейнер прода при старте: bootstrapIfLost (db-persistence)
//      находит прод-бэкап в пакете и восстанавливает базу ИЗ НЕГО — игроки,
//      аккаунты, пароли и прогресс прод-эпохи на месте.
//
// Пуш работает только в проде (NODE_ENV=production): в песочнице база и так
// живёт в workspace, отправлять её саму в себя не нужно.

const PUSH_INTERVAL_MS = 10 * 60 * 1000
const PUSH_TIMEOUT_MS = 45_000

// Адрес песочницы (превью-домен проекта). Прод отправляет бэкапы сюда.
// Переопределяется переменной окружения GALINA_REMOTE_ORIGIN.
const DEFAULT_REMOTE_ORIGIN = 'https://e1gky9hfhvp0-d.space-z.ai'

export function remoteOrigin(): string {
  const fromEnv = process.env.GALINA_REMOTE_ORIGIN?.trim()
  return (fromEnv || DEFAULT_REMOTE_ORIGIN).replace(/\/+$/, '')
}

/** Снапшот базы (VACUUM INTO) + gzip → Uint8Array. null — база не читается. */
async function snapshotGzipped(): Promise<{ bytes: Uint8Array; plainSize: number } | null> {
  const live = resolvedDatabasePath()
  if (!existsSync(live)) return null
  const tmpDir = path.dirname(live)
  mkdirSync(tmpDir, { recursive: true })
  const tmp = path.join(tmpDir, `.remote-push-${process.pid}.db`)
  // Открываем СВОЙ клиент прямо к файлу: глобальный db после бутстрап-восстановления
  // может держать соединение со старым inode — снапшот с него был бы устаревшим.
  const { PrismaClient } = await import('@prisma/client')
  const client = new PrismaClient({ datasourceUrl: `file:${live}` })
  try {
    try {
      unlinkSync(tmp)
    } catch {
      // не было
    }
    await client.$queryRawUnsafe(`VACUUM INTO '${tmp}'`)
    const plain = readFileSync(tmp)
    if (plain.length === 0) return null
    return { bytes: gzipSync(plain, { level: 6 }), plainSize: plain.length }
  } catch (e) {
    console.error('[remote-backup] снапшот для пуша не удался:', e instanceof Error ? e.message : e)
    return null
  } finally {
    await client.$disconnect().catch(() => {})
    try {
      unlinkSync(tmp)
    } catch {
      // не критично
    }
  }
}

/** Одна отправка: снапшот → gzip → POST в песочницу. Ошибки только в консоль. */
export async function pushRemoteBackupOnce(): Promise<boolean> {
  if (process.env.NODE_ENV !== 'production') return false // песочница — не пушим
  try {
    const snap = await snapshotGzipped()
    if (!snap) return false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS)
    try {
      const res = await fetch(`${remoteOrigin()}/api/system/remote-backup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/gzip',
          'x-galina-backup-token': 'galina-remote-backup-7f3k9v2',
        },
        body: Buffer.from(snap.bytes),
        signal: controller.signal,
      })
      if (!res.ok) {
        console.error(`[remote-backup] песочница отклонила бэкап: HTTP ${res.status}`)
        return false
      }
      console.log(`[remote-backup] прод-база отправлена в песочницу: ${Math.round(snap.bytes.length / 1024)} КБ gz (было ${Math.round(snap.plainSize / 1024)} КБ)`)
      return true
    } finally {
      clearTimeout(timer)
    }
  } catch (e) {
    console.error('[remote-backup] пуш не удался:', e instanceof Error ? e.message : e)
    return false
  }
}

const ROUTINE_KEY = '__galinaRemoteBackupPush'

/** Плановые отправки: сразу после старта и раз в 10 минут. В песочнице — no-op. */
export function startRemoteBackupPush(): void {
  if (process.env.NODE_ENV !== 'production') return
  const g = globalThis as Record<string, unknown>
  if (g[ROUTINE_KEY]) return
  g[ROUTINE_KEY] = true

  // Небольшая задержка: пусть сначала отработает bootstrap/докачка контента
  setTimeout(() => {
    void pushRemoteBackupOnce()
  }, 8_000)

  const timer = setInterval(() => {
    void pushRemoteBackupOnce()
  }, PUSH_INTERVAL_MS)
  if (typeof timer.unref === 'function') timer.unref()
}
