// Пересоздание юнита 1 английского курса по учебнику (Murphy, Unit 1 «am/is/are»).
// Запуск: bun scripts/seed-english-unit.ts
// Удаляет прежние юниты курса «Английский» (вместе с вопросами/словами/правилами — cascade)
// и создаёт юнит 1: вокабуляр из фраз учебника, грамматика am/is/are, задания по темам.
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const COURSE_NAME = 'Английский'
const BAKERY_IMAGE = '/images/gallina-bakery.png'

// kind: 'PHRASE' — фраза-карточка вокабуляра (в тест слов не попадает: в юните 1 слов-теста нет)
const WORDS = [
  { term: "I'm interested in art.", translation: 'Я интересуюсь искусством.', kind: 'PHRASE' },
  { term: "I'm scared of dogs.", translation: 'Я боюсь собак.', kind: 'PHRASE' },
  { term: "I'm cold.", translation: 'Мне холодно.', kind: 'PHRASE' },
  { term: 'Steve is ill.', translation: 'Стив болен.', kind: 'PHRASE' },
  { term: "He's in bed.", translation: 'Он в постели.', kind: 'PHRASE' },
  { term: "It's ten o'clock.", translation: 'Десять часов.', kind: 'PHRASE' },
  { term: "You're late again.", translation: 'Ты опять опоздал.', kind: 'PHRASE' },
  { term: "I'm tired, but I'm not hungry.", translation: 'Я устал, но не голоден.', kind: 'PHRASE' },
  { term: "It's sunny today, but it isn't warm.", translation: 'Сегодня солнечно, но не тепло.', kind: 'PHRASE' },
  { term: "That's very kind of you.", translation: 'Это очень мило с твоей стороны.', kind: 'PHRASE' },
  { term: "Look! There's Chris.", translation: 'Смотри! Вон Крис.', kind: 'PHRASE' },
  { term: "Here's your key.", translation: 'Вот твой ключ.', kind: 'PHRASE' },
]

const GRAMMAR = [
  {
    title: 'am / is / are — утвердительные предложения',
    explanation:
      "I am (I'm), he/she/it is (he's/she's/it's), we/you/they are (we're/you're/they're). В разговорной речи почти всегда используется краткая форма: I'm cold. She's ill.",
    examples: [
      { text: "I'm cold.", translation: 'Мне холодно.' },
      { text: "She's ill.", translation: 'Она больна.' },
      { text: "They're late.", translation: 'Они опоздали.' },
    ],
  },
  {
    title: 'Отрицания и вопросы с am/is/are',
    explanation:
      "Отрицание: I am not (I'm not), he/she/it is not (isn't), we/you/they are not (aren't). Вопрос: Am I…? Is he…? Are they…? Краткие ответы: Yes, I am. / No, he isn't.",
    examples: [
      { text: "I'm not hungry.", translation: 'Я не голоден.' },
      { text: "It isn't warm today.", translation: 'Сегодня не тепло.' },
      { text: 'Is Steve ill?', translation: 'Стив болен?' },
    ],
  },
]

const EXPLAIN = "Краткая и полная форма равнозначны: I'm = I am, isn't = is not. Пунктуация не влияет на проверку."

