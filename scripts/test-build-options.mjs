// Тест новой buildOptions/mergePool из galinki-trainer.tsx (копия логики)
function buildOptions(correct, pool) {
  const norm = (s) => s.trim().toLowerCase()
  const seen = new Set([norm(correct)])
  const candidates = []
  for (const p of pool) {
    const t = p.translation.trim()
    const key = norm(t)
    if (!t || seen.has(key)) continue
    seen.add(key)
    candidates.push(t)
  }
  const isSentence = (s) => /\s/.test(s.trim())
  const hasDigit = (s) => /\d/.test(s)
  const endsPunct = (s) => /[?!.…]$/.test(s.trim())
  const correctLen = correct.trim().length
  const correctSentence = isSentence(correct)
  const correctDigit = hasDigit(correct)
  const correctPunct = endsPunct(correct)
  const similarity = (t) => {
    let s = 0
    if (isSentence(t) === correctSentence) s += 4
    const ratio = t.length / Math.max(4, correctLen)
    if (ratio >= 0.35 && ratio <= 2.8) s += 2
    if (hasDigit(t) === correctDigit) s += 2
    if (endsPunct(t) === correctPunct) s += 1
    return s + Math.random() * 1.5
  }
  candidates.sort((a, b) => similarity(b) - similarity(a))
  const distractors = candidates.slice(0, 3)
  const all = [{ translation: correct, correct: true }, ...distractors.map((t) => ({ translation: t, correct: false }))]
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all
}
function mergePool(base, extra) {
  const seen = new Set(base.map((p) => p.translation.trim().toLowerCase()))
  const merged = [...base]
  for (const p of extra) {
    const key = p.translation.trim().toLowerCase()
    if (!p.translation.trim() || seen.has(key)) continue
    seen.add(key)
    merged.push(p)
  }
  return merged
}

// Данные как в видео: блок юнита из 3 слов + пул словаря курса (английский курс)
const deckWords = [
  { id: 'w1', translation: 'У Эми нет работы.' },
  { id: 'w2', translation: 'Дедушка Анны умер, когда ему было 90 лет.' },
  { id: 'w3', translation: 'яблоко' },
]
const coursePool = [
  { id: 'c1', translation: 'Мне холодно.' },
  { id: 'c2', translation: 'Стив болен.' },
  { id: 'c3', translation: 'Он в постели.' },
  { id: 'c4', translation: 'Десять часов.' },
  { id: 'c5', translation: 'Ты опять опоздал.' },
  { id: 'c6', translation: 'Я устал, но не голоден.' },
  { id: 'c7', translation: 'Сегодня солнечно, но не тепло.' },
  { id: 'c8', translation: 'Это очень мило с твоей стороны.' },
  { id: 'c9', translation: 'Смотри! Вон Крис.' },
  { id: 'c10', translation: 'Вот твой ключ.' },
  { id: 'c11', translation: 'Я интересуюсь искусством.' },
  { id: 'c12', translation: 'Я боюсь собак.' },
  { id: 'c13', translation: 'книга' },
  { id: 'c14', translation: 'стол' },
]

const pool = mergePool(deckWords, coursePool)
console.log('Размер пула:', pool.length, '(колода 3 + курс ' + coursePool.length + ')')

let ok4 = 0, badApple = 0
for (let run = 0; run < 300; run++) {
  const opts = buildOptions('Дедушка Анны умер, когда ему было 90 лет.', pool)
  if (opts.length === 4) ok4++
  if (opts.some((o) => o.translation === 'яблоко' && !o.correct)) badApple++
}
console.log('Вариантов = 4 в', ok4, 'из 300 показов')
console.log('«яблоко» как дистрактор у вопроса про 90 лет:', badApple, 'из 300 (раньше — почти всегда)')

// Проверка самого плохого случая: в вопросе «У Эми нет работы» при пуле только из колоды
const offline = buildOptions('У Эми нет работы.', deckWords)
console.log('Оффлайн (3 слова в колоде): вариантов =', offline.length, '— деградация мягкая')

// Цифры: у «90 лет» дистракторы с цифрами тоже цифры (или хотя бы не «яблоко»)
const withDigits = []
for (let run = 0; run < 200; run++) {
  const opts = buildOptions('Дедушка Анны умер, когда ему было 90 лет.', pool)
  const ds = opts.filter((o) => !o.correct).map((o) => o.translation)
  withDigits.push(ds)
}
const sample = withDigits.slice(0, 5)
for (const ds of sample) console.log('  дистракторы:', JSON.stringify(ds))
