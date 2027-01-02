import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

// ─── Кастомизация оформления игрока (темы кнопок и картинок игры) ─────────────
// Запрос учителя: «сделай мне кнопку в меню "настройки", там сделай меню
// кастомизации тем для кнопки гад мода, побега; там можно менять ольгу,
// лягушку, фон; пользователю показываешь требования по размеру и формату
// картинки, и он сам добавляет; но гад мод очевидно будет только у меня».
//
// Хранение: DbMeta «theme:<playerId>» — JSON с URL картинок:
// { godOn, godOff, pobegBtn, olga, frog, bg } (пусто = используется встроенный вид).
// Каждый игрок правит СВОЮ тему; god — и чужую (мета отдаётся по playerId).

export const dynamic = 'force-dynamic'

const keyOf = (playerId: string) => `theme:${playerId}`

const FIELDS = ['godOn', 'godOff', 'pobegBtn', 'olga', 'frog', 'bg'] as const
type ThemeField = (typeof FIELDS)[number]

function sanitizeUrl(v: unknown): string {
  const s = String(v ?? '').trim()
  if (!s) return ''
  // только http(s)-URL или внутренние пути /… — никакого javascript: и data:
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500)
  if (/^\/[\w\-./]+$/.test(s)) return s.slice(0, 500)
  return ''
}

function sanitizePrefs(raw: Record<string, unknown>): Partial<Record<ThemeField, string>> {
  const out: Partial<Record<ThemeField, string>> = {}
  for (const f of FIELDS) {
    const v = sanitizeUrl(raw[f])
    if (v) out[f] = v
  }
  return out
}

export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() ?? ''
  if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
  try {
    const row = await db.dbMeta.findUnique({ where: { id: keyOf(playerId) } })
    if (!row) return NextResponse.json({ prefs: {} })
    try {
      const parsed = JSON.parse(row.value) as Record<string, unknown>
      return NextResponse.json({ prefs: sanitizePrefs(parsed) })
    } catch {
      return NextResponse.json({ prefs: {} })
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось загрузить тему' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const playerId = String(body.playerId ?? '').trim()
    if (!playerId) return NextResponse.json({ error: 'playerId обязателен' }, { status: 400 })
    const patch = (body.patch ?? {}) as Record<string, unknown>

    // merge: читаем текущее значение, применяем патч (пустая строка = сброс поля)
    const current = await db.dbMeta.findUnique({ where: { id: keyOf(playerId) } })
    let merged: Record<string, unknown> = {}
    if (current) {
      try {
        merged = JSON.parse(current.value) as Record<string, unknown>
      } catch {
        merged = {}
      }
    }
    for (const f of FIELDS) {
      if (f in patch) {
        const v = String(patch[f] ?? '').trim()
        if (!v) delete merged[f]
        else merged[f] = v
      }
    }
    const clean = sanitizePrefs(merged)
    const value = JSON.stringify(clean)
    await db.dbMeta.upsert({
      where: { id: keyOf(playerId) },
      create: { id: keyOf(playerId), value },
      update: { value },
    })
    return NextResponse.json({ ok: true, prefs: clean })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось сохранить тему' }, { status: 500 })
  }
}
