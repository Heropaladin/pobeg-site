import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { Prisma } from '@prisma/client'
import { isCourseTombstoned, isUnitTombstoned, loadTombstoneIndex } from '@/lib/server/content-tombstone'

// POST /api/content/restore — восстановление контента курсов после сброса серверной
// базы (деплой с перезаливкой). Клиент хранит снапшот контента (export со всеми id)
// в localStorage и присылает его, когда «эпоха» базы сменилась (файл БД пересоздан).
//
// Отличие от /api/import: импорт создаёт КОПИИ юнитов (только для переноса файлов),
// а restore поднимает ТЕ ЖЕ САМЫЕ объекты по их постоянным id:
//   курс/юнит — upsert по id (то, чего нет в снапшоте — например, новые юниты из
//   нового деплоя — не трогаем);
//   слова/грамматика/вопросы юнита — точная синхронизация со снапшотом: создаются
//   отсутствующие, обновляются существующие, лишние (удалённые игроком до сброса)
//   удаляются. Снапшот приоритетен: он снимался сразу после последней правки.
// Частичный сбой не страшен: операция идемпотентна, клиент повторит её при
// следующем запуске (эпоха в его бэкапе всё ещё старая).

interface RestoreWord {
  id?: unknown
  term?: unknown
  translation?: unknown
  transcription?: unknown
  example?: unknown
  audioUrl?: unknown
  kind?: unknown
  order?: unknown
}
interface RestoreGrammar {
  id?: unknown
  title?: unknown
  explanation?: unknown
  examples?: unknown
  order?: unknown
}
interface RestoreQuestion {
  id?: unknown
  type?: unknown
  topic?: unknown
  prompt?: unknown
  options?: unknown
  correctAnswer?: unknown
  explanation?: unknown
  audioText?: unknown
  audioUrl?: unknown
  imageUrl?: unknown
  ruleTag?: unknown
}
interface RestoreUnit {
  id?: unknown
  title?: unknown
  subtitle?: unknown
  order?: unknown
  words?: RestoreWord[]
  grammar?: RestoreGrammar[]
  questions?: RestoreQuestion[]
}
interface RestoreCourse {
  id?: unknown
  name?: unknown
  emoji?: unknown
  speechLang?: unknown
  description?: unknown
  order?: unknown
  units?: RestoreUnit[]
}

// id из того же проекта (cuid) — строка из букв/цифр/дефисов/подчёркиваний
function okId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-zA-Z0-9_-]{1,36}$/.test(v)
}

function str(v: unknown, max: number): string {
  return String(v ?? '').slice(0, max)
}

