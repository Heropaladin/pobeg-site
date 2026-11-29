/**
 * Разовое удаление «лишних» юнитов 9-12 английского (владелец их НЕ заказывал:
 * прошлый сеанс вставил их сам при чистке испанского).
 *
 * Каждый юнит получает НАДГРОБИЕ (ContentTombstone) ДО удаления:
 *   • seed больше не включает юниты 9-12 (prisma/seed.ts правлен);
 *   • надгробие не даст зеркалам/бэкапам/копиям БД воскресить удалённое
 *     (db-persistence.ts фильтрует слияние по tombstone);
 *   • матчинг по имени курса «Английский» + названию юнита переживает
 *     пересоздание базы (id курсов меняются между эпохами, имя — нет).
 *
 * Запуск: cd /home/z/my-project && bun run prisma/remove-english-units-9-12.ts
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const EXTRA_TITLES = [
  'Юнит 9. was/were',
  'Юнит 10. worked/got/went etc. (past simple)',
  'Юнит 11. I didn’t … / Did you … ? (past simple negative and questions)',
  'Юнит 12. I was doing (past continuous)',
];

function normTitle(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

async function main(): Promise<void> {
  const course = await prisma.course.findFirst({ where: { name: 'Английский' } });
  if (!course) {
    console.log('Курс «Английский» не найден — удалять нечего');
    return;
  }

  const units = await prisma.unit.findMany({
    where: { courseId: course.id },
    select: { id: true, title: true },
  });
  const targets = units.filter((u) => EXTRA_TITLES.some((t) => normTitle(t) === normTitle(u.title)));
  // Запасной матчинг: любой юнит с префиксом «Юнит 9./10./11./12.» — на случай
  // расхождения типографских кавычек/пробелов с сид-файлом
  const byPrefix = units.filter((u) => /^юнит\s*(9|10|11|12)\./i.test(String(u.title ?? '').trim()));
  const all = [...new Map([...targets, ...byPrefix].map((u) => [u.id, u])).values()];

  if (all.length === 0) {
    console.log('Юниты 9-12 в английском не найдены — уже удалены');
    return;
  }

  const existing = new Set(
    (await prisma.contentTombstone.findMany({ select: { unitId: true, title: true } })).map(
      (t) => `${t.unitId}|${normTitle(t.title)}`,
    ),
  );

  for (const u of all) {
    const key = `${u.id}|${normTitle(u.title)}`;
    if (!existing.has(key)) {
      await prisma.contentTombstone.create({
        data: { kind: 'unit', courseId: course.id, courseName: course.name, unitId: u.id, title: u.title },
      });
    }
    await prisma.unit.delete({ where: { id: u.id } }).catch((e) => {
      console.warn(`   юнит ${u.id} не удалён (уже нет?):`, e instanceof Error ? e.message : e);
    });
    console.log(`🪦 Удалён с надгробием: ${u.title} (${u.id})`);
  }

  const [left] = await Promise.all([prisma.unit.count({ where: { courseId: course.id } })]);
  console.log(`\nГотово. В английском осталось юнитов: ${left}`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('❌ Ошибка удаления:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
