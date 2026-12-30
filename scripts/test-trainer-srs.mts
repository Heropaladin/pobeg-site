// ─── Тесты SRS-механики тренажёров (bun scripts/test-trainer-srs.mts) ─────────
// Проверяем: таблицу уровней, лимит новичков (5), кулдауны, взвешенный выбор,
// защиту от повтора подряд и от пустого списка, учёт ответов, localStorage.

import {
  SRS_LEVEL_TABLE,
  SRS_MAX_NEWBIES,
  applySrsMistake,
  applySrsSkip,
  applySrsSuccess,
  loadSrsProgress,
  pickSrsItem,
  saveSrsProgress,
  srsEntryOf,
  syncSrsUnlocks,
  tickSrsCooldowns,
  type SrsProgress,
} from '../src/lib/trainer-srs.ts'

let failed = 0
function check(name: string, cond: boolean, extra = '') {
  if (cond) {
    console.log(`  ok  ${name}`)
  } else {
    failed++
    console.error(`FAIL  ${name}${extra ? ` — ${extra}` : ''}`)
  }
}

// Детерминированный ГПСЧ
function makeRng(seed = 987654321) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function makePool(n: number) {
  return Array.from({ length: n }, (_, i) => ({ key: `it_${String(i).padStart(2, '0')}` }))
}

// ── 1. Таблица уровней ──
console.log('1. Таблица уровней')
check('5 уровней', SRS_LEVEL_TABLE.length === 5)
check('веса 50/25/10/3/1', SRS_LEVEL_TABLE.map((l) => l.weight).join(',') === '50,25,10,3,1')
check('кулдауны 2/6/15/35/70', SRS_LEVEL_TABLE.map((l) => l.cooldown).join(',') === '2,6,15,35,70')

// ── 2. Лимит новичков ──
console.log('2. Лимит новичков (5)')
const pool10 = makePool(10)
let p: SrsProgress = syncSrsUnlocks({}, pool10.map((x) => x.key))
const unlockedIds = pool10.filter((x) => srsEntryOf(p, x.key).isUnlocked).map((x) => x.key)
check('разблокировано ровно 5', unlockedIds.length === SRS_MAX_NEWBIES, `got ${unlockedIds.length}`)
check('разблокированы первые по порядку', unlockedIds.join(',') === pool10.slice(0, 5).map((x) => x.key).join(','))
check('остальные в очереди', pool10.slice(5).every((x) => !srsEntryOf(p, x.key).isUnlocked))

// Перевод карточки с 0 на 1 открывает следующую
p = applySrsSuccess(p, 'it_00', () => 0.5) // it_00: 0 → 1
p = syncSrsUnlocks(p, pool10.map((x) => x.key))
const nowNewbies = pool10.filter((x) => {
  const e = srsEntryOf(p, x.key)
  return e.isUnlocked && e.level === 0
})
check('после успеха открылся следующий новичок', srsEntryOf(p, 'it_05').isUnlocked, JSON.stringify(srsEntryOf(p, 'it_05')))
check('новичков снова ≤ 5', nowNewbies.length === SRS_MAX_NEWBIES, `got ${nowNewbies.length}`)

// ── 3. Учёт ответов ──
console.log('3. Учёт ответов')
let q: SrsProgress = {}
q = applySrsSuccess(q, 'a', () => 0.5)
check('успех: уровень 0 → 1', srsEntryOf(q, 'a').level === 1)
check('успех: кулдаун = таблице L1', srsEntryOf(q, 'a').cooldown === SRS_LEVEL_TABLE[1].cooldown)
for (let i = 0; i < 5; i++) q = applySrsSuccess(q, 'a', () => 0.5)
check('успех: потолок уровня 4', srsEntryOf(q, 'a').level === 4)
check('успех: кулдаун L4 = 70', srsEntryOf(q, 'a').cooldown === 70)

let r: SrsProgress = {}
r = applySrsSuccess(r, 'b', () => 0.5)
r = applySrsSuccess(r, 'b', () => 0.5) // уровень 2
r = applySrsMistake(r, 'b', () => 0.5)
check('ошибка на L2: сброс в 0', srsEntryOf(r, 'b').level === 0)
check('ошибка: кулдаун = таблице L0', srsEntryOf(r, 'b').cooldown === SRS_LEVEL_TABLE[0].cooldown)
r = applySrsSuccess(r, 'b', () => 0.5)
r = applySrsSuccess(r, 'b', () => 0.5)
r = applySrsSuccess(r, 'b', () => 0.5) // уровень 3
r = applySrsMistake(r, 'b', () => 0.5)
check('ошибка на L3: понижение до 1', srsEntryOf(r, 'b').level === 1)
check('ошибка на L4: понижение до 1', (() => {
  let s: SrsProgress = {}
  for (let i = 0; i < 4; i++) s = applySrsSuccess(s, 'c', () => 0.5)
  s = applySrsMistake(s, 'c', () => 0.5)
  return srsEntryOf(s, 'c').level === 1
})())

