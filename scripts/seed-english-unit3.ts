// Создание юнита 3 английского курса по учебнику (Murphy, Unit 4 «are you doing? — present continuous questions»).
// Запуск: bun scripts/seed-english-unit3.ts
// Не трогает юниты 1 и 2! Удаляет только прежний «Юнит 3» (вместе с вопросами/словами/правилами/шагами — cascade)
// и создаёт новый.
// Структура урока (11 шагов): Обзор + 4 шага теории + ТЕСТ СЛОВ (словарь юнита: сначала 30 обязательных слов,
// за ошибку слово возвращается в конец очереди с 5 словами на повторение)
// + 4 ЗАДАНИЯ (упражнения 4.1–4.4 из учебника, каждое — отдельный адаптивный квиз: раунд из 5 вопросов;
// есть ошибки → показываем нужное правило → новая пятёрка похожих вопросов; раунд без ошибок завершает
// задание) + Вокабуляр.
// Темы юнита: вопросы present continuous (Are you…? Is it…?), порядок слов (is/are ПЕРЕД подлежащим),
// вопросительные слова (What/Where/Why/Who), краткие ответы (Yes, I am. / No, he isn't.).
// Проверка ответов мягкая: краткие/полные формы равнозначны, артикли и слова-маячки (now, today) не считаются
// ошибкой. Для кратких ответов в 4.4 принимаются оба правдивых варианта (да и нет).
// Отдельно в пул юнита кладём аудирование и орфографию — они используются в «Практике юнита»,
// но не входят в задания урока. Плюс общий список слов юнита для мини-игры «броугалли».
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const COURSE_NAME = 'Английский'

// ─── Вокабуляр: фразы-вопросы из учебника ─────────────────────────────────────
// kind: 'PHRASE' — фраза-карточка вокабуляра (в тест слов не попадает)
const WORDS = [
  { term: 'Are you feeling OK?', translation: 'С тобой всё в порядке?', example: "'Are you feeling OK?' 'Yes, I'm fine, thanks.'", kind: 'PHRASE' },
  { term: 'Is it raining?', translation: 'Дождь идёт?', example: "'Is it raining?' 'Yes, take an umbrella.'", kind: 'PHRASE' },
  { term: 'Why are you wearing a coat?', translation: 'Почему ты в пальто?', example: "Why are you wearing a coat? It's not cold.", kind: 'PHRASE' },
  { term: "What's Paul doing?", translation: 'Что делает Пол?', example: "What's Paul doing? He's studying for his exams.", kind: 'PHRASE' },
  { term: 'Where are the children going?', translation: 'Куда идут дети?', example: "Where are the children going? They're watching TV.", kind: 'PHRASE' },
  { term: 'Who are you waiting for?', translation: 'Кого ты ждёшь?', example: 'Who are you waiting for? Are you waiting for Sue?', kind: 'PHRASE' },
  { term: 'Is Ben working today?', translation: 'Бен сегодня работает?', example: 'Is Ben working today? (не Is working Ben today?)', kind: 'PHRASE' },
  { term: 'Where are those people going?', translation: 'Куда идут те люди?', example: 'Where are those people going? (не Where are going those people?)', kind: 'PHRASE' },
  { term: 'What are the children doing?', translation: 'Что делают дети?', example: 'What are the children doing? They are listening to me.', kind: 'PHRASE' },
  { term: 'Are you enjoying the film?', translation: 'Тебе нравится фильм?', example: "'Are you enjoying the film?' 'Yes, it's very funny.'", kind: 'PHRASE' },
  { term: 'Is that clock working?', translation: 'Эти часы работают?', example: "'Is that clock working?' 'No, it's broken.'", kind: 'PHRASE' },
  { term: 'Yes, I am.', translation: 'Да. (краткий ответ)', example: "'Are you going now?' 'Yes, I am.'", kind: 'PHRASE' },
  { term: "No, I'm not.", translation: 'Нет. (краткий ответ)', example: "'Are you watching TV?' 'No, I'm not.'", kind: 'PHRASE' },
  { term: "No, he isn't.", translation: 'Нет. (краткий ответ о нём)', example: "'Is Ben working today?' 'No, he isn't.'", kind: 'PHRASE' },
  { term: "No, it isn't.", translation: 'Нет. (краткий ответ о погоде/предмете)', example: "'Is it raining?' 'No, it isn't.'", kind: 'PHRASE' },
  { term: "Yes, they are.", translation: 'Да. (краткий ответ о них)', example: "'Are your friends going?' 'Yes, they are.'", kind: 'PHRASE' },
]

