// Создание юнита 2 английского курса по учебнику (Murphy, Unit 3 «I am doing — present continuous»).
// Запуск: bun scripts/seed-english-unit2.ts
// Не трогает юнит 1! Удаляет только прежний «Юнит 2» (вместе с вопросами/словами/правилами/шагами — cascade)
// и создаёт новый.
// Структура урока (11 шагов): Обзор + 4 шага теории + ТЕСТ СЛОВ (элементар не знает слова из заданий:
// сначала карточки со словами, затем тест: ОБЯЗАТЕЛЬНЫЕ 30 слов; за каждую ошибку пропущенное слово
// возвращается в конец очереди вместе с 5 словами на повторение; после обязательной части ученик
// выбирает — идти дальше по юниту или доучить остальные слова списка)
// + 4 ЗАДАНИЯ
// (упражнения 3.1–3.4 из учебника, каждое — отдельный адаптивный квиз: раунд из 5 вопросов; есть ошибки
// → показываем нужное правило → новая пятёрка похожих, но других вопросов; раунд без ошибок завершает
// задание, после открывается следующее) + Вокабуляр.
// Задание 4 сформулировано однозначно: «напишите утвердительное или отрицательное предложение» —
// чтобы ученик не пытался отвечать «yes/no» или вопросом.
// Проверка ответов мягкая: артикли a/an/the и лишние слова-маячки (now) не считаются ошибкой,
// если костяк present continuous верный — места расхождений подсвечиваются в интерфейсе.
// Отдельно в пул юнита кладём аудирование и орфографию — они используются в «Практике юнита»,
// но не входят в задания урока.
// Плюс создаём общий список слов юнита для мини-игры «броуГалли» (мульти-выбор списков).
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const COURSE_NAME = 'Английский'

// ─── Вокабуляр: фразы present continuous из учебника ─────────────────────────
// kind: 'PHRASE' — фраза-карточка вокабуляра (в тест слов не попадает)
const WORDS = [
  { term: "I'm working.", translation: 'Я работаю (сейчас).', example: 'Please be quiet. I\'m working.', kind: 'PHRASE' },
  { term: "She's eating an apple.", translation: 'Она ест яблоко.', example: "Look! She's eating an apple.", kind: 'PHRASE' },
  { term: "He's waiting for a bus.", translation: 'Он ждёт автобус.', example: "He isn't reading. He's waiting for a bus.", kind: 'PHRASE' },
  { term: "They're playing football.", translation: 'Они играют в футбол.', example: "They aren't walking. They're running.", kind: 'PHRASE' },
  { term: "It's raining.", translation: 'Идёт дождь.', example: 'Take an umbrella — it\'s raining.', kind: 'PHRASE' },
  { term: 'The sun is shining.', translation: 'Солнце светит.', example: "The weather is nice. The sun isn't shining, but it isn't raining.", kind: 'PHRASE' },
  { term: "We're having dinner.", translation: 'Мы ужинаем.', example: "We're having dinner now. Can you call later?", kind: 'PHRASE' },
  { term: "She's having a shower.", translation: 'Она принимает душ.', example: "Where's Sue? She's having a shower.", kind: 'PHRASE' },
  { term: 'The children are doing their homework.', translation: 'Дети делают уроки.', example: "The children aren't watching TV. They're doing their homework.", kind: 'PHRASE' },
  { term: 'The bus is coming.', translation: 'Автобус подходит.', example: "Hurry up! The bus is coming.", kind: 'PHRASE' },
  { term: "I'm not watching TV.", translation: 'Я не смотрю телевизор.', example: "You can turn off the television. I'm not watching it.", kind: 'PHRASE' },
  { term: "She's wearing a brown coat.", translation: 'Она в коричневом пальто.', example: "Look, there's Sarah. She's wearing a brown coat.", kind: 'PHRASE' },
  { term: 'Somebody is swimming in the river.', translation: 'Кто-то плывёт в реке.', example: 'Look! Somebody is swimming in the river.', kind: 'PHRASE' },
  { term: 'Can you call later?', translation: 'Можешь перезвонить позже?', example: "We're having dinner now. Can you call later?", kind: 'PHRASE' },
]

// ─── Словарь юнита: слова, которые встречаются в заданиях ─────────────────
// Элементар не может знать слова, которые мы просим вставить в упражнениях.
// Перед заданиями — тест на изучение слов (шаг VOCAB_TEST). У многих слов
// несколько равнозначных переводов («floor» — пол или этаж) — засчитывается любой.
// Глаголы даём в начальной форме с частицей to (to cook — «готовить, варить»),
// чтобы слово не путалось с существительным (cook — ещё и «повар»).
// В тесте слов верен ответ и с to, и без (см. lesson-stepper: makeVocabQuestion).
const VOCAB: { term: string; translations: string[] }[] = [
  { term: 'to eat', translations: ['есть', 'кушать'] },
  { term: 'to have', translations: ['иметь', 'владеть'] },
  { term: 'to lie', translations: ['лежать', 'врать', 'лгать'] },
  { term: 'to sit', translations: ['сидеть', 'садиться'] },
  { term: 'to wait', translations: ['ждать', 'ожидать'] },
  { term: 'to play', translations: ['играть'] },
  { term: 'apple', translations: ['яблоко'] },
  { term: 'bus', translations: ['автобус'] },
  { term: 'floor', translations: ['пол', 'этаж'] },
  { term: 'breakfast', translations: ['завтрак'] },
  { term: 'to build', translations: ['строить', 'построить'] },
  { term: 'to cook', translations: ['готовить', 'варить'] },
  { term: 'to go', translations: ['идти', 'ехать', 'ходить'] },
  { term: 'to stand', translations: ['стоять', 'встать'] },
  { term: 'to stay', translations: ['оставаться', 'останавливаться'] },
  { term: 'to swim', translations: ['плавать', 'плыть'] },
  { term: 'to work', translations: ['работать'] },
  { term: 'quiet', translations: ['тихий', 'тихо', 'молча'] },
  { term: 'foot', translations: ['ступня', 'стопа', 'нога'] },
  { term: 'somebody', translations: ['кто-то', 'кто-нибудь', 'кто-либо'] },
  { term: 'river', translations: ['река'] },
  { term: 'holiday', translations: ['праздник', 'каникулы', 'отпуск'] },
  { term: 'hotel', translations: ['отель', 'гостиница'] },
  { term: 'shower', translations: ['душ'] },
  { term: 'city', translations: ['город'] },
  { term: 'centre', translations: ['центр'] },
  { term: 'moment', translations: ['момент', 'мгновение'] },
  { term: 'now', translations: ['сейчас', 'теперь'] },
  { term: 'goodbye', translations: ['пока', 'до свидания', 'прощай'] },
  { term: 'picture', translations: ['картина', 'картинка', 'фотография', 'фото'] },
  { term: 'dinner', translations: ['ужин', 'обед'] },
  { term: 'to watch', translations: ['смотреть', 'наблюдать'] },
  { term: 'tv', translations: ['телевизор', 'ТВ'] },
  { term: 'piano', translations: ['пианино', 'фортепиано', 'рояль'] },
  { term: 'to laugh', translations: ['смеяться', 'хохотать'] },
  { term: 'to wear', translations: ['носить (одежду)', 'надевать'] },
  { term: 'hat', translations: ['шляпа', 'шапка', 'шляпка'] },
  { term: 'to drink', translations: ['пить', 'выпить'] },
  { term: 'coffee', translations: ['кофе'] },
  { term: 'to wash', translations: ['мыть', 'стирать'] },
  { term: 'hair', translations: ['волосы', 'волос'] },
  { term: 'to snow', translations: ['идти (о снеге)', 'снег'] },
  { term: 'to listen', translations: ['слушать'] },
  { term: 'to shine', translations: ['светить', 'светиться', 'сиять'] },
  { term: 'shoes', translations: ['обувь', 'туфли', 'ботинки'] },
  { term: 'newspaper', translations: ['газета'] },
]