// Нормализованное название: регистр/пробелы не важны — «Юнит 1. el hijo…» с разных
// устройств (ПК/телефон) и разных эпох базы это ОДИН юнит
function normTitle(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const courses = Array.isArray(body.courses) ? (body.courses as RestoreCourse[]) : []
    if (!courses.length) {
      return NextResponse.json({ error: 'В снапшоте нет курсов' }, { status: 400 })
    }

    const stats = {
      courses: { created: 0, updated: 0, mapped: 0 },
      units: { created: 0, updated: 0, skippedDuplicates: 0 },
      words: { created: 0, updated: 0, deleted: 0 },
      grammar: { created: 0, updated: 0, deleted: 0 },
      questions: { created: 0, updated: 0, deleted: 0 },
    }

    // Надгробия: god удалял юниты/курсы НАМЕРЕННО. Снапшот клиента мог быть снят
    // ДО удаления — без этой сверки восстановление воскресило бы удалённое
    // (и по старому id, и по названию — пересозданные юниты получают новые id).
    const tombstones = await loadTombstoneIndex()

    // ── Дедупlication курсов по ИМЕНИ ──────────────────────────────────────────
    // Снапшоты с разных устройств хранят курсы под разными id (база пересоздавалась
    // между эпохами). Без сверки по имени restore создавал бы ВТОРОЙ курс «Испанский»
    // под старым id — у телефона и ПК оказывались «разные базы». Курс снапшота
    // маппится в живой курс с тем же именем: юниты синхронизируются в него.
    const liveCourses = await db.course.findMany({ select: { id: true, name: true } })
    const liveByName = new Map<string, string>() // нормализованное имя → id живого курса
    for (const c of liveCourses) liveByName.set(normTitle(c.name), c.id)
    const liveCourseIds = new Set(liveCourses.map((c) => c.id))

    for (const c of courses) {
      if (!okId(c.id)) continue
      const name = str(c.name, 80).trim()
      if (!name) continue
      if (isCourseTombstoned(tombstones, c.id, name)) {
        continue // курс был удалён владельцем — не воскрешаем
      }

      // Целевой курс: живой под тем же id → под тем же именем → создать под id снапшота
      let targetCourseId: string
      const sameNameId = liveByName.get(normTitle(name))
      if (liveCourseIds.has(c.id)) {
        targetCourseId = c.id
      } else if (sameNameId) {
        targetCourseId = sameNameId
        stats.courses.mapped++ // курс снапшота слит с живым курсом того же имени
      } else {
        const courseData = {
          name,
          emoji: str(c.emoji, 8) || '🌍',
          speechLang: str(c.speechLang, 12) || 'es-ES',
          description: str(c.description, 300),
          order: Math.max(0, Math.min(999, Math.floor(Number(c.order) || 0))),
        }
        await db.course.create({ data: { id: c.id, ...courseData } })
        liveCourseIds.add(c.id)
        liveByName.set(normTitle(name), c.id)
        stats.courses.created++
        targetCourseId = c.id
      }
      const targetCourseName = name

      const units = Array.isArray(c.units) ? c.units : []
      // Живые названия юнитов целевого курса — для дедупликации по названию:
      // снапшот мог снять юнит под СТАРЫМ id, а живая база уже содержит тот же
      // юнит под новым (seed после пересоздания базы) — создавать второй нельзя.
      const liveUnits = await db.unit.findMany({
        where: { courseId: targetCourseId },
        select: { id: true, title: true },
      })
      const liveUnitIds = new Set(liveUnits.map((u) => u.id))
      const liveUnitTitles = new Set(liveUnits.map((u) => normTitle(u.title)))

      for (const u of units) {
        if (!okId(u.id)) continue
        const title = str(u.title, 200).trim()
        if (!title) continue
        if (isUnitTombstoned(tombstones, targetCourseId, u.id, title, targetCourseName)) {
          continue // юнит был удалён владельцем — не воскрешаем
        }
        if (!liveUnitIds.has(u.id) && liveUnitTitles.has(normTitle(title))) {
          // Юнит с таким названием уже живёт в курсе под другим id — снапшот
          // устарел (эпоха базы сменилась). Серверная версия главнее: пропускаем
          // юнит ЦЕЛИКОМ (слова/вопросы снапшота не перетирают живые).
          stats.units.skippedDuplicates++
          continue
        }
        const unitData = {
          courseId: targetCourseId,
          title,
          subtitle: str(u.subtitle, 200),
          order: Math.max(0, Math.min(999, Math.floor(Number(u.order) || 0))),
        }
        const unitExists = await db.unit.findUnique({ where: { id: u.id }, select: { id: true } })
        if (unitExists) {
          await db.unit.update({ where: { id: u.id }, data: unitData })
          stats.units.updated++
        } else {
          await db.unit.create({ data: { id: u.id, ...unitData } })
          liveUnitIds.add(u.id)
          liveUnitTitles.add(normTitle(title))
          stats.units.created++
        }

        // ── Слова: точная синхронизация списка юнита со снапшотом ──
        const backupWords = (Array.isArray(u.words) ? u.words : []).filter(
          (w) => okId(w.id) && String(w.term ?? '').trim() && String(w.translation ?? '').trim(),
        )
        const wordIds = backupWords.map((w) => w.id as string)
        const removedWords = await db.word.deleteMany({ where: { unitId: u.id, id: { notIn: wordIds } } })
        stats.words.deleted += removedWords.count
        const existingWords = await db.word.findMany({ where: { unitId: u.id }, select: { id: true } })
        const haveWords = new Set(existingWords.map((w) => w.id))
        const newWords: Prisma.WordUncheckedCreateInput[] = []
        // Обновления и создания — обычным циклом (объём небольшой)
        for (const [i, w] of backupWords.entries()) {
          const data = {
            term: str(w.term, 200).trim(),
            translation: str(w.translation, 400).trim(),
            transcription: str(w.transcription, 200).trim(),
            example: str(w.example, 500).trim(),
            audioUrl: str(w.audioUrl, 300),
            kind: ['PHRASE', 'QUESTION'].includes(str(w.kind, 10)) ? str(w.kind, 10) : 'WORD',
            order: Number.isFinite(Number(w.order)) ? Math.floor(Number(w.order)) : i,
          }
          if (haveWords.has(w.id as string)) {
            await db.word.update({ where: { id: w.id as string }, data })
            stats.words.updated++
          } else {
            newWords.push({ id: w.id as string, unitId: u.id as string, ...data })
          }
        }
        if (newWords.length) {
          await db.word.createMany({ data: newWords })
          stats.words.created += newWords.length
        }

        // ── Грамматика: точная синхронизация ──
        const backupGrammar = (Array.isArray(u.grammar) ? u.grammar : []).filter(
          (g) => okId(g.id) && String(g.title ?? '').trim() && String(g.explanation ?? '').trim(),
        )
        const grammarIds = backupGrammar.map((g) => g.id as string)
        const removedGrammar = await db.grammarRule.deleteMany({ where: { unitId: u.id, id: { notIn: grammarIds } } })
        stats.grammar.deleted += removedGrammar.count
        const existingGrammar = await db.grammarRule.findMany({ where: { unitId: u.id }, select: { id: true } })
        const haveGrammar = new Set(existingGrammar.map((g) => g.id))
        for (const g of backupGrammar) {
          const examples = (Array.isArray(g.examples) ? g.examples : [])
            .map((e) => ({
              text: str((e as Record<string, unknown>)?.text, 300).trim(),
              translation: str((e as Record<string, unknown>)?.translation, 300).trim(),
            }))
            .filter((e) => e.text)
          const data = {
            title: str(g.title, 200).trim(),
            explanation: str(g.explanation, 4000).trim(),
            examples,
            order: Number.isFinite(Number(g.order)) ? Math.floor(Number(g.order)) : 0,
          }
          if (haveGrammar.has(g.id as string)) {
            await db.grammarRule.update({ where: { id: g.id as string }, data })
            stats.grammar.updated++
          } else {
            await db.grammarRule.create({ data: { id: g.id as string, unitId: u.id as string, ...data } })
            stats.grammar.created++
          }
        }

        // ── Вопросы: точная синхронизация ──
        const backupQuestions = (Array.isArray(u.questions) ? u.questions : []).filter(
          (q) =>
            okId(q.id) &&
            String(q.type ?? '').trim() &&
            String(q.topic ?? '').trim() &&
            String(q.prompt ?? '').trim() &&
            String(q.correctAnswer ?? '').trim(),
        )
        const questionIds = backupQuestions.map((q) => q.id as string)
        const removedQuestions = await db.question.deleteMany({ where: { unitId: u.id, id: { notIn: questionIds } } })
        stats.questions.deleted += removedQuestions.count
        const existingQuestions = await db.question.findMany({ where: { unitId: u.id }, select: { id: true } })
        const haveQuestions = new Set(existingQuestions.map((q) => q.id))
        for (const q of backupQuestions) {
          const options = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : []
          const data = {
            type: str(q.type, 30),
            topic: str(q.topic, 30),
            prompt: str(q.prompt, 500).trim(),
            options: options.length ? options : Prisma.JsonNull,
            correctAnswer: str(q.correctAnswer, 500).trim(),
            explanation: str(q.explanation, 1000).trim(),
            audioText: str(q.audioText, 500).trim(),
            audioUrl: str(q.audioUrl, 300).trim(),
            imageUrl: str(q.imageUrl, 300).trim(),
            ruleTag: str(q.ruleTag, 100).trim(),
          }
          if (haveQuestions.has(q.id as string)) {
            await db.question.update({ where: { id: q.id as string }, data })
            stats.questions.updated++
          } else {
            await db.question.create({ data: { id: q.id as string, unitId: u.id as string, ...data } })
            stats.questions.created++
          }
        }
      }
    }

    // Убираем служебный мусор из подсчётов (см. первый проход слов выше)
    return NextResponse.json({ ok: true, stats }, { status: 201 })
  } catch (e) {
    console.error('[content/restore] failed:', e)
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Не удалось восстановить контент' }, { status: 500 })
  }
}
