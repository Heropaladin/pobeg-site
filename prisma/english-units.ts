/**
 * Дополнительные юниты курса «Английский» (Юниты 2-4).
 * Используется двумя скриптами:
 *   - prisma/seed.ts          (полное пересеивание)
 *   - prisma/add-english-units.ts (аддитивная вставка без удаления — сохраняет id вопросов)
 */

export type GrammarExample = { text: string; translation: string };

export type WordSeed = {
  term: string;
  translation: string;
  transcription: string;
  example: string;
  /** Путь к своему аудиофайлу слова (иначе TTS по term) */
  audioUrl?: string;
};

export type GrammarSeed = {
  title: string;
  explanation: string;
  examples: GrammarExample[];
};

export type QuestionSeed = {
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING';
  topic: 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION';
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  audioText?: string;
  /** Путь к своему аудиофайлу (иначе TTS по audioText) */
  audioUrl?: string;
};

export type UnitSeed = {
  title: string;
  subtitle: string;
  words: WordSeed[];
  grammar: GrammarSeed[];
  questions: QuestionSeed[];
};

export const extraEnglishUnits: UnitSeed[] = [
  // ── Юнит 2. Еда и напитки ───────────────────────────────────
  {
    title: 'Юнит 2. Еда и напитки',
    subtitle: 'Food & drinks',
    words: [
      { term: 'apple', translation: 'яблоко', transcription: '[э́пл]', example: 'This apple is sweet. — Это яблоко сладкое.' },
      { term: 'bread', translation: 'хлеб', transcription: '[брэд]', example: 'The bread is fresh. — Хлеб свежий.' },
      { term: 'cheese', translation: 'сыр', transcription: '[чи́из]', example: 'I like cheese. — Мне нравится сыр.' },
      { term: 'coffee', translation: 'кофе', transcription: '[ко́фи]', example: 'A cup of coffee, please. — Чашку кофе, пожалуйста.' },
      { term: 'tea', translation: 'чай', transcription: '[ти́]', example: 'Tea with milk. — Чай с молоком.' },
      { term: 'water', translation: 'вода', transcription: '[во́отэ]', example: 'Can I have some water? — Можно немного воды?' },
      { term: 'milk', translation: 'молоко', transcription: '[милк]', example: 'Cats drink milk. — Кошки пьют молоко.' },
      { term: 'egg', translation: 'яйцо', transcription: '[эг]', example: 'An egg for breakfast. — Яйцо на завтрак.' },
      { term: 'fish', translation: 'рыба', transcription: '[фиш]', example: 'The fish is tasty. — Рыба вкусная.' },
      { term: 'ice cream', translation: 'мороженое', transcription: '[айс кри́м]', example: 'I want ice cream. — Я хочу мороженое.' },
    ],
    grammar: [
      {
        title: 'Артикли a / an',
        explanation:
          'A ставим перед согласным звуком: a banana, a train. An — перед гласным звуком: an apple, an egg. Артикль a/an означает «один из многих», конкретный предмет — the.',
        examples: [
          { text: 'I eat an apple.', translation: 'Я ем яблоко.' },
          { text: 'She wants a banana.', translation: 'Она хочет банан.' },
        ],
      },
      {
        title: 'I like / I don\u2019t like',
        explanation:
          'I like… — я люблю/нравится; отрицание — I don\u2019t like…; вопрос — Do you like…? Перед едой и напитками артикль не нужен: I like tea — Я люблю чай.',
        examples: [
          { text: 'I like cheese.', translation: 'Я люблю сыр.' },
          { text: 'I don\u2019t like fish.', translation: 'Я не люблю рыбу.' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как переводится «apple»?',
        options: ['яблоко', 'груша', 'слива', 'банан'],
        correctAnswer: 'яблоко',
        explanation: '«Apple» — яблоко. Перед гласным звуком ставим an: an apple.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Что означает «bread»?',
        options: ['хлеб', 'молоко', 'масло', 'сыр'],
        correctAnswer: 'хлеб',
        explanation: '«Bread» — хлеб; bread is fresh — хлеб свежий.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как сказать «молоко»?',
        options: ['milk', 'meat', 'water', 'juice'],
        correctAnswer: 'milk',
        explanation: '«Milk» — молоко: cats drink milk — кошки пьют молоко.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите по-английски: «сыр»',
        correctAnswer: 'cheese',
        explanation: '«Cheese» — сыр.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите по-английски: «вода»',
        correctAnswer: 'water',
        explanation: '«Water» — вода.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: '___ apple',
        options: ['an', 'a', 'the', 'of'],
        correctAnswer: 'an',
        explanation: 'Перед гласным звуком — an: an apple.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: '___ banana',
        options: ['a', 'an', 'the', 'in'],
        correctAnswer: 'a',
        explanation: 'Перед согласным звуком — a: a banana.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'GRAMMAR',
        prompt: 'Вставь артикль: I eat ___ egg for breakfast.',
        correctAnswer: 'an',
        explanation: '«Egg» начинается с гласного звука — an egg.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Что попросил говорящий?',
        audioText: 'I would like a cup of tea, please.',
        options: ['чашку чая', 'чашку кофе', 'стакан воды', 'бутылку молока'],
        correctAnswer: 'чашку чая',
        explanation: 'A cup of tea — чашка чая.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Где сыр?',
        audioText: 'The cheese is on the table.',
        options: ['на столе', 'в холодильнике', 'под столом', 'в сумке'],
        correctAnswer: 'на столе',
        explanation: 'On the table — на столе.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'TRANSLATION',
        prompt: 'Переведи на английский: «яблоко»',
        correctAnswer: 'apple',
        explanation: 'Яблоко — apple; помни про an apple.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'TRANSLATION',
        prompt: 'Переведи на английский: «хлеб»',
        correctAnswer: 'bread',
        explanation: 'Хлеб — bread.',
      },
    ],
  },

  // ── Юнит 3. Семья ───────────────────────────────────────────
  {
    title: 'Юнит 3. Семья',
    subtitle: 'Family',
    words: [
      { term: 'mother', translation: 'мама, мать', transcription: '[ма́отэ]', example: 'My mother is a doctor. — Моя мама врач.' },
      { term: 'father', translation: 'папа, отец', transcription: '[фа́отэ]', example: 'His father drives a car. — Его папа водит машину.' },
      { term: 'sister', translation: 'сестра', transcription: '[си́стэ]', example: 'My sister is seven. — Моей сестре семь лет.' },
      { term: 'brother', translation: 'брат', transcription: '[бра́отэ]', example: 'I have a brother. — У меня есть брат.' },
      { term: 'grandmother', translation: 'бабушка', transcription: '[грэ́ндма́отэ]', example: 'My grandmother makes cakes. — Моя бабушка печёт торты.' },
      { term: 'grandfather', translation: 'дедушка', transcription: '[грэ́ндфа́отэ]', example: 'Grandfather tells stories. — Дедушка рассказывает истории.' },
      { term: 'family', translation: 'семья', transcription: '[фэ́мили]', example: 'I have a big family. — У меня большая семья.' },
      { term: 'son', translation: 'сын', transcription: '[сан]', example: 'They have a son. — У них есть сын.' },
      { term: 'daughter', translation: 'дочь', transcription: '[до́отэ]', example: 'Their daughter is five. — Их дочери пять лет.' },
      { term: 'friend', translation: 'друг', transcription: '[фрэнд]', example: 'You are my friend. — Ты мой друг.' },
    ],
    grammar: [
      {
        title: 'Местоимения my, your, his, her',
        explanation:
          'My — мой, your — твой, his — его, her — её. Местоимение согласуется с владельцем: his sister — его сестра, her brother — её брат.',
        examples: [
          { text: 'This is my mother.', translation: 'Это моя мама.' },
          { text: 'Her brother is a student.', translation: 'Её брат — студент.' },
        ],
      },
      {
        title: 'He / She',
        explanation:
          'He — он (мужчины и мальчики), she — она (женщины и девочки). О предметах и животных говорим it.',
        examples: [
          { text: 'Tom is my friend. He is kind.', translation: 'Том мой друг. Он добрый.' },
          { text: 'Anna is my sister. She is smart.', translation: 'Анна моя сестра. Она умная.' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как переводится «mother»?',
        options: ['мама', 'папа', 'сестра', 'тётя'],
        correctAnswer: 'мама',
        explanation: '«Mother» — мама, мать.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Что означает «brother»?',
        options: ['брат', 'сестра', 'дедушка', 'друг'],
        correctAnswer: 'брат',
        explanation: '«Brother» — брат.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как сказать «бабушка»?',
        options: ['grandmother', 'grandfather', 'mother', 'sister'],
        correctAnswer: 'grandmother',
        explanation: '«Grandmother» — бабушка; grand- означает «старшее поколение».',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите по-английски: «отец»',
        correctAnswer: 'father|dad',
        explanation: '«Father» — отец; ласково — dad.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите по-английски: «семья»',
        correctAnswer: 'family',
        explanation: '«Family» — семья.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'This is my sister. ___ name is Anna.',
        options: ['Her', 'His', 'Its', 'My'],
        correctAnswer: 'Her',
        explanation: 'Сестра — она: her name is Anna — её зовут Анна.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'Tom is my friend. ___ is nine.',
        options: ['He', 'She', 'It', 'They'],
        correctAnswer: 'He',
        explanation: 'Мальчик — he: he is nine — ему девять лет.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'GRAMMAR',
        prompt: 'Вставь местоимение: This is ___ (мой) brother.',
        correctAnswer: 'my',
        explanation: '«Мой брат» — my brother.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Как зовут сестру?',
        audioText: 'My sister\u2019s name is Kate.',
        options: ['Kate', 'Anna', 'Mary', 'Emma'],
        correctAnswer: 'Kate',
        explanation: 'My sister\u2019s name is Kate — мою сестру зовут Кейт.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Что сказано?',
        audioText: 'I have a big family.',
        options: ['У меня большая семья', 'У меня нет семьи', 'Моя семья маленькая', 'У меня есть кот'],
        correctAnswer: 'У меня большая семья',
        explanation: 'I have a big family — у меня большая семья.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'TRANSLATION',
        prompt: 'Переведи на английский: «мама»',
        correctAnswer: 'mother|mom|mum',
        explanation: 'Мать — mother; разговорные варианты — mom (США), mum (Великобритания).',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'TRANSLATION',
        prompt: '«Дедушка» по-английски:',
        options: ['grandfather', 'grandmother', 'brother', 'father'],
        correctAnswer: 'grandfather',
        explanation: 'Дедушка — grandfather.',
      },
    ],
  },

  // ── Юнит 4. Путешествия ─────────────────────────────────────
  {
    title: 'Юнит 4. Путешествия',
    subtitle: 'Travel',
    words: [
      { term: 'travel', translation: 'путешествовать', transcription: '[трэ́вэл]', example: 'I like to travel. — Я люблю путешествовать.' },
      { term: 'train', translation: 'поезд', transcription: '[трэйн]', example: 'The train is late. — Поезд опаздывает.' },
      { term: 'ticket', translation: 'билет', transcription: '[ти́кит]', example: 'Two tickets to London. — Два билета до Лондона.' },
      { term: 'hotel', translation: 'отель', transcription: '[хоутэ́л]', example: 'The hotel is big. — Отель большой.' },
      { term: 'airport', translation: 'аэропорт', transcription: '[э́эпоот]', example: 'We are at the airport. — Мы в аэропорту.' },
      { term: 'city', translation: 'город', transcription: '[си́ти]', example: 'London is a big city. — Лондон — большой город.' },
      { term: 'map', translation: 'карта', transcription: '[мэп]', example: 'Where is the map? — Где карта?' },
      { term: 'bus', translation: 'автобус', transcription: '[бас]', example: 'The bus is full. — Автобус полный.' },
      { term: 'car', translation: 'машина', transcription: '[каа]', example: 'My car is red. — Моя машина красная.' },
      { term: 'street', translation: 'улица', transcription: '[стри́ит]', example: 'This street is quiet. — Эта улица тихая.' },
    ],
    grammar: [
      {
        title: 'There is / There are',
        explanation:
          'There is — «есть, находится» для одного предмета: There is a hotel. There are — для нескольких: There are many buses. Вопрос: Is there…? Are there…?',
        examples: [
          { text: 'There is a hotel in the city.', translation: 'В городе есть отель.' },
          { text: 'There are two tickets on the table.', translation: 'На столе два билета.' },
        ],
      },
      {
        title: 'Вопрос Where is…?',
        explanation:
          'Where is…? — где находится…: Where is the train station? — Где вокзал? Ответ часто начинается с It is… — Он (она/оно) там…',
        examples: [
          { text: 'Where is the airport?', translation: 'Где аэропорт?' },
          { text: 'It is near the hotel.', translation: 'Он рядом с отелем.' },
        ],
      },
    ],
    questions: [
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как переводится «train»?',
        options: ['поезд', 'самолёт', 'автобус', 'машина'],
        correctAnswer: 'поезд',
        explanation: '«Train» — поезд.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Что означает «ticket»?',
        options: ['билет', 'чемодан', 'карта', 'отель'],
        correctAnswer: 'билет',
        explanation: '«Ticket» — билет: two tickets — два билета.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'VOCABULARY',
        prompt: 'Как сказать «аэропорт»?',
        options: ['airport', 'hotel', 'station', 'street'],
        correctAnswer: 'airport',
        explanation: '«Airport» — аэропорт.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите по-английски: «отель»',
        correctAnswer: 'hotel',
        explanation: '«Hotel» — отель.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'VOCABULARY',
        prompt: 'Напишите по-английски: «карта»',
        correctAnswer: 'map',
        explanation: '«Map» — карта.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'There ___ a hotel in the city.',
        options: ['is', 'are', 'am', 'be'],
        correctAnswer: 'is',
        explanation: 'Один предмет — there is: There is a hotel.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'GRAMMAR',
        prompt: 'There ___ many buses here.',
        options: ['are', 'is', 'am', 'be'],
        correctAnswer: 'are',
        explanation: 'Много предметов — there are: There are many buses.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'GRAMMAR',
        prompt: 'Вставь is/are: There ___ a map on the table.',
        correctAnswer: 'is',
        explanation: 'A map — один предмет: there is.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Что спросил говорящий?',
        audioText: 'Where is the train station?',
        options: ['Где железнодорожный вокзал?', 'Где отель?', 'Где аэропорт?', 'Где автобус?'],
        correctAnswer: 'Где железнодорожный вокзал?',
        explanation: 'The train station — железнодорожный вокзал.',
      },
      {
        type: 'LISTENING',
        topic: 'LISTENING',
        prompt: 'Что хочет купить говорящий?',
        audioText: 'I want to buy a ticket to London.',
        options: ['билет до Лондона', 'карту Лондона', 'кофе в Лондоне', 'отель в Лондоне'],
        correctAnswer: 'билет до Лондона',
        explanation: 'A ticket to London — билет до Лондона.',
      },
      {
        type: 'TEXT_INPUT',
        topic: 'TRANSLATION',
        prompt: 'Переведи на английский: «поезд»',
        correctAnswer: 'train',
        explanation: 'Поезд — train.',
      },
      {
        type: 'MULTIPLE_CHOICE',
        topic: 'TRANSLATION',
        prompt: '«Город» по-английски:',
        options: ['city', 'country', 'village', 'street'],
        correctAnswer: 'city',
        explanation: 'Город — city.',
      },
    ],
  },
];