// ─── Словарь юнита: слова, которые встречаются в заданиях ─────────────────────
// Глаголы — в начальной форме с to (to cry — «плакать»), чтобы слово не путалось
// с существительным. В тесте слов верен ответ и с to, и без.
const VOCAB: { term: string; translations: string[] }[] = [
  { term: 'to watch', translations: ['смотреть', 'смотреть (тв)'] },
  { term: 'tv', translations: ['телевизор', 'ТВ'] },
  { term: 'to go', translations: ['идти', 'ехать', 'ходить'] },
  { term: 'now', translations: ['сейчас', 'теперь'] },
  { term: 'to rain', translations: ['идти (о дожде)', 'дождь'] },
  { term: 'to enjoy', translations: ['наслаждаться', 'получать удовольствие', 'нравиться (занятие)'] },
  { term: 'film', translations: ['фильм', 'кино'] },
  { term: 'funny', translations: ['смешной', 'забавный', 'весёлый'] },
  { term: 'clock', translations: ['часы', 'часы (настенные)'] },
  { term: 'to work', translations: ['работать'] },
  { term: 'broken', translations: ['сломан', 'сломанный', 'разбит'] },
  { term: 'taxi', translations: ['такси'] },
  { term: 'to wait', translations: ['ждать', 'ожидать'] },
  { term: 'bus', translations: ['автобус'] },
  { term: 'to cry', translations: ['плакать', 'рыдать'] },
  { term: 'to eat', translations: ['есть', 'кушать'] },
  { term: 'to laugh', translations: ['смеяться', 'хохотать'] },
  { term: 'to look at', translations: ['смотреть на', 'смотреть (на)'] },
  { term: 'to read', translations: ['читать'] },
  { term: 'to wear', translations: ['носить (одежду)', 'надевать'] },
  { term: 'coat', translations: ['пальто'] },
  { term: 'to listen', translations: ['слушать'] },
  { term: 'to cook', translations: ['готовить', 'варить'] },
  { term: 'to come', translations: ['приходить', 'приезжать', 'подходить'] },
  { term: 'to feel', translations: ['чувствовать', 'чувствовать себя'] },
  { term: 'well', translations: ['хорошо', 'неплохо'] },
  { term: 'friends', translations: ['друзья', 'друзья (мн.)'] },
  { term: 'umbrella', translations: ['зонт', 'зонтик'] },
  { term: 'today', translations: ['сегодня'] },
  { term: 'tomorrow', translations: ['завтра'] },
  { term: 'to stay', translations: ['оставаться', 'останавливаться'] },
  { term: 'hotel', translations: ['отель', 'гостиница'] },
  { term: 'to study', translations: ['учиться', 'изучать', 'учить'] },
  { term: 'exam', translations: ['экзамен'] },
  { term: 'to do', translations: ['делать'] },
  { term: 'children', translations: ['дети', 'ребята'] },
  { term: 'parents', translations: ['родители'] },
  { term: 'cold', translations: ['холодно', 'холодный'] },
  { term: 'why', translations: ['почему', 'зачем'] },
  { term: 'what', translations: ['что', 'какой'] },
  { term: 'where', translations: ['куда', 'где'] },
  { term: 'who', translations: ['кто', 'кого'] },
]

const VOCAB_ALL = [...VOCAB]

// ─── Грамматика юнита ─────────────────────────────────────────────────────────
const GRAMMAR = [
  {
    title: 'Вопросы present continuous: am / is / are перед подлежащим',
    explanation:
      'Чтобы задать вопрос, меняем местами подлежащее и am/is/are: You are working → Are you working? She is sleeping → Is she sleeping? They are playing → Are they playing?',
    examples: [
      { text: "'Are you feeling OK?' 'Yes, I'm fine, thanks.'", translation: '«С тобой всё в порядке?» «Да, спасибо.»' },
      { text: "'Is it raining?' 'Yes, take an umbrella.'", translation: '«Дождь идёт?» «Да, возьми зонт.»' },
      { text: "'What's Paul doing?' 'He's studying for his exams.'", translation: '«Что делает Пол?» «Готовится к экзаменам.»' },
    ],
  },
  {
    title: 'Порядок слов: is/are + подлежащее + -ing',
    explanation:
      'am/is/are ставится ПЕРЕД подлежащим: Is Ben working today? (не Is working Ben today?), Where are those people going? (не Where are going those people?). Вопросительное слово — на самом первом месте.',
    examples: [
      { text: 'Is Ben working today?', translation: 'Бен сегодня работает?' },
      { text: 'What are the children doing?', translation: 'Что делают дети?' },
      { text: 'Where are those people going?', translation: 'Куда идут те люди?' },
    ],
  },
  {
    title: 'Краткие ответы: Yes, I am. / No, he isn\'t.',
    explanation:
      "В разговоре одного Yes/No мало — повторяем форму am/is/are: 'Are you going now?' 'Yes, I am.' 'Is it raining?' 'No, it isn't.' В утверждении форма не сокращается: Yes, I am (не Yes, I'm).",
    examples: [
      { text: "'Are you wearing a watch?' 'Yes, I am.'", translation: '«На тебе часы?» «Да.»' },
      { text: "'Is it raining?' 'No, it isn't.'", translation: '«Дождь идёт?» «Нет.»' },
      { text: "'Are your friends staying at a hotel?' 'No, they aren't.'", translation: '«Друзья остановились в отеле?» «Нет.»' },
    ],
  },
  {
    title: 'Вопросительные слова: What, Where, Why, Who',
    explanation:
      'What (что) / Where (куда, где) / Why (почему) / Who (кто, кого) ставим на первое место, затем am/is/are, затем подлежащее и -ing.',
    examples: [
      { text: 'Why are you wearing a coat?', translation: 'Почему ты в пальто?' },
      { text: "Where's Emily going?", translation: 'Куда идёт Эмили?' },
      { text: 'Who are you waiting for?', translation: 'Кого ты ждёшь?' },
    ],
  },
]

