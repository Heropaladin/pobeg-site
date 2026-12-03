import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { requireContentGod } from '@/lib/server/god'

const QUESTION_TYPES = ['MULTIPLE_CHOICE', 'TEXT_INPUT', 'LISTENING']
const QUESTION_TOPICS = ['VOCABULARY', 'GRAMMAR', 'LISTENING', 'TRANSLATION']

// ─── Требования к текстовому ответу (Task 2-a) ───
// requiredTokens: форматы «a|b|c» или «a,b,c» → нормализуем в «a|b|c» (trim + lowercase)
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

// DELETE /api/questions/[id] — удаление вопроса (только god)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    await db.question.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Не удалось удалить вопрос' }, { status: 500 })
  }
}

// PATCH /api/questions/[id] — полная правка вопроса из редактора юнита:
//  - type / topic — тип и тема вопроса
//  - prompt — текст вопроса
//  - options — массив вариантов (для MULTIPLE_CHOICE / LISTENING); null — очистить
//  - correctAnswer — правильный ответ (для TEXT_INPUT варианты эталона через «|»)
//  - explanation — пояснение после ответа
//  - audioUrl / audioText / imageUrl — медиа-поля (как раньше); '' у audioUrl/imageUrl сбрасывает значение
// Валидируем ИТОГОВОЕ состояние (после наложения полей): эталон должен совпадать
// с одним из вариантов, у LISTENING нужна фраза озвучки или аудиофайл.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireContentGod(req)
  if (gate) return gate
  const { id } = await params
  try {
    const body = (await req.json()) as Record<string, unknown>
    const existing = await db.question.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: 'Вопрос не найден' }, { status: 404 })
    }

    const data: {
      type?: string
      topic?: string
      prompt?: string
      options?: string[] | null
      correctAnswer?: string
      explanation?: string
      audioUrl?: string
      audioText?: string
      imageUrl?: string
      minWords?: number
      requiredTokens?: string
    } = {}

    // ── Медиа-поля (строки, '' сбрасывает audioUrl/imageUrl) ──
    for (const key of ['audioUrl', 'audioText', 'imageUrl'] as const) {
      const value = body[key]
      if (typeof value !== 'string') continue
      data[key] = value.trim().slice(0, 1000)
    }

    // ── Тип и тема ──
    if (body.type !== undefined) {
      const type = String(body.type)
      if (!QUESTION_TYPES.includes(type)) {
        return NextResponse.json({ error: 'Неизвестный тип вопроса' }, { status: 400 })
      }
      data.type = type
    }
    if (body.topic !== undefined) {
      const topic = String(body.topic)
      if (!QUESTION_TOPICS.includes(topic)) {
        return NextResponse.json({ error: 'Неизвестная тема вопроса' }, { status: 400 })
      }
      data.topic = topic
    }

    // ── Текст вопроса и эталон ──
    if (body.prompt !== undefined) {
      const prompt = String(body.prompt ?? '').trim().slice(0, 500)
      if (!prompt) {
        return NextResponse.json({ error: 'Текст вопроса не может быть пустым' }, { status: 400 })
      }
      data.prompt = prompt
    }
    if (body.correctAnswer !== undefined) {
      const correctAnswer = String(body.correctAnswer ?? '').trim().slice(0, 500)
      if (!correctAnswer) {
        return NextResponse.json({ error: 'Правильный ответ не может быть пустым' }, { status: 400 })
      }
      data.correctAnswer = correctAnswer
    }
    if (body.explanation !== undefined) {
      data.explanation = String(body.explanation ?? '').trim().slice(0, 1000)
    }

    // ── Требования к минимуму ответа (Task 2-a) ──
    if (body.minWords !== undefined) data.minWords = normalizeMinWords(body.minWords)
    if (body.requiredTokens !== undefined) data.requiredTokens = normalizeRequiredTokens(body.requiredTokens)

    // ── Варианты ответа: массив строк | null (очистить) ──
    let options: string[] | null | undefined
    if (body.options !== undefined) {
      if (body.options === null) {
        options = null
      } else if (Array.isArray(body.options)) {
        options = body.options
          .map((o) => String(o ?? '').trim().slice(0, 200))
          .filter(Boolean)
      } else {
        return NextResponse.json({ error: 'Ожидается массив вариантов ответа' }, { status: 400 })
      }
    }

    const effectiveType = data.type ?? existing.type
    const effectiveCorrect = data.correctAnswer ?? existing.correctAnswer

    if (effectiveType === 'TEXT_INPUT') {
      // У текстового ввода вариантов нет — очищаем при правке типа/вариантов
      if (body.type !== undefined || options !== undefined) data.options = null
    } else {
      // Типы с вариантами: минимум 2 варианта
      if (options !== undefined) {
        if (!options || options.length < 2) {
          return NextResponse.json({ error: 'Нужно минимум 2 варианта ответа (каждый с новой строки)' }, { status: 400 })
        }
        data.options = options
      } else if (data.type !== undefined) {
        // Тип сменился на «с вариантами» — прежних вариантов может не быть
        const prevOptions = existing.options as string[] | null
        if (!prevOptions || prevOptions.length < 2) {
          return NextResponse.json({ error: 'Для этого типа нужно минимум 2 варианта ответа' }, { status: 400 })
        }
      }
      // Эталон обязан совпадать с одним из итоговых вариантов
      const finalOptions = data.options !== undefined ? data.options : (existing.options as string[] | null)
      if (finalOptions && finalOptions.length && !finalOptions.includes(effectiveCorrect)) {
        return NextResponse.json({ error: 'Правильный ответ должен совпадать с одним из вариантов' }, { status: 400 })
      }
    }

    // ── LISTENING: нужна фраза для робота или свой аудиофайл ──
    if (effectiveType === 'LISTENING') {
      const audioText = data.audioText ?? existing.audioText
      const audioUrl = data.audioUrl ?? existing.audioUrl
      if (!audioText.trim() && !audioUrl.trim()) {
        return NextResponse.json({ error: 'Укажите фразу для прослушивания или прикрепите аудиофайл' }, { status: 400 })
      }
    }

    if (!Object.keys(data).length) {
      return NextResponse.json({ error: 'Нет полей для обновления' }, { status: 400 })
    }

    // options: null внутри data — для Prisma превращаем в DbNull (SQL NULL для Json?-поля)
    const question = await db.question.update({
      where: { id },
      data: { ...data, options: data.options === null ? Prisma.DbNull : data.options },
    })
    return NextResponse.json({ question })
  } catch {
    return NextResponse.json({ error: 'Не удалось обновить вопрос' }, { status: 500 })
  }
}
