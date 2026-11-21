// Создание юнита 2 английского курса по учебнику (Murphy, Unit 3 «I am doing — present continuous»).
// Запуск: bun scripts/seed-english-unit2.ts
// Не трогает юнит 1! Удаляет только прежний «Юнит 2» (вместе с вопросами/словами/правилами/шагами — cascade)
// и создаёт новый: вокабуляр, грамматика, большой пул вопросов с ruleTag (для адаптивного квиза)
// и 7 шагов урока, включая адаптивную проверку раундами по 5 вопросов.
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const COURSE_NAME = 'Английский'

// ─── Вокабуляр: фразы present continuous из учебника ─────────────────────────
const WORDS = [
  { term: "I'm working.", translation: 'Я работаю (сейчас).', example: 'Please be quiet. I\'m working.' },
  { term: "She's eating an apple.", translation: 'Она ест яблоко.', example: "Look! She's eating an apple." },
  { term: "He's waiting for a bus.", translation: 'Он ждёт автобус.', example: "He isn't reading. He's waiting for a bus." },
  { term: "They're playing football.", translation: 'Они играют в футбол.', example: "They aren't walking. They're running." },
  { term: "It's raining.", translation: 'Идёт дождь.', example: 'Take an umbrella — it\'s raining.' },
  { term: 'The sun is shining.', translation: 'Солнце светит.', example: "The weather is nice. The sun isn't shining, but it isn't raining." },
  { term: "We're having dinner.", translation: 'Мы ужинаем.', example: "We're having dinner now. Can you call later?" },
  { term: "She's having a shower.", translation: 'Она принимает душ.', example: "Where's Sue? She's having a shower." },
  { term: 'The children are doing their homework.', translation: 'Дети делают уроки.', example: "The children aren't watching TV. They're doing their homework." },
  { term: 'The bus is coming.', translation: 'Автобус подходит.', example: "Hurry up! The bus is coming." },
  { term: "I'm not watching TV.", translation: 'Я не смотрю телевизор.', example: "You can turn off the television. I'm not watching it." },
  { term: "She's wearing a brown coat.", translation: 'Она в коричневом пальто.', example: "Look, there's Sarah. She's wearing a brown coat." },
  { term: 'Somebody is swimming in the river.', translation: 'Кто-то плывёт в реке.', example: 'Look! Somebody is swimming in the river.' },
  { term: 'Can you call later?', translation: 'Можешь перезвонить позже?', example: "We're having dinner now. Can you call later?" },
]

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

// ─── Правила адаптивного квиза (карточки между раундами) ──────────────────────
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

const RULE_TITLES: Record<string, string> = Object.fromEntries(RULES.map((r) => [r.tag, r.title]))

// ─── Пул вопросов: упражнения 3.1–3.4 и похожие варианты ──────────────────────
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