// ─── Правила адаптивных квизов (карточки между раундами) ──────────────────────
const RULES = [
  {
    tag: 'qform',
    title: 'Правило 1. Вопрос из утверждения',
    text: 'Переставьте **am / is / are** вперёд, перед подлежащим: You are working → **Are you working?** He is sleeping → **Is he sleeping?** Остальное не меняется.',
    examples: ['You are watching it → Are you watching it?', 'It is raining → Is it raining?', 'They are playing → Are they playing?'],
  },
  {
    tag: 'word',
    title: 'Правило 2. Порядок слов в вопросе',
    text: 'am/is/are стоит **ПЕРЕД подлежащим**: **Is Ben working today?** (не Is working Ben today?), **Where are those people going?** (не Where are going those people?). Вопросительное слово — самое первое.',
    examples: ['Is Ben working today?', 'What are the children doing?', 'Where are your friends going?'],
  },
  {
    tag: 'short',
    title: 'Правило 3. Краткие ответы',
    text: 'Не отвечайте просто «yes/no» — повторите форму: **Yes, I am. / No, he isn\'t. / Yes, they are.** В утверждении сокращения нет: **Yes, I am** (не Yes, I\'m).',
    examples: ["'Are you going now?' — 'Yes, I am.'", "'Is it raining?' — 'No, it isn't.'", "'Are they watching TV?' — 'No, they aren't.'"],
  },
  {
    tag: 'qword',
    title: 'Правило 4. Вопросительные слова',
    text: '**What** (что) / **Where** (куда, где) / **Why** (почему) / **Who** (кто, кого) — самое первое слово, затем am/is/are + подлежащее + -ing.',
    examples: ["What's Paul doing?", 'Why are you wearing a coat?', 'Who are you waiting for?'],
  },
  {
    tag: 'tr',
    title: 'Правило 5. Как переводить вопрос',
    text: 'По-русски «Ты сейчас работаешь?», по-английски: **Are you working (now)?** Найдите, **кто** действует (you → are, he/she/it → is, they → are), поставьте форму вперёд, добавьте **-ing**.',
    examples: ['Что делают дети? → What are the children doing?', 'Дождь идёт? → Is it raining?'],
  },
  {
    tag: 'listen',
    title: 'Правило 6. Как услышать вопрос',
    text: 'В начале вопроса ловите **Are you…? / Is she…? / Is it…?** и вопросительное слово: **What\'s…? Where are…? Why are…?** Услышали **isn\'t / aren\'t** — это отрицание в ответе.',
    examples: ["Are you feeling OK? — с тобой всё в порядке?", "Where are the children going? — куда идут дети?"],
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

// ── ЗАДАНИЕ 1 (упр. 4.1). Напишите вопросы по картинке ────────────────────────
// Формат учебника: подсказка в скобках + ответ, который вы услышите. Пишем вопрос целиком.
const EX1: Q[] = [
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос: (you / watch / it?) — вам ответили: «No, you can turn it off» (можешь выключить).', correctAnswer: 'Are you watching it?|Are you watching?', explanation: "you → are: Are you watching it? — «Ты (это) смотришь?»" },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос: (you / go / now?) — вам ответили: «Yes, see you tomorrow» (до завтра).', correctAnswer: 'Are you going now?|Are you going?', explanation: 'you → are: Are you going now? — «Ты сейчас уходишь?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос: (it / rain?) — вам ответили: «No, not at the moment» (нет, пока нет).', correctAnswer: 'Is it raining?', explanation: 'it — про погоду → is: Is it raining? — «Дождь идёт?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: "Составьте вопрос: (you / enjoy / the film?) — вам ответили: «Yes, it's very funny» (очень смешной).", correctAnswer: 'Are you enjoying the film?|Are you enjoying the movie?', explanation: 'you → are: Are you enjoying the film? — «Тебе нравится фильм?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: "Составьте вопрос: (that clock / work?) — вам ответили: «No, it's broken» (сломан).", correctAnswer: 'Is that clock working?', explanation: 'that clock — «он» → is: Is that clock working? — «Часы работают?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос: (you / wait / for a bus?) — вам ответили: «No, for a taxi» (нет, на такси).', correctAnswer: 'Are you waiting for a bus?|Are you waiting for the bus?|Are you waiting for a taxi?', explanation: 'you → are: Are you waiting for a bus? — «Ты ждёшь автобус?»' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Выберите правильный порядок слов: (you / watch / it?)', options: ['Are you watching it?', 'You are watching it?', 'Are watching you it?', 'Do you watching it?'], correctAnswer: 'Are you watching it?', explanation: 'am/is/are — ПЕРЕД подлежащим: Are you watching it?' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Выберите правильный порядок слов: (it / rain?)', options: ['Is it raining?', 'It is raining?', 'Is raining it?', 'Does it raining?'], correctAnswer: 'Is it raining?', explanation: 'it → is: Is it raining? — вспомогательный глагол выходит вперёд.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Выберите правильный порядок слов: (you / enjoy / the film?)', options: ['Are you enjoying the film?', 'You are enjoying the film?', 'Are enjoying you the film?', 'Are you enjoy the film?'], correctAnswer: 'Are you enjoying the film?', explanation: 'you → are: Are you enjoying the film? После are — глагол с -ing.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Выберите правильный порядок слов: (that clock / work?)', options: ['Is that clock working?', 'That clock is working?', 'Is working that clock?', 'Is that clock work?'], correctAnswer: 'Is that clock working?', explanation: 'that clock → is: Is that clock working? Глагол с -ing в конце.' },
]

// ── ЗАДАНИЕ 2 (упр. 4.2). Дополните вопросы: What / Where / Why + глагол ──────
// Глаголы из учебника: cry, eat, go, laugh, look at, read.
const EX2: Q[] = [
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Соберите вопрос: (What / you / read?)', correctAnswer: 'What are you reading?', explanation: 'What + are (you) + reading: What are you reading? — «Что ты читаешь?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Соберите вопрос: (Where / she / go?)', correctAnswer: 'Where is she going?', explanation: 'Where + is (she) + going: Where is she going? — «Куда она идёт?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Соберите вопрос: (What / they / eat?)', correctAnswer: 'What are they eating?', explanation: 'What + are (they) + eating: What are they eating? — «Что они едят?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Соберите вопрос: (Why / you / cry?)', correctAnswer: 'Why are you crying?|Why is he crying?|Why are they crying?', explanation: 'Why + are (you) + crying: Why are you crying? — «Почему ты плачешь?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Соберите вопрос: (What / they / laugh at?)', correctAnswer: 'What are they laughing at?', explanation: 'What + are (they) + laughing at: What are they laughing at? — «Над чем они смеются?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Соберите вопрос: (Why / you / laugh?)', correctAnswer: 'Why are you laughing?', explanation: 'Why + are (you) + laughing: Why are you laughing? — «Почему ты смеёшься?»' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'word', prompt: 'Выберите правильный порядок слов: (where / is / she / going)', options: ['Where is she going?', 'Where she is going?', 'Where going is she?', 'Where is going she?'], correctAnswer: 'Where is she going?', explanation: 'Вопросительное слово → is → подлежащее → -ing: Where is she going?' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'word', prompt: 'Выберите правильный порядок слов: (what / are / they / doing)', options: ['What are they doing?', 'What they are doing?', 'What doing they are?', 'What is they doing?'], correctAnswer: 'What are they doing?', explanation: 'What + are + they + doing: What are they doing?' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Why ___ crying? (you)', options: ['are you', 'you are', 'is you', 'do you'], correctAnswer: 'are you', explanation: 'you → are: Why are you crying?' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'What ___ they looking at?', options: ['are', 'is', 'am', 'do'], correctAnswer: 'are', explanation: 'they → are: What are they looking at?' },
]

// ── ЗАДАНИЕ 3 (упр. 4.3). Составьте вопросы из слов ───────────────────────────
// Главная точка упражнения: am/is/are стоит ПЕРЕД подлежащим.
const EX3: Q[] = [
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'word', prompt: 'Составьте вопрос из слов: (is / working / Ben / today)', correctAnswer: 'Is Ben working today?', explanation: 'Is + Ben + working (today): Is Ben working today? — «Бен сегодня работает?» Не Is working Ben today!' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Составьте вопрос из слов: (what / the children / are / doing)', correctAnswer: 'What are the children doing?', explanation: 'What + are + the children + doing: What are the children doing?' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос из слов: (you / are / listening / to me)', correctAnswer: 'Are you listening to me?', explanation: 'Are + you + listening to me: Are you listening to me? — «Ты меня слушаешь?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Составьте вопрос из слов: (where / your friends / are / going)', correctAnswer: 'Where are your friends going?', explanation: 'Where + are + your friends + going: Where are your friends going? Не Where are going your friends!' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос из слов: (are / watching / your parents / TV)', correctAnswer: 'Are your parents watching TV?', explanation: 'Are + your parents + watching TV: Are your parents watching TV?' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Составьте вопрос из слов: (what / Jessica / is / cooking)', correctAnswer: "What is Jessica cooking?|What's Jessica cooking?", explanation: 'What + is + Jessica + cooking: What is Jessica cooking? — «Что готовит Джессика?»' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qword', prompt: 'Составьте вопрос из слов: (why / you / are / looking / at me)', correctAnswer: 'Why are you looking at me?', explanation: 'Why + are + you + looking at me: Why are you looking at me?' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'qform', prompt: 'Составьте вопрос из слов: (is / coming / the bus)', correctAnswer: 'Is the bus coming?', explanation: 'Is + the bus + coming: Is the bus coming? — «Автобус подходит?»' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'word', prompt: 'Выберите правильный порядок слов: (is / working / Ben / today)', options: ['Is Ben working today?', 'Is working Ben today?', 'Ben is working today?', 'Is Ben today working?'], correctAnswer: 'Is Ben working today?', explanation: 'am/is/are ПЕРЕД подлежащим: Is Ben working today? (не Is working Ben today?)' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'word', prompt: 'Выберите правильный порядок слов: (where / your friends / are / going)', options: ['Where are your friends going?', 'Where going are your friends?', 'Where your friends are going?', 'Where are going your friends?'], correctAnswer: 'Where are your friends going?', explanation: 'am/is/are ПЕРЕД подлежащим: Where are your friends going? (не Where are going your friends?)' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'word', prompt: 'Выберите правильный порядок слов: (what / Jessica / is / cooking)', options: ['What is Jessica cooking?', 'What Jessica is cooking?', 'What is cooking Jessica?', 'What Jessica cooking is?'], correctAnswer: 'What is Jessica cooking?', explanation: 'What + is + Jessica + cooking: What is Jessica cooking?' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Are your parents ___ TV?', options: ['watching', 'watch', 'watches', 'are watching'], correctAnswer: 'watching', explanation: 'are уже стоит — после него глагол с -ing: Are your parents watching TV?' },
]