// Дополнение: слова из заданий учебника, которых нет в списке выше,
// но которые ученику нужно ввести в ответах
const VOCAB_EXTRA: { term: string; translations: string[] }[] = [
  { term: 'football', translations: ['футбол'] },
  { term: 'table', translations: ['стол'] },
  { term: 'book', translations: ['книга'] },
  { term: 'letter', translations: ['письмо'] },
  { term: 'to rain', translations: ['идти (о дожде)', 'дождь'] },
  { term: 'homework', translations: ['уроки', 'домашнее задание', 'домашка'] },
  { term: 'house', translations: ['дом'] },
  { term: 'chair', translations: ['стул'] },
  { term: 'music', translations: ['музыка'] },
  { term: 'sun', translations: ['солнце'] },
  { term: 'to sleep', translations: ['спать', 'засыпать'] },
  { term: 'children', translations: ['дети', 'ребята'] },
  { term: 'bird', translations: ['птица'] },
  { term: 'to sing', translations: ['петь'] },
  { term: 'to run', translations: ['бегать', 'бежать'] },
  { term: 'to read', translations: ['читать'] },
  { term: 'to write', translations: ['писать'] },
  { term: 'to do', translations: ['делать'] },
  { term: 'to make', translations: ['делать', 'создавать', 'готовить'] },
  { term: 'to learn', translations: ['учить', 'учиться', 'изучать'] },
  { term: 'to study', translations: ['учиться', 'изучать', 'учить'] },
  { term: 'english', translations: ['английский'] },
  { term: 'wind', translations: ['ветер'] },
  { term: 'to blow', translations: ['дуть'] },
  { term: 'banana', translations: ['банан'] },
  { term: 'coat', translations: ['пальто'] },
]

const VOCAB_ALL = [...VOCAB, ...VOCAB_EXTRA]

// ─── Грамматика юнита ─────────────────────────────────────────────────────────
const GRAMMAR = [
  {
    title: 'Present continuous: am / is / are + -ing',
    explanation:
      'Действие происходит сейчас, в момент речи: I am working, he/she/it is working, we/you/they are working. Краткие формы: I\'m, she\'s, they\'re.',
    examples: [
      { text: "She's eating an apple.", translation: 'Она ест яблоко.' },
      { text: "It's raining.", translation: 'Идёт дождь.' },
      { text: "They're running.", translation: 'Они бегут.' },
    ],
  },
  {
    title: 'Отрицания: I\'m not, isn\'t, aren\'t',
    explanation:
      "Отрицание = not после am/is/are: I'm not watching TV, she isn't eating (= she's not eating), they aren't walking.",
    examples: [
      { text: "I'm not watching TV.", translation: 'Я не смотрю телевизор.' },
      { text: "She isn't eating.", translation: 'Она не ест.' },
      { text: "They aren't walking.", translation: 'Они не идут.' },
    ],
  },
  {
    title: 'Орфография -ing',
    explanation:
      'Обычный глагол — просто +ing (read → reading). Глагол на -e — e исчезает (come → coming). Короткий глагол — согласная удваивается (run → running). lie → lying (ie → y).',
    examples: [
      { text: 'come → coming, write → writing, dance → dancing', translation: 'на -e: буква e исчезает' },
      { text: 'run → running, sit → sitting, swim → swimming', translation: 'короткие: удвоение согласной' },
      { text: 'lie → lying', translation: 'ie превращается в y' },
    ],
  },
  {
    title: 'Когда используется present continuous',
    explanation:
      'Когда действие происходит прямо сейчас, в момент речи. Слова-подсказки: now, at the moment, Look!, Please be quiet, разговор по телефону.',
    examples: [
      { text: "Please be quiet. I'm working.", translation: 'Потише, пожалуйста. Я работаю (сейчас).' },
      { text: "Look! Somebody is swimming in the river.", translation: 'Смотри! Кто-то плывёт в реке.' },
      { text: "We're having dinner now. Can you call later?", translation: 'Мы сейчас ужинаем. Перезвоните позже?' },
    ],
  },
]