const QUESTIONS: {
  type: string
  topic: string
  prompt: string
  options?: string[]
  correctAnswer: string
  explanation?: string
  audioText?: string
  imageUrl?: string
}[] = [
  // ─── Вокабуляр: перевод RU → EN (по фразам учебника) ───
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи на английский: Мне холодно.', correctAnswer: "I'm cold|I am cold", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Я боюсь собак.', correctAnswer: "I'm scared of dogs|I am scared of dogs", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Я интересуюсь искусством.', correctAnswer: "I'm interested in art|I am interested in art", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Стив болен.', correctAnswer: 'Steve is ill', explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Он в постели.', correctAnswer: "He's in bed|He is in bed", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Десять часов.', correctAnswer: "It's ten o'clock|It is ten o'clock", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Ты опять опоздал.', correctAnswer: "You're late again|You are late again", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Я устал, но не голоден.', correctAnswer: "I'm tired, but I'm not hungry|I am tired but I am not hungry", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Сегодня солнечно, но не тепло.', correctAnswer: "It's sunny today, but it isn't warm|It is sunny today but it is not warm", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Это очень мило с твоей стороны.', correctAnswer: "That's very kind of you|That is very kind of you", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Смотри! Вон Крис.', correctAnswer: "Look! There's Chris|Look there is Chris", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'VOCABULARY', prompt: 'Переведи: Вот твой ключ.', correctAnswer: "Here's your key|Here is your key", explanation: EXPLAIN },

  // ─── Вокабуляр: выбор перевода EN → RU ───
  {
    type: 'MULTIPLE_CHOICE',
    topic: 'VOCABULARY',
    prompt: "Как переводится I'm scared of dogs?",
    options: ['Я боюсь собак.', 'Я завожу собак.', 'Мне нравятся собаки.', 'У меня нет собаки.'],
    correctAnswer: 'Я боюсь собак.',
    explanation: "scared of — «бояться»: I'm scared of dogs — Я боюсь собак.",
  },
  {
    type: 'MULTIPLE_CHOICE',
    topic: 'VOCABULARY',
    prompt: "Как переводится It's sunny today, but it isn't warm?",
    options: ['Сегодня солнечно, но не тепло.', 'Сегодня тепло, но не солнечно.', 'Сегодня пасмурно и холодно.', 'Сегодня солнечно и очень тепло.'],
    correctAnswer: 'Сегодня солнечно, но не тепло.',
    explanation: "but — «но», isn't warm — «не тепло».",
  },
  {
    type: 'MULTIPLE_CHOICE',
    topic: 'VOCABULARY',
    prompt: "Как переводится That's very kind of you?",
    options: ['Это очень мило с твоей стороны.', 'Ты очень вежливый человек.', 'Мне нравится твоя идея.', 'Не за что.'],
    correctAnswer: 'Это очень мило с твоей стороны.',
    explanation: "That's very kind of you — вежливая реакция на помощь: «Это очень мило с твоей стороны».",
  },
  {
    type: 'MULTIPLE_CHOICE',
    topic: 'VOCABULARY',
    prompt: "Как переводится You're late again?",
    options: ['Ты опять опоздал.', 'Ты снова прав.', 'Ты слишком рано пришёл.', 'Ты забыл свои ключи.'],
    correctAnswer: 'Ты опять опоздал.',
    explanation: "late — «поздно/опоздал», again — «опять, снова».",
  },

  // ─── Грамматика am/is/are ───
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: 'I ___ tired.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'am', explanation: "I am — с местоимением I всегда am. I'm tired — Я устал." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: 'She ___ my sister.', options: ['is', 'am', 'are', 'be'], correctAnswer: 'is', explanation: "he/she/it → is: She's my sister." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: 'We ___ hungry.', options: ['are', 'am', 'is', 'be'], correctAnswer: 'are', explanation: "we/you/they → are: We're hungry." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: "It ___ ten o'clock.", options: ['is', 'am', 'are', 'be'], correctAnswer: 'is', explanation: "Время всегда с is: It's ten o'clock." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: 'They ___ in bed.', options: ['are', 'is', 'am', 'be'], correctAnswer: 'are', explanation: "they → are: They're in bed." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: 'I ___ not scared of dogs.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'am', explanation: "I am not = I'm not." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', prompt: 'Отрицание: It ___ warm today.', options: ["isn't", "aren't", 'am not', 'not is'], correctAnswer: "isn't", explanation: "it is not = it isn't: It isn't warm today." },
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставь глагол: The bakery ___ new.', correctAnswer: 'is', explanation: 'The bakery — это it, поэтому is.' },

  // ─── Грамматика с картинкой: дуэль в булочной «Галлины» ───
  {
    type: 'MULTIPLE_CHOICE',
    topic: 'GRAMMAR',
    prompt: 'Дуэль в булочной «Галлины» 🥐 Look! The buns ___ fresh!',
    options: ['are', 'is', 'am', 'be'],
    correctAnswer: 'are',
    explanation: 'buns — множественное число → are: The buns are fresh.',
    imageUrl: BAKERY_IMAGE,
  },
  {
    type: 'MULTIPLE_CHOICE',
    topic: 'VOCABULARY',
    prompt: 'Дуэль в булочной «Галлины». Продавец протягивает булочку. Что он говорит?',
    options: ["Here's your bun!", "You're late again!", "I'm scared of dogs!", 'Steve is ill!'],
    correctAnswer: "Here's your bun!",
    explanation: "Here's your… — «Вот ваш…», так отдают покупку.",
    imageUrl: BAKERY_IMAGE,
  },

  // ─── Перевод RU → EN ───
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', prompt: 'Переведи: Я не голоден.', correctAnswer: "I'm not hungry|I am not hungry", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', prompt: 'Переведи: Они дома.', correctAnswer: "They're at home|They are at home", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', prompt: 'Переведи: Он болен.', correctAnswer: "He's ill|He is ill", explanation: EXPLAIN },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', prompt: 'Переведи: Мы устали.', correctAnswer: "We're tired|We are tired", explanation: EXPLAIN },

  // ─── Аудирование ───
  {
    type: 'LISTENING',
    topic: 'LISTENING',
    prompt: 'Прослушай фразу и выбери перевод.',
    options: ['Мне холодно.', 'Мне жарко.', 'Мне скучно.', 'Мне страшно.'],
    correctAnswer: 'Мне холодно.',
    audioText: "I'm cold.",
    explanation: "I'm cold — Мне холодно.",
  },
  {
    type: 'LISTENING',
    topic: 'LISTENING',
    prompt: 'Прослушай фразу и выбери перевод.',
    options: ['Стив болен.', 'Стив дома.', 'Стив опоздал.', 'Стив голоден.'],
    correctAnswer: 'Стив болен.',
    audioText: 'Steve is ill.',
    explanation: 'ill — больной: Steve is ill.',
  },
  {
    type: 'LISTENING',
    topic: 'LISTENING',
    prompt: 'Прослушай фразу и выбери перевод.',
    options: ['Десять часов.', 'Двадцать минут десятого.', 'Полночь.', 'Два часа.'],
    correctAnswer: 'Десять часов.',
    audioText: "It's ten o'clock.",
    explanation: "It's ten o'clock — Десять часов.",
  },
  {
    type: 'LISTENING',
    topic: 'LISTENING',
    prompt: 'Прослушай фразу и выбери перевод.',
    options: ['Вот твой ключ.', 'Вот твоя книга.', 'Вот твой дом.', 'Твой ключ у меня.'],
    correctAnswer: 'Вот твой ключ.',
    audioText: "Here's your key.",
    explanation: "Here's your key — Вот твой ключ.",
  },
]

