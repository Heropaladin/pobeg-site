// ─── Проверка произношения (мягкая оценка транскрипта против эталона) ──────────
// Ученик записывает себя (MediaRecorder в плеере урока), браузерный
// SpeechRecognition превращает запись в текст, а этот роут сравнивает его с
// эталоном и возвращает МЯГКИЙ статус: great / close / retry — без жёстких
// нулей за акцент. Архитектурно вынесен отдельно, чтобы позже подключить
// серверную оценку аудио (например, через модель распознавания и phoneme-
// сравнение) без переписывания UI: контракт — POST JSON → { status, score }.
//
// POST /api/pronunciation/check
//   body: { targetText: string, transcripts?: string[], transcript?: string,
//           lang?: 'en-US'|'es-ES', mode?: 'word'|'phrase' }
//   res:  { ok: true, status: 'great'|'close'|'retry', score: 0..1, message: string }

import { NextResponse } from 'next/server'

/** Нормализация: нижний регистр, без пунктуации/скобок/ударений (кроме ñ), одинарные пробелы.
 *  Эквиваленты звуков испанского: b≈v звучат одинаково — сводим к одному символу. */
function normalizeSpeech(s: string, lang: string): string {
  let out = (s ?? '').toLowerCase()
  // Пунктуация и служебные символы (¿ ¡ . , ! ? ; : " ' ` ( ) [ ] { } — – -)
  out = out.replace(/[.,!?;:"'`()[\]{}¿¡—–-]/g, ' ')
  if (lang.startsWith('es')) {
    // Ударения: á→a, é→e, í→i, ó→o, ú/ü→u (ñ НЕ трогаем — año ≠ ano)
    out = out.replace(/á/g, 'a').replace(/é/g, 'e').replace(/í/g, 'i').replace(/ó/g, 'o').replace(/[úü]/g, 'u')
    // Эквиваленты звуков: b/v звучат одинаково; ce/ci → se/si (seseo)
    out = out.replace(/[bv]/g, 'b').replace(/c(?=[ei])/g, 's')
  }
  return out.replace(/\s+/g, ' ').trim()
}

/** Расстояние Левенштейна (строки короткие — фразы ≤ 200 символов) */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/** Сходство по Левенштейну: 1 — идентично, 0 — ничего общего */
function levSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length)
  if (maxLen === 0) return 1
  return 1 - levenshtein(a, b) / maxLen
}

/** Токенное сходство (для фраз): доля совпавших слов из большего набора;
 *  близкие слова (опечатка/окончание, ≥0.8 сходства) считаются за половину */
function tokenSimilarity(a: string, b: string): number {
  const ta = Array.from(new Set(a.split(' ').filter(Boolean)))
  const tb = new Set(b.split(' ').filter(Boolean))
  if (ta.length === 0 && tb.size === 0) return 1
  const total = Math.max(ta.length, tb.size)
  if (total === 0) return 0
  let matched = 0
  for (const t of ta) {
    if (tb.has(t)) {
      matched += 1
      continue
    }
    for (const u of tb) {
      if (u.length > 3 && t.length > 3 && levSimilarity(t, u) >= 0.8) {
        matched += 0.5
        break
      }
    }
  }
  return matched / total
}

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: 'Некорректный JSON' }, { status: 400 })
  }

  const targetRaw = typeof body.targetText === 'string' ? body.targetText : ''
  const lang = body.lang === 'es-ES' ? 'es-ES' : 'en-US'
  const mode = body.mode === 'phrase' ? 'phrase' : 'word'
  // Варианты распознавания: SpeechRecognition отдаёт альтернативы — оцениваем каждую, берём лучшую
  const candidates: string[] = Array.isArray(body.transcripts)
    ? (body.transcripts as unknown[]).filter((t): t is string => typeof t === 'string')
    : []
  if (typeof body.transcript === 'string' && body.transcript.trim()) candidates.push(body.transcript)

  if (!targetRaw.trim()) {
    return NextResponse.json({ ok: false, error: 'Пустой эталон' }, { status: 400 })
  }

  const target = normalizeSpeech(targetRaw, lang)
  // Распознавание могло вернуть русскую речь (не переключился язык распознавания)
  const cyr = /^[а-яё\s]+$/i
  const hasCyr = candidates.some((c) => c.trim().length > 0 && cyr.test(c.trim()))
  const scored = candidates.map((c) => {
    const norm = normalizeSpeech(c, lang)
    const lev = levSimilarity(target, norm)
    const score = mode === 'phrase' ? 0.6 * lev + 0.4 * tokenSimilarity(target, norm) : lev
    return { score }
  })
  const best = scored.length > 0 ? Math.max(...scored.map((s) => s.score)) : 0

  let status: 'great' | 'close' | 'retry'
  let message: string
  if (best >= 0.85) {
    status = 'great'
    message = 'Отлично! Произношение совпало с эталоном.'
  } else if (best >= 0.55) {
    status = 'close'
    message = 'Почти попал! Послушай эталон ещё раз и обрати внимание на проблемные звуки.'
  } else if (hasCyr) {
    status = 'retry'
    message = 'Распознавание услышало русскую речь. Произнеси фразу на языке эталона и нажми «Говорить» снова.'
  } else if (candidates.length === 0) {
    status = 'retry'
    message = 'Тебя не услышали. Проверь микрофон, говори чуть ближе — и попробуй ещё раз.'
  } else {
    status = 'retry'
    message = 'Пока не похоже. Ничего страшного — послушай эталон и повтори ещё раз.'
  }

  return NextResponse.json({ ok: true, status, score: Math.round(best * 100) / 100, message })
}
