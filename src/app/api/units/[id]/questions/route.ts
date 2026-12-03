import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

const TYPES = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const TOPICS = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

// ─── Требования к текстовому ответу (Task 2-a) ───
// requiredTokens приходят в форматах «a|b|c» или «a,b,c» — нормализуем в «a|b|c»
// (trim + lowercase), чтобы проверка ответа сравнивала их по единым правилам
function normalizeRequiredTokens(raw: unknown): string {
  return String(raw ?? '')
    .split(/[|,]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .join('|')
    .slice(0, 500)
}

// minWords: целое ≥ 0 (0 — не проверять)
function normalizeMinWords(raw: unknown): number {
  const n = Math.floor(Number(raw) || 0)
  return Math.min(50, Math.max(0, n))
}

// POST /api/units/[id]/questions — добавить вопрос (только god)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = await req.json()
    const type = String(body.type ?? '')
    const topic = String(body.topic ?? '')
    const prompt = String(body.prompt ?? '').trim()
    const correctAnswer = String(body.correctAnswer ?? '').trim()
    const explanation = String(body.explanation ?? '').trim()
    const audioText = String(body.audioText ?? '').trim()
    const audioUrl = String(body.audioUrl ?? '').trim()
    const imageUrl = String(body.imageUrl ?? '').trim()
    const options: string[] = Array.isArray(body.options)
      ? body.options.map((o: unknown) => String(o).trim()).filter(Boolean)
      : []

    if (!TYPES.includes(type)) return NextResponse.json({ error: 'Неверный тип вопроса' }, { status: 400 })
    if (!TOPICS.includes(topic)) return NextResponse.json({ error: 'Неверная тема вопроса' }, { status: 400 })
    if (!prompt) return NextResponse.json({ error: 'Укажите текст вопроса' }, { status: 400 })
    if (!correctAnswer) return NextResponse.json({ error: 'Укажите правильный ответ' }, { status: 400 })
    if ((type === 'MULTIPLE_CHOICE' || type === 'LISTENING')) {
      if (options.length < 2) {
        return NextResponse.json({ error: 'Нужно минимум 2 варианта ответа' }, { status: 400 })
      }
      if (!options.includes(correctAnswer)) {
        return NextResponse.json({ error: 'Правильный ответ должен совпадать с одним из вариантов' }, { status: 400 })
      }
    }
    if (type === 'LISTENING' && !audioText && !audioUrl) {
      return NextResponse.json({ error: 'Для аудирования укажите аудиофайл (URL) или текст для озвучки' }, { status: 400 })
    }

    const unit = await db.unit.findUnique({ where: { id } })
    if (!unit) return NextResponse.json({ error: 'Юнит не найден' }, { status: 404 })

    const question = await db.question.create({
      data: {
        unitId: id,
        type,
        topic,
        prompt,
        options: options.length ? options : undefined,
        correctAnswer,
        explanation,
        audioText,
        audioUrl,
        imageUrl,
        // Требования к минимуму ответа (смысл имеет только для TEXT_INPUT):
        // сохраняем как есть — учитель сам решает, где они нужны
        minWords: normalizeMinWords(body.minWords),
        requiredTokens: normalizeRequiredTokens(body.requiredTokens),
      },
    })
    return NextResponse.json({ question }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Не удалось добавить вопрос' }, { status: 500 })
  }
}
