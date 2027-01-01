// ─── Умные дистракторы для вопросов с выбором варианта ──────────────────────────
// Жалоба игрока: в вопросе «Дедушка Анны умер, когда ему было 90 лет» вариантами
// стояли «яблоко», случайный перевод и ОДИН длинный вариант с цифрой 90 — правильный
// ответ очевиден без чтения, а вариантов всего три. Нужно 4 ПОХОЖИХ варианта, чтобы
// человек подумал (репорт из юнита 1; таких вопросов много и в других юнитах).
//
// Правила подбора:
//  1) в эталоне есть число → дистракторы — та же фраза с соседними числами
//     (90 → 89, 91, 80): нужно перечитать вопрос, а не искать «длинный вариант»;
//  2) остальное добирается из словаря/ответов других вопросов ТОГО ЖЕ языка:
//     предпочтение фразам той же длины и с тем же числом слов — «яблоко» рядом
//     с «when he was 90» больше не встанет;
//  3) дубликаты и сам эталон исключаются всегда.
//
// Файл изоморфный: используется на сервере (генерация практики, выдача юнита)
// и в редакторе (кнопка «Подобрать варианты»).

/** Нижний регистр + схлопнутые пробелы — базовое сравнение кандидатов */
function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Число слов в фразе (по пробелам) */
function tokenCount(s: string): string[] {
  return s.split(/\s+/).filter(Boolean)
}

/** Первое число в строке (целое или десятичное) — null, если чисел нет */
function firstNumber(s: string): { value: number; raw: string } | null {
  const m = s.match(/-?\d+(?:[.,]\d+)?/)
  if (!m) return null
  const raw = m[0]
  const value = Number(raw.replace(',', '.'))
  return Number.isFinite(value) ? { value, raw } : null
}

/** Соседние числа той же «величины»: 90 → 89/91/80/85; 7 → 8/6/9/5 */
function neighborNumbers(n: number): number[] {
  const isInt = Number.isInteger(n)
  if (!isInt) {
    // 4.5 → 4.4/4.6/3.5/5.5 — шаг зависит от величины
    const step = n < 10 ? 0.5 : n < 100 ? 1 : 5
    return [n - step, n + step, n - step * 2, n + step * 2].filter((v) => v > 0)
  }
  const abs = Math.abs(n)
  if (abs < 10) return [n + 1, n - 1, n + 2, n - 2, n + 3, n - 3]
  if (abs < 100) return [n + 1, n - 1, n + 10, n - 10, n + 2, n - 2]
  return [n + 1, n - 1, n + 10, n - 10, n + 100, n - 100]
}

/** Заменить ВСЕ вхождения числа raw в строке на другое число (в том же формате) */
function replaceNumber(s: string, raw: string, next: number): string {
  const formatted = Number.isInteger(next) ? String(Math.abs(next)) : String(next).replace('.', ',')
  const hasMinus = next < 0
  // \b вокруг числа не работает с кириллицей — используем lookaround по не-цифре
  const re = new RegExp(`(?<!\\d)${raw.replace('.', '\\.')}(?!\\d)`, 'g')
  return s.replace(re, (hasMinus ? `−${formatted}` : formatted))
}

/**
 * Дистракторы для эталона: до n похожих неверных вариантов.
 * priorityWords не нужны — пул приходит готовый (переводы словаря языка +
 * ответы других вопросов). Порядок результата стабильный: сначала числовые.
 */
export function buildDistractors(correct: string, pool: readonly string[], n = 3): string[] {
  const target = norm(correct)
  if (!target || n <= 0) return []
  const out: string[] = []
  const seen = new Set<string>([target])

  // 1) Числовые варианты: та же фраза с соседними числами
  const num = firstNumber(correct)
  if (num) {
    for (const next of neighborNumbers(num.value)) {
      if (out.length >= n) break
      const variant = replaceNumber(correct, num.raw, next)
      const key = norm(variant)
      if (!key || seen.has(key) || key === target) continue
      seen.add(key)
      out.push(variant)
    }
  }

  // 2) Похожие фразы из пула: сначала с тем же числом слов, затем по близости длины
  if (out.length < n) {
    const correctTokens = tokenCount(target).length
    const correctLen = target.length
    const candidates = pool
      .map((p) => p.trim())
      .filter((p) => {
        const key = norm(p)
        return key.length > 0 && !seen.has(key)
      })
    // Уникальные по нормализованной форме
    const unique = new Map<string, string>()
    for (const c of candidates) {
      const key = norm(c)
      if (!unique.has(key)) unique.set(key, c)
    }
    const scored = [...unique.entries()].map(([key, raw]) => ({
      raw,
      key,
      score:
        Math.abs(tokenCount(key).length - correctTokens) * 10 + // лишнее слово — сильный штраф
        Math.abs(key.length - correctLen) / 10, // длина — слабый штраф
    }))
    scored.sort((a, b) => a.score - b.score)
    for (const c of scored) {
      if (out.length >= n) break
      seen.add(c.key)
      out.push(c.raw)
    }
  }

  return out
}

/**
 * Гарантировать 4 похожих варианта у MC-вопроса.
 * Возвращает НОВЫЙ список вариантов (эталон всегда внутри) или null, если
 * править нечего: вариантов уже ≥4 И эталон входит в список.
 */
export function ensureFourOptions(correctAnswer: string, options: readonly string[], pool: readonly string[]): string[] | null {
  const correct = correctAnswer.trim()
  if (!correct) return null
  const cleaned = options.map((o) => o.trim()).filter(Boolean)
  const includesCorrect = cleaned.some((o) => norm(o) === norm(correct))
  if (cleaned.length >= 4 && includesCorrect) return null
  // Эталон — первый в списке (выдача перемешивает варианты сама)
  const base = includesCorrect ? cleaned.filter((o) => norm(o) !== norm(correct)) : cleaned
  const need = Math.max(0, 4 - 1 - base.length)
  const distractors = buildDistractors(correct, pool, need)
  if (!includesCorrect && distractors.length === 0 && base.length === 0) return null
  return [correct, ...base, ...distractors]
}