const QUESTIONS: Q[] = [
  // ── Правило 1: am / is / are (упр. 3.1, 3.2) ──
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'She ___ eating an apple.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'is', explanation: 'she → is: She\'s eating. He/she/it — всегда is.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'They ___ playing football.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'are', explanation: 'they → are: They\'re playing football.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'He ___ waiting for a bus.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'is', explanation: 'he → is: He\'s waiting for a bus.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'I ___ working now.', options: ['is', 'am', 'are', 'does'], correctAnswer: 'am', explanation: 'I → am: I\'m working. С местоимением I всегда am.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'We ___ having dinner.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'are', explanation: 'we → are: We\'re having dinner.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'The children ___ doing their homework.', options: ['is', 'are', 'am', 'be'], correctAnswer: 'are', explanation: 'children — много → are: The children are doing their homework.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'The bus ___ coming.', options: ['am', 'is', 'are', 'be'], correctAnswer: 'is', explanation: 'the bus — один предмет (it) → is: The bus is coming.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'form', prompt: 'The sun ___ shining.', options: ['are', 'is', 'am', 'be'], correctAnswer: 'is', explanation: 'the sun — it → is: The sun is shining.' },

  // ── Правило 2: отрицания (упр. 3.3, 3.4) ──
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Она не ест: She ___ eating.', options: ["isn't", "aren't", 'am not', 'not is'], correctAnswer: "isn't", explanation: "she → is not = isn't: She isn't eating (= She's not eating)." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Они не идут: They ___ walking.', options: ["isn't", "aren't", 'am not', 'not are'], correctAnswer: "aren't", explanation: "they → are not = aren't: They aren't walking." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Я не смотрю телевизор: I ___ watching TV.', options: ["isn't", "aren't", 'am not', "don't"], correctAnswer: 'am not', explanation: "I → am not: I'm not watching TV." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Солнце не светит: The sun ___ shining.', options: ["aren't", "isn't", 'am not', 'not is'], correctAnswer: "isn't", explanation: "the sun — it → isn't: The sun isn't shining." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Джейн не ужинает: Jane ___ having dinner.', options: ["aren't", "isn't", 'am not', 'not have'], correctAnswer: "isn't", explanation: "Jane — она → isn't: Jane isn't having dinner." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'neg', prompt: 'Мы вас не слушаем: We ___ listening to you.', options: ["isn't", "aren't", 'am not', 'not are'], correctAnswer: "aren't", explanation: "we → aren't: We aren't listening to you." },

  // ── Правило 3: орфография -ing (Appendix 5) ──
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол come + ing — как правильно?', options: ['comeing', 'coming', 'commeing', 'comming'], correctAnswer: 'coming', explanation: 'Глагол на -e: буква e исчезает — come → coming.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол run + ing — как правильно?', options: ['runing', 'running', 'runnning', 'ranning'], correctAnswer: 'running', explanation: 'Короткий глагол: согласная удваивается — run → running.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол write + ing — как правильно?', options: ['writeing', 'writting', 'writing', 'wrieting'], correctAnswer: 'writing', explanation: 'Глагол на -e: e исчезает — write → writing.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол sit + ing — как правильно?', options: ['siting', 'sitting', 'sittting', 'satting'], correctAnswer: 'sitting', explanation: 'Короткий глагол: t удваивается — sit → sitting.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол swim + ing — как правильно?', options: ['swiming', 'swimming', 'swimmming', 'swamming'], correctAnswer: 'swimming', explanation: 'Короткий глагол: m удваивается — swim → swimming.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол dance + ing — как правильно?', options: ['danceing', 'danccing', 'dancing', 'danceying'], correctAnswer: 'dancing', explanation: 'Глагол на -e: e исчезает — dance → dancing.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'spell', prompt: 'Глагол lie + ing — как правильно?', options: ['lieing', 'lying', 'liying', 'lyeing'], correctAnswer: 'lying', explanation: 'ie → y: lie → lying.' },

  // ── Правило 4: что происходит сейчас (упр. 3.2) ──
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'Where's John?' 'He's in the kitchen. He ___.'", options: ['cooks', 'is cooking', 'cook', 'are cooking'], correctAnswer: 'is cooking', explanation: "Говорим о том, что он делает СЕЙЧАС → present continuous: He's cooking." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'Look! Somebody ___ in the river.', options: ['swims', 'is swimming', 'swim', 'are swimming'], correctAnswer: 'is swimming', explanation: "Look! — смотри, происходит сейчас: Somebody is swimming." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'We're here on holiday. We ___ at the Central Hotel.'", options: ['stay', 'stays', 'are staying', 'is staying'], correctAnswer: 'are staying', explanation: 'we → are + -ing: We are staying at the Central Hotel.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'Where's Sue?' 'She ___ a shower.'", options: ['has', 'is having', 'have', 'are having'], correctAnswer: 'is having', explanation: "she → is + -ing: She's having a shower." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'They ___ a new hotel in the city centre at the moment.', options: ['build', 'builds', 'are building', 'is building'], correctAnswer: 'are building', explanation: 'at the moment — сейчас, they → are building.' },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: 'Please be quiet. I ___ . (work)', options: ['works', 'am working', 'is working', 'work'], correctAnswer: 'am working', explanation: "Please be quiet — прошу тишины, потому что работаю СЕЙЧАС: I'm working." },
  { type: 'MULTIPLE_CHOICE', topic: 'GRAMMAR', ruleTag: 'now', prompt: "'You can turn off the television. I ___ it.'", options: ['am not watching', 'not watching', "isn't watching", "don't watch"], correctAnswer: 'am not watching', explanation: "I → am not + -ing: I'm not watching it — я его сейчас не смотрю." },

  // ── Правило 5: перевод (упр. 3.1–3.4 в формате перевода) ──
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи на английский: Она ест яблоко.', correctAnswer: "She's eating an apple|She is eating an apple", explanation: "she → is + eating: She's eating an apple." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Он ждёт автобус.', correctAnswer: "He's waiting for a bus|He is waiting for a bus", explanation: "he → is + waiting: He's waiting for a bus." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Они играют в футбол.', correctAnswer: "They're playing football|They are playing football", explanation: "they → are + playing: They're playing football." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Я сейчас работаю.', correctAnswer: "I'm working|I am working", explanation: "I → am + working: I'm working." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Она принимает душ.', correctAnswer: "She's having a shower|She is having a shower", explanation: "have a shower — «принимать душ»: She's having a shower." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Дети делают уроки.', correctAnswer: 'The children are doing their homework|The children are doing homework', explanation: 'children — мн. число → are + doing: The children are doing their homework.' },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Идёт дождь.', correctAnswer: "It's raining|It is raining", explanation: "Погода всегда с it: It's raining." },
  { type: 'TEXT_INPUT', topic: 'TRANSLATION', ruleTag: 'tr', prompt: 'Переведи: Мы ужинаем.', correctAnswer: "We're having dinner|We are having dinner", explanation: "have dinner — «ужинать»: We're having dinner." },

  // ── Правило 6: аудирование ──
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Она ест яблоко.', 'Она читает книгу.', 'Она ждёт автобус.', 'Она готовит ужин.'], correctAnswer: 'Она ест яблоко.', audioText: "She's eating an apple.", explanation: "She's eating an apple — Она ест яблоко." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Он ждёт автобус.', 'Он едет на автобусе.', 'Он покупает билет.', 'Он опаздывает на работу.'], correctAnswer: 'Он ждёт автобус.', audioText: "He's waiting for a bus.", explanation: "waiting for — «ждёт»: He's waiting for a bus." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Они играют в футбол.', 'Они смотрят футбол.', 'Они делают уроки.', 'Они ужинают.'], correctAnswer: 'Они играют в футбол.', audioText: "They're playing football.", explanation: "They're playing football — Они играют в футбол." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Я сейчас работаю, пожалуйста, потише.', 'Я сейчас отдыхаю.', 'Я уже закончил работу.', 'Я работаю по ночам.'], correctAnswer: 'Я сейчас работаю, пожалуйста, потише.', audioText: "I'm working now, please be quiet.", explanation: "Please be quiet — «пожалуйста, потише»." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Автобус подходит.', 'Автобус уже уехал.', 'Мы ждём автобус.', 'Автобус едет медленно.'], correctAnswer: 'Автобус подходит.', audioText: 'The bus is coming.', explanation: "coming — «подъезжает/подходит»: The bus is coming." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Дети делают уроки.', 'Дети смотрят телевизор.', 'Дети играют в парке.', 'Дети ужинают.'], correctAnswer: 'Дети делают уроки.', audioText: 'The children are doing their homework.', explanation: 'doing their homework — «делают уроки».' },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Идёт дождь.', 'Светит солнце.', 'Идёт снег.', 'Дует ветер.'], correctAnswer: 'Идёт дождь.', audioText: "It's raining.", explanation: "It's raining — Идёт дождь." },
  { type: 'LISTENING', topic: 'LISTENING', ruleTag: 'listen', prompt: 'Прослушай фразу и выбери перевод.', options: ['Мы сейчас ужинаем. Можешь перезвонить позже?', 'Мы сейчас завтракаем. Звони пораньше.', 'Мы ужинаем в ресторане завтра.', 'Мы обедаем каждый день.'], correctAnswer: 'Мы сейчас ужинаем. Можешь перезвонить позже?', audioText: "We're having dinner now. Can you call later?", explanation: "having dinner — «ужинаем»; call later — «перезвонить позже»." },
]