// ── ЗАДАНИЕ 4 (упр. 4.4). Краткие ответы ──────────────────────────────────────
// Отвечаем о себе, поэтому засчитываются оба правдивых варианта — но форма должна
// быть верной (Yes, I am / No, I'm not; в утверждении сокращения нет: не Yes, I'm).
const SHORT_YES_I = "Yes, I am|Yes I am|Yes, I am.|No, I'm not|No I'm not|No, I am not|No I am not"
const SHORT_YES_IT = "Yes, it is|Yes it is|No, it isn't|No it isn't|No, it is not"
const EX4: Q[] = [
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', ruleTag: 'short', prompt: "Ответьте кратко о себе: Are you watching TV?", correctAnswer: SHORT_YES_I, explanation: "Краткий ответ повторяет форму: Yes, I am. или No, I'm not. (не просто Yes/No и не Yes, I'm)" },
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', ruleTag: 'short', prompt: 'Ответьте кратко о себе: Are you wearing a watch?', correctAnswer: SHORT_YES_I, explanation: "На тебе часы? — Yes, I am. (да) или No, I'm not. (нет)" },
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', ruleTag: 'short', prompt: 'Ответьте кратко о себе: Are you eating something?', correctAnswer: SHORT_YES_I, explanation: "Ты сейчас ешь? — Yes, I am. или No, I'm not." },
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', ruleTag: 'short', prompt: 'Ответьте кратко о погоде: Is it raining?', correctAnswer: SHORT_YES_IT, explanation: "О погоде говорим через it: Yes, it is. или No, it isn't." },
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', ruleTag: 'short', prompt: 'Ответьте кратко о себе: Are you sitting on the floor?', correctAnswer: SHORT_YES_I, explanation: "Ты сидишь на полу? — Yes, I am. или No, I'm not." },
  { type: 'TEXT_INPUT', topic: 'GRAMMAR', ruleTag: 'short', prompt: 'Ответьте кратко о себе: Are you feeling well?', correctAnswer: SHORT_YES_I, explanation: "Ты хорошо себя чувствуешь? — Yes, I am. или No, I'm not." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'short', prompt: "'Are you going now?' — «Да». Выберите краткий ответ:", options: ['Yes, I am.', 'Yes, I do.', 'Yes, I going.', 'Yes, am I.'], correctAnswer: 'Yes, I am.', explanation: 'В утверждении форма не сокращается: Yes, I am. (не Yes, I\'m)' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'short', prompt: "'Is Ben working today?' — «Нет». Выберите краткий ответ:", options: ["No, he isn't.", "No, he not is.", "No, he doesn't.", "No, isn't he."], correctAnswer: "No, he isn't.", explanation: 'he → is: No, he isn\'t.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'short', prompt: "'Are your parents watching TV?' — «Нет». Выберите краткий ответ:", options: ["No, they aren't.", "No, they isn't.", "No, they don't.", "No, they are."], correctAnswer: "No, they aren't.", explanation: 'they → are: No, they aren\'t.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'short', prompt: "'Is it raining?' — «Да». Выберите краткий ответ:", options: ['Yes, it is.', 'Yes, it does.', 'Yes, is it.', 'Yes, it rainy.'], correctAnswer: 'Yes, it is.', explanation: 'it → is: Yes, it is.' },
]

// ── Пул «Практики юнита» (в заданиях урока не участвуют): аудирование и орфография ──
const PRACTICE_EXTRA: Q[] = [
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['С тобой всё в порядке?', 'Ты идёшь домой?', 'Ты ждёшь Сью?', 'Ты сегодня работаешь?'], correctAnswer: 'С тобой всё в порядке?', audioText: 'Are you feeling OK?', explanation: "Are you feeling OK? — «С тобой всё в порядке?»" },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Дождь идёт?', 'Светит солнце?', 'Дует ветер?', 'Идёт снег?'], correctAnswer: 'Дождь идёт?', audioText: 'Is it raining?', explanation: 'Is it raining? — «Дождь идёт?» О погоде — через it.' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Что делает Пол?', 'Где находится Пол?', 'Кого ждёт Пол?', 'Что сказал Пол?'], correctAnswer: 'Что делает Пол?', audioText: "What's Paul doing?", explanation: "What's Paul doing? = What is Paul doing? — «Что делает Пол?»" },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Куда идут дети?', 'Что делают дети?', 'Где дети?', 'Почему дети смеются?'], correctAnswer: 'Куда идут дети?', audioText: 'Where are the children going?', explanation: 'going — «идут»: Where are the children going?' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Кого ты ждёшь?', 'Что ты ждёшь?', 'Куда ты идёшь?', 'Почему ты ждёшь?'], correctAnswer: 'Кого ты ждёшь?', audioText: 'Who are you waiting for?', explanation: 'Who are you waiting for? — «Кого ты ждёшь?»' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Бен сегодня работает?', 'Бен сегодня отдыхает?', 'Бен дома?', 'Бен ждёт автобус?'], correctAnswer: 'Бен сегодня работает?', audioText: 'Is Ben working today?', explanation: 'Is + Ben + working: Is Ben working today?' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Тебе нравится фильм?', 'Ты смотришь телевизор?', 'Ты идёшь в кино?', 'Фильм уже закончился?'], correctAnswer: 'Тебе нравится фильм?', audioText: 'Are you enjoying the film?', explanation: 'enjoying — «получаешь удовольствие»: Are you enjoying the film?' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай вопрос и выбери перевод.', options: ['Почему ты в пальто?', 'Куда ты идёшь?', 'Почему ты смеёшься?', 'Что ты читаешь?'], correctAnswer: 'Почему ты в пальто?', audioText: 'Why are you wearing a coat?', explanation: 'wearing a coat — «в пальто»: Why are you wearing a coat?' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Глагол enjoy + ing — как правильно?', options: ['enjoying', 'enjoyinging', 'enjoyying', 'enjoing'], correctAnswer: 'enjoying', explanation: 'Обычный глагол — просто +ing: enjoy → enjoying.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Глагол look + ing — как правильно?', options: ['looking', 'looing', 'loocking', 'lookying'], correctAnswer: 'looking', explanation: 'Обычный глагол — просто +ing: look → looking.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Глагол listen + ing — как правильно?', options: ['listening', 'listenning', 'listennig', 'lisening'], correctAnswer: 'listening', explanation: 'Обычный глагол — просто +ing: listen → listening.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'qform', prompt: 'Глагол come + ing — как правильно?', options: ['coming', 'comeing', 'comming', 'commeing'], correctAnswer: 'coming', explanation: 'Глагол на -e: буква e исчезает — come → coming.' },
]

