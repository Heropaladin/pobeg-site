import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { applyCheckedWord } from '@/lib/server/frog'

// POST /api/frog/check-verdict — вердикт КЛИЕНТА по «недоступной» паре.
//
// Когда сервер не смог проверить пару (LLM без конфига/токена + Викисловарь
// с сервера недоступен, напр. на части хостингов) — строка очереди получает
// статус DOWN. Тогда БРАУЗЕР ИГРОКА сам проверяет оба слова через открытый
// API Викисловаря (сеть игрока обычно достаёт до Wikimedia даже там, где
// серверу хостинга режут исходящий трафик) и присылает вердикт сюда.
//
// Безопасность: принимаем только пары СВОЕЙ очереди в статусе DOWN; вердикт
// кладётся в кэш FrogWordPair (влияет и на последующие проверки).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const playerId = String(body.playerId ?? '').trim()
    const checkId = String(body.checkId ?? '').trim()
    if (!playerId || !checkId) {
      return NextResponse.json({ error: 'playerId и checkId обязательны' }, { status: 400 })
    }

    const check = await db.frogWordCheck.findUnique({ where: { id: checkId } })
    if (!check || check.playerId !== playerId) {
      return NextResponse.json({ error: 'Проверка не найдена' }, { status: 404 })
    }
    if (check.status !== 'DOWN') {
      // Статус уже решён (воркер/другая вкладка) — просто возвращаем текущий
      return NextResponse.json({ ok: true, status: check.status, note: check.note })
    }

    const exists = body.exists === true
    const lang = check.lang
    const ru = check.ru
    const word = check.word

    // Вердикт кэшируем: следующая подача той же пары решится мгновенно
    await db.frogWordPair
      .create({
        data: {
          lang,
          ru,
          word,
          valid: exists,
          note: exists ? 'офлайн-проверка браузера' : 'слово не найдено (офлайн)',
        },
      })
      .catch(() => undefined)

    if (!exists) {
      const updated = await db.frogWordCheck.update({
        where: { id: check.id },
        data: { status: 'INVALID', note: 'Такого слова не существует!', checkedAt: new Date() },
      })
      return NextResponse.json({ ok: true, status: updated.status, note: updated.note })
    }

    // Пара существует: докармливаем лягушку тем же применятелем, что и воркер.
    // expectStatus: 'DOWN' — затвор идемпотентности (owned=false значит, что
    // строку уже решил другой применитель; забег не трогаем — там уже всё
    // засчитано или отклонено).
    const applied = await applyCheckedWord(
      {
        id: check.id,
        frogId: check.frogId,
        playerId: check.playerId,
        ru: check.ru,
        word: check.word,
        lang: check.lang,
      },
      { expectStatus: 'DOWN' },
    ).catch(() => ({ status: 'INVALID' as const, note: 'Не удалось применить слово', owned: true }))
    if (!applied.owned) {
      const fresh = await db.frogWordCheck.findUnique({ where: { id: check.id } })
      return NextResponse.json({
        ok: true,
        status: fresh?.status ?? applied.status,
        note: fresh?.note ?? applied.note,
      })
    }
    const updated = await db.frogWordCheck.update({
      where: { id: check.id },
      data: { status: applied.status, note: applied.note, checkedAt: new Date() },
    })
    return NextResponse.json({ ok: true, status: updated.status, note: updated.note })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось сохранить вердикт' },
      { status: 500 },
    )
  }
}
