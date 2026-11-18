/**
 * Юнит 1 курса «Английский» — «Юнит 1. am/is/are».
 * Лексика юнита — фразы пользователя. К каждой из 10 озвученных фраз
 * приложен его собственный аудиофайл (public/audio/unit1/*.mp3):
 * карточки слов и аудирование проигрывают эти файлы, TTS остаётся резервом
 * (у фраз «I'm interested in art» и «I'm scared of dogs» своего аудио нет).
 *
 * Данные зеркалят реальный контент БД; для 4 фраз добавлены новые
 * LISTENING-вопросы с пользовательским аудио (итого 10 аудиовопросов).
 *
 * Используется двумя скриптами:
 *   - prisma/seed.ts               (полное пересеивание)
 *   - prisma/update-unit1-audio.ts (аддитивное обновление только юнита 1)
 */

import type { UnitSeed } from './english-units';

const EXPL_LENIENT = 'Краткая и полная форма равнозначны: I\u2019m = I am, isn\u2019t = is not. Пунктуация не влияет на проверку.';

export const englishUnit1: UnitSeed = {
  title: 'Юнит 1. am/is/are',
  subtitle: 'Утвердительные, отрицательные и вопросительные предложения',
  words: [
    { term: "I'm interested in art.", translation: 'Я интересуюсь искусством.', transcription: '', example: '' },
    { term: "I'm scared of dogs.", translation: 'Я боюсь собак.', transcription: '', example: '' },
    { term: "I'm cold.", translation: 'Мне холодно.', transcription: '', example: '', audioUrl: '/audio/unit1/09-im-cold.mp3' },
    { term: 'Steve is ill.', translation: 'Стив болен.', transcription: '', example: '', audioUrl: '/audio/unit1/10-steve-is-ill.mp3' },
    { term: "He's in bed.", translation: 'Он в постели.', transcription: '', example: '', audioUrl: '/audio/unit1/08-hes-in-bed.mp3' },
    { term: "It's ten o'clock.", translation: 'Десять часов.', transcription: '', example: '', audioUrl: '/audio/unit1/07-its-ten-oclock.mp3' },
    { term: "You're late again.", translation: 'Ты опять опоздал.', transcription: '', example: '', audioUrl: '/audio/unit1/06-youre-late-again.mp3' },
    { term: "I'm tired, but I'm not hungry.", translation: 'Я устал, но не голоден.', transcription: '', example: '', audioUrl: '/audio/unit1/05-im-tired-not-hungry.mp3' },
    { term: "It's sunny today, but it isn't warm.", translation: 'Сегодня солнечно, но не тепло.', transcription: '', example: '', audioUrl: '/audio/unit1/04-its-sunny-today.mp3' },
    { term: "That's very kind of you.", translation: 'Это очень мило с твоей стороны.', transcription: '', example: '', audioUrl: '/audio/unit1/03-thats-very-kind-of-you.mp3' },
    { term: "Look! There's Chris.", translation: 'Смотри! Вон Крис.', transcription: '', example: '', audioUrl: '/audio/unit1/01-look-theres-chris.mp3' },
    { term: "Here's your key.", translation: 'Вот твой ключ.', transcription: '', example: '', audioUrl: '/audio/unit1/02-heres-your-key.mp3' },
  ],
  grammar: [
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
  ],
  questions: [
    // ── Лексика: перевод фраз ───────────────────────────────────
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи на английский: Мне холодно.',
      correctAnswer: "I'm cold|I am cold",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Я боюсь собак.',
      correctAnswer: "I'm scared of dogs|I am scared of dogs",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Я интересуюсь искусством.',
      correctAnswer: "I'm interested in art|I am interested in art",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Стив болен.',
      correctAnswer: 'Steve is ill',
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Он в постели.',
      correctAnswer: "He's in bed|He is in bed",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Десять часов.',
      correctAnswer: "It's ten o'clock|It is ten o'clock",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Ты опять опоздал.',
      correctAnswer: "You're late again|You are late again",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Я устал, но не голоден.',
      correctAnswer: "I'm tired, but I'm not hungry|I am tired but I am not hungry",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Сегодня солнечно, но не тепло.',
      correctAnswer: "It's sunny today, but it isn't warm|It is sunny today but it is not warm",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Это очень мило с твоей стороны.',
      correctAnswer: "That's very kind of you|That is very kind of you",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Смотри! Вон Крис.',
      correctAnswer: "Look! There's Chris|Look there is Chris",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'VOCABULARY',
      prompt: 'Переведи: Вот твой ключ.',
      correctAnswer: "Here's your key|Here is your key",
      explanation: EXPL_LENIENT,
    },

    // ── Лексика: выбор варианта ─────────────────────────────────
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'VOCABULARY',
      prompt: 'Как переводится I\u2019m scared of dogs?',
      options: ['Я боюсь собак.', 'Я завожу собак.', 'Мне нравятся собаки.', 'У меня нет собаки.'],
      correctAnswer: 'Я боюсь собак.',
      explanation: 'scared of — «бояться»: I\u2019m scared of dogs — Я боюсь собак.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'VOCABULARY',
      prompt: 'Как переводится It\u2019s sunny today, but it isn\u2019t warm?',
      options: ['Сегодня солнечно, но не тепло.', 'Сегодня тепло, но не солнечно.', 'Сегодня пасмурно и холодно.', 'Сегодня солнечно и очень тепло.'],
      correctAnswer: 'Сегодня солнечно, но не тепло.',
      explanation: 'but — «но», isn\u2019t warm — «не тепло».',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'VOCABULARY',
      prompt: 'Как переводится That\u2019s very kind of you?',
      options: ['Это очень мило с твоей стороны.', 'Ты очень вежливый человек.', 'Мне нравится твоя идея.', 'Не за что.'],
      correctAnswer: 'Это очень мило с твоей стороны.',
      explanation: 'That\u2019s very kind of you — вежливая реакция на помощь: «Это очень мило с твоей стороны».',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'VOCABULARY',
      prompt: 'Как переводится You\u2019re late again?',
      options: ['Ты опять опоздал.', 'Ты снова прав.', 'Ты слишком рано пришёл.', 'Ты забыл свои ключи.'],
      correctAnswer: 'Ты опять опоздал.',
      explanation: 'late — «поздно/опоздал», again — «опять, снова».',
    },

    // ── Грамматика ──────────────────────────────────────────────
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'I ___ tired.',
      options: ['am', 'is', 'are', 'be'],
      correctAnswer: 'am',
      explanation: 'I am — с местоимением I всегда am. I\u2019m tired — Я устал.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'She ___ my sister.',
      options: ['is', 'am', 'are', 'be'],
      correctAnswer: 'is',
      explanation: 'he/she/it → is: She\u2019s my sister.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'We ___ hungry.',
      options: ['are', 'am', 'is', 'be'],
      correctAnswer: 'are',
      explanation: 'we/you/they → are: We\u2019re hungry.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: "It ___ ten o'clock.",
      options: ['is', 'am', 'are', 'be'],
      correctAnswer: 'is',
      explanation: 'Время всегда с is: It\u2019s ten o\u2019clock.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'They ___ in bed.',
      options: ['are', 'is', 'am', 'be'],
      correctAnswer: 'are',
      explanation: 'they → are: They\u2019re in bed.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'I ___ not scared of dogs.',
      options: ['am', 'is', 'are', 'be'],
      correctAnswer: 'am',
      explanation: 'I am not = I\u2019m not.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Отрицание: It ___ warm today.',
      options: ["isn't", "aren't", 'am not', 'not is'],
      correctAnswer: "isn't",
      explanation: 'it is not = it isn\u2019t: It isn\u2019t warm today.',
    },
    {
      type: 'TEXT_INPUT',
      topic: 'GRAMMAR',
      prompt: 'Вставь глагол: The bakery ___ new.',
      correctAnswer: 'is',
      explanation: 'The bakery — это it, поэтому is.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Дуэль в булочной «Галлины» 🥐 Look! The buns ___ fresh!',
      options: ['are', 'is', 'am', 'be'],
      correctAnswer: 'are',
      explanation: 'buns — множественное число → are: The buns are fresh.',
    },

    // ── Лексика булочной ────────────────────────────────────────
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'VOCABULARY',
      prompt: 'Дуэль в булочной «Галлины». Продавец протягивает булочку. Что он говорит?',
      options: ["Here's your bun!", "You're late again!", "I'm scared of dogs!", 'Steve is ill!'],
      correctAnswer: "Here's your bun!",
      explanation: 'Here\u2019s your… — «Вот ваш…», так отдают покупку.',
    },

    // ── Перевод ─────────────────────────────────────────────────
    {
      type: 'TEXT_INPUT',
      topic: 'TRANSLATION',
      prompt: 'Переведи: Я не голоден.',
      correctAnswer: "I'm not hungry|I am not hungry",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'TRANSLATION',
      prompt: 'Переведи: Они дома.',
      correctAnswer: "They're at home|They are at home",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'TRANSLATION',
      prompt: 'Переведи: Он болен.',
      correctAnswer: "He's ill|He is ill",
      explanation: EXPL_LENIENT,
    },
    {
      type: 'TEXT_INPUT',
      topic: 'TRANSLATION',
      prompt: 'Переведи: Мы устали.',
      correctAnswer: "We're tired|We are tired",
      explanation: EXPL_LENIENT,
    },

    // ── Аудирование: голоса пользователя (audioUrl) ─────────────
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "I'm cold.",
      audioUrl: '/audio/unit1/09-im-cold.mp3',
      options: ['Мне холодно.', 'Мне жарко.', 'Мне скучно.', 'Мне страшно.'],
      correctAnswer: 'Мне холодно.',
      explanation: 'I\u2019m cold — Мне холодно.',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: 'Steve is ill.',
      audioUrl: '/audio/unit1/10-steve-is-ill.mp3',
      options: ['Стив болен.', 'Стив дома.', 'Стив опоздал.', 'Стив голоден.'],
      correctAnswer: 'Стив болен.',
      explanation: 'ill — больной: Steve is ill.',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "It's ten o'clock.",
      audioUrl: '/audio/unit1/07-its-ten-oclock.mp3',
      options: ['Десять часов.', 'Двадцать минут десятого.', 'Полночь.', 'Два часа.'],
      correctAnswer: 'Десять часов.',
      explanation: 'It\u2019s ten o\u2019clock — Десять часов.',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "Here's your key.",
      audioUrl: '/audio/unit1/02-heres-your-key.mp3',
      options: ['Вот твой ключ.', 'Вот твоя книга.', 'Вот твой дом.', 'Твой ключ у меня.'],
      correctAnswer: 'Вот твой ключ.',
      explanation: 'Here\u2019s your key — Вот твой ключ.',
    },
    // Новые аудиовопросы на оставшиеся файлы пользователя
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "Look! There's Chris.",
      audioUrl: '/audio/unit1/01-look-theres-chris.mp3',
      options: ['Смотри! Вон Крис.', 'Смотри! Вон Стив.', 'Крис смотрит на тебя.', 'Вот твой ключ.'],
      correctAnswer: 'Смотри! Вон Крис.',
      explanation: 'There\u2019s Chris = There is Chris — «Вон Крис».',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "That's very kind of you.",
      audioUrl: '/audio/unit1/03-thats-very-kind-of-you.mp3',
      options: ['Это очень мило с твоей стороны.', 'Это очень интересно.', 'Это очень трудно.', 'Это очень важно.'],
      correctAnswer: 'Это очень мило с твоей стороны.',
      explanation: 'That\u2019s very kind of you — «Это очень мило с твоей стороны». Так благодарят за помощь.',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "It's sunny today, but it isn't warm.",
      audioUrl: '/audio/unit1/04-its-sunny-today.mp3',
      options: ['Сегодня солнечно, но не тепло.', 'Сегодня тепло, но не солнечно.', 'Сегодня пасмурно и холодно.', 'Сегодня солнечно и очень тепло.'],
      correctAnswer: 'Сегодня солнечно, но не тепло.',
      explanation: 'Sunny — «солнечно»; isn\u2019t warm = is not warm — «не тепло».',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "I'm tired, but I'm not hungry.",
      audioUrl: '/audio/unit1/05-im-tired-not-hungry.mp3',
      options: ['Я устал, но не голоден.', 'Я голоден, но не устал.', 'Я устал и голоден.', 'Я не устал и не голоден.'],
      correctAnswer: 'Я устал, но не голоден.',
      explanation: 'I\u2019m tired — «я устал»; I\u2019m not hungry — «я не голоден».',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "You're late again.",
      audioUrl: '/audio/unit1/06-youre-late-again.mp3',
      options: ['Ты опять опоздал.', 'Ты снова прав.', 'Ты слишком рано пришёл.', 'Ты забыл свои ключи.'],
      correctAnswer: 'Ты опять опоздал.',
      explanation: 'You\u2019re late = You are late — «ты опоздал»; again — «опять, снова».',
    },
    {
      type: 'LISTENING',
      topic: 'LISTENING',
      prompt: 'Прослушай фразу и выбери перевод.',
      audioText: "He's in bed.",
      audioUrl: '/audio/unit1/08-hes-in-bed.mp3',
      options: ['Он в постели.', 'Он на работе.', 'Он в школе.', 'Он в магазине.'],
      correctAnswer: 'Он в постели.',
      explanation: 'He\u2019s in bed = He is in bed — «Он в постели».',
    },
  ],
};