const ALL_QUESTIONS = [...EX1, ...EX2, ...EX3, ...EX4, ...PRACTICE_EXTRA]

// ─── Шаги урока: теория ───────────────────────────────────────────────────────
const THEORY_1 = {
  sections: [
    {
      heading: 'Сначала по-русски',
      paragraphs: [
        '**«Ты сейчас работаешь?»**, **«Дождь идёт?»**, **«Что он делает?»** — это вопросы про действия, которые происходят **сейчас**.',
        'В английском это тот же present continuous (am/is/are + -ing), но для вопроса **am/is/are выходят вперёд**, перед подлежащим.',
      ],
    },
    {
      heading: 'Утверждение → вопрос',
      table: {
        headers: ['Утверждение', 'Вопрос', 'Что изменилось'],
        rows: [
          ['You are working.', 'Are you working?', 'are вышло вперёд'],
          ['She is working.', 'Is she working?', 'is перед she'],
          ['They are playing.', 'Are they playing?', 'are перед they'],
          ['It is raining.', 'Is it raining?', 'it — про погоду'],
        ],
      },
    },
    {
      heading: 'Примеры из учебника',
      bullets: [
        {
          lead: "'Are you feeling OK?'",
          text: 'да/нет-вопрос про тебя',
          examples: [{ text: "'Yes, I'm fine, thanks.'", translation: '«Да, всё хорошо, спасибо»' }],
        },
        {
          lead: "'Is it raining?'",
          text: 'вопрос про погоду — всегда it',
          examples: [{ text: "'Yes, take an umbrella.'", translation: '«Да, возьми зонт»' }],
        },
        {
          lead: "Why are you wearing a coat?",
          text: 'вопрос с Why (почему)',
          examples: [{ text: "It's not cold.", translation: '«Не холодно»' }],
        },
      ],
    },
    {
      callout: { title: 'Запомните', text: 'Вопрос present continuous = am/is/are ПЕРЕД подлежащим. Остальное — как в утверждении.' },
    },
  ],
}