const before = srsEntryOf(q, 'a')
q = applySrsSkip(q, 'a')
check('пропуск: уровень не меняется', srsEntryOf(q, 'a').level === before.level)
check('пропуск: кулдаун 2', srsEntryOf(q, 'a').cooldown === 2)

// Разброс ±1 присутствует
const spreads = new Set<number>()
for (let i = 0; i < 60; i++) {
  const s = applySrsSuccess({}, 'x', makeRng(i * 7 + 1))
  spreads.add(srsEntryOf(s, 'x').cooldown - SRS_LEVEL_TABLE[1].cooldown)
}
check('разброс кулдауна в пределах ±1', [...spreads].every((d) => d >= -1 && d <= 1), [...spreads].join(','))

// ── 4. Кулдауны: ход ──
console.log('4. Кулдауны')
let t: SrsProgress = { e1: { level: 1, cooldown: 2, isUnlocked: true }, e2: { level: 0, cooldown: 0, isUnlocked: true } }
t = tickSrsCooldowns(t, ['e1', 'e2'])
check('кулдаун 2 → 1 за ход', srsEntryOf(t, 'e1').cooldown === 1)
check('кулдаун 0 не уходит в минус', srsEntryOf(t, 'e2').cooldown === 0)
t = tickSrsCooldowns(t, ['e1', 'e2'])
check('кулдаун 1 → 0 за ход', srsEntryOf(t, 'e1').cooldown === 0)

// ── 5. Выбор следующего элемента ──
console.log('5. Выбор (pickSrsItem)')
const pool3 = makePool(3)
// Заблокированные не выбираются, пока есть разблокированные
{
  const prog: SrsProgress = { it_00: { level: 0, cooldown: 0, isUnlocked: true }, it_01: { level: 0, cooldown: 0, isUnlocked: false }, it_02: { level: 0, cooldown: 0, isUnlocked: false } }
  const picks = new Set<string>()
  for (let i = 0; i < 50; i++) picks.add(pickSrsItem(pool3, prog, null, makeRng(i + 1))!.key)
  check('выбирается только разблокированный', [...picks].every((k) => k === 'it_00'), [...picks].join(','))
}
// Не повторяет подряд
{
  let last: string | null = null
  let noRepeat = true
  const prog: SrsProgress = {}
  for (const x of pool3) prog[x.key] = { level: 0, cooldown: 0, isUnlocked: true }
  for (let i = 0; i < 100; i++) {
    const it = pickSrsItem(pool3, prog, last, makeRng(i * 13 + 7))
    if (!it || it.key === last) noRepeat = false
    last = it!.key
  }
  check('один и тот же элемент не выпадает два раза подряд', noRepeat)
}
// Защита от пустого списка: все на кулдауне → минимальный кулдаун
{
  const prog: SrsProgress = {
    it_00: { level: 0, cooldown: 5, isUnlocked: true },
    it_01: { level: 0, cooldown: 3, isUnlocked: true },
    it_02: { level: 0, cooldown: 9, isUnlocked: true },
  }
  const it = pickSrsItem(pool3, prog, null, makeRng(1))
  check('все на кулдауне → минимальный кулдаун', it?.key === 'it_01', `got ${it?.key}`)
}
// Защита от пустого списка + исключение последнего показанного
{
  const prog: SrsProgress = {
    it_00: { level: 0, cooldown: 2, isUnlocked: true },
    it_01: { level: 0, cooldown: 3, isUnlocked: true },
    it_02: { level: 0, cooldown: 9, isUnlocked: true },
  }
  const it = pickSrsItem(pool3, prog, 'it_01', makeRng(1))
  check('фолбэк исключает только что показанный', it?.key === 'it_00', `got ${it?.key}`)
}
// Пул из одного элемента — показываем его, даже если показан только что
{
  const prog: SrsProgress = { solo: { level: 0, cooldown: 4, isUnlocked: true } }
  const it = pickSrsItem([{ key: 'solo' }], prog, 'solo', makeRng(1))
  check('пул из одного элемента не застревает', it?.key === 'solo')
}
// Взвешенный выбор: L0 vs L4 → L0 overwhelmingly чаще
{
  const poolW = [{ key: 'weak' }, { key: 'strong' }]
  const prog: SrsProgress = {
    weak: { level: 0, cooldown: 0, isUnlocked: true },
    strong: { level: 4, cooldown: 0, isUnlocked: true },
  }
  const rng = makeRng(42)
  let weakCount = 0
  for (let i = 0; i < 1000; i++) {
    const it = pickSrsItem(poolW, prog, null, rng)
    if (it!.key === 'weak') weakCount++
  }
  check('вес L0 против L4: ~98% у слабого', weakCount > 950, `weak ${weakCount}/1000`)
}

