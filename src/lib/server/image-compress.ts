import sharp from 'sharp'

// ─── Сжатие картинок словаря (sharp → WebP) ───────────────────────────────────
// Картинки из Pixabay приходят на 1280px и весят 100–300 КБ — в тренировке
// «ГалИНКИ» и миниатюрах списков они грузятся слишком долго. Каждая картинка
// слова теперь хранится в ДВУХ вариантах:
//
//   display — WebP, максимум 640px по ширине, цель ≤ 15 КБ: показывается крупно
//             после ответа в «ГалИНКИ» (пользователь: «килобайт 15 максимум»);
//   thumb   — WebP, максимум 200px, цель ≤ 6 КБ: сверхлёгкая миниатюра для
//             строк списков и пикеров (пользователь: «в карточке прям супер
//             мало весящее»).
//
// Алгоритм подгонки: перебираем качество (72 → 32); не влезли в лимит —
// уменьшаем ширину на 20% и повторяем. Возвращаем лучший вариант, даже если
// лимит недостижим (маленькая картинка лучше никакой).

export interface CompressedVocabularyImage {
  /** Вариант для показа после ответа: WebP ≤ ~15 КБ, ширина ≤ 640px */
  display: Buffer
  /** Сверхлёгкая миниатюра: WebP ≤ ~6 КБ, ширина ≤ 200px */
  thumb: Buffer
}

/** Кодирует буфер в WebP, подгоняя размер под maxBytes (качество → ширина) */
async function encodeWebpToLimit(input: Buffer, maxWidth: number, maxBytes: number): Promise<Buffer> {
  const qualities = [72, 60, 50, 40, 32]
  let best: Buffer | null = null
  let width = maxWidth
  for (let round = 0; round < 4; round++) {
    for (const q of qualities) {
      try {
        const out = await sharp(input)
          .rotate() // уважаем EXIF-поворот с телефона
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: q, effort: 4 })
          .toBuffer()
        if (!best || out.length < best.length) best = out
        if (out.length <= maxBytes) return out
      } catch {
        // битый кадр на этом качестве — пробуем следующее
      }
    }
    width = Math.round(width * 0.8)
    if (width < 120) break
  }
  return best ?? Buffer.alloc(0)
}

/** Сжимает исходную картинку (jpg/png/webp/…) в пару display + thumb */
export async function compressVocabularyImage(input: Buffer): Promise<CompressedVocabularyImage> {
  const [display, thumb] = await Promise.all([
    encodeWebpToLimit(input, 640, 15 * 1024),
    encodeWebpToLimit(input, 200, 6 * 1024),
  ])
  return { display, thumb }
}