const THEORY_2 = {
  sections: [
    {
      heading: 'Одна схема для всех вопросов',
      paragraphs: ['Вопросительное слово (если нужно) → **am / is / are** → **подлежащее** → **глагол с -ing**. Остальное — как в утверждении.'],
      table: {
        headers: ['Схема', 'Пример', 'Перевод'],
        rows: [
          ['Is + Ben + working?', 'Is Ben working today?', 'Бен сегодня работает?'],
          ['What + are + the children + doing?', 'What are the children doing?', 'Что делают дети?'],
          ['Where + are + those people + going?', 'Where are those people going?', 'Куда идут те люди?'],
        ],
      },
    },
    {
      heading: 'Частая ошибка',
      paragraphs: ['По-русски «Где идут те люди?» — и хочется сказать «Where are going those people?». В английском так **нельзя**: am/is/are всегда стоит **перед** подлежащим.'],
      bullets: [
        {
          lead: 'Is Ben working today?',
          text: 'правильно',
          examples: [{ text: '(не Is working Ben today?)', translation: 'working не может выйти вперёд' }],
        },
        {
          lead: 'Where are those people going?',
          text: 'правильно',
          examples: [{ text: '(не Where are going those people?)', translation: 'are стоит перед those people' }],
        },
      ],
    },
    {
      callout: { title: 'Важно', text: 'Передвигать можно только am/is/are. Глагол с -ing всегда остаётся после подлежащего.' },
    },
  ],
}