// ── 6. Симуляция 300 раундов: инварианты ──
console.log('6. Симуляция тренировки')
{
  const pool = makePool(20)
  const keys = pool.map((x) => x.key)
  let prog: SrsProgress = {}
  let last: string | null = null
  const rng = makeRng(12345)
  let ok = true
  let unlockedEnd = 0
  let gateViolated = false
  for (let round = 0; round < 300; round++) {
    const newbiesBefore = keys.filter((k) => {
      const e = srsEntryOf(prog, k)
      return e.isUnlocked && e.level === 0
    }).length
    prog = tickSrsCooldowns(prog, keys)
    prog = syncSrsUnlocks(prog, keys)
    const newbiesAfter = keys.filter((k) => {
      const e = srsEntryOf(prog, k)
      return e.isUnlocked && e.level === 0
    }).length
    // Лимит — это ЗАДВИЖКА разблокировки: если новичков уже ≥ 5, sync ничего
    // не добавляет. Выше 5 счёт может подняться только «регрессом» (ошибка
    // на элементе уровня 1–2 возвращает его в новички) — такое не блокируем,
    // изученное не замками.
    if (newbiesBefore >= SRS_MAX_NEWBIES && newbiesAfter > newbiesBefore) gateViolated = true
    const item = pickSrsItem(pool, prog, last, rng)
    if (!item) {
      ok = false
      break
    }
    if (item.key === last) ok = false
    const e = srsEntryOf(prog, item.key)
    if (!e.isUnlocked) ok = false
    // Основной путь берёт cooldown === 0; фолбэк (все на кулдауне, или единственный
    // «свежий» только что показан) — минимальный кулдаун без последнего показанного
    const hasZero = keys.some((k) => {
      if (k === last) return false
      const s = srsEntryOf(prog, k)
      return s.isUnlocked && s.cooldown === 0
    })
    if (hasZero && e.cooldown !== 0) ok = false
    const good = rng() < 0.7
    prog = good ? applySrsSuccess(prog, item.key, rng) : applySrsMistake(prog, item.key, rng)
    last = item.key
  }
  unlockedEnd = keys.filter((k) => srsEntryOf(prog, k).isUnlocked).length
  check('инварианты 300 раундов (без повторов, без заблокированных, кулдауны уважаются)', ok)
  check('задвижка: при ≥5 новичках ничего не разблокируется', !gateViolated)
  check('прогресс открывает новые элементы', unlockedEnd > SRS_MAX_NEWBIES, `unlocked ${unlockedEnd}`)
  const levels = keys.map((k) => srsEntryOf(prog, k).level)
  check('часть элементов доучивается до высоких уровней', levels.some((l) => l >= 3), levels.join(','))
}

// ── 7. localStorage ──
console.log('7. localStorage')
{
  const store = new Map<string, string>()
  const stub = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = stub
  // В bun нет window — направляем его на globalThis, как ждёт библиотека
  ;(globalThis as unknown as { window: unknown }).window = globalThis
  const prog: SrsProgress = {
    'h:え': { level: 2, cooldown: 3, isUnlocked: true },
    'k:エ': { level: 0, cooldown: 0, isUnlocked: false },
  }
  saveSrsProgress(prog)
  const back = loadSrsProgress()
  check('запись и чтение roundtrip', JSON.stringify(back) === JSON.stringify(prog), JSON.stringify(back))
  store.set('trainer_srs_progress', '{битый json')
  check('битый JSON → пустой прогресс', Object.keys(loadSrsProgress()).length === 0)
  store.set('trainer_srs_progress', JSON.stringify({ bad: { level: 99, cooldown: -5, isUnlocked: 'yes' } }))
  const fixed = loadSrsProgress()
  check('мусорные значения нормализуются', fixed.bad.level === 4 && fixed.bad.cooldown === 0 && fixed.bad.isUnlocked === false, JSON.stringify(fixed.bad))
}

console.log(failed === 0 ? '\nВсе тесты SRS прошли' : `\nПРОВАЛЕНО: ${failed}`)
process.exit(failed === 0 ? 0 : 1)
