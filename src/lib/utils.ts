import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Эталоны с вариантами через «|» показываем красиво: «I'm working или I am working».
// Сырые варианты с разделителем видит только проверка ответа — ученику они не нужны.
export function formatAnswer(answer: string): string {
  return String(answer ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" или ")
}