// ─── Правила адаптивных квизов (карточки между раундами) ──────────────────────
const RULES = [
  {
    tag: 'form',
    title: 'Правило 1. am / is / are + -ing',
    text: 'Форма зависит от того, **кто действует**: I → **am**, he/she/it → **is**, we/you/they → **are**. Дальше глагол с **-ing**.',
    examples: ["I'm working — я работаю", "She's eating — она ест", "They're playing — они играют"],
  },
  {
    tag: 'neg',
    title: 'Правило 2. Отрицание: not после am/is/are',
    text: "I → **I'm not**, he/she/it → **isn't**, we/you/they → **aren't**. She isn't eating = **She's not eating** — оба варианта верны.",
    examples: ["I'm not watching TV — я не смотрю телевизор", "The sun isn't shining — солнце не светит", "They aren't walking — они не идут"],
  },
  {
    tag: 'spell',
    title: 'Правило 3. Как добавить -ing',
    text: 'Обычный глагол — просто **+ing** (read → reading). Глагол на **-e** — буква e исчезает (come → **coming**). Короткий глагол — согласная **удваивается** (run → **running**). **lie → lying** (ie → y).',
    examples: ['write → writing', 'sit → sitting', 'swim → swimming'],
  },
  {
    tag: 'now',
    title: 'Правило 4. Present continuous = происходит сейчас',
    text: 'Используйте его, когда действие происходит **в момент речи**. Слова-подсказки: **now**, **at the moment**, **Look!**, **Please be quiet**.',
    examples: ["Please be quiet. I'm working — потише, я сейчас работаю", "Look! Somebody is swimming — смотри, кто-то плывёт"],
  },
  {
    tag: 'tr',
    title: 'Правило 5. Как переводить на английский',
    text: "По-русски «она сейчас ест», по-английски точно так же: **she is eating** (кратко **she's eating**). Найдите, **кто** действует (I → am, he/she → is, they → are), и добавьте глагол с **-ing**.",
    examples: ["Они играют в футбол → They're playing football", "Идёт дождь → It's raining"],
  },
  {
    tag: 'listen',
    title: 'Правило 6. Как слушать present continuous',
    text: "В речи формы сливаются: **she's**, **he's**, **they're**. Ловите подлежащее и глагол с **-ing**: «she's eating» = она ест. Услышали **isn't / aren't / not** — это отрицание.",
    examples: ["they're playing — они играют", "it's raining — идёт дождь"],
  },
]

const ruleByTag = (tag: string) => {
  const r = RULES.find((x) => x.tag === tag)
  if (!r) throw new Error(`Правило с тегом ${tag} не найдено`)
  return r
}

// ─── Пул вопросов ─────────────────────────────────────────────────────────────
type Q = {
  type: string
  topic: string
  prompt: string
  ruleTag: string
  options?: string[]
  correctAnswer: string
  explanation?: string
  audioText?: string
}

// ── ЗАДАНИЕ 1 (упр. 3.1). Что делают эти люди? Глаголы: eat, have, lie, play, sit, wait ──
const EX1: Q[] = [
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Она ест яблоко.', correctAnswer: "She's eating an apple|She is eating an apple", explanation: "she → is + eating: She's eating an apple." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Он ждёт автобус.', correctAnswer: "He's waiting for a bus|He is waiting for a bus|He's waiting for the bus|He is waiting for the bus", explanation: "he → is + waiting: He's waiting for a bus." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Они играют в футбол.', correctAnswer: "They're playing football|They are playing football", explanation: "they → are + playing: They're playing football." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'spell', prompt: 'Переведи: Она лежит на полу.', correctAnswer: "She's lying on the floor|She is lying on the floor", explanation: 'lie → lying: ie превращается в y.' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Они завтракают.', correctAnswer: "They're having breakfast|They are having breakfast", explanation: "have breakfast — «завтракать»: They're having breakfast." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'spell', prompt: 'Переведи: Она сидит за столом.', correctAnswer: "She's sitting at the table|She is sitting at the table|She's sitting on the table|She is sitting on the table", explanation: 'sit → sitting — короткий глагол, согласная удваивается.' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Он читает книгу.', correctAnswer: "He's reading a book|He is reading a book|He's reading the book|He is reading the book", explanation: "he → is + reading: He's reading a book." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'spell', prompt: 'Переведи: Она пишет письмо.', correctAnswer: "She's writing a letter|She is writing a letter", explanation: 'write → writing: глагол на -e, буква e исчезает.' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Идёт дождь.', correctAnswer: "It's raining|It is raining", explanation: "Погода всегда с it: It's raining." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Мы смотрим телевизор.', correctAnswer: "We're watching TV|We are watching TV", explanation: "we → are + watching: We're watching TV." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Дети бегут.', correctAnswer: "The children are running|The children're running|They're running|They are running", explanation: 'children — много → are + running.' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Я делаю уроки.', correctAnswer: "I'm doing my homework|I am doing my homework|I'm doing homework|I am doing homework", explanation: "I → am + doing: I'm doing my homework." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'She ___ an apple.', options: ['is eating', 'are eating', 'am eating', 'eating'], correctAnswer: 'is eating', explanation: "she → is: She's eating an apple." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'They ___ football.', options: ['is playing', 'are playing', 'am playing', 'play'], correctAnswer: 'are playing', explanation: "they → are: They're playing football." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'He ___ for a bus.', options: ['are waiting', 'is waiting', 'am waiting', 'wait'], correctAnswer: 'is waiting', explanation: "he → is: He's waiting for a bus." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол lie + ing — как правильно?', options: ['lieing', 'lying', 'liying', 'lyeing'], correctAnswer: 'lying', explanation: 'ie → y: lie → lying.' },
]

