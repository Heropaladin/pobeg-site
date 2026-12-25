import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { languageLevelLabel } from '@/lib/language-levels'

// ─── Языковая статистика игрока: уровни по языкам + слова по уровням SRS ──────
// GET /api/player/language-stats?playerId=…
// Профиль показывает: «уровень языка», и сводку слов не просто общим числом,
// а по уровням мастерства: «слов уровня 1 — 10, слов уровня 2 — 5, …».
// «review» — слова в режиме долгосрочного повторения (интервал ≥ 1 день).
export async function GET(req: NextRequest) {
  const playerId = req.nextUrl.searchParams.get('playerId')?.trim() || ''
  if (!playerId) return NextResponse.json({ error: 'Укажите playerId' }, { status: 400 })

  try {
    // Языки: у каких слов игрока есть прогресс + назначенные уровни + языки всех курсов
    const [progressRows, levelRows, courses] = await Promise.all([
      db.wordProgress.findMany({
        where: { playerId },
        select: { masteryLevel: true, srsInterval: true, vocabulary: { select: { language: true } } },
      }),
      db.playerLanguageLevel.findMany({ where: { playerId }, select: { language: true, level: true } }),
      db.course.findMany({ select: { speechLang: true } }),
    ])

    const langs = new Set<string>()
    for (const p of progressRows) {
      const l = p.vocabulary.language.trim()
      if (l) langs.add(l)
    }
    for (const c of courses) {
      const l = c.speechLang.trim().split('-')[0].toLowerCase()
      if (l) langs.add(l)
    }
    for (const l of levelRows) if (l.language.trim()) langs.add(l.language.trim())

    // Сводка слов по уровням мастерства (1–5 + «Повторение»)
    const countsByLang = new Map<string, { 1: number; 2: number; 3: number; 4: number; 5: number; review: number; total: number }>()
    const blank = () => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, review: 0, total: 0 })
    for (const p of progressRows) {
      const lang = p.vocabulary.language.trim()
      if (!lang) continue
      const bucket = countsByLang.get(lang) ?? blank()
      if (p.srsInterval >= 86_400) bucket.review += 1
      else if (p.masteryLevel >= 1 && p.masteryLevel <= 5) bucket[p.masteryLevel as 1 | 2 | 3 | 4 | 5] += 1
      bucket.total += 1
      countsByLang.set(lang, bucket)
    }

    const levels = levelRows.map((l) => ({
      language: l.language,
      level: l.level,
      label: languageLevelLabel(l.level),
    }))

    const languages = [...langs].sort().map((language) => {
      const counts = countsByLang.get(language) ?? blank()
      return { language, counts }
    })

    return NextResponse.json({ levels, languages })
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить языковую статистику' }, { status: 500 })
  }
}
