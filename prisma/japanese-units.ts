/**
 * Курс «Японский» — юниты по структуре вводных страниц учебника:
 *   Юнит 0    — как устроен японский звук и слог (あ い う え お, принцип CV, ん)
 *   Юнит 0.2  — долгие гласные и удвоение (っ)
 *   Юнит 0.3  — смягчённые слоги (きゃ しゅ ちょ)
 *   Юнит 0.4  — фразы на уроке и вежливые выражения
 *   Юнит 1.1  — «Кто я и кто ты?» (XはYです, отрицание, вопрос)
 *   Юнит 1.2  — тоже, принадлежность и обращение (も, の, 〜さん, 〜ちゃん)
 *   Юнит 1.3  — знакомство (はじめまして, 〜から きました, страны)
 *
 * Формат карточки (по концепту): 1-я строка — канa/слово крупно, 2-я — ромадзи
 * (в транскрипции, клавиатурная запись без макронов — так же пишут на клавиатуре),
 * 3-я — перевод на русский. Примеры — с каной и переводом.
 *
 * Используется скриптом prisma/add-japanese-units.ts (аддитивная вставка:
 * существующие курсы/юниты не трогаются).
 */

import type { UnitSeed } from './english-units';

export const japaneseCourse = {
  name: 'Японский',
  emoji: '🇯🇵',
  speechLang: 'ja-JP',
  description: 'Японский с нуля: звуки и слоги хираганы, первые фразы и диалоги знакомства.',
};