// ── ЗАДАНИЕ 2 (упр. 3.2). Дополните предложения. Глаголы: build, cook, go, have, stand, stay, swim, work ──
const EX2: Q[] = [
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'Please be quiet. I ___ . (work)', options: ['am working', 'work', 'works', 'is working'], correctAnswer: 'am working', explanation: "Please be quiet — прошу тишины, потому что работаю СЕЙЧАС: I'm working." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'Where's John?' 'He's in the kitchen. He ___ .' (cook)", options: ['cooks', 'is cooking', 'cook', 'are cooking'], correctAnswer: 'is cooking', explanation: "Говорим о том, что он делает СЕЙЧАС → He's cooking." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'You ___ on my foot.' 'Oh, I'm sorry.' (stand)", options: ['stand', 'are standing', 'is standing', 'stands'], correctAnswer: 'are standing', explanation: "you → are + -ing: You're standing on my foot." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'Look! Somebody ___ in the river. (swim)', options: ['swims', 'is swimming', 'swim', 'are swimming'], correctAnswer: 'is swimming', explanation: "Look! — происходит сейчас: Somebody is swimming (swim → swimming)." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'We're here on holiday. We ___ at the Central Hotel.' (stay)", options: ['stay', 'are staying', 'is staying', 'stays'], correctAnswer: 'are staying', explanation: 'we → are + -ing: We are staying at the Central Hotel.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'Where's Sue?' 'She ___ a shower.' (have)", options: ['has', 'is having', 'have', 'are having'], correctAnswer: 'is having', explanation: "she → is + -ing: She's having a shower." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'They ___ a new hotel in the city centre at the moment. (build)', options: ['build', 'are building', 'is building', 'builds'], correctAnswer: 'are building', explanation: 'at the moment — сейчас, they → are building.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'I ___ now. Goodbye. (go)', options: ['go', 'am going', 'is going', 'goes'], correctAnswer: 'am going', explanation: "I → am + going: I'm going now. Goodbye." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Я сейчас работаю.', correctAnswer: "I'm working|I am working", explanation: "I → am + working: I'm working. Слово now можно не писать — «сейчас» уже в смысле." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Он готовит ужин.', correctAnswer: "He's cooking dinner|He is cooking dinner|He's making dinner|He is making dinner", explanation: "cook — готовить (еду): He's cooking dinner." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Мы останавливаемся в отеле.', correctAnswer: "We're staying at a hotel|We are staying at a hotel|We're staying in a hotel|We are staying in a hotel|We're staying at the hotel|We are staying at the hotel", explanation: "stay at/in a hotel — «остановиться в отеле»: We're staying at a hotel." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Смотри! Кто-то плывёт в реке.', correctAnswer: "Somebody is swimming in the river|Somebody's swimming in the river|Someone is swimming in the river|Someone's swimming in the river", explanation: "Look! — происходит сейчас: Somebody is swimming in the river." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Они строят новый дом.', correctAnswer: "They're building a new house|They are building a new house", explanation: "they → are + building: They're building a new house." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'We ___ dinner at the moment. (have)', options: ['have', 'are having', 'is having', 'has'], correctAnswer: 'are having', explanation: "we → are + -ing: We're having dinner." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'The children ___ their homework.', options: ['is doing', 'are doing', 'am doing', 'does'], correctAnswer: 'are doing', explanation: 'children — много → are: The children are doing their homework.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'Listen! The birds ___ . (sing)', options: ['sing', 'are singing', 'is singing', 'sings'], correctAnswer: 'are singing', explanation: "Listen! — происходит сейчас: The birds are singing." },
]

// ── ЗАДАНИЕ 3 (упр. 3.3). Расскажите о Джейн: She's -ing или She isn't -ing ──
// «Фото» Джейн: она сидит на полу, смотрит телевизор и смеётся.
const EX3: Q[] = [
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'form', prompt: 'Переведите про Джейн: Она смотрит телевизор.', correctAnswer: "She's watching TV|She is watching TV|Jane's watching TV|Jane is watching TV", explanation: "Положительное: she → She's watching TV." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'form', prompt: 'Переведите про Джейн: Она сидит на полу.', correctAnswer: "She's sitting on the floor|She is sitting on the floor|Jane's sitting on the floor|Jane is sitting on the floor", explanation: "sit → sitting: She's sitting on the floor." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'form', prompt: 'Переведите про Джейн: Она смеётся.', correctAnswer: "She's laughing|She is laughing|Jane's laughing|Jane is laughing", explanation: "Положительное: She's laughing — она смеётся." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про Джейн: Она не ужинает.', correctAnswer: "Jane isn't having dinner|Jane is not having dinner|She isn't having dinner|She is not having dinner|Jane's not having dinner", explanation: "Отрицание: she → She isn't having dinner (= She's not having dinner)." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про Джейн: Она не читает книгу.', correctAnswer: "She isn't reading a book|She is not reading a book|She's not reading a book|Jane isn't reading a book|Jane is not reading a book|Jane's not reading a book", explanation: "she → isn't: She isn't reading a book." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про Джейн: Она не играет на пианино.', correctAnswer: "She isn't playing the piano|She is not playing the piano|She's not playing the piano|Jane isn't playing the piano|Jane is not playing the piano|Jane's not playing the piano", explanation: "she → isn't: She isn't playing the piano." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про Джейн: Она не носит шляпу.', correctAnswer: "She isn't wearing a hat|She is not wearing a hat|She's not wearing a hat|Jane isn't wearing a hat|Jane is not wearing a hat|Jane's not wearing a hat", explanation: "wear — носить (одежду): She isn't wearing a hat." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про Джейн: Она не пьёт кофе.', correctAnswer: "She isn't drinking coffee|She is not drinking coffee|She's not drinking coffee|Jane isn't drinking coffee|Jane is not drinking coffee|Jane's not drinking coffee", explanation: "she → isn't: She isn't drinking coffee." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про Тома: Он не спит.', correctAnswer: "He isn't sleeping|He is not sleeping|He's not sleeping|Tom isn't sleeping|Tom is not sleeping|Tom's not sleeping", explanation: "he → isn't: He isn't sleeping." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'form', prompt: 'Переведите про Тома: Он ест банан.', correctAnswer: "He's eating a banana|He is eating a banana|Tom's eating a banana|Tom is eating a banana", explanation: "he → He's eating a banana." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'neg', prompt: 'Переведите про детей: Они не смотрят телевизор.', correctAnswer: "They aren't watching TV|They are not watching TV|They're not watching TV|The children aren't watching TV|The children are not watching TV|The children're not watching TV", explanation: "they → aren't: They aren't watching TV." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'form', prompt: 'Переведите про Сару: Она готовит.', correctAnswer: "She's cooking|She is cooking|Sarah's cooking|Sarah is cooking", explanation: "she → She's cooking." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Она не ест: She ___ eating.', options: ["isn't", "aren't", 'am not', "don't"], correctAnswer: "isn't", explanation: "she → is not = isn't: She isn't eating." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Они не идут: They ___ walking.', options: ["aren't", "isn't", 'am not', 'not are'], correctAnswer: "aren't", explanation: "they → are not = aren't: They aren't walking." },
]

