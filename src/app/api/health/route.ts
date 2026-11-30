import { NextResponse } from 'next/server'

// ─── Мгновенный health-check ─────────────────────────────────────────────────
// Никакой логики и обращений к базе: endpoint обязан отвечать 200 даже если
// база не поднялась. Нужен платформенному health-check'у деплоя и мониторингу:
// любой другой маршрут может падать по причинам приложения, а этот — нет.
export function GET() {
  return new NextResponse(JSON.stringify({ ok: true, ts: Date.now() }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
