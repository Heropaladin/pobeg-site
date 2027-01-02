import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensureBugReportTable, isMissingTableError } from '@/lib/server/db-persistence'
import { isAuthorizedGod } from '@/lib/server/god'

// ─── Баг-репорты: быстрая кнопка «🐞» в игре ─────────────────────────────────────
// POST /api/bugreport  { playerId?, playerName?, message, context?{…}, screenshot? }
//   — отправка репорта любым игроком (в том числе гостем), контекст прикладывается
//     автоматически из useBugContext (вкладка/юнит/задание/вопрос). Скриншот —
//     НЕОБЯЗАТЕЛЬНЫЙ data-URL картинки, сжатой на клиенте до ~150 КБ (canvas:
//     ≤1100px, JPEG) — сервер только проверяет формат/размер и складывает в ту же
//     строку репорта: удаление репорта удаляет и скриншот, отдельного хранения нет.
// GET  /api/bugreport — список (только god, заголовки x-god-user/x-god-pass):
//   новые сверху, ?status=new|fixed|all (по умолчанию все). Скриншоты в список НЕ
//   входят (только флаг hasScreenshot) — список остаётся лёгким, картинка
//   подгружается отдельно: GET /api/bugreport/[id]/screenshot.
//
// САМОЛЕЧЕНИЕ: если таблицы BugReport в базе ещё нет (деплой уехал раньше
// `prisma db push`), запрос не падает — таблица создаётся на месте и запрос
// повторяется. Репорты игроков больше не теряются из-за схемы.

export const dynamic = 'force-dynamic'

// Лимит data-URL скриншота: ~200 КБ base64 ≈ 150 КБ binary — после клиентского
// сжатия столько и получается; большие картинки клиент не должен присылать вовсе
const MAX_SCREENSHOT_LEN = 200_000

/** Скриншот репорта: строка data-URL JPEG/PNG/WebP или пусто */
function normalizeScreenshot(v: unknown): string {
  const s = typeof v === 'string' ? v : ''
  if (!s) return ''
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return '' // чужой/битый формат — молча отбрасываем
  return s.length <= MAX_SCREENSHOT_LEN ? s : '' // слишком жирный — лучше без скриншота, чем без репорта
}

function serialize(row: {
  id: string
  playerId: string
  playerName: string
  message: string
  contextView: string
  contextUnit: string
  contextTask: string
  contextText: string
  screenshot: string
  status: string
  createdAt: Date
  fixedAt: Date | null
}) {
  return {
    id: row.id,
    playerId: row.playerId,
    playerName: row.playerName,
    message: row.message,
    context: {
      view: row.contextView,
      unitTitle: row.contextUnit,
      taskTitle: row.contextTask,
      prompt: row.contextText,
    },
    // Сама картинка не едет в списке — только флаг (список из сотни репортов
    // с данными тянул бы мегабайты на каждый опрос бейджа)
    hasScreenshot: Boolean(row.screenshot),
    status: row.status === 'fixed' ? ('fixed' as const) : ('new' as const),
    createdAt: row.createdAt.toISOString(),
    fixedAt: row.fixedAt ? row.fixedAt.toISOString() : null,
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>
    const message = String(body.message ?? '').trim().slice(0, 2000)
    if (!message) {
      return NextResponse.json({ error: 'Опиши, что сломалось' }, { status: 400 })
    }
    const ctx = (body.context ?? {}) as Record<string, unknown>
    const data = {
      playerId: String(body.playerId ?? '').slice(0, 100),
      playerName: String(body.playerName ?? '').slice(0, 60),
      message,
      contextView: String(ctx.view ?? '').slice(0, 100),
      contextUnit: String(ctx.unitTitle ?? '').slice(0, 300),
      contextTask: String(ctx.taskTitle ?? '').slice(0, 300),
      contextText: String(ctx.prompt ?? '').slice(0, 600),
      screenshot: normalizeScreenshot(body.screenshot),
    }
    let report: { id: string }
    try {
      report = await db.bugReport.create({ data })
    } catch (e) {
      // Таблицы нет в базе (деплой без db push) — создаём и повторяем: репорт не теряем
      if (!isMissingTableError(e)) throw e
      await ensureBugReportTable()
      report = await db.bugReport.create({ data })
    }
    return NextResponse.json({ ok: true, id: report.id })
  } catch (e) {
    console.error('[bugreport] POST не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось отправить репорт' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  const god = await isAuthorizedGod(req)
  // Режим «мои репорты» (?mine=1&playerId=…): игрок видит СВОИ репорты и их
  // статусы (активные и исправленные; удалённых в списке нет вообще — удаление
  // убирает строку из базы). Полный список по-прежнему только у god.
  const mine = req.nextUrl.searchParams.get('mine') === '1'
  const minePlayerId = req.nextUrl.searchParams.get('playerId')?.trim().slice(0, 100) ?? ''
  if (!god && !(mine && minePlayerId)) {
    return NextResponse.json({ error: 'Список репортов доступен только преподавателю' }, { status: 403 })
  }
  try {
    const status = String(req.nextUrl.searchParams.get('status') ?? 'all')
    const statusWhere = status === 'new' || status === 'fixed' ? { status } : {}
    const where = god && !mine ? (Object.keys(statusWhere).length ? statusWhere : undefined) : { playerId: minePlayerId, ...statusWhere }
    let reports
    let newCount
    try {
      ;[reports, newCount] = await Promise.all([
        db.bugReport.findMany({ where, orderBy: [{ createdAt: 'desc' }], take: 200 }),
        db.bugReport.count({ where: god && !mine ? { status: 'new' } : { playerId: minePlayerId, status: 'new' } }),
      ])
    } catch (e) {
      if (!isMissingTableError(e)) throw e
      await ensureBugReportTable()
      ;[reports, newCount] = await Promise.all([
        db.bugReport.findMany({ where, orderBy: [{ createdAt: 'desc' }], take: 200 }),
        db.bugReport.count({ where: god && !mine ? { status: 'new' } : { playerId: minePlayerId, status: 'new' } }),
      ])
    }
    return NextResponse.json({ reports: reports.map(serialize), newCount, scope: mine && !god ? 'mine' : 'all' })
  } catch (e) {
    console.error('[bugreport] GET не удалось:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось загрузить репорты' }, { status: 500 })
  }
}