async function main() {
  const course = await db.course.findFirst({ where: { name: COURSE_NAME } })
  if (!course) throw new Error(`Курс «${COURSE_NAME}» не найден`)

  // Прежние демо-юниты курса не нужны: английский ведём по учебнику
  const removed = await db.unit.deleteMany({ where: { courseId: course.id } })
  console.log(`Удалено прежних юнитов: ${removed.count}`)

  const unit = await db.unit.create({
    data: {
      courseId: course.id,
      title: 'Юнит 1. am/is/are',
      subtitle: 'Утвердительные, отрицательные и вопросительные предложения',
      order: 0,
      words: { create: WORDS.map((w, i) => ({ ...w, order: i })) },
      grammar: { create: GRAMMAR.map((g, i) => ({ ...g, order: i })) },
      questions: { create: QUESTIONS },
    },
  })

  const byTopic: Record<string, number> = {}
  for (const q of QUESTIONS) byTopic[q.topic] = (byTopic[q.topic] ?? 0) + 1
  console.log(`Создан юнит ${unit.id} «${unit.title}»`)
  console.log(`Слов: ${WORDS.length} · Правил: ${GRAMMAR.length} · Вопросов: ${QUESTIONS.length}`)
  console.log('По темам:', JSON.stringify(byTopic))
  console.log(`Вопросов с картинкой: ${QUESTIONS.filter((q) => q.imageUrl).length}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