// ─── Шаги урока ───────────────────────────────────────────────────────────────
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
      words: { create: WORDS.map((w, i) => ({ ...w, order: i })) },
      grammar: { create: GRAMMAR.map((g, i) => ({ ...g, order: i })) },
      questions: { create: QUESTIONS.map((q) => ({ ...q, explanation: q.explanation ?? '' })) },
    },
  })

  const questions = await db.question.findMany({ where: { unitId: unit.id }, orderBy: { createdAt: 'asc' } })
  const questionIds = questions.map((q) => q.id)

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
          'Поймёте на слух фразы о том, что происходит сейчас',
        ],
        applications: [
          'Бытовые разговоры: кто чем сейчас занят, где кто находится',
          'Разговор по телефону: We\'re having dinner now. Can you call later?',
          'Улица и погода: Look! It\'s raining — «Смотри, идёт дождь»',
          'Описания фото и видео: кто что делает прямо в кадре',
        ],
      },
    },
    {
      order: 1,
      kind: 'THEORY',
      title: 'Шаг 1. Что такое present continuous: am/is/are + -ing',
      subtitle: 'Как сказать, что происходит прямо сейчас',
      body: THEORY_1,
    },
    {
      order: 2,
      kind: 'THEORY',
      title: 'Шаг 2. Краткие формы и отрицания',
      subtitle: "I'm, she's, they're · I'm not, isn't, aren't",
      body: THEORY_2,
    },
    {
      order: 3,
      kind: 'THEORY',
      title: 'Шаг 3. Орфография: как добавить -ing',
      subtitle: 'come → coming, run → running, lie → lying',
      body: THEORY_3,
    },
    {
      order: 4,
      kind: 'THEORY',
      title: 'Шаг 4. Когда говорят в present continuous',
      subtitle: 'Действие происходит в момент речи: now, Look!, Please be quiet',
      body: THEORY_4,
    },
    {
      order: 5,
      kind: 'QUIZ',
      title: 'Шаг 5. Проверка: раунды по 5 вопросов',
      subtitle: 'Ошибка в раунде — покажем правило и дадим новую пятёрку',
      body: {
        questionIds,
        batchSize: 5,
        rules: RULES,
        intro:
          'Отвечайте по 5 вопросов за раунд. Если в раунде есть ошибки — покажем правила, которые надо знать, и дадим новую пятёрку похожих, но других вопросов. Раунд без ошибок завершает проверку!',
      },
    },
    {
      order: 6,
      kind: 'VOCABULARY',
      title: 'Шаг 6. Вокабуляр: 14 фраз',
      subtitle: 'Ваш список фраз этого юнита',
      body: {
        intro: 'Нажмите 🔊, чтобы прослушать фразу. Эти фразы встретятся вам в практике и дуэлях.',
      },
    },
  ]

  for (const s of steps) {
    await db.lessonStep.create({
      data: { unitId: unit.id, order: s.order, kind: s.kind, title: s.title, subtitle: s.subtitle, body: s.body as object },
    })
  }

  const byRule: Record<string, number> = {}
  for (const q of QUESTIONS) byRule[RULE_TITLES[q.ruleTag] ?? q.ruleTag] = (byRule[RULE_TITLES[q.ruleTag] ?? q.ruleTag] ?? 0) + 1
  console.log(`Создан юнит ${unit.id} «${unit.title}» (order ${unit.order})`)
  console.log(`Слов: ${WORDS.length} · Правил: ${GRAMMAR.length} · Вопросов: ${QUESTIONS.length} · Шагов: ${steps.length}`)
  console.log('Вопросы по правилам:')
  for (const [k, v] of Object.entries(byRule)) console.log(`  ${k}: ${v}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
