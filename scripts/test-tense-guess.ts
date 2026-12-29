// Проверка автоперевода на примерах со скриншотов пользователя
import { guessEnglish } from '../src/lib/tense-guess'

const cases: Array<[string, string, string]> = [
  ['я пью кофе каждое утро', 'present_simple', 'affirmative'],
  ['Я пью кофе каждое утро', 'present_simple', 'affirmative'],
  ['она не работает по субботам', 'present_simple', 'negative'],
  ['Она не работает по субботам', 'present_simple', 'negative'],
  ['я работаю', 'present_continuous', 'affirmative'],
  ['они работали вчера', 'past_simple', 'affirmative'],
]

for (const [ru, tense, type] of cases) {
  const r = guessEnglish(ru, tense as never, type as never)
  console.log(`"${ru}" [${tense}/${type}] ->`, r.ok ? r.en : '(не распознано)')
}
