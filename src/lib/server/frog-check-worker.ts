import { db } from '@/lib/db'
import { applyCheckedWord, offlineValidatePair, validatePair, validatePairsBatch } from './frog'

// ─── Фоновый воркер проверки слов «Побега» ────────────────────────────────────
// Игрок сдаёт пары в очередь (FrogWordCheck со статусом PENDING) и продолжает
// вводить слова — проверка идёт в фоне. Воркер раз в 2 секунды забирает пачку
// пар, проверяет их ОДНИМ LLM-запросом (батч — главный ускоритель: раньше на
// каждое слово уходило ~10 секунд, теперь 10 слов проверяются за один запрос),
// применяет принятые слова к забегу (докармливает лягушку и начисляет XP) и
// вешает понятные ошибки на отклонённые пары.
//
// Запуск ленивый: воркер заводится при первой сдаче пары или первом полле
// статусов (ensureFrogCheckWorker из роутов). На Render (standalone-сервер)
// это тот же процесс, что и API — setInterval живёт весь срок службы сервиса.

const TICK_MS = 2_000
// Сколько пар берём за один тик (столько уходит в один LLM-батч)
const BATCH_SIZE = 10
// После стольких безуспешных попыток пара получает статус DOWN (клиент даст
// повторить). Успешная попытка = дошли до вердикта (даже негативного).
const MAX_ATTEMPTS = 3
// Зависший CHECKING (процесс умер посреди проверки) возвращается в очередь
const STALE_CLAIM_MS = 120_000

interface WorkerState {
  timer: ReturnType<typeof setInterval> | null
  running: boolean
  ticks: number
}

// globalThis — переживает HMR в dev-режиме (модуль перезагружается, а таймер жив)
const g = globalThis as typeof globalThis & { __frogCheckWorker?: WorkerState }

export function ensureFrogCheckWorker(): void {
  const st = (g.__frogCheckWorker ??= { timer: null, running: false, ticks: 0 })
  if (st.timer !== null) return
  st.timer = setInterval(() => {
    void tick()
  }, TICK_MS)
  void tick() // первый тик сразу — не ждать 2 секунды
}

// Немедленный тик уже живого воркера: свежесданные пары берутся в проверку
// сразу, а не на ближайшем интервале (TICK_MS). Если тик уже занят батчем —
// ничего не делаем: пары подберёт следующий интервал.
export function kickFrogCheckWorker(): void {
  const st = g.__frogCheckWorker
  if (!st || st.timer === null) return
  void tick()
}

async function tick(): Promise<void> {
  const st = g.__frogCheckWorker
  if (!st || st.running) return
  st.running = true
  try {
    // Раз в минут подчищаем финальные записи старше суток (таблица не растёт вечно)
    st.ticks++
    if (st.ticks % 30 === 0) {
      await db.frogWordCheck.deleteMany({
        where: { checkedAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      }).catch(() => undefined)
    }

    // Зависшие CHECKING/APPLYING (падение процесса посреди проверки) — обратно в очередь
    await db.frogWordCheck.updateMany({
      where: { status: { in: ['CHECKING', 'APPLYING'] }, claimedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } },
      data: { status: 'PENDING', claimedAt: null },
    }).catch(() => undefined)

    // Забираем пачку старейших PENDING
    const candidates = await db.frogWordCheck.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true },
    })
    if (candidates.length === 0) return

    const ids = candidates.map((c) => c.id)
    // Атомарный захват: updateMany по статусу PENDING — гонка двух воркеров исключена
    const claimed = await db.frogWordCheck.updateMany({
      where: { id: { in: ids }, status: 'PENDING' },
      data: { status: 'CHECKING', claimedAt: new Date(), attempts: { increment: 1 } },
    })
    if (claimed.count === 0) return

    const rows = await db.frogWordCheck.findMany({
      where: { id: { in: ids }, status: 'CHECKING' },
    })
    if (rows.length === 0) return

    // ── Батч-проверка одним LLM-запросом ──
    const items = rows.map((r) => ({ ru: r.ru, word: r.word, lang: r.lang }))
    let verdicts: (import('./frog').PairVerdict | null)[] | null = null
    let llmAlive = false // дал ли LLM хоть один вердикт в батче
    try {
      verdicts = await validatePairsBatch(items)
      llmAlive = Boolean(verdicts?.some((v) => v !== null && v.verdict !== 'down'))
    } catch {
      verdicts = null
    }
    if (!verdicts || !llmAlive) {
      // LLM недоступен (нет конфига/токена/сети) — офлайн-проверка через
      // Викисловарь ВСЕГО батча ПАРАЛЛЕЛЬНО (каждая пара ~6с, не 10×6с подряд)
      const offline = await Promise.all(
        items.map((it) => offlineValidatePair(it.ru, it.word, it.lang).catch(() => null)),
      )
      verdicts = offline
    }

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      let verdict = verdicts?.[i] ?? null
      if (!verdict && llmAlive) {
        // LLM работает, но эту пару в батче пропустил/мусорный JSON —
        // добираем одиночной проверкой (кэш → LLM → офлайн)
        try {
          verdict = await validatePair(row.ru, row.word, row.lang)
        } catch {
          verdict = null
        }
        if (verdict?.verdict === 'down') verdict = null
      }
      if (!verdict) {
        // Ни LLM, ни офлайн-проверка не ответили: через MAX_ATTEMPTS попыток
        // ставим DOWN (клиент покажет «проверка недоступна» и кнопку повтора)
        if (row.attempts >= MAX_ATTEMPTS) {
          await db.frogWordCheck.update({
            where: { id: row.id },
            data: {
              status: 'DOWN',
              note: 'Проверка слов недоступна. Лягушка подождёт — попробуй скормить слово чуть позже.',
              checkedAt: new Date(),
            },
          }).catch(() => undefined)
        } else {
          await db.frogWordCheck.update({
            where: { id: row.id },
            data: { status: 'PENDING', claimedAt: null },
          }).catch(() => undefined)
        }
        continue
      }
      if (verdict.verdict === 'valid') {
        // Пара принята: докармливаем лягушку (повторы/рацион проверит применятель).
        // applyCheckedWord идемпотентен: затвор APPLYING защищает от двойного
        // фида/XP при гонке двух воркеров; owned=false — слово уже применил другой,
        // его строку не трогаем (не затираем чужой VALID).
        const applied = await applyCheckedWord({
          id: row.id,
          frogId: row.frogId,
          playerId: row.playerId,
          ru: row.ru,
          word: row.word,
          lang: row.lang,
        }).catch(() => ({ status: 'DOWN' as const, note: 'Не удалось применить слово', owned: true }))
        if (applied.owned) {
          await db.frogWordCheck.update({
            where: { id: row.id },
            data: { status: applied.status, note: applied.note, checkedAt: new Date() },
          }).catch(() => undefined)
        }
      } else {
        // Отказ с понятной причиной: слово не существует / перевод не подходит
        await db.frogWordCheck.update({
          where: { id: row.id },
          data: {
            status: verdict.verdict === 'bad_pair' ? 'BAD_PAIR' : 'INVALID',
            note: verdict.message,
            checkedAt: new Date(),
          },
        }).catch(() => undefined)
      }
    }
  } catch {
    // любая ошибка тика не убивает воркер — следующий тик повторит
  } finally {
    st.running = false
  }
}
