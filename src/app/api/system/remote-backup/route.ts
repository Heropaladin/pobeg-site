import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import path from 'path'
import { gunzipSync } from 'zlib'

// ─── Приёмник удалённых бэкапов базы ──────────────────────────────────────────
// Проблема: платформа собирает деплой-пакет из workspace песочницы, а контейнер
// продакшена при перезаливке теряет свои данные. Прогресс, наигранный в проде
// между деплоями, умирал вместе с контейнером, а прод откатывался к сиду
// песочницы (устаревшие пароли, «удалённые» аккаунты, старые юниты).
//
// Решение: прод сжимает свою базу (VACUUM INTO + gzip) и раз в 10 минут
// отправляет её сюда — в песочницу. Здесь копия кладётся в workspace
// (db/remote-backups/), а workspace платформа возит с КАЖДЫМ деплоем. Значит
// новый контейнер прода уже при старте имеет свежий бэкап продовых игроков и
// bootstrap (db-persistence) восстанавливает базу ИЗ НЕГО, а не из сида.
//
// Токен — простая константа: это игра, а не банк; защищаемся только от случайных
// посторонних запросов. Размер ограничен, храним несколько последних копий.

const BACKUP_TOKEN = 'galina-remote-backup-7f3k9v2'
const MAX_KEEP = 6
const MAX_BYTES = 40 * 1024 * 1024 // развёрнутая база не больше 40 МБ

function backupDir(): string {
  return path.join(process.cwd(), 'db', 'remote-backups')
}

function listBackups(): { name: string; path: string; mtime: number }[] {
  const dir = backupDir()
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.db.gz'))
      .map((f) => {
        const full = path.join(dir, f)
        return { name: f, path: full, mtime: statSync(full).mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime)
  } catch {
    return []
  }
}

function checkToken(req: NextRequest): boolean {
  return req.headers.get('x-galina-backup-token') === BACKUP_TOKEN
}

/** POST: принять gzip-снапшот базы и сохранить в workspace. */
export async function POST(req: NextRequest) {
  try {
    if (!checkToken(req)) {
      return NextResponse.json({ error: 'Токен не подошёл' }, { status: 401 })
    }
    const raw = Buffer.from(await req.arrayBuffer())
    if (raw.length === 0 || raw.length > MAX_BYTES) {
      return NextResponse.json({ error: 'Размер не подходит' }, { status: 413 })
    }
    // Проверяем, что это действительно gzip и внутри SQLite, а не мусор
    let plain: Buffer
    try {
      plain = gunzipSync(raw)
    } catch {
      return NextResponse.json({ error: 'Тело не gzip' }, { status: 400 })
    }
    const sqliteMagic = Buffer.from('SQLite format 3\0', 'utf8')
    if (plain.length < 100 || !plain.subarray(0, 16).equals(sqliteMagic)) {
      return NextResponse.json({ error: 'Внутри не SQLite' }, { status: 400 })
    }

    const dir = backupDir()
    mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const target = path.join(dir, `prod-${stamp}.db.gz`)
    writeFileSync(target, raw)

    // Храним только MAX_KEEP свежих — workspace едет с каждым деплоем,
    // раздувать его нельзя (крупный workspace = падающий деплой).
    const old = listBackups().slice(MAX_KEEP)
    for (const f of old) {
      try {
        unlinkSync(f.path)
      } catch {
        // занят — уберём в следующий раз
      }
    }

    const sha = createHash('sha1').update(plain).digest('hex').slice(0, 10)
    console.log(
      `[remote-backup] принят снапшот прод-базы: ${path.basename(target)} (${Math.round(raw.length / 1024)} КБ gz, sha1:${sha})`,
    )
    return NextResponse.json({ ok: true, file: path.basename(target), bytes: raw.length })
  } catch (e) {
    console.error('[remote-backup] приём не удался:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось сохранить бэкап' }, { status: 500 })
  }
}

/** GET: отдать свежий снапшот (gzip). Для диагностики и ручного восстановления. */
export async function GET(req: NextRequest) {
  try {
    if (!checkToken(req)) {
      return NextResponse.json({ error: 'Токен не подошёл' }, { status: 401 })
    }
    const newest = listBackups()[0]
    if (!newest) {
      return NextResponse.json({ error: 'Бэкапов пока нет' }, { status: 404 })
    }
    const bytes = readFileSync(newest.path)
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${newest.name}"`,
        'Cache-Control': 'no-store',
        'X-Galina-Backup-File': newest.name,
      },
    })
  } catch (e) {
    console.error('[remote-backup] отдача не удалась:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось отдать бэкап' }, { status: 500 })
  }
}
