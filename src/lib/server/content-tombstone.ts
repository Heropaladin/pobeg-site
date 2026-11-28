import { db } from '@/lib/db'

// ─── Надгробия удалённого контента (юниты/курсы) ─────────────────────────────
// god-редактор удаляет юниты НАМЕРЕННО. Но контент живёт в трёх местах сразу:
// серверная БД, клиентский снапшот в localStorage и зеркала/бэкапы копий БД.
// При смене «эпохи» базы клиент восстанавливает свой снапшот по постоянным id
// и без сверки воскресил бы удалённое. Надгробие — запрет на воскрешение:
// объект матчится по id ИЛИ по паре (курс + название), ведь пересозданные
// юниты (seed/restore) получают новые id при том же названии.

// Записать надгробие удалённого юнита (before: строка юнита ещё существует).
export async function recordUnitTombstone(unit: { id: string; courseId: string; title: string }): Promise<void> {
  try {
    await db.contentTombstone.create({
      data: { kind: 'unit', courseId: unit.courseId, unitId: unit.id, title: unit.title },
    })
  } catch {
    // повторная запись того же удаления — не критично
  }
}

// Записать надгробия курса и всех его юнитов (before: курс ещё существует).
export async function recordCourseTombstone(course: {
  id: string
  name: string
  units: { id: string; title: string }[]
}): Promise<void> {
  try {
    await db.contentTombstone.create({ data: { kind: 'course', courseId: course.id, title: course.name } })
    for (const u of course.units) {
      await db.contentTombstone.create({
        data: { kind: 'unit', courseId: course.id, unitId: u.id, title: u.title },
      })
    }
  } catch {
    // повторная запись — не критично
  }
}

// Строчные названия для матчинга: регистр/пробелы по краям не важны
function normTitle(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export interface TombstoneIndex {
  unitIds: Set<string>
  unitKeys: Set<string> // `${courseId}|${нормализованное название}`
  courseIds: Set<string>
  courseKeys: Set<string>
}

// Одним запросом строим индекс надгробий — для фильтрации снапшота клиента
// или копии БД (слияние персистентности) без сотни отдельных запросов.
export async function loadTombstoneIndex(): Promise<TombstoneIndex> {
  const rows = await db.contentTombstone.findMany().catch(() => [])
  const idx: TombstoneIndex = {
    unitIds: new Set(),
    unitKeys: new Set(),
    courseIds: new Set(),
    courseKeys: new Set(),
  }
  for (const r of rows) {
    if (r.kind === 'course') {
      idx.courseIds.add(r.courseId)
      idx.courseKeys.add(normTitle(r.title))
    } else {
      if (r.unitId) idx.unitIds.add(r.unitId)
      idx.unitKeys.add(`${r.courseId}|${normTitle(r.title)}`)
    }
  }
  return idx
}

// Удалён ли юнит: по id или по (курс + название в момент удаления)
export function isUnitTombstoned(idx: TombstoneIndex, courseId: string, unitId: string, title: string): boolean {
  if (idx.unitIds.has(unitId)) return true
  return idx.unitKeys.has(`${courseId}|${normTitle(title)}`)
}

// Удалён ли курс: по id или по названию
export function isCourseTombstoned(idx: TombstoneIndex, courseId: string, name: string): boolean {
  if (idx.courseIds.has(courseId)) return true
  return idx.courseKeys.has(normTitle(name))
}
