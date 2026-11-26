import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ensurePlayer, ensureBuns, toPublicPlayerDto, recountUnitsProgress, avatarGenFromReq, tzFromReq } from '@/lib/server/players'

// POST /api/player/restore — восстановление профиля после сброса серверной базы.
// Клиент хранит снапшот статистики в localStorage и присылает его, если серверная
// строка профиля пересоздана позже бэкапа (верный признак деплоя с перезаливкой БД).
// Правило безопасности: восстанавливаем только если строка моложе бэкапа —
// живую (старую) серверную статистику не трогаем.

function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.floor(Number(v) || 0)
  return Math.max(min, Math.min(max, n))
}

function dayKeyLike(v: unknown): string {
  const s = String(v ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const savedAtMs = Date.parse(String(body.savedAt ?? ''))
    if (!Number.isFinite(savedAtMs)) {
      return NextResponse.json({ error: 'Некорректный savedAt' }, { status: 400 })
    }
    const savedServerMs = Math.floor(Number(body.savedServerMs) || 0)
    const rowLastSeenMs = Math.floor(Number(body.rowLastSeenMs) || 0)

    const { stats: row } = await ensurePlayer({
      id: String(body.playerId ?? ''),
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      tzOffset: tzFromReq(req),
    })

    // База сброшена, если строка моложе бэкапа (пересоздана с нуля) ИЛИ её
    // lastSeen на момент запроса state был сильно старше бэкапа (базу откатили
    // к старой копии проекта вместе с db-файлом — createdAt при этом старый и
    // первый признак не срабатывает). Свидетельство lastSeen присылает клиент:
    // сам вызов state уже «освежил» lastSeen, перечитывать строку бессмысленно.
    const freshRow = row.createdAt.getTime() > savedAtMs + 2000
    const frozenRow = savedServerMs > 0 && rowLastSeenMs > 0 && rowLastSeenMs < savedServerMs - 90_000
    if (!freshRow && !frozenRow) {
      return NextResponse.json({
        restored: false,
        stats: { ...toPublicPlayerDto(row), serverNowMs: Date.now() },
      })
    }

    const s = (body.stats ?? {}) as Record<string, unknown>
    const owned = Array.isArray(s.owned) ? (s.owned as unknown[]).map((x) => String(x).slice(0, 64)) : []
    const promoBestOf = clampInt((s.promo as Record<string, unknown> | undefined)?.bestOf, 0, 5)
    const promoOk = promoBestOf === 3 || promoBestOf === 5

    // Учебный прогресс: восстанавливаем список пройденных юнитов из бэкапа и
    // пересчитываем счётчики (unitsCompleted, wordsLearned) из него — чтобы
    // «Юнитов пройдено» и «Слов выучено» не обнулились при деплое
    const progress = await recountUnitsProgress(s.unitsDone)

    const updated = await db.playerStats.update({
      where: { id: row.id },
      data: {
        xp: clampInt(s.xp, 0, 10_000_000),
        totalXp: clampInt(s.totalXp, 0, 10_000_000),
        rating: clampInt(s.rating, 0, 10_000_000),
        wins: clampInt(s.wins, 0, 1_000_000),
        losses: clampInt(s.losses, 0, 1_000_000),
        ties: clampInt(s.ties, 0, 1_000_000),
        streak: clampInt(s.streak, 0, 100_000),
        bestStreak: clampInt(s.bestStreak, 0, 100_000),
        bestSpeedrun: clampInt(s.bestSpeedrun, 0, 100_000),
        owned,
        studyStreak: clampInt(s.studyStreak, 0, 100_000),
        bestStudyStreak: clampInt(s.bestStudyStreak, 0, 100_000),
        bips: clampInt(s.bips, 0, 100_000),
        bunsEarned: clampInt(s.bunsEarned, 0, 100),
        unitsDone: progress.unitsDone,
        unitsCompleted: progress.unitsCompleted,
        wordsLearned: progress.wordsLearned,
        rankLeague: clampInt(s.rankLeague, 0, 3),
        rankDiv: clampInt(s.rankDiv, 0, 3),
        lp: clampInt(s.lp, 0, 500),
        mmr: clampInt(s.mmr, -10_000, 10_000),
        demotionShield: clampInt(s.demotionShield, 0, 10),
        promoBestOf: promoOk ? promoBestOf : 0,
        promoWins: promoOk ? clampInt((s.promo as Record<string, unknown> | undefined)?.wins, 0, 10) : 0,
        promoLosses: promoOk ? clampInt((s.promo as Record<string, unknown> | undefined)?.losses, 0, 10) : 0,
        lastStudyDay: dayKeyLike(s.lastStudyDay),
        lastSeen: new Date(),
      },
    })

    // Склад булочек: пересоздаём слоты и возвращаем желания из бэкапа
    try {
      const buns = await ensureBuns(row.id)
      const backupBuns = Array.isArray(body.buns) ? (body.buns as Record<string, unknown>[]) : []
      const byIndex = new Map(buns.map((b) => [b.index, b]))
      for (const bb of backupBuns) {
        const target = byIndex.get(clampInt(bb.index, 1, 4))
        if (!target) continue
        const giftText = String(bb.giftText ?? '').slice(0, 300)
        const giftState = String(bb.giftState ?? '') === 'RECEIVED' ? 'RECEIVED' : 'WISH'
        if (target.giftText === giftText && target.giftState === giftState) continue
        await db.galinasBun.update({
          where: { id: target.id },
          data: { giftText, giftState, giftUpdatedAt: new Date() },
        })
      }
    } catch {
      // булочки не критичны — профиль уже восстановлен
    }

    const fresh = await db.playerStats.findUnique({ where: { id: row.id } })
    return NextResponse.json({
      restored: true,
      stats: { ...toPublicPlayerDto(fresh ?? updated), serverNowMs: Date.now() },
    })
  } catch (e) {
    console.error('[player/restore] failed:', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось восстановить профиль' },
      { status: 400 },
    )
  }
}
