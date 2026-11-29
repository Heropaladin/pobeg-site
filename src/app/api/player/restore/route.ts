import { NextRequest, NextResponse } from 'next/server'
import { mkdir, writeFile } from 'fs/promises'
import path from 'path'
import { db } from '@/lib/db'
import { ensureDbEpoch } from '@/lib/server/db-epoch'
import { RIVALRY_BUN_INDEX_BASE } from '@/lib/server/rivalry'
import {
  ensurePlayer,
  ensureBuns,
  toPublicPlayerDto,
  recountUnitsProgress,
  avatarGenFromReq,
  tzFromReq,
} from '@/lib/server/players'

// POST /api/player/restore — восстановление профиля после сброса серверной базы.
// Клиент хранит снапшот статистики в localStorage и присылает его, если серверная
// строка профиля пересоздана позже бэкапа или сменилась «эпоха» базы (верные
// признаки деплоя с перезаливкой БД).
// Правило безопасности: восстанавливаем только при одном из признаков сброса —
// живую (старую) серверную статистику не трогаем.

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const CUSTOM_PREFIX = '/avatars/custom/'

function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.floor(Number(v) || 0)
  return Math.max(min, Math.min(max, n))
}

function dayKeyLike(v: unknown): string {
  const s = String(v ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''
}

// Записать картинку аватарки обратно в public/avatars/custom/ из base64-копии.
// Имя берём из url с защитой от path traversal (как в /api/avatar/upload).
async function writeAvatarFileFromDataUrl(url: string, imageData: string): Promise<boolean> {
  try {
    if (!url.startsWith(CUSTOM_PREFIX)) return false
    const filename = path.basename(url)
    if (!filename || !IMAGE_EXT.has(path.extname(filename).toLowerCase())) return false
    const dir = path.join(process.cwd(), 'public', 'avatars', 'custom')
    const filePath = path.join(dir, filename)
    if (!path.resolve(filePath).startsWith(path.resolve(dir) + path.sep)) return false
    const m = /^data:([^;,]+);base64,(.+)$/.exec(String(imageData ?? '').trim())
    if (!m) return false
    const bytes = Buffer.from(m[2], 'base64')
    if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024) return false
    await mkdir(dir, { recursive: true })
    await writeFile(filePath, bytes)
    return true
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const savedAtMs = Date.parse(String(body.savedAt ?? ''))
    if (!Number.isFinite(savedAtMs)) {
      return NextResponse.json({ error: 'Некорректный savedAt' }, { status: 400 })
    }
    const savedServerMs = Math.floor(Number(body.savedServerMs) || 0)
    const savedEpoch = String(body.savedEpoch ?? '').trim()
    const playerId = String(body.playerId ?? '')

    // Читаем «сырой» lastSeen ДО ensurePlayer: тот обновляет lastSeen при каждом
    // обращении, и перечитанная после него строка всегда «свежая».
    // Сверка идёт по ЗНАЧЕНИЮ СЕРВЕРА, а не по клиентскому штампу: раньше клиент
    // присылал rowLastSeenMs, снятый ДО своего запроса state — параллельная вкладка
    // в этот интервал обновляла lastSeen, и проверка ложно срабатывала («база
    // откатилась»), перезаписывая живую статистику устаревшим бэкапом.
    const rawBefore = await db.playerStats
      .findUnique({ where: { id: playerId }, select: { lastSeen: true } })
      .catch(() => null)
    const currentLastSeenMs = rawBefore?.lastSeen?.getTime() ?? 0

    const { stats: row } = await ensurePlayer({
      id: playerId,
      name: body.name ? String(body.name) : undefined,
      avatar: body.avatar ? String(body.avatar) : undefined,
      avatarGen: avatarGenFromReq(req),
      tzOffset: tzFromReq(req),
    })

    // База сброшена, если строка моложе бэкапа (пересоздана с нуля), ИЛИ её
    // lastSeen ПЕРЕД этим запросом был сильно старше бэкапа (базу откатили
    // к старой копии проекта вместе с db-файлом — createdAt при этом старый и
    // первый признак не срабатывает), ИЛИ сменилась «эпоха» базы — самый
    // надёжный признак: деплой перезаливает файл БД целиком, маркер выживших
    // строк (например, из дев-базы) может обмануть оба штампа, а эпоху — нет.
    // lastSeen сверяем по серверному значению, снятому до ensurePlayer: активность
    // параллельной вкладки держит его свежим, и ложных срабатываний нет.
    const freshRow = row.createdAt.getTime() > savedAtMs + 2000
    const frozenRow = savedServerMs > 0 && currentLastSeenMs > 0 && currentLastSeenMs < savedServerMs - 90_000
    const currentEpoch = await ensureDbEpoch()
    const epochChanged = savedEpoch.length > 0 && savedEpoch !== currentEpoch
    // Отдельный случай: база НЕ сброшена, но бэкап устройства заметно СВЕЖЕ
    // серверной строки (сервер потерял недавнюю активность — откат файла БД,
    // потерянные записи между двумя инстансами). Раньше такой бэкап
    // игнорировался: побеждал «кто первый зашёл после деплоя» — и профиль
    // откатывался к недельной давности бэкапу ПК, хотя телефон нёс свежее.
    // Порог 5 минут: обычная пауза между визитами не срабатывает.
    const backupNewer = savedServerMs > 0 && currentLastSeenMs > 0 && savedServerMs > currentLastSeenMs + 300_000
    // Раньше существовал отдельный «mergeMode» (бэкап строго свежее строки):
    // монотонные счётчики по максимуму применялись только в нём, а «свежая
    // строка» перетиралась бэкапом целиком — из-за этого два устройства
    // «воевали» копиями профиля (7 бипок → 3 → 0 → 7). Теперь слияние
    // монотонно ВСЕГДА (см. ниже), и различие режимов осталось только в
    // ранге/промо/последнем учебном дне, которые переносятся из бэкапа.
    if (!freshRow && !frozenRow && !epochChanged && !backupNewer) {
      return NextResponse.json({
        restored: false,
        stats: { ...toPublicPlayerDto(row), serverNowMs: Date.now(), dbEpoch: currentEpoch },
      })
    }

    const s = (body.stats ?? {}) as Record<string, unknown>
    // owned: объединяем с серверным ВСЕГДА (покупка с другого устройства не теряется).
    // Раньше в режиме «свежая строка» бэкап перетирал инвентарь целиком — два
    // устройства «воевали»: у каждого своя копия профиля, и последний вошедший
    // откатывал чужие покупки («аватарка вернулась в магазин»). Объединение
    // делает восстановление монотонным: устройства только докладывают
    // потерянное, откатиться назад не может ни одно из них.
    const backupOwned = Array.isArray(s.owned) ? (s.owned as unknown[]).map((x) => String(x).slice(0, 64)) : []
    const currentOwned = Array.isArray(row.owned) ? (row.owned as unknown[]).map((x) => String(x)) : []
    const owned = [...new Set([...currentOwned, ...backupOwned])]
    const promoBestOf = clampInt((s.promo as Record<string, unknown> | undefined)?.bestOf, 0, 5)
    const promoOk = promoBestOf === 3 || promoBestOf === 5

    // Бипки ≡ стрик (один счётчик серии учёбы): восстанавливаем одинаково,
    // чтобы после восстановления счётчики не разъезжались.
    // Монотонные счётчики ВСЕГДА по максимуму: иначе второй вошедший со старым
    // бэкапом откатывал бы прогресс первого («было 7 бипок — стало 3»). Легитимный
    // сброс стрика за пропуск дня делает earn-эндпоинт, не restore — здесь
    // максимум безопасен.
    const backupStudyStreak = clampInt(s.studyStreak, 0, 100_000)
    const studyStreak = Math.max(Number(row.studyStreak) || 0, backupStudyStreak)

    const maxOr = (backupVal: unknown, max: number, currentVal: number): number =>
      Math.max(Number(currentVal) || 0, clampInt(backupVal, 0, max))

    // Учебный прогресс: восстанавливаем список пройденных юнитов из бэкапа и
    // пересчитываем счётчики (unitsCompleted, wordsLearned) из него — чтобы
    // «Юнитов пройдено» и «Слов выучено» не обнулились при деплое.
    // Объединяем с серверным списком ВСЕГДА (монотонность, см. owned выше).
    const backupUnitsDone = Array.isArray(s.unitsDone) ? s.unitsDone.map((x) => String(x)) : []
    const currentUnitsDone = Array.isArray(row.unitsDone) ? (row.unitsDone as unknown[]).map((x) => String(x)) : []
    const unitsDoneMerged = [...new Set([...currentUnitsDone, ...backupUnitsDone])]
    const progress = await recountUnitsProgress(unitsDoneMerged)

    const updated = await db.playerStats.update({
      where: { id: row.id },
      data: {
        xp: maxOr(s.xp, 10_000_000, row.xp),
        totalXp: maxOr(s.totalXp, 10_000_000, row.totalXp),
        rating: maxOr(s.rating, 10_000_000, row.rating),
        wins: maxOr(s.wins, 1_000_000, row.wins),
        losses: maxOr(s.losses, 1_000_000, row.losses),
        ties: maxOr(s.ties, 1_000_000, row.ties),
        streak: maxOr(s.streak, 100_000, row.streak),
        bestStreak: maxOr(s.bestStreak, 100_000, row.bestStreak),
        bestSpeedrun: maxOr(s.bestSpeedrun, 100_000, row.bestSpeedrun),
        owned,
        studyStreak,
        bestStudyStreak: maxOr(s.bestStudyStreak, 100_000, row.bestStudyStreak),
        bips: studyStreak,
        bunsEarned: maxOr(s.bunsEarned, 100, row.bunsEarned),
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

    // Склад булочек: пересоздаём слоты и возвращаем желания из бэкапа.
    // Восстанавливаем и булочки за соперничество (индексы 1000+): их желания
    // иначе исчезли бы при деплое навсегда.
    try {
      const buns = await ensureBuns(row.id)
      const backupBuns = Array.isArray(body.buns) ? (body.buns as Record<string, unknown>[]) : []
      const byIndex = new Map(buns.map((b) => [b.index, b]))
      for (const bb of backupBuns) {
        const index = clampInt(bb.index, 1, 100_000)
        const giftText = String(bb.giftText ?? '').slice(0, 300)
        const giftState = String(bb.giftState ?? '') === 'RECEIVED' ? 'RECEIVED' : 'WISH'
        const target = byIndex.get(index)
        if (target) {
          if (target.giftText === giftText && target.giftState === giftState) continue
          // Защита желания: пустой текст из бэкапа другого устройства НЕ затирает
          // желание, уже восстановленное с основного устройства (деплой переживает
          // каждый клиент своим бэкапом — первый восстановивший выигрывает)
          if (!giftText.trim() && target.giftText.trim()) continue
          await db.galinasBun.update({
            where: { id: target.id },
            data: { giftText, giftState, giftUpdatedAt: new Date() },
          })
          continue
        }
        // Слот не существует: для rivalry-булочек пересоздаём строку целиком
        // (ensureBuns создаёт только слоты 1–4). Слоты 1–4 вне диапазона склада
        // не восстанавливаем — мусорные индексы из бэкапа отбрасываем.
        if (index < RIVALRY_BUN_INDEX_BASE) continue
        await db.galinasBun.create({
          data: { playerId: row.id, index, source: 'rivalry', giftText, giftState },
        }).catch(() => undefined)
      }
    } catch {
      // булочки не критичны — профиль уже восстановлен
    }

    // Кастомные аватарки магазина: возвращаем товары и файлы картинок из бэкапа.
    // После сброса базы пропадают и строки ShopAvatar, и файлы в public/ —
    // без этого купленная аватарка не отобразилась бы даже при восстановленном
    // инвентаре. Восстанавливаем только те товары, что есть в бэкапе устройства.
    try {
      const backupAvatars = Array.isArray(body.shopAvatars) ? (body.shopAvatars as Record<string, unknown>[]) : []
      for (const item of backupAvatars) {
        const url = String(item.url ?? '')
        if (!url.startsWith(CUSTOM_PREFIX)) continue
        const name = String(item.name ?? 'Кастомный аватар')
          .replace(/[\r\n\t]+/g, ' ')
          .trim()
          .slice(0, 40) || 'Кастомный аватар'
        const price = clampInt(item.price, 1, 1_000_000)
        const imageData = String(item.imageData ?? '').slice(0, 8_000_000)
        const existing = await db.shopAvatar.findUnique({ where: { url } })
        const row2 = existing
          ? await db.shopAvatar.update({
              where: { url },
              data: { name, price, ...(imageData ? { imageData } : {}) },
            })
          : await db.shopAvatar.create({
              data: { url, name, price, ...(imageData ? { imageData } : {}) },
            })
        // Файл пропал при деплое (папка public уезжает с пакетом) — пишем обратно
        // из base64-копии, иначе аватар не отобразится по своему url.
        if (imageData) {
          await writeAvatarFileFromDataUrl(row2.url, imageData)
        }
      }
    } catch {
      // аватарки не критичны — профиль и булочки уже восстановлены
    }

    // Свои загруженные аватарки: после сброса базы пропадали и строка CustomAvatar,
    // и файл в public/ — картинка по url не открывалась («аватарка слетела»).
    // Клиент хранит base64-копию СВОЕЙ аватарки и присылает её здесь: пишем файл
    // обратно, восстанавливаем строку CustomAvatar (себе и покупателям не нужно —
    // это личная аватарка) и, если профиль свежий, возвращаем аватар на место.
    try {
      const mine = body.myAvatar as Record<string, unknown> | undefined
      const url = String(mine?.url ?? '')
      const imageData = String(mine?.imageData ?? '')
      if (url.startsWith(CUSTOM_PREFIX) && /^data:[^;,]+;base64,/.test(imageData)) {
        await db.customAvatar.upsert({
          where: { url },
          create: { url, imageData },
          update: { imageData },
        }).catch(() => undefined)
        await writeAvatarFileFromDataUrl(url, imageData)
        // Возвращаем аватар на место не только на «свежей» строке (пересоздана после
        // бэкапа), но и при смене эпохи базы: строка могла доехать из сида с дефолтным
        // эмодзи, а файл/строка CustomAvatar — восстановиться сюда (классическое
        // «сбрасывание аватарок»). Осознанный выбор игрока не перетираем: только если
        // сейчас стоит НЕ кастомный аватар (эмодзи) и ген «чистый» (god-правок не было).
        if (freshRow || epochChanged) {
          const cur = await db.playerStats.findUnique({ where: { id: row.id }, select: { avatar: true, avatarGen: true } })
          if (
            cur &&
            cur.avatar !== url &&
            Number(cur.avatarGen) <= 1 &&
            !cur.avatar.startsWith('/avatars/custom/')
          ) {
            await db.playerStats
              .update({ where: { id: row.id }, data: { avatar: url, avatarGen: Number(cur.avatarGen) + 1 } })
              .catch(() => undefined)
          }
        }
      }
    } catch {
      // своя аватарка не критична — профиль уже восстановлен
    }

    const fresh = await db.playerStats.findUnique({ where: { id: row.id } })
    return NextResponse.json({
      restored: true,
      stats: { ...toPublicPlayerDto(fresh ?? updated), serverNowMs: Date.now(), dbEpoch: currentEpoch },
    })
  } catch (e) {
    console.error('[player/restore] failed:', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось восстановить профиль' },
      { status: 400 },
    )
  }
}