export const japaneseUnits: UnitSeed[] = [
  // ── Юнит 0. Как устроен японский звук и слог ────────────────────────────────
  {
    title: 'Юнит 0. Как устроен японский звук и слог',
    subtitle: 'あ い う え お — гласные, принцип слога и ん',
    words: [
      { term: 'あ', translation: 'гласная «а»', transcription: 'a', example: 'あめ (ame) — дождь' },
      { term: 'い', translation: 'гласная «и»', transcription: 'i', example: 'いえ (ie) — дом' },
      { term: 'う', translation: 'гласная «у» (губы трубочкой, без «ю»)', transcription: 'u', example: 'うみ (umi) — море' },
      { term: 'え', translation: 'гласная «э» (как в «эх»)', transcription: 'e', example: 'えき (eki) — вокзал' },
      { term: 'お', translation: 'гласная «о»', transcription: 'o', example: 'おと (oto) — звук' },
      { term: 'か', translation: 'слог «ка» (к + а)', transcription: 'ka', example: 'かさ (kasa) — зонт' },
      { term: 'た', translation: 'слог «та»', transcription: 'ta', example: 'たこ (tako) — осьминог' },
      { term: 'の', translation: 'слог «но»', transcription: 'no', example: 'のり (nori) — водоросль для роллов' },
      { term: 'ん', translation: 'согласный «н» (единственный без пары)', transcription: 'n', example: 'かん (kan) — банка' },
    ],
    grammar: [
      {
        title: '5 гласных — основа всех слогов',
        explanation:
          'В японском ровно 5 гласных: あ (a), い (i), う (u), え (e), お (o). Хирагана — слоговая азбука: каждый знак — один слог или гласная. Цель этого юнита — не выучить таблицы, а услышать базовые опоры. Звук «у» (う) — без сильного округления губ, ближе к «у», чем к «ю»; звука «ы» в японском нет вовсе.',
        examples: [
          { text: 'あ — a', translation: 'как «а» в «мама»' },
          { text: 'う — u', translation: 'губы трубочкой, без сильного акцента' },
          { text: 'え — e', translation: 'как «э» в «эх»' },
        ],
      },
      {
        title: 'Слог = согласный + гласный (CV) и одиночный ん',
        explanation:
          'Японский слог строится по принципу «согласный + гласный»: к+а = か (ka), т+а = た (ta), н+о = の (no). Согласный без гласного не произносится — единственное исключение: ん (n) в конце слога, звучит как обычное «н». Поэтому слово раскладывается на ровные слоги-«кирпичики»: かさ = ка-са.',
        examples: [
          { text: 'か — ka', translation: 'к + а' },
          { text: 'た — ta', translation: 'т + а' },
          { text: 'の — no', translation: 'н + о' },
          { text: 'ん — n', translation: '«н» в конце слога: かん (kan)' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как читается знак あ?',
        options: ['а', 'и', 'у', 'о'],
        correctAnswer: 'а',
        explanation: 'あ — гласная «а» (как в «мама»). В примере: あめ (ame) — дождь.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как читается знак お?',
        options: ['о', 'а', 'э', 'у'],
        correctAnswer: 'о',
        explanation: 'お — гласная «о». Пара для запоминания: あ/お, い/え — похожие формы, разные звуки.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'Слог «к + а» записывается как…',
        options: ['か', 'く', 'き', 'け'],
        correctAnswer: 'か',
        explanation: 'Принцип CV: согласный к + гласный а = か (ka). Слог — один знак, без отдельных букв.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'Чем является ん в слоге?',
        options: ['согласным «н»', 'гласной «а»', 'слогом «на»', 'удвоением'],
        correctAnswer: 'согласным «н»',
        explanation: 'ん — единственный согласный без пары гласного; в конце слога звучит как «н»: かん (kan).',
      },
    ],
  },

  // ── Юнит 0.2. Долгие гласные и удвоение (っ) ───────────────────────────────
  {
    title: 'Юнит 0.2. Долгие гласные и удвоение (っ)',
    subtitle: 'おかあさん, おにいさん, がっこう, きって',
    words: [
      { term: 'おかあさん', translation: 'мама', transcription: 'okaasan', example: 'おかあさんは いえに います。— Мама дома.' },
      { term: 'おにいさん', translation: 'старший брат', transcription: 'oniisan', example: 'おにいさんは がくせいです。— Старший брат — студент.' },
      { term: 'おばさん', translation: 'тётя', transcription: 'obasan', example: 'おばさんは やさしいです。— Тётя добрая.' },
      { term: 'おばあさん', translation: 'бабушка', transcription: 'obaasan', example: 'おばあさんは げんきです。— Бабушка бодрая.' },
      { term: 'がっこう', translation: 'школа', transcription: 'gakkou', example: 'がっこうは ここです。— Школа здесь.' },
      { term: 'きって', translation: 'почтовая марка', transcription: 'kitte', example: 'きってを ください。— Дайте, пожалуйста, марку.' },
      { term: 'ざっし', translation: 'журнал', transcription: 'zasshi', example: 'ざっしを よみます。— Читаю журнал.' },
      { term: 'ゆっくり', translation: 'медленно, не спеша', transcription: 'yukkuri', example: 'ゆっくり はなします。— Говорю медленно.' },
    ],
    grammar: [
      {
        title: 'Долгие гласные: одна гласная звучит вдвое дольше',
        explanation:
          'Долгота гласной — самостоятельный звук, она различает слова: おばさん (obasan — тётя) и おばあさん (obaasan — бабушка) — разные люди! Долгота пишется вторым знаком того же ряда: あ+あ (おかあさん), い+い (おにいさん), う+う (がっこう — gakkou, «гак-ко:»). Долгую гласную считайте отдельным слогом-морой: о-ка-а-сан = 4 моры.',
        examples: [
          { text: 'おかあさん — okaasan', translation: 'мама (долгая «а»)' },
          { text: 'おにいさん — oniisan', translation: 'старший брат (долгая «и»)' },
          { text: 'がっこう — gakkou', translation: 'школа (долгая «у» в конце)' },
        ],
      },
      {
        title: 'Маленькое っ (сокуон): удвоение согласного',
        explanation:
          'Маленькое っ НЕ читается само — оно удваивает следующий согласный: перед ним делается крошечная пауза, и согласный произносится дважды. きって = kit-te («кит-тэ» — марка), ざっし = zas-shi (журнал), ゆっくり = yuk-ku-ri (медленно). Не путайте с большим つ (tsu) — оно читается.',
        examples: [
          { text: 'きって — kitte', translation: 'марка: кит-тэ (пауза + т)' },
          { text: 'ざっし — zasshi', translation: 'журнал: дза-сси' },
          { text: 'ゆっくり — yukkuri', translation: 'медленно: юк-ку-ри' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'おかあさん — кто это?',
        options: ['мама', 'тётя', 'бабушка', 'старшая сестра'],
        correctAnswer: 'мама',
        explanation: 'Долгая «а»: okaasan — мама. Сравните: obasan (без долготы) — тётя.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'おばあさん — кто это?',
        options: ['бабушка', 'тётя', 'мама', 'девочка'],
        correctAnswer: 'бабушка',
        explanation: 'Долгая «аа»: obaasan — бабушка. Короткая obasan — тётя. Долгота меняет смысл!',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите ромадзи слова きって (почтовая марка)',
        correctAnswer: 'kitte',
        explanation: 'Маленькое っ удваивает согласную: kit-te. Пауза перед «т» обязателна.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Прослушайте и выберите, кто это',
        options: ['бабушка', 'тётя', 'мама', 'старшая сестра'],
        correctAnswer: 'бабушка',
        audioText: 'おばあさん',
        explanation: 'おばあさん (obaasan) — бабушка: слышится долгая «аа». おばさん (obasan) — тётя.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'Сколько слогов-мор в слове がっこう (gakkou, школа)?',
        options: ['четыре: га-к-ко-у', 'два: га-ко', 'три: га-кко-у', 'один'],
        correctAnswer: 'четыре: га-к-ко-у',
        explanation: 'が+っ+こ+う = 4 моры: га, пауза/«к», ко и долгая «у». Долгая гласная — отдельная мора.',
      },
    ],
  },

  // ── Юнит 0.3. Смягчённые слоги (きゃ しゅ ちょ) ────────────────────────────
  {
    title: 'Юнит 0.3. Смягчённые слоги (きゃ しゅ ちょ)',
    subtitle: 'きょう, おちゃ, でんしゃ, しょくどう',
    words: [
      { term: 'きょう', translation: 'сегодня', transcription: 'kyou', example: 'きょうは いい おてんきです。— Сегодня хорошая погода.' },
      { term: 'おちゃ', translation: 'чай', transcription: 'ocha', example: 'おちゃを のみます。— Пью чай.' },
      { term: 'でんしゃ', translation: 'поезд', transcription: 'densha', example: 'でんしゃで がっこうへ いきます。— Еду в школу на поезде.' },
      { term: 'しゅみ', translation: 'хобби', transcription: 'shumi', example: 'しゅみは ざっしです。— Моё хобби — журналы.' },
      { term: 'しょくどう', translation: 'столовая, ресторан', transcription: 'shokudou', example: 'しょくどうで ひるごはん。— Обед в столовой.' },
      { term: 'りょこう', translation: 'путешествие', transcription: 'ryokou', example: 'にほんりょこうは たのしいです。— Путешествие по Японии весёлое.' },
    ],
    grammar: [
      {
        title: 'Маленькие ゃ/ゅ/ょ — смягчение (один слог)',
        explanation:
          'Знак на «и» (き, し, ち, に, り…) + маленькая ゃ/ゅ/ょ = ОДИН слог с мягким согласным: きゃ (kya), しゅ (shu), ちょ (cho). Так получаются слова きょう (kyou — сегодня: きょ+う, два знака-две моры) и でんしゃ (densha — поезд: でん+しゃ). Маленький размер важен: しゃ — «ся», а しや — два слога «си-я».',
        examples: [
          { text: 'きょう — kyou', translation: 'сегодня: «кё+у»' },
          { text: 'しゅ — shu', translation: 'один слог «сю»' },
          { text: 'ちょ — cho', translation: 'один слог «чо»' },
          { text: 'でんしゃ — densha', translation: 'поезд: «дэн-ся»' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'おちゃ — что это?',
        options: ['чай', 'день', 'поезд', 'школа'],
        correctAnswer: 'чай',
        explanation: 'お+ちゃ — «ся»-слог смягчён: ocha — чай (уважительное お в начале).',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'きょう — что означает?',
        options: ['сегодня', 'чай', 'поезд', 'учитель'],
        correctAnswer: 'сегодня',
        explanation: 'きょう = きょ (один слог «кё») + う (долгая) = kyou — сегодня.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите ромадзи слова でんしゃ (поезд)',
        correctAnswer: 'densha',
        explanation: 'でん+しゃ: маленькая ゃ смягчает — densha («дэн-ся»).',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'Сколько слогов в しゃ?',
        options: ['один: «ся»', 'два: «си-я»', 'три', 'ноль'],
        correctAnswer: 'один: «ся»',
        explanation: '小 ゃ смягчает согласный: し+ゃ = один слог «ся». Большая や дала бы два слога «си-я».',
      },
    ],
  },

  // ── Юнит 0.4. Фразы на уроке и вежливые выражения ──────────────────────────
  {
    title: 'Юнит 0.4. Фразы на уроке и вежливые выражения',
    subtitle: 'はじめましょう, わかりました, ありがとう ございます',
    words: [
      { term: 'はじめましょう', translation: 'начнём (на уроке)', transcription: 'hajimemashou', example: 'Говорит учитель в начале урока.' },
      { term: 'わかりました', translation: 'понятно; я понял', transcription: 'wakarimashita', example: 'Ответ ученика, когда всё ясно.' },
      { term: 'わかりません', translation: 'не понимаю', transcription: 'wakarimasen', example: 'Вежливо: «не понял(а)».' },
      { term: 'もういちど おねがいします', translation: 'ещё раз, пожалуйста', transcription: 'mou ichido onegaishimasu', example: 'Просьба повторить фразу.' },
      { term: 'おはよう ございます', translation: 'доброе утро (вежливо)', transcription: 'ohayou gozaimasu', example: 'Утреннее приветствие.' },
      { term: 'こんにちは', translation: 'добрый день', transcription: 'konnichiwa', example: 'Дневное приветствие.' },
      { term: 'ありがとう ございます', translation: 'спасибо (вежливо)', transcription: 'arigatou gozaimasu', example: 'Вежливая благодарность.' },
      { term: 'すみません', translation: 'извините; простите', transcription: 'sumimasen', example: 'Извинение или привлечение внимания.' },
    ],
    grammar: [
      {
        title: 'Вежливые формы: -ました, -ません и ございます',
        explanation:
          'Фразы урока уже вежливые. Окончание -ました = «сделал» (わかりました — понял), -ません = отрицание (わかりません — не понимаю). Слово ございます усиливает вежливость приветствий и благодарности: おはよう → おはよう ございます, ありがとう → ありがとう ございます. Если нужно, чтобы фразу повторили: もういちど おねがいします («ещё раз, пожалуйста»).',
        examples: [
          { text: 'わかりました', translation: 'понятно (утверждение в прошлом)' },
          { text: 'わかりません', translation: 'не понимаю (отрицание)' },
          { text: 'おはよう ございます', translation: 'доброе утро — с ございます вежливее' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Что учитель говорит в начале урока?',
        options: ['はじめましょう', 'すみません', 'わかりません', 'おはよう ございます'],
        correctAnswer: 'はじめましょう',
        explanation: 'はじめましょう (hajimemashou) — «начнём». Говорится в начале занятия.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как вежливо сказать «спасибо»?',
        options: ['ありがとう ございます', 'すみません', 'こんにちは', 'はじめましょう'],
        correctAnswer: 'ありがとう ございます',
        explanation: 'Полная вежливая форма: arigatou gozaimasu. Короткая ありがとう — для друзей.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Прослушайте и выберите перевод',
        options: ['доброе утро', 'добрый день', 'спасибо', 'извините'],
        correctAnswer: 'доброе утро',
        audioText: 'おはよう ございます',
        explanation: 'おはよう ございます (ohayou gozaimasu) — вежливое «доброе утро».',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите ромадзи фразы «извините»',
        correctAnswer: 'sumimasen',
        explanation: 'すみません (sumimasen) — «извините»; также используется, чтобы привлечь внимание.',
      },
    ],
  },

  // ── Юнит 1.1. Кто я и кто ты? ───────────────────────────────────────────────
  {
    title: 'Юнит 1.1. Кто я и кто ты?',
    subtitle: 'Xは Yです — утверждение, отрицание (じゃありません) и вопрос (〜か)',
    words: [
      { term: 'わたし', translation: 'я', transcription: 'watashi', example: 'わたしは がくせいです。— Я студент.' },
      { term: 'あなた', translation: 'вы, ты', transcription: 'anata', example: 'あなたは せんせいですか。— Вы учитель?' },
      { term: 'あのひと', translation: 'он, она (тот человек)', transcription: 'ano hito', example: 'あのひとは ともだちです。— Он мой друг.' },
      { term: 'あのかた', translation: 'он, она (вежливо)', transcription: 'ano kata', example: 'あのかたは せんせいです。— Он/она учитель (вежливо).' },
      { term: 'せんせい', translation: 'учитель, преподаватель (о других, не о себе)', transcription: 'sensei', example: 'やまだせんせいは いしゃです。— господин Ямада — врач.' },
      { term: 'がくせい', translation: 'студент', transcription: 'gakusei', example: 'わたしは だいがくの がくせいです。— Я студент университета.' },
      { term: 'かいしゃいん', translation: 'служащий фирмы', transcription: 'kaishain', example: 'たなかさんは かいしゃいんです。— господин Танака — служащий фирмы.' },
      { term: 'いしゃ', translation: 'врач', transcription: 'isha', example: 'いしゃは びょういんに います。— Врач в больнице.' },
      { term: 'はい', translation: 'да', transcription: 'hai', example: 'はい、そうです。— Да, это так.' },
      { term: 'いいえ', translation: 'нет', transcription: 'iie', example: 'いいえ、ちがいます。— Нет, не так.' },
    ],
    grammar: [
      {
        title: 'Xは Yです — утверждение',
        explanation:
          'Базовая формула японского: ТЕМА + は + КТО/ЧТО + です. Частица は — показатель темы и в этой роли читается «wa» (не «ha»!). です — вежливое «есть/являюсь», стоит в конце. Внимание: は в формуле — это КИРИЛЛИЧЕСКОЙ ЗАПИСИ НЕТ, просто помните: знак хираганы は после существительного читается wa.',
        examples: [
          { text: 'わたしは せんせいです。— Watashi wa sensei desu.', translation: 'Я учитель.' },
          { text: 'わたしは かいしゃいんです。— Watashi wa kaishain desu.', translation: 'Я служащий фирмы.' },
        ],
      },
      {
        title: 'Отрицание: じゃありません',
        explanation:
          'Отрицание строится заменой です на じゃありません (= «не есть»). В разговорной речи чаще говорят じゃ ありません / じゃ ないです; в письменной и более строгой — では ありません (dewa arimasen). Порядок слов не меняется.',
        examples: [
          { text: 'あのひとは がくせいじゃ ありません。— Ano hito wa gakusei ja arimasen.', translation: 'Он (она) не студент.' },
          { text: 'わたしは せんせいでは ありません。— Watashi wa sensei dewa arimasen.', translation: 'Я не учитель (письменно).' },
        ],
      },
      {
        title: 'Вопрос с 〜か и ответы はい / いいえ',
        explanation:
          'Частица か в конце предложения превращает утверждение в вопрос БЕЗ перестановки слов: あなたは いしゃですか。— «Вы врач?». Короткий ответ: はい (да) или いいえ (нет) + краткое пояснение.',
        examples: [
          { text: 'あなたは いしゃですか。— Anata wa isha desu ka.', translation: 'Вы врач?' },
          { text: 'はい、いしゃです。— Hai, isha desu.', translation: 'Да, врач.' },
          { text: 'いいえ、いしゃじゃ ありません。— Iie, isha ja arimasen.', translation: 'Нет, не врач.' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'TRANSLATION',
        prompt: 'わたしは せんせいです。— как перевести?',
        options: ['Я учитель.', 'Он студент.', 'Вы врач?', 'Я не врач.'],
        correctAnswer: 'Я учитель.',
        explanation: 'わたし (я) + は (тема) + せんせい (учитель) + です (есть) = «Я учитель».',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'GRAMMAR',
        prompt: 'Как читается частица は в роли показателя темы (напишите ромадзи)?',
        correctAnswer: 'wa',
        explanation: 'Частица は читается «wa», а не «ha» — важнейшее правило чтения темы.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'あなたは がくせいですか。— что это?',
        options: ['Вопрос: «Вы студент?»', 'Утверждение: «Вы студент»', 'Отрицание: «Вы не студент»', 'Приветствие'],
        correctAnswer: 'Вопрос: «Вы студент?»',
        explanation: 'Частица か в конце делает предложение вопросом без перестановки слов.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'TRANSLATION',
        prompt: 'Как сказать «Я не врач»?',
        options: ['わたしは いしゃじゃ ありません。', 'わたしは いしゃです。', 'あなたは いしゃですか。', 'はい、いしゃです。'],
        correctAnswer: 'わたしは いしゃじゃ ありません。',
        explanation: 'Отрицание: です → じゃ ありません. «わたしは いしゃじゃ ありません» — я не врач.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Прослушайте и выберите перевод',
        options: ['Да, врач.', 'Нет, не врач.', 'Вы врач?', 'Он студент.'],
        correctAnswer: 'Да, врач.',
        audioText: 'はい、いしゃです。',
        explanation: 'はい (да) + いしゃです (врач-есть) = «Да, врач».',
      },
    ],
  },

  // ── Юнит 1.2. Тоже, принадлежность и обращение ─────────────────────────────
  {
    title: 'Юнит 1.2. Тоже, принадлежность и обращение',
    subtitle: 'も, の, 〜さん, 〜ちゃん, だれ',
    words: [
      { term: 'さん', translation: 'господин/госпожа (вежливый суффикс после имени/фамилии)', transcription: 'san', example: 'やまださん — господин Ямада' },
      { term: 'ちゃん', translation: 'ласкательный суффикс (обычно к детским именам)', transcription: 'chan', example: 'はなちゃん — Ханочка' },
      { term: 'だれ', translation: 'кто', transcription: 'dare', example: 'あのひとは だれですか。— Кто тот человек?' },
      { term: 'どなた', translation: 'кто (вежливо)', transcription: 'donata', example: 'あのかたは どなたですか。— Кто тот человек? (вежливо)' },
      { term: 'なんさい', translation: 'сколько лет (о возрасте)', transcription: 'nansai', example: 'なんさいですか。— Сколько вам лет?' },
      { term: 'ぎんこういん', translation: 'служащий банка', transcription: 'ginkouin', example: 'ぎんこういんは ここです。— Служащий банка здесь.' },
      { term: 'けんきゅうしゃ', translation: 'исследователь, учёный', transcription: 'kenkyuusha', example: 'あのかたは けんきゅうしゃです。— Он/она исследователь.' },
      { term: 'だいがく', translation: 'университет', transcription: 'daigaku', example: 'だいがくの せんせい — преподаватель университета' },
      { term: 'びょういん', translation: 'больница', transcription: 'byouin', example: 'いしゃは びょういんに います。— Врач в больнице.' },
    ],
    grammar: [
      {
        title: 'も — «тоже»',
        explanation:
          'Частица も ставится ВМЕСТО は, когда утверждается то же самое: わたしも かいしゃいんです (watashi mo kaishain desu) — «Я ТОЖЕ служащий фирмы». Тема-частица меняется: は → も.',
        examples: [
          { text: 'わたしも かいしゃいんです。— Watashi mo kaishain desu.', translation: 'Я тоже служащий фирмы.' },
          { text: 'たなかさんも せんせいです。— Tanaka-san mo sensei desu.', translation: 'господин Танака тоже учитель.' },
        ],
      },
      {
        title: 'の — принадлежность и связь',
        explanation:
          'Частица の связывает два существительных: Aの B = «B чего-то A» (чей? что?). だいがくの せんせい — преподаватель УНИВЕРСИТЕТА, ぎんこうの かいしゃいん — служащий БАНКА. Порядок: чье сначала, потом что.',
        examples: [
          { text: 'あのひとは だいがくの せんせいです。— Ano hito wa daigaku no sensei desu.', translation: 'Он/она преподаватель университета.' },
          { text: 'わたしは ぎんこうの かいしゃいんです。— Watashi wa ginkou no kaishain desu.', translation: 'Я служащий банка.' },
        ],
      },
      {
        title: 'Обращение: さん и ちゃん (и вежливое どなた)',
        explanation:
          'さん (san) — вежливый суффикс после фамилии/имени СОБЕСЕДНИКА или третьего лица; К СВОЕМУ имени さん НЕ добавляется никогда. ちゃん (chan) — ласковый суффикс, обычно к детским именам. Вопрос «кто?» нейтрально — だれ, вежливо — どなた. «Сколько лет?» — なんさい; о взрослом вежливо — おいくつですか.',
        examples: [
          { text: 'あのかたは どなたですか。— Ano kata wa donata desu ka.', translation: 'Кто тот человек? (вежливо)' },
          { text: 'あのかたは けんきゅうしゃです。— Ano kata wa kenkyuusha desu.', translation: 'Он/она исследователь.' },
          { text: 'わたしは リーです。— Watashi wa Rii desu.', translation: 'Я Ли (без さん к себе!)' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'TRANSLATION',
        prompt: 'わたしも かいしゃいんです。— как перевести?',
        options: ['Я тоже служащий фирмы.', 'Я служащий фирмы.', 'Он не служащий.', 'Вы служащий банка?'],
        correctAnswer: 'Я тоже служащий фирмы.',
        explanation: 'も вместо は = «тоже»: watashi MO kaishain desu — я тоже служащий фирмы.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'だいがくの せんせい — что означает?',
        options: ['преподаватель университета', 'студент и учитель', 'университетская больница', 'учитель и студент'],
        correctAnswer: 'преподаватель университета',
        explanation: 'の связывает: AのB — «B чего-то A»: だいがく (университет) の せんせい (учитель).',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'К чьему имени НЕ добавляют суффикс さん?',
        options: ['к своему собственному', 'к имени собеседника', 'к имени третьего лица', 'к фамилии учителя'],
        correctAnswer: 'к своему собственному',
        explanation: 'さん — знак уважения к ДРУГИМ. О себе говорят просто: わたしは リーです (без さん).',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как вежливо спросить возраст взрослого человека?',
        options: ['おいくつですか。', 'なんさいだ。', 'だれですか。', 'どなたですか。'],
        correctAnswer: 'おいくつですか。',
        explanation: 'おいくつですか — вежливый вопрос о возрасте. なんさいですか — нейтрально (о детях/сверстниках).',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите ромадзи слова けんきゅうしゃ (исследователь)',
        correctAnswer: 'kenkyuusha|kenkyusya',
        explanation: 'кэн-кю:у-ся: kenkyuusha — «исследователь»: しゃ — смягчённый слог.',
      },
    ],
  },

  // ── Юнит 1.3. Знакомство ───────────────────────────────────────────────────
  {
    title: 'Юнит 1.3. Знакомство',
    subtitle: 'はじめまして, 〜から きました, страны и национальности',
    words: [
      { term: 'はじめまして', translation: 'знакомьтесь (при первой встрече)', transcription: 'hajimemashite', example: 'Первая фраза при знакомстве.' },
      { term: 'おなまえは？', translation: 'как вас зовут?', transcription: 'onamae wa?', example: 'おなまえは？ — Рииです。— Меня зовут Ли.' },
      { term: '〜から きました', translation: 'я из … (прибыл из)', transcription: '-kara kimashita', example: 'ロシアから きました。— Я из России.' },
      { term: 'おくには どちらですか', translation: 'из какой вы страны?', transcription: 'okuni wa dochira desu ka', example: 'Вежливый вопрос при знакомстве.' },
      { term: 'はい、そうです', translation: 'да, это так (верно)', transcription: 'hai, sou desu', example: 'Подтверждение: «да, верно».' },
      { term: 'アメリカ', translation: 'Америка (США)', transcription: 'Amerika', example: 'アメリカじん — американец' },
      { term: 'イギリス', translation: 'Великобритания', transcription: 'Igirisu', example: 'イギリスじん — британец' },
      { term: 'にほん', translation: 'Япония', transcription: 'Nihon', example: 'にほんじん — японец' },
      { term: 'ロシア', translation: 'Россия', transcription: 'Roshia', example: 'ロシアじん — россиянин' },
      { term: '〜じん', translation: 'человек такой-то страны (национальность)', transcription: '-jin', example: 'にほん + じん = にほんじん — японец' },
      { term: 'えいご', translation: 'английский язык', transcription: 'eigo', example: 'えいごを はなします。— Говорю по-английски.' },
      { term: 'にほんご', translation: 'японский язык', transcription: 'nihongo', example: 'にほんごを べんきょうします。— Изучаю японский.' },
    ],
    grammar: [
      {
        title: 'Формула знакомства',
        explanation:
          'Диалог знакомства по схеме: はじめまして (знакомьтесь) → имя → 〜から きました (я из…) → どうぞ よろしく おねがいします (очень приятно). Спросить страну: おくには どちらですか; спросить имя: おなまえは? Подтвердить: はい、そうです (да, верно).',
        examples: [
          { text: 'はじめまして。ロシアから きました。— Hajimemashite. Roshia kara kimashita.', translation: 'Знакомьтесь. Я из России.' },
          { text: 'おくには どちらですか。— Okuni wa dochira desu ka.', translation: 'Из какой вы страны?' },
          { text: 'はい、そうです。— Hai, sou desu.', translation: 'Да, это так.' },
        ],
      },
      {
        title: 'Страна + じん = национальность, страна + ご = язык',
        explanation:
          'Национальность: название страны + じん (jin) — にほんじん (японец), アメリカじん (американец), ロシアじん (россиянин), イギリスじん (британец). Язык: страна + ご (go) — にほんご (японский язык), えいご (английский язык). Эти пары удобно запоминать таблицей: страна — национальность — язык.',
        examples: [
          { text: 'にほん → にほんじん → にほんご', translation: 'Япония → японец → японский язык' },
          { text: 'ロシア → ロシアじん', translation: 'Россия → россиянин' },
          { text: 'アメリカ → アメリカじん', translation: 'Америка → американец' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Что говорят при ПЕРВОЙ встрече?',
        options: ['はじめまして', 'こんにちは', 'ありがとう ございます', 'すみません'],
        correctAnswer: 'はじめまして',
        explanation: 'はじめまして (hajimemashite) — «знакомьтесь», первая фраза знакомства.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'TRANSLATION',
        prompt: '«Я из России» — как сказать по-японски?',
        options: ['ロシアから きました。', 'ロシアじん ですか。', 'おくには ロシアです。', 'ロシアは そうです。'],
        correctAnswer: 'ロシアから きました。',
        explanation: 'Страна + から (из) + きました (прибыл): Roshia kara kimashita — я из России.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'にほんじん — кто это?',
        options: ['японец', 'американец', 'россиянин', 'британец'],
        correctAnswer: 'японец',
        explanation: 'にほん (Япония) + じん (человек страны) = にほんじん — японец.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Прослушайте и выберите, что спрашивают',
        options: ['«Из какой вы страны?»', '«Как вас зовут?»', '«Сколько вам лет?»', '«Вы студент?»'],
        correctAnswer: '«Из какой вы страны?»',
        audioText: 'おくには どちらですか。',
        explanation: 'おくには どちらですか (okuni wa dochira desu ka) — «из какой вы страны?».',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите ромадзи слова イギリス (Великобритания)',
        correctAnswer: 'igirisu',
        explanation: 'イギリス (Igirisu) — Великобритания; イギリスじん — британец.',
      },
    ],
  },
];
