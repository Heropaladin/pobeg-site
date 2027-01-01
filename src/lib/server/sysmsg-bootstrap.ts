// ─── Системные сообщения игрокам, рассылаемые при старте сервера ──────────────
// Учителю нужно доставить игроку одноразовое сообщение к его следующему входу
// (поздравления, возвраты, напоминания). Клиент при запуске приложения забирает
// непрочитанное из DbMeta «sysmsg:<playerId>» (/api/player/system-message),
// показывает диалогом и подтверждает показ — ключ удаляется.
//
// Как это работает: список ниже — «сообщения, которые ДОЛЖНЫ ждать игрока».
// На каждом старте сервера для каждого ещё не отправленного сообщения:
//   1) если маркер «sysmsg-sent:<id>» уже есть — сообщение уже выставляли,
//      не трогаем (учитель мог заменить его своим через god-панель);
//   2) иначе пишем текст в «sysmsg:<id>» (перезаписывая старый, если он там
//      лежал) и ставим маркер отправки — повторных рассылок не будет.
// Подтверждение показа игроком удаляет «sysmsg:<id>», маркер остаётся —
// после рестартов/деплоев сообщение не всплывает заново.

import { db } from '@/lib/db'

export interface BootstrapSysMessage {
  playerId: string
  text: string
}

// ─── Очередь сообщений ────────────────────────────────────────────────────────
export const BOOTSTRAP_SYSMESSAGES: BootstrapSysMessage[] = [
  {
    // «Бубочки Галлины»: бипки за 31.12 вернули (scripts/fix-jan1.ts — серия 17).
    // Сообщение к её следующему входу — по формулировке учителя, слово в слово.
    playerId: '79bf0b3c-4ce7-4aa5-bbaa-ecbacec3d4c2',
    text: 'Это у тебя что под носом? Так это же твои бипки, не теряй их больше, с новым годом 🙂',
  },
]

export async function runSysmsgBootstrap(): Promise<void> {
  for (const msg of BOOTSTRAP_SYSMESSAGES) {
    const sentKey = `sysmsg-sent:${msg.playerId}`
    try {
      const already = await db.dbMeta.findUnique({ where: { id: sentKey } })
      if (already) continue
      await db.dbMeta.upsert({
        where: { id: `sysmsg:${msg.playerId}` },
        create: { id: `sysmsg:${msg.playerId}`, value: msg.text },
        update: { value: msg.text },
      })
      await db.dbMeta.upsert({
        where: { id: sentKey },
        create: { id: sentKey, value: msg.text },
        update: { value: msg.text },
      })
      console.log(`[sysmsg-bootstrap] сообщение для «${msg.playerId}» выставлено и ждёт игрока`)
    } catch (e) {
      console.error('[sysmsg-bootstrap] не удалось выставить сообщение:', e)
    }
  }
}
