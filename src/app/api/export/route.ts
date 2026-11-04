import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

// GET /api/export — выгрузить весь контент в JSON (для бэкапа и переноса между устройствами)
export async function GET() {
  const courses = await db.course.findMany({
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    include: {
      units: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        include: {
          words: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
          grammar: { orderBy: [{ order: 'asc' }, { id: 'asc' }] },
          questions: { orderBy: { createdAt: 'asc' } },
        },
      },
    },
  })
  return NextResponse.json({
    app: 'idioma-duels',
    version: 1,
    exportedAt: new Date().toISOString(),
    courses,
  })
}