const THEORY_3 = {
  sections: [
    {
      heading: 'В разговоре недостаточно Yes или No',
      paragraphs: ['По-английски на вопрос отвечают, повторяя форму am/is/are: **Yes, I am**, **No, he isn\'t**, **Yes, they are**. Так ответ звучит естественно и вежливо.'],
      table: {
        headers: ['Вопрос', 'Да', 'Нет'],
        rows: [
          ['Are you watching TV?', 'Yes, I am.', "No, I'm not."],
          ['Is it raining?', 'Yes, it is.', "No, it isn't."],
          ['Is Ben working today?', 'Yes, he is.', "No, he isn't."],
          ['Are they going?', 'Yes, they are.', "No, they aren't."],
        ],
      },
    },
    {
      heading: 'Одна ловушка',
      paragraphs: ['В утверждении форма **не сокращается**: правильно **Yes, I am**, а «Yes, I\'m» так не говорят. В отрицании сокращение есть: **No, I\'m not**.'],
      callout: { title: 'Пример диалога', text: "'Are you going now?' — 'Yes, I am.'  ·  'Is it raining?' — 'No, it isn\'t.'" },
    },
  ],
}

const THEORY_4 = {
  sections: [
    {
      heading: 'Четыре главных вопросительных слова',
      paragraphs: ['Вопросительное слово ставится **на первое место**, дальше всё как обычно: am/is/are + подлежащее + -ing.'],
      bullets: [
        {
          lead: 'What — что, какой',
          text: 'просим описание действия',
          examples: [
            { text: "What's Paul doing?", translation: 'Что делает Пол?' },
            { text: "He's studying for his exams.", translation: 'Он готовится к экзаменам.' },
          ],
        },
        {
          lead: 'Where — куда, где',
          text: 'просим место',
          examples: [
            { text: 'Where are the children going?', translation: 'Куда идут дети?' },
            { text: "They're watching TV.", translation: 'Они смотрят телевизор.' },
          ],
        },
        {
          lead: 'Why — почему',
          text: 'просим причину',
          examples: [{ text: 'Why are you wearing a coat?', translation: 'Почему ты в пальто?' }],
        },
        {
          lead: 'Who — кто, кого',
          text: 'просим человека',
          examples: [{ text: 'Who are you waiting for?', translation: 'Кого ты ждёшь?' }],
        },
      ],
    },
    {
      callout: { title: 'Слова-подсказки', text: '**now**, **Look!**, разговор по телефону — если спрашивают про «сейчас», это present continuous: What are you doing?' },
    },
  ],
}

// Подсказка о мягкой проверке для интро заданий
const FLEX_NOTE = "Полная и краткая формы равнозначны (What is Jessica cooking? = What's Jessica cooking?). Артикли a / an / the и лишние слова-маячки (now, today) ошибкой не считаются: если порядок слов present continuous верный, ответ засчитается, а места мелких расхождений подсветим. Знак вопроса можно не писать."