// ── ЗАДАНИЕ 4 (упр. 3.4). Что происходит сейчас? Правдивые предложения о себе ──
// В этих вопросах верен и утвердительный, и отрицательный ответ (зависит от правды),
// поэтому в эталоне перечислены оба через «|». Формулировка задания прямо говорит,
// ЧТО писать: полное утвердительное или отрицательное предложение в present
// continuous — не «yes/no» и не вопрос (ученики часто путаются на «(да или нет)»).
// Лишнее now — не ошибка.
const TRUTH_TASK = 'Напишите по-английски ПОЛНОЕ предложение в present continuous — утвердительное или отрицательное, смотря как на самом деле.'
const TRUTH_TASK_WEATHER = 'Напишите по-английски ПОЛНОЕ предложение о погоде в present continuous — утвердительное или отрицательное, смотря что за окном.'
const TRUTH_HINT = 'Нужно полное предложение, не «yes/no» и не вопрос.'
const EX4: Q[] = [
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / wash / my hair) — правда о вас: вы сейчас моете голову? ${TRUTH_TASK}`, correctAnswer: "I'm not washing my hair|I am not washing my hair|I'm washing my hair|I am washing my hair", explanation: `${TRUTH_HINT} Обычно правда «нет»: I'm not washing my hair. Если моете — I'm washing my hair.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(it / snow) — правда о погоде: идёт ли сейчас снег? ${TRUTH_TASK_WEATHER}`, correctAnswer: "It's snowing|It is snowing|It isn't snowing|It is not snowing", explanation: `${TRUTH_HINT} О погоде говорим через it: It's snowing (идёт) или It isn't snowing (не идёт).` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / sit / on a chair) — правда о вас: вы сейчас сидите на стуле? ${TRUTH_TASK}`, correctAnswer: "I'm sitting on a chair|I am sitting on a chair|I'm sitting on the chair|I am sitting on the chair|I'm not sitting on a chair|I am not sitting on a chair", explanation: `${TRUTH_HINT} sit → sitting: I'm sitting on a chair или I'm not sitting on a chair.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / eat) — правда о вас: вы сейчас едите? ${TRUTH_TASK}`, correctAnswer: "I'm eating|I am eating|I'm not eating|I am not eating", explanation: `${TRUTH_HINT} I'm eating (ем) или I'm not eating (не ем) — как правда.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(It / rain) — правда о погоде: идёт ли сейчас дождь? ${TRUTH_TASK_WEATHER}`, correctAnswer: "It's raining|It is raining|It isn't raining|It is not raining", explanation: `${TRUTH_HINT} О погоде говорим через it: It's raining (идёт) или It isn't raining (не идёт).` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / learn / English) — правда о вас: вы учите английский прямо сейчас? ${TRUTH_TASK}`, correctAnswer: "I'm learning English|I am learning English|I'm not learning English|I am not learning English", explanation: `${TRUTH_HINT} I → am: I'm learning English или I'm not learning English.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / listen / to music) — правда о вас: вы сейчас слушаете музыку? ${TRUTH_TASK}`, correctAnswer: "I'm listening to music|I am listening to music|I'm not listening to music|I am not listening to music", explanation: `${TRUTH_HINT} listen to music: I'm listening to music или I'm not listening to music.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(the sun / shine) — правда о погоде: светит ли сейчас солнце? ${TRUTH_TASK_WEATHER}`, correctAnswer: "The sun is shining|The sun's shining|The sun isn't shining|The sun is not shining", explanation: `${TRUTH_HINT} the sun — «оно» → is: The sun is shining или The sun isn't shining.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / wear / shoes) — правда о вас: вы сейчас в обуви? ${TRUTH_TASK}`, correctAnswer: "I'm wearing shoes|I am wearing shoes|I'm not wearing shoes|I am not wearing shoes", explanation: `${TRUTH_HINT} wear — носить (обувь/одежду): I'm wearing shoes или I'm not wearing shoes.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(I / read / a newspaper) — правда о вас: вы сейчас читаете газету? ${TRUTH_TASK}`, correctAnswer: "I'm reading a newspaper|I am reading a newspaper|I'm not reading a newspaper|I am not reading a newspaper", explanation: `${TRUTH_HINT} I → am + reading: I'm reading a newspaper или I'm not reading a newspaper.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(we / study / English) — правда о вас: вы с друзьями сейчас учитесь? ${TRUTH_TASK}`, correctAnswer: "We're studying English|We are studying English|We aren't studying English|We are not studying English", explanation: `${TRUTH_HINT} we → are: We're studying English или We aren't studying English.` },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'now', prompt: `(the wind / blow) — правда о погоде: дует ли сейчас ветер? ${TRUTH_TASK_WEATHER}`, correctAnswer: "The wind is blowing|The wind's blowing|The wind isn't blowing|The wind is not blowing", explanation: `${TRUTH_HINT} the wind — «оно» → is: The wind is blowing или The wind isn't blowing.` },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Ты не слушаешь музыку. Ответь одним предложением: I ___ to music.', options: ['am not listening', "isn't listening", "aren't listening", 'not listening'], correctAnswer: 'am not listening', explanation: "I → am not + -ing: I'm not listening to music." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Ты не читаешь газету. Ответь: I ___ a newspaper.', options: ['am not reading', "isn't reading", "aren't reading", "don't read"], correctAnswer: 'am not reading', explanation: "I → am not + -ing: I'm not reading a newspaper." },
]

// ── Пул «Практики юнита» (в заданиях урока не участвуют): аудирование и орфография ──
const PRACTICE_EXTRA: Q[] = [
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Она ест яблоко.', 'Она читает книгу.', 'Она ждёт автобус.', 'Она готовит ужин.'], correctAnswer: 'Она ест яблоко.', audioText: "She's eating an apple.", explanation: "She's eating an apple — Она ест яблоко." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Он ждёт автобус.', 'Он едет на автобусе.', 'Он покупает билет.', 'Он опаздывает на работу.'], correctAnswer: 'Он ждёт автобус.', audioText: "He's waiting for a bus.", explanation: "waiting for — «ждёт»: He's waiting for a bus." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Они играют в футбол.', 'Они смотрят футбол.', 'Они делают уроки.', 'Они ужинают.'], correctAnswer: 'Они играют в футбол.', audioText: "They're playing football.", explanation: "They're playing football — Они играют в футбол." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Я сейчас работаю, пожалуйста, потише.', 'Я сейчас отдыхаю.', 'Я уже закончил работу.', 'Я работаю по ночам.'], correctAnswer: 'Я сейчас работаю, пожалуйста, потише.', audioText: "I'm working now, please be quiet.", explanation: "Please be quiet — «пожалуйста, потише»." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Автобус подходит.', 'Автобус уже уехал.', 'Мы ждём автобус.', 'Автобус едет медленно.'], correctAnswer: 'Автобус подходит.', audioText: 'The bus is coming.', explanation: "coming — «подъезжает/подходит»: The bus is coming." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Дети делают уроки.', 'Дети смотрят телевизор.', 'Дети играют в парке.', 'Дети ужинают.'], correctAnswer: 'Дети делают уроки.', audioText: 'The children are doing their homework.', explanation: 'doing their homework — «делают уроки».' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Идёт дождь.', 'Светит солнце.', 'Идёт снег.', 'Дует ветер.'], correctAnswer: 'Идёт дождь.', audioText: "It's raining.", explanation: "It's raining — Идёт дождь." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Мы сейчас ужинаем. Можешь перезвонить позже?', 'Мы сейчас завтракаем. Звони пораньше.', 'Мы ужинаем в ресторане завтра.', 'Мы обедаем каждый день.'], correctAnswer: 'Мы сейчас ужинаем. Можешь перезвонить позже?', audioText: "We're having dinner now. Can you call later?", explanation: "having dinner — «ужинаем»; call later — «перезвонить позже»." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол come + ing — как правильно?', options: ['comeing', 'coming', 'commeing', 'comming'], correctAnswer: 'coming', explanation: 'Глагол на -e: буква e исчезает — come → coming.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол run + ing — как правильно?', options: ['runing', 'running', 'runnning', 'ranning'], correctAnswer: 'running', explanation: 'Короткий глагол: согласная удваивается — run → running.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол write + ing — как правильно?', options: ['writeing', 'writting', 'writing', 'wrieting'], correctAnswer: 'writing', explanation: 'Глагол на -e: e исчезает — write → writing.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол sit + ing — как правильно?', options: ['siting', 'sitting', 'sittting', 'satting'], correctAnswer: 'sitting', explanation: 'Короткий глагол: t удваивается — sit → sitting.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол swim + ing — как правильно?', options: ['swiming', 'swimming', 'swimmming', 'swamming'], correctAnswer: 'swimming', explanation: 'Короткий глагол: m удваивается — swim → swimming.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол dance + ing — как правильно?', options: ['danceing', 'danccing', 'dancing', 'danceying'], correctAnswer: 'dancing', explanation: 'Глагол на -e: e исчезает — dance → dancing.' },
]

const ALL_QUESTIONS = [...EX1, ...EX2, ...EX3, ...EX4, ...PRACTICE_EXTRA]

// ─── Шаги урока: теория ───────────────────────────────────────────────────────
const THEORY_1 = {
  sections: [
    {
      heading: 'Сначала по-русски',
      paragraphs: [
        'В русском мы говорим: **«Я сейчас работаю»**, **«Она сейчас ест»**, **«Идёт дождь»**. Всё это — действия, которые происходят **прямо сейчас, в момент речи**.',
        'В английском для таких действий есть специальная конструкция: **am / is / are + глагол с -ing**. Она называется **present continuous** — «настоящее продолженное».',
      ],
    },
    {
      heading: 'Как это выглядит',
      table: {
        headers: ['Английский', 'По-русски', 'Что здесь что'],
        rows: [
          ["She's eating.", 'Она ест.', "she's = she is + eat-ing"],
          ["It's raining.", 'Идёт дождь.', "it's = it is + rain-ing"],
          ["They're running.", 'Они бегут.', "they're = they are + run-ing"],
          ["She isn't reading.", 'Она не читает.', "isn't = is not — отрицание"],
          ["The sun isn't shining.", 'Солнце не светит.', "the sun — «оно» → isn't"],
          ["They aren't walking.", 'Они не идут.', "aren't = are not"],
        ],
      },
    },
    {
      heading: 'Три формы: am, is, are',
      bullets: [
        {
          lead: 'I → am',
          text: 'я — всегда am',
          examples: [{ text: "I'm working", translation: 'Я работаю (сейчас)' }],
        },
        {
          lead: 'he / she / it → is',
          text: 'он, она, оно — и любой один человек или предмет — is',
          examples: [
            { text: "She's eating", translation: 'Она ест' },
            { text: 'The bus is coming', translation: 'Автобус подходит' },
          ],
        },
        {
          lead: 'we / you / they → are',
          text: 'мы, вы, они — и несколько людей или предметов — are',
          examples: [
            { text: "They're running", translation: 'Они бегут' },
            { text: "We're having dinner", translation: 'Мы ужинаем' },
          ],
        },
      ],
    },
    {
      heading: 'Одна схема вместо правила',
      paragraphs: ['Действие началось до момента речи, происходит в нём и ещё не закончилось. На схеме учебника это точка **now** между past и future.'],
      callout: { title: 'Запомните', text: 'am / is / are + -ing = что-то происходит сейчас, в момент речи.' },
    },
  ],
}

const THEORY_2 = {
  sections: [
    {
      heading: 'Краткие формы — то, что вы услышите в речи',
      paragraphs: ["В разговоре am/is/are почти всегда сливаются с местоимением: **I am → I'm**, **she is → she's**, **they are → they're**. Смысл тот же, просто быстрее."],
      table: {
        headers: ['Полная форма', 'Краткая форма', 'Пример', 'Перевод'],
        rows: [
          ['I am', "I'm", "I'm working.", 'Я работаю.'],
          ['he is', "he's", "He's waiting for a bus.", 'Он ждёт автобус.'],
          ['she is', "she's", "She's eating an apple.", 'Она ест яблоко.'],
          ['we are', "we're", "We're having dinner.", 'Мы ужинаем.'],
          ['they are', "they're", "They're playing football.", 'Они играют в футбол.'],
        ],
      },
    },
    {
      heading: 'Отрицание: вставляем not',
      paragraphs: ["Чтобы сказать, что действие **не** происходит, ставим **not** после am/is/are: **I am not → I'm not**, **is not → isn't**, **are not → aren't**."],
      bullets: [
        {
          lead: "I'm not",
          text: 'я не…',
          examples: [{ text: "I'm not watching TV.", translation: 'Я не смотрю телевизор.' }],
        },
        {
          lead: "isn't (= is not)",
          text: 'он / она / оно не…',
          examples: [
            { text: "She isn't eating.", translation: 'Она не ест.' },
            { text: "She's not eating.", translation: 'То же самое: она не ест.' },
          ],
        },
        {
          lead: "aren't (= are not)",
          text: 'мы / вы / они не…',
          examples: [{ text: "They aren't walking.", translation: 'Они не идут.' }],
        },
      ],
    },
    {
      callout: { title: 'Важно', text: "She isn't eating = She's not eating — оба варианта правильные и значат одно и то же." },
    },
  ],
}

const THEORY_3 = {
  sections: [
    {
      heading: 'Три простых правила',
      paragraphs: ['Почти всегда достаточно приписать **-ing**. Но есть три случая, где глагол меняется:'],
      table: {
        headers: ['Правило', 'Примеры'],
        rows: [
          ['Обычный глагол — просто +ing', 'read → reading, eat → eating, play → playing'],
          ['Глагол на -e — буква e исчезает', 'come → coming, write → writing, dance → dancing'],
          ['Короткий глагол (одна гласная + одна согласная) — согласная удваивается', 'run → running, sit → sitting, swim → swimming'],
          ['Глагол на -ie — ie превращается в y', 'lie → lying'],
        ],
      },
    },
    {
      callout: { title: 'Проверьте себя', text: 'sit + ing = **sitting** (удвоили t). make + ing = **making** (e исчезла).' },
    },
  ],
}

const THEORY_4 = {
  sections: [
    {
      heading: 'Главный вопрос: это происходит сейчас?',
      paragraphs: ['Present continuous нужен, когда действие происходит **в момент речи**. Вот типичные ситуации из учебника:'],
      bullets: [
        {
          lead: 'Please be quiet.',
          text: 'просишь тишины, потому что сейчас занят',
          examples: [{ text: "Please be quiet. I'm working.", translation: 'Пожалуйста, потише. Я работаю.' }],
        },
        {
          lead: 'Look!',
          text: 'происходит прямо у тебя на глазах',
          examples: [
            { text: "Look, there's Sarah. She's wearing a brown coat.", translation: 'Смотри, это Сара. Она в коричневом пальто.' },
            { text: 'Look! Somebody is swimming in the river.', translation: 'Смотри! Кто-то плывёт в реке.' },
          ],
        },
        {
          lead: 'Вопрос «где/что сейчас?»',
          text: 'ответ всегда про момент речи',
          examples: [
            { text: 'Where are the children?', translation: 'Где дети?' },
            { text: "They're playing in the park.", translation: 'Они играют в парке.' },
          ],
        },
        {
          lead: 'По телефону',
          text: 'объясняешь, чем занят, и просишь перезвонить',
          examples: [{ text: "We're having dinner now. Can you call later?", translation: 'Мы сейчас ужинаем. Можешь перезвонить позже?' }],
        },
      ],
    },
    {
      callout: { title: 'Слова-подсказки', text: '**now** (сейчас), **at the moment** (в данный момент), **Look!** (смотри!), **Please be quiet** (потише) — рядом с ними почти всегда present continuous.' },
    },
  ],
}

// Подсказка о мягкой проверке для интро заданий
const FLEX_NOTE = 'Полная и краткая формы равнозначны (I am working = I\'m working). Лишние слова вроде now (по-русски «сейчас») ошибкой не считаются. Артикли a / an / the пока не проверяются: если костяк предложения с present continuous верный, ответ засчитается, а места мелких расхождений подсветим.'

async function main() {
  const course = await db.course.findFirst({ where: { name: COURSE_NAME } })
  if (!course) throw new Error(`Курс «${COURSE_NAME}» не найден`)

  // Удаляем только прежний «Юнит 2» (если пересид) — юнит 1 не трогаем
  const removed = await db.unit.deleteMany({ where: { courseId: course.id, title: { startsWith: 'Юнит 2' } } })
  console.log(`Удалено прежних «Юнит 2»: ${removed.count}`)

  const unit = await db.unit.create({
    data: {
      courseId: course.id,
      title: 'Юнит 2. Present continuous (I am doing)',
      subtitle: 'Что происходит сейчас: am/is/are + -ing, отрицания, орфография',
      order: 1,
      // 14 фраз-карточек (kind: PHRASE) + весь словарь юнита (kind: WORD) —
      // все слова лежат в таблице Word, поэтому правятся в редакторе юнита:
      // правка сразу видна в тесте слов, вокабуляре и списке слов урока
      words: {
        create: [
          ...WORDS.map((w, i) => ({ ...w, order: i })),
          ...VOCAB_ALL.map((w, i) => ({
            term: w.term,
            translation: w.translations.join('|'),
            kind: 'WORD',
            order: WORDS.length + i,
          })),
        ],
      },
      grammar: { create: GRAMMAR.map((g, i) => ({ ...g, order: i })) },
      questions: { create: ALL_QUESTIONS.map((q) => ({ ...q, explanation: q.explanation ?? '' })) },
    },
  })

  const questions = await db.question.findMany({ where: { unitId: unit.id }, orderBy: { createdAt: 'asc' } })
  const idsByPrompt = new Map(questions.map((q) => [q.prompt, q.id]))
  const idsFor = (pool: Q[]) => pool.map((q) => idsByPrompt.get(q.prompt)).filter((x): x is string => Boolean(x))

  const quizStep = (
    order: number,
    title: string,
    subtitle: string,
    pool: Q[],
    ruleTags: string[],
    intro: string,
  ) => ({
    order,
    kind: 'QUIZ',
    title,
    subtitle,
    body: {
      questionIds: idsFor(pool),
      batchSize: 5,
      rules: ruleTags.map(ruleByTag),
      intro,
    },
  })

  const steps: { order: number; kind: string; title: string; subtitle: string; body: unknown }[] = [
    {
      order: 0,
      kind: 'INTRO',
      title: 'Обзор юнита',
      subtitle: 'present continuous — чему научитесь и где это пригодится',
      body: {
        objectives: [
          'Скажете, что происходит прямо сейчас: She\'s eating — «Она ест»',
          'Научитесь выбирать am, is или are в зависимости от того, кто действует',
          'Поставите любой глагол в форму -ing: run → running, come → coming',
          'Построите отрицания: I\'m not watching TV — «Я не смотрю телевизор»',
          'Выучите слова юнита на тесте — без них не справиться в заданиях',
          'Пройдёте 4 задания из учебника — от «Что делают люди?» до правдивых предложений о себе',
        ],
        applications: [
          'Бытовые разговоры: кто чем сейчас занят, где кто находится',
          'Разговор по телефону: We\'re having dinner now. Can you call later?',
          'Улица и погода: Look! It\'s raining — «Смотри, идёт дождь»',
          'Описания фото и видео: кто что делает прямо в кадре',
        ],
      },
    },
    { order: 1, kind: 'THEORY', title: 'Шаг 1. Что такое present continuous: am/is/are + -ing', subtitle: 'Как сказать, что происходит прямо сейчас', body: THEORY_1 },
    { order: 2, kind: 'THEORY', title: 'Шаг 2. Краткие формы и отрицания', subtitle: "I'm, she's, they're · I'm not, isn't, aren't", body: THEORY_2 },
    { order: 3, kind: 'THEORY', title: 'Шаг 3. Орфография: как добавить -ing', subtitle: 'come → coming, run → running, lie → lying', body: THEORY_3 },
    { order: 4, kind: 'THEORY', title: 'Шаг 4. Когда говорят в present continuous', subtitle: 'Действие происходит в момент речи: now, Look!, Please be quiet', body: THEORY_4 },
    {
      order: 5,
      kind: 'VOCAB_TEST',
      title: `Тест: слова юнита (${VOCAB_ALL.length})`,
      subtitle: 'Сначала выучим слова — они нужны в заданиях',
      body: {
        intro: 'В заданиях юнита встречаются эти слова — без них не справиться. Изучите список, затем пройдите тест: сначала 30 обязательных слов — за каждую ошибку пропущенное слово вернётся в конце очереди вместе с 5 словами на повторение. Когда обязательная часть будет пройдена без ошибок, выберите: идти дальше по юниту — или доучить остальные слова списка. У многих слов несколько равнозначных переводов («floor» — пол или этаж) — засчитывается любой.',
        words: VOCAB_ALL,
      },
    },
    quizStep(
      6,
      'Задание 1. Что делают эти люди?',
      'Упражнение 3.1 · глаголы eat, have, lie, play, sit, wait · раунды по 5 вопросов',
      EX1,
      ['form', 'spell', 'tr'],
      `Упражнение 3.1 из учебника: опишите, что делают люди, — используйте глаголы eat, have, lie, play, sit, wait. Пишите предложение полностью: She's eating an apple. ${FLEX_NOTE}`,
    ),
    quizStep(
      7,
      'Задание 2. Дополните предложения',
      'Упражнение 3.2 · глаголы build, cook, go, have, stand, stay, swim, work',
      EX2,
      ['now', 'form', 'tr'],
      `Упражнение 3.2 из учебника: дополните предложения глаголами build, cook, go, have, stand, stay, swim, work — все действия происходят прямо сейчас. ${FLEX_NOTE}`,
    ),
    quizStep(
      8,
      'Задание 3. Расскажите о Джейн',
      "Упражнение 3.3 · She's -ing или She isn't -ing",
      EX3,
      ['form', 'neg'],
      `Упражнение 3.3 из учебника. Представьте «фото» Джейн: она сидит на полу, смотрит телевизор и смеётся. Скажите, что она делает (She's …) и чего не делает (She isn't …). ${FLEX_NOTE}`,
    ),
    quizStep(
      9,
      'Задание 4. Что происходит сейчас?',
      'Упражнение 3.4 · правдивые предложения о себе',
      EX4,
      ['now', 'neg', 'tr'],
      `Упражнение 3.4 из учебника: напишите правдивые предложения о себе и о том, что вокруг. В скобках — подсказки: (I / eat) — это «я» и «есть». Соберите из них полное предложение в present continuous и выберите форму, которая правда: едите сейчас — утвердительную I'm eating, не едите — отрицательную I'm not eating. Разобранный пример: (he / sleep) → если он спит, напишите He's sleeping; если нет — He isn't sleeping. Утвердительная и отрицательная форма засчитываются одинаково. Не пишите yes/no и не задавайте вопрос — нужно именно предложение. ${FLEX_NOTE}`,
    ),
    {
      order: 10,
      kind: 'VOCABULARY',
      title: 'Вокабуляр: фразы и слова юнита',
      subtitle: 'Ваш словарь этого юнита — фразы урока и слова теста',
      body: {
        intro: 'Нажмите 🔊, чтобы прослушать. Слова из этого списка встретятся в заданиях, практике и дуэлях — править их можно во вкладке «Редактор».',
      },
    },
  ]

  for (const s of steps) {
    await db.lessonStep.create({
      data: { unitId: unit.id, order: s.order, kind: s.kind, title: s.title, subtitle: s.subtitle, body: s.body as object },
    })
  }

  const groupCount = (name: string, pool: Q[]) => {
    const tags: Record<string, number> = {}
    for (const q of pool) tags[q.ruleTag] = (tags[q.ruleTag] ?? 0) + 1
    console.log(`  ${name}: ${pool.length} вопросов (${Object.entries(tags).map(([k, v]) => `${k}×${v}`).join(', ')})`)
  }
  console.log(`Создан юнит ${unit.id} «${unit.title}» (order ${unit.order})`)
  console.log(`Слов в таблице: ${WORDS.length} фраз + ${VOCAB_ALL.length} словарных · Правил: ${GRAMMAR.length} · Вопросов: ${ALL_QUESTIONS.length} · Шагов: ${steps.length}`)
  groupCount('Задание 1 (упр. 3.1)', EX1)
  groupCount('Задание 2 (упр. 3.2)', EX2)
  groupCount('Задание 3 (упр. 3.3)', EX3)
  groupCount('Задание 4 (упр. 3.4)', EX4)
  groupCount('Практика (аудио/орфография)', PRACTICE_EXTRA)

  // ── Список для броугалли: слова юнита с равнозначными вариантами перевода ──
  const BROCCOLI_LIST_NAME = 'Юнит 2 · Слова урока'
  await db.broccoliList.deleteMany({ where: { name: BROCCOLI_LIST_NAME } })
  await db.broccoliList.create({
    data: {
      name: BROCCOLI_LIST_NAME,
      emoji: '📗',
      words: {
        create: VOCAB_ALL.map((w, i) => ({
          term: w.term,
          translation: w.translations[0],
          altTranslations: w.translations.slice(1).join('|'),
          order: i,
        })),
      },
    },
  })
  console.log(`Список для броугалли «${BROCCOLI_LIST_NAME}»: ${VOCAB_ALL.length} слов с вариантами переводов`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