async function main() {
  const course = await db.course.findFirst({ where: { name: COURSE_NAME } })
  if (!course) throw new Error(`Курс «${COURSE_NAME}» не найден`)

  // Удаляем только прежний «Юнит 3» (если пересид) — юниты 1 и 2 не трогаем
  const removed = await db.unit.deleteMany({ where: { courseId: course.id, title: { startsWith: 'Юнит 3' } } })
  console.log(`Удалено прежних «Юнит 3»: ${removed.count}`)

  const unit = await db.unit.create({
    data: {
      courseId: course.id,
      title: 'Юнит 3. are you doing? (present continuous questions)',
      subtitle: 'Вопросы про «сейчас»: Are you…? What is he doing? · порядок слов · краткие ответы',
      order: 2,
      // 16 фраз-карточек (kind: PHRASE) + весь словарь юнита (kind: WORD) —
      // все слова лежат в таблице Word, поэтому правятся в редакторе юнита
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
      subtitle: 'вопросы present continuous — чему научитесь и где это пригодится',
      body: {
        objectives: [
          'Построите вопрос present continuous: Are you working? Is it raining?',
          'Поставите вопросительное слово What / Where / Why / Who на первое место',
          'Запомните порядок слов: am/is/are ПЕРЕД подлежащим (Is Ben working? — не Is working Ben?)',
          'Научитесь отвечать кратко: Yes, I am. No, he isn\'t.',
          'Выучите слова юнита на тесте — без них не справиться в заданиях',
          'Пройдёте 4 задания из учебника — от «Напишите вопросы» до кратких ответов',
        ],
        applications: [
          'Разговор с другом: Are you going now? — Yes, see you tomorrow!',
          'Разговор по телефону: What are you doing? — I\'m cooking dinner.',
          'Улица и погода: Is it raining? — No, not at the moment.',
          'Кино и развлечения: Are you enjoying the film? — Yes, it\'s very funny.',
        ],
      },
    },
    { order: 1, kind: 'THEORY', title: 'Шаг 1. Вопрос: am/is/are перед подлежащим', subtitle: 'You are working → Are you working?', body: THEORY_1 },
    { order: 2, kind: 'THEORY', title: 'Шаг 2. Порядок слов в вопросе', subtitle: 'Is Ben working today? · Where are those people going?', body: THEORY_2 },
    { order: 3, kind: 'THEORY', title: 'Шаг 3. Краткие ответы', subtitle: "Yes, I am. · No, he isn't. · No, they aren't.", body: THEORY_3 },
    { order: 4, kind: 'THEORY', title: 'Шаг 4. Вопросительные слова', subtitle: 'What / Where / Why / Who + am/is/are', body: THEORY_4 },
    {
      order: 5,
      kind: 'VOCAB_TEST',
      title: `Тест: слова юнита (${VOCAB_ALL.length})`,
      subtitle: 'Сначала выучим слова — они нужны в заданиях',
      body: {
        intro: 'В заданиях юнита встречаются эти слова — без них не справиться. Изучите список, затем пройдите тест: сначала 30 обязательных слов — за каждую ошибку пропущенное слово вернётся в конце очереди вместе с 5 словами на повторение. Когда обязательная часть будет пройдена без ошибок, выберите: идти дальше по юниту — или доучить остальные слова списка. У многих слов несколько равнозначных переводов — засчитывается любой. Глаголы даны в начальной форме с to; в тесте верен ответ и с to, и без.',
        words: VOCAB_ALL,
      },
    },
    quizStep(
      6,
      'Задание 1. Напишите вопросы',
      'Упражнение 4.1 · подсказки в скобках + ответ, который вы услышите',
      EX1,
      ['qform', 'tr'],
      `Упражнение 4.1 из учебника: составьте вопрос из подсказки в скобках — (you / watch / it?) → Are you watching it? В скобках после ответа — что вам ответили: «No, you can turn it off». Пишите вопрос целиком. ${FLEX_NOTE}`,
    ),
    quizStep(
      7,
      'Задание 2. Дополните вопросы',
      'Упражнение 4.2 · What / Where / Why + глаголы cry, eat, go, laugh, look at, read',
      EX2,
      ['qword', 'word', 'qform'],
      `Упражнение 4.2 из учебника: соберите вопросы с вопросительными словами. Глаголы: cry, eat, go, laugh, look at, read. Подсказка: (What / you / read?) → What are you reading? ${FLEX_NOTE}`,
    ),
    quizStep(
      8,
      'Задание 3. Составьте вопросы из слов',
      'Упражнение 4.3 · расставьте слова в правильном порядке',
      EX3,
      ['word', 'qform', 'qword'],
      `Упражнение 4.3 из учебника: составьте вопросы из слов — (is / working / Ben / today) → Is Ben working today? Помните: am/is/are стоит ПЕРЕД подлежащим (не Is working Ben today?), вопросительное слово — на первом месте. ${FLEX_NOTE}`,
    ),
    quizStep(
      9,
      'Задание 4. Краткие ответы',
      "Упражнение 4.4 · Yes, I am. / No, he isn't. и т.д.",
      EX4,
      ['short', 'qform'],
      `Упражнение 4.4 из учебника: напишите краткие ответы о себе. Отвечаете правдиво: смотрите телевизор — Yes, I am., нет — No, I'm not. Засчитываются оба варианта (да или нет), если форма верная. В утверждении сокращения нет: Yes, I am (не Yes, I'm). ${FLEX_NOTE}`,
    ),
    {
      order: 10,
      kind: 'VOCABULARY',
      title: 'Вокабуляр: фразы и слова юнита',
      subtitle: 'Ваш словарь этого юнита — фразы-вопросы урока и слова теста',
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
  groupCount('Задание 1 (упр. 4.1)', EX1)
  groupCount('Задание 2 (упр. 4.2)', EX2)
  groupCount('Задание 3 (упр. 4.3)', EX3)
  groupCount('Задание 4 (упр. 4.4)', EX4)
  groupCount('Практика (аудио/орфография)', PRACTICE_EXTRA)

  // ── Список для броугалли: слова юнита с равнозначными вариантами перевода ──
  const BROCCOLI_LIST_NAME = 'Юнит 3 · Слова урока'
  await db.broccoliList.deleteMany({ where: { name: BROCCOLI_LIST_NAME } })
  await db.broccoliList.create({
    data: {
      name: BROCCOLI_LIST_NAME,
      emoji: '📙',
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
