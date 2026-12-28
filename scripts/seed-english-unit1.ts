/**
 * Сид Юнита 1 курса «Английский» по учебнику English Grammar in Use (Р. Мёрфи),
 * страницы Unit 1: am/is/are — теория (A/B/C) и упражнения 1.1–1.6.
 *
 * Что делает:
 *  1. Бэкапит текущий курс «Английский» в backup/english-course-<date>.json
 *  2. Удаляет старые юниты курса
 *  3. Создаёт новый Юнит 1: слова, грамматика A/B/C, упражнения 1.1–1.3 и 1.5
 *     (автопроверка), 1.4 и 1.6 (письмо с образцами), аудирование и перевод
 *     по фразам страниц — всего 42 вопроса.
 *
 * Запуск: bun scripts/seed-english-unit1.ts
 */
import { PrismaClient } from '@prisma/client'
import fs from 'fs'
import path from 'path'

const db = new PrismaClient()

// ─────────────────────────── контент юнита ───────────────────────────

const WORDS = [
  { term: 'ill', translation: 'больной; болен', transcription: '[ɪl]', example: 'Steve is ill. He\u2019s in bed.' },
  { term: 'hungry', translation: 'голодный', transcription: '[ˈhʌŋɡri]', example: 'I\u2019m tired, but I\u2019m not hungry.' },
  { term: 'thirsty', translation: 'хочет пить; испытывающий жажду', transcription: '[ˈθɜːsti]', example: 'She\u2019s thirsty.' },
  { term: 'scared', translation: 'испуганный (of — боящийся чего-л.)', transcription: '[skeəd]', example: 'My brother is scared of dogs.' },
  { term: 'late', translation: 'опоздавший; поздний', transcription: '[leɪt]', example: 'It\u2019s ten o\u2019clock. You\u2019re late again.' },
  { term: 'early', translation: 'ранний; рано', transcription: '[ˈɜːli]', example: '\u2018You\u2019re late.\u2019 \u2018No, I\u2019m not. I\u2019m early!\u2019' },
  { term: 'sunny', translation: 'солнечный', transcription: '[ˈsʌni]', example: 'It\u2019s sunny today, but it isn\u2019t warm.' },
  { term: 'warm', translation: 'тёплый', transcription: '[wɔːm]', example: 'The weather is nice today. It\u2019s warm and sunny.' },
  { term: 'windy', translation: 'ветреный', transcription: '[ˈwɪndi]', example: 'It\u2019s windy today.' },
  { term: 'kind', translation: 'добрый; любезный', transcription: '[kaɪnd]', example: 'That\u2019s very kind of you.' },
  { term: 'doctor', translation: 'врач, доктор', transcription: '[ˈdɒktə]', example: 'My father is a doctor.' },
  { term: 'journalist', translation: 'журналист', transcription: '[ˈdʒɜːnəlɪst]', example: 'My mother is a journalist.' },
  { term: 'favourite', translation: 'любимый', transcription: '[ˈfeɪvərɪt]', example: 'My favourite colour is blue.' },
  { term: 'interested in', translation: 'интересующийся (чем-л.)', transcription: '[ˈɪntrəstɪd]', example: 'I\u2019m interested in art.' },
]

const GRAMMAR = [
  {
    title: 'A · Как представляется Лиза',
    explanation:
      'С am/is/are мы говорим, кто мы, откуда мы, чем занимаемся и что нам нравится. ' +
      'Обратите внимание: для «мои любимые виды спорта» (мн. ч.) используется are: My favourite sports are football and swimming.',
    examples: [
      { text: 'My name is Lisa.', translation: 'Меня зовут Лиза.' },
      { text: 'I\u2019m 22.', translation: 'Мне 22 года.' },
      { text: 'My favourite colour is blue.', translation: 'Мой любимый цвет — голубой.' },
      { text: 'My favourite sports are football and swimming.', translation: 'Мои любимые виды спорта — футбол и плавание.' },
      { text: 'I\u2019m American. I\u2019m from Chicago.', translation: 'Я американка. Я из Чикаго.' },
      { text: 'I\u2019m a student.', translation: 'Я студентка.' },
      { text: 'I\u2019m interested in art.', translation: 'Я интересуюсь искусством.' },
      { text: 'I\u2019m not interested in politics.', translation: 'Я не интересуюсь политикой.' },
      { text: 'My father is a doctor and my mother is a journalist.', translation: 'Мой папа — врач, а мама — журналистка.' },
    ],
  },
  {
    title: 'B · am / is / are и краткие формы',
    explanation:
      'positive:\n' +
      'I am → I\u2019m · he/she/it is → he\u2019s, she\u2019s, it\u2019s · we/you/they are → we\u2019re, you\u2019re, they\u2019re\n\n' +
      'negative:\n' +
      'I am not → I\u2019m not\n' +
      'he/she/it is not → he\u2019s not или he isn\u2019t\n' +
      'we/you/they are not → we\u2019re not или we aren\u2019t\n\n' +
      'В разговорной речи почти всегда используется краткая форма.',
    examples: [
      { text: 'I\u2019m cold. Can you close the window, please?', translation: 'Мне холодно. Закрой окно, пожалуйста.' },
      { text: 'I\u2019m 32 years old. My sister is 29.', translation: 'Мне 32 года. Моей сестре 29.' },
      { text: 'Steve is ill. He\u2019s in bed.', translation: 'Стив болен. Он в постели.' },
      { text: 'My brother is scared of dogs.', translation: 'Мой брат боится собак.' },
      { text: 'It\u2019s ten o\u2019clock. You\u2019re late again.', translation: 'Десять часов. Ты опять опоздал.' },
      { text: 'Ann and I are good friends.', translation: 'Мы с Энн хорошие друзья.' },
      { text: 'Your keys are on the table.', translation: 'Твои ключи на столе.' },
      { text: 'I\u2019m tired, but I\u2019m not hungry.', translation: 'Я устал, но не голоден.' },
      { text: 'Lisa isn\u2019t interested in politics. She\u2019s interested in art.', translation: 'Лиза не интересуется политикой. Она интересуется искусством.' },
      { text: 'James isn\u2019t a teacher. He\u2019s a student.', translation: 'Джеймс не учитель. Он студент.' },
      { text: 'Those people aren\u2019t English. They\u2019re Australian.', translation: 'Те люди не англичане. Они австралийцы.' },
      { text: 'It\u2019s sunny today, but it isn\u2019t warm.', translation: 'Сегодня солнечно, но не тепло.' },
    ],
  },
  {
    title: 'C · that\u2019s = that is · there\u2019s = there is · here\u2019s = here is',
    explanation: 'В разговоре these формы тоже сокращаются: that\u2019s, there\u2019s, here\u2019s.',
    examples: [
      { text: 'Thank you. That\u2019s very kind of you.', translation: 'Спасибо. Это очень любезно с твоей стороны.' },
      { text: 'Look! There\u2019s Chris.', translation: 'Смотри! Вот Крис.' },
      { text: '\u2018Here\u2019s your key.\u2019 \u2018Thank you.\u2019', translation: '«Вот ваш ключ». «Спасибо».' },
    ],
  },
]

// Упражнения, где ответ проверяется автоматически
const QUESTIONS: {
  section: string
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING'
  topic: 'GRAMMAR' | 'VOCABULARY' | 'LISTENING' | 'TRANSLATION'
  prompt: string
  options?: string[]
  correctAnswer: string
  explanation: string
  imageUrl?: string
  audioText?: string
}[] = [
  // ── 1.1 Напишите краткую форму ──
  { section: '1.1', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Напишите краткую форму: she is', correctAnswer: 'she\u2019s', explanation: 'she is → she\u2019s' },
  { section: '1.1', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Напишите краткую форму: they are', correctAnswer: 'they\u2019re', explanation: 'they are → they\u2019re' },
  { section: '1.1', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Напишите краткую форму: it is not', correctAnswer: 'it isn\u2019t|it\u2019s not', explanation: 'it is not → it isn\u2019t или it\u2019s not (оба варианта верны)' },
  { section: '1.1', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Напишите краткую форму: that is', correctAnswer: 'that\u2019s', explanation: 'that is → that\u2019s' },
  { section: '1.1', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Напишите краткую форму: I am not', correctAnswer: 'I\u2019m not', explanation: 'I am not → I\u2019m not' },
  { section: '1.1', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Напишите краткую форму: you are not', correctAnswer: 'you aren\u2019t|you\u2019re not', explanation: 'you are not → you aren\u2019t или you\u2019re not (оба варианта верны)' },

  // ── 1.2 Вставьте am, is или are ──
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: The weather ___ nice today.', correctAnswer: 'is', explanation: 'the weather — ед. ч. → is' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: I ___ not rich.', correctAnswer: 'am|\u2019m', explanation: 'I → am (I\u2019m not rich — я не богат)' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: This bag ___ heavy.', correctAnswer: 'is', explanation: 'this bag — ед. ч. → is' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: These bags ___ heavy.', correctAnswer: 'are', explanation: 'these bags — мн. ч. → are' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: Look! There ___ Helen.', correctAnswer: 'is', explanation: 'there is Helen — «вон Хелен»' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: My brother and I ___ good tennis players.', correctAnswer: 'are', explanation: 'my brother and I = we → are' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: Emily ___ at home.', correctAnswer: 'is', explanation: 'Emily — ед. ч. → is' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: Her children ___ at school.', correctAnswer: 'are', explanation: 'her children — мн. ч. → are' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: I ___ a taxi driver.', correctAnswer: 'am|\u2019m', explanation: 'I → am (I\u2019m a taxi driver)' },
  { section: '1.2', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Вставьте am / is / are: My sister ___ a nurse.', correctAnswer: 'is', explanation: 'my sister — ед. ч. → is' },

  // ── 1.3 Закончите предложения ──
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите предложение: Steve is ill. ___ in bed.', correctAnswer: 'he\u2019s|he is', explanation: 'Steve = he → He\u2019s in bed' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите предложение: I\u2019m not hungry, but ___ thirsty.', correctAnswer: 'I\u2019m|I am', explanation: 'I\u2019m not hungry, but I\u2019m thirsty — я не голоден, но хочет пить' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите предложение: Mr Thomas is a very old man. ___ 98.', correctAnswer: 'he\u2019s|he is', explanation: 'Mr Thomas = he → He\u2019s 98' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите предложение: These chairs are beautiful, but ___ comfortable.', correctAnswer: 'they aren\u2019t|they\u2019re not|they are not', explanation: 'but… → отрицание: they aren\u2019t comfortable' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите предложение: The weather is nice today. ___ warm and sunny.', correctAnswer: 'it\u2019s|it is', explanation: 'the weather = it → It\u2019s warm and sunny' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите реплику: «___ late.» «No, I\u2019m not. I\u2019m early!»', correctAnswer: 'you\u2019re|you are', explanation: 'You\u2019re late! — Ты опоздал!' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите предложение: Catherine isn\u2019t at home. ___ at work.', correctAnswer: 'she\u2019s|she is', explanation: 'Catherine = she → She\u2019s at work' },
  { section: '1.3', type: 'TEXT_INPUT', topic: 'GRAMMAR', prompt: 'Закончите реплику: «___ your coat.» «Oh, thank you very much!»', correctAnswer: 'here\u2019s|here is', explanation: 'Here\u2019s your coat — «Вот ваше пальто»' },

  // ── 1.5 Напишите предложения к картинкам (слова: angry, cold, hot, hungry, scared, thirsty) ──
  {
    section: '1.5', type: 'MULTIPLE_CHOICE', topic: 'VOCABULARY', imageUrl: '/units/english/1/thirsty.png',
    prompt: 'Выберите предложение, которое подходит к картинке.',
    options: ['She\u2019s thirsty.', 'She\u2019s hungry.', 'She\u2019s cold.', 'She\u2019s angry.'],
    correctAnswer: 'She\u2019s thirsty.',
    explanation: 'thirsty — хочет пить: She\u2019s thirsty.',
  },
  {
    section: '1.5', type: 'MULTIPLE_CHOICE', topic: 'VOCABULARY', imageUrl: '/units/english/1/cold.png',
    prompt: 'Выберите предложение, которое подходит к картинке.',
    options: ['They\u2019re cold.', 'They\u2019re hot.', 'They\u2019re hungry.', 'They\u2019re thirsty.'],
    correctAnswer: 'They\u2019re cold.',
    explanation: 'cold — холодно: They\u2019re cold.',
  },
  {
    section: '1.5', type: 'MULTIPLE_CHOICE', topic: 'VOCABULARY', imageUrl: '/units/english/1/hot.png',
    prompt: 'Выберите предложение, которое подходит к картинке.',
    options: ['He\u2019s hot.', 'He\u2019s cold.', 'He\u2019s hungry.', 'He\u2019s scared.'],
    correctAnswer: 'He\u2019s hot.',
    explanation: 'hot — жарко, ему жарко: He\u2019s hot.',
  },
  {
    section: '1.5', type: 'MULTIPLE_CHOICE', topic: 'VOCABULARY', imageUrl: '/units/english/1/scared.png',
    prompt: 'Выберите предложение, которое подходит к картинке.',
    options: ['He\u2019s scared.', 'He\u2019s angry.', 'He\u2019s tired.', 'He\u2019s hungry.'],
    correctAnswer: 'He\u2019s scared.',
    explanation: 'scared — испуган: He\u2019s scared.',
  },
  {
    section: '1.5', type: 'MULTIPLE_CHOICE', topic: 'VOCABULARY', imageUrl: '/units/english/1/hungry.png',
    prompt: 'Выберите предложение, которое подходит к картинке.',
    options: ['They\u2019re hungry.', 'They\u2019re thirsty.', 'They\u2019re cold.', 'They\u2019re angry.'],
    correctAnswer: 'They\u2019re hungry.',
    explanation: 'hungry — голодны: They\u2019re hungry.',
  },
  {
    section: '1.5', type: 'MULTIPLE_CHOICE', topic: 'VOCABULARY', imageUrl: '/units/english/1/angry.png',
    prompt: 'Выберите предложение, которое подходит к картинке.',
    options: ['She\u2019s angry.', 'She\u2019s scared.', 'She\u2019s thirsty.', 'She\u2019s tired.'],
    correctAnswer: 'She\u2019s angry.',
    explanation: 'angry — сердитая: She\u2019s angry.',
  },

  // ── 1.AU Аудирование по фразам из юнита ──
  {
    section: '1.AU', type: 'LISTENING', topic: 'LISTENING', audioText: 'I\u2019m cold. Can you close the window, please?',
    prompt: 'Что вы услышали?',
    options: ['I\u2019m cold.', 'It\u2019s cold.', 'You\u2019re cold.', 'I\u2019m old.'],
    correctAnswer: 'I\u2019m cold.',
    explanation: 'I\u2019m cold. Can you close the window, please? — Мне холодно. Закрой окно, пожалуйста.',
  },
  {
    section: '1.AU', type: 'LISTENING', topic: 'LISTENING', audioText: 'My brother is scared of dogs.',
    prompt: 'Что вы услышали?',
    options: ['My brother is scared of dogs.', 'My brother is scared of cats.', 'My father is scared of dogs.'],
    correctAnswer: 'My brother is scared of dogs.',
    explanation: 'My brother is scared of dogs. — Мой брат боится собак.',
  },
  {
    section: '1.AU', type: 'LISTENING', topic: 'LISTENING', audioText: 'Your keys are on the table.',
    prompt: 'Что вы услышали?',
    options: ['Your keys are on the table.', 'Your keys are under the table.', 'The keys are on the window.'],
    correctAnswer: 'Your keys are on the table.',
    explanation: 'Your keys are on the table. — Твои ключи на столе.',
  },
  {
    section: '1.AU', type: 'LISTENING', topic: 'LISTENING', audioText: 'It\u2019s sunny today, but it isn\u2019t warm.',
    prompt: 'Что вы услышали?',
    options: ['It\u2019s sunny today, but it isn\u2019t warm.', 'It\u2019s Sunday today, but it isn\u2019t warm.', 'It\u2019s sunny today, but it isn\u2019t cold.'],
    correctAnswer: 'It\u2019s sunny today, but it isn\u2019t warm.',
    explanation: 'It\u2019s sunny today, but it isn\u2019t warm. — Сегодня солнечно, но не тепло.',
  },
  {
    section: '1.AU', type: 'LISTENING', topic: 'LISTENING', audioText: 'James isn\u2019t a teacher. He\u2019s a student.',
    prompt: 'Что вы услышали?',
    options: ['James isn\u2019t a teacher. He\u2019s a student.', 'James is a teacher. He isn\u2019t a student.', 'James isn\u2019t a student. He\u2019s a teacher.'],
    correctAnswer: 'James isn\u2019t a teacher. He\u2019s a student.',
    explanation: 'James isn\u2019t a teacher. He\u2019s a student. — Джеймс не учитель. Он студент.',
  },
  {
    section: '1.AU', type: 'LISTENING', topic: 'LISTENING', audioText: 'Those people aren\u2019t English. They\u2019re Australian.',
    prompt: 'Что вы услышали?',
    options: ['Those people aren\u2019t English. They\u2019re Australian.', 'Those people are English. They aren\u2019t Australian.', 'Those people aren\u2019t Australian. They\u2019re English.'],
    correctAnswer: 'Those people aren\u2019t English. They\u2019re Australian.',
    explanation: 'Those people aren\u2019t English. They\u2019re Australian. — Те люди не англичане. Они австралийцы.',
  },

  // ── 1.TR Перевод фраз из юнита ──
  {
    section: '1.TR', type: 'MULTIPLE_CHOICE', topic: 'TRANSLATION',
    prompt: 'Как сказать: «Меня зовут Лиза»?',
    options: ['My name is Lisa.', 'My name Lisa.', 'I name is Lisa.', 'My name are Lisa.'],
    correctAnswer: 'My name is Lisa.',
    explanation: 'My name is Lisa. — Меня зовут Лиза.',
  },
  {
    section: '1.TR', type: 'MULTIPLE_CHOICE', topic: 'TRANSLATION',
    prompt: 'Как сказать: «Мне 22 года»?',
    options: ['I\u2019m 22.', 'I have 22 years.', 'Me is 22.', 'I\u2019m having 22.'],
    correctAnswer: 'I\u2019m 22.',
    explanation: 'Возраст: I\u2019m 22. (I am 22 years old.)',
  },
  {
    section: '1.TR', type: 'MULTIPLE_CHOICE', topic: 'TRANSLATION',
    prompt: 'Как сказать: «Мой любимый цвет — голубой»?',
    options: ['My favourite colour is blue.', 'My favourite colour are blue.', 'My favourite is colour blue.', 'My favourite colour blue.'],
    correctAnswer: 'My favourite colour is blue.',
    explanation: 'My favourite colour is blue. — Мой любимый цвет — голубой.',
  },
  {
    section: '1.TR', type: 'MULTIPLE_CHOICE', topic: 'TRANSLATION',
    prompt: 'Как сказать: «Я из Чикаго»?',
    options: ['I\u2019m from Chicago.', 'I from Chicago.', 'I\u2019m of Chicago.', 'I\u2019m Chicago from.'],
    correctAnswer: 'I\u2019m from Chicago.',
    explanation: 'I\u2019m from Chicago. — Я из Чикаго. From = из (откуда вы).',
  },
  {
    section: '1.TR', type: 'MULTIPLE_CHOICE', topic: 'TRANSLATION',
    prompt: 'Как сказать: «Я не интересуюсь политикой»?',
    options: ['I\u2019m not interested in politics.', 'I not interested in politics.', 'I\u2019m not interesting in politics.', 'I aren\u2019t interested in politics.'],
    correctAnswer: 'I\u2019m not interested in politics.',
    explanation: 'I\u2019m not interested in politics. — interested in = интересоваться чем-л.',
  },
  {
    section: '1.TR', type: 'MULTIPLE_CHOICE', topic: 'TRANSLATION',
    prompt: 'Как сказать: «Мы с Энн хорошие друзья»?',
    options: ['Ann and I are good friends.', 'Ann and I is good friends.', 'Ann and me are good friends.', 'I and Ann am good friends.'],
    correctAnswer: 'Ann and I are good friends.',
    explanation: 'Ann and I are good friends. — «я» после других людей ставят в конце: Ann and I.',
  },
]

// Письменные задания (проверяются по образцу из ключа учебника)
const SECTIONS = [
  { code: '1.1', title: 'Напишите краткую форму', instruction: 'she\u2019s / we aren\u2019t и т.д.', kind: 'quiz' },
  { code: '1.2', title: 'Вставьте am, is или are', instruction: 'Погода nice, сумка heavy…', kind: 'quiz' },
  { code: '1.3', title: 'Закончите предложения', instruction: 'Используйте краткие формы', kind: 'quiz' },
  {
    code: '1.4',
    title: 'Напишите предложения о себе',
    instruction: 'Как Лиза из раздела 1A. Ответ проверьте по образцу ниже.',
    kind: 'writing',
    items: [
      { id: 'w1', prompt: '(name?) My …', hint: 'имя', model: ['My name is Anna.', 'My name\u2019s Ivan.'] },
      { id: 'w2', prompt: '(age?) I …', hint: 'возраст', model: ['I\u2019m 20.', 'I\u2019m 25 years old.'] },
      { id: 'w3', prompt: '(from?) I …', hint: 'откуда вы', model: ['I\u2019m from Moscow.', 'I\u2019m from Russia.'] },
      { id: 'w4', prompt: '(job?) I …', hint: 'кем вы работаете / учитесь', model: ['I\u2019m a student.', 'I\u2019m an engineer.'] },
      { id: 'w5', prompt: '(favourite colour or colours?) My …', hint: 'любимый цвет', model: ['My favourite colour is green.', 'My favourite colours are black and red.'] },
      { id: 'w6', prompt: '(interested in …?) I …', hint: 'чем вы интересуетесь', model: ['I\u2019m interested in music.', 'I\u2019m interested in history.'] },
    ],
  },
  { code: '1.5', title: 'Напишите предложения к картинкам', instruction: 'Слова: angry, cold, hot, hungry, scared, thirsty', kind: 'quiz' },
  {
    code: '1.6',
    title: 'Напишите правдивые предложения о себе',
    instruction: 'is / isn\u2019t, are / aren\u2019t (1–6) и I\u2019m / I\u2019m not (7–10)',
    kind: 'writing',
    items: [
      { id: 'w7', prompt: '(it / hot today) It …', hint: '+ или −', model: ['It\u2019s hot today.', 'It isn\u2019t hot today.'] },
      { id: 'w8', prompt: '(it / windy today) It …', hint: '+ или −', model: ['It\u2019s windy today.', 'It isn\u2019t windy today.'] },
      { id: 'w9', prompt: '(my hands / cold) My …', hint: 'hands — мн. ч.!', model: ['My hands are cold.', 'My hands aren\u2019t cold.'] },
      { id: 'w10', prompt: '(Brazil / a very big country) Brazil …', hint: '+ (правда)', model: ['Brazil is a very big country.'] },
      { id: 'w11', prompt: '(diamonds / cheap) Diamonds …', hint: 'бриллианты дорогие', model: ['Diamonds aren\u2019t cheap.', 'Diamonds are expensive.'] },
      { id: 'w12', prompt: '(Toronto / in the US) Toronto …', hint: 'Торонто в Канаде!', model: ['Toronto isn\u2019t in the US.', 'Toronto is in Canada.'] },
      { id: 'w13', prompt: '(tired) I …', hint: '+ или −', model: ['I\u2019m tired.', 'I\u2019m not tired.'] },
      { id: 'w14', prompt: '(hungry) I …', hint: '+ или −', model: ['I\u2019m hungry.', 'I\u2019m not hungry.'] },
      { id: 'w15', prompt: '(a good swimmer) I …', hint: 'хорошо плаваете?', model: ['I\u2019m a good swimmer.', 'I\u2019m not a good swimmer.'] },
      { id: 'w16', prompt: '(interested in football) I …', hint: '+ или −', model: ['I\u2019m interested in football.', 'I\u2019m not interested in football.'] },
    ],
  },
  { code: '1.AU', title: 'Аудирование', instruction: 'Фразы из юнита — послушайте и выберите верную', kind: 'quiz' },
  { code: '1.TR', title: 'Перевод', instruction: 'Фразы Лизы и примеров из юнита', kind: 'quiz' },
]

// ─────────────────────────── выполнение ───────────────────────────

async function main() {
  const course = await db.course.findFirst({ where: { name: 'Английский' } })
  if (!course) throw new Error('Курс «Английский» не найден')

  // 1. Бэкап текущего курса
  const oldUnits = await db.unit.findMany({
    where: { courseId: course.id },
    include: { words: true, grammar: true, questions: true },
    orderBy: { order: 'asc' },
  })
  const backupPath = path.join(process.cwd(), 'backup', `english-course-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`)
  fs.writeFileSync(backupPath, JSON.stringify({ name: course.name, emoji: course.emoji, speechLang: course.speechLang, description: course.description, units: oldUnits }, null, 2))
  console.log(`Бэкап: ${backupPath} (юнитов: ${oldUnits.length})`)

  // 2. Удаляем старые юниты (каскадом удалятся слова/грамматика/вопросы)
  await db.unit.deleteMany({ where: { courseId: course.id } })

  // 3. Обновляем описание курса
  await db.course.update({
    where: { id: course.id },
    data: {
      description: 'Юниты по учебнику English Grammar in Use (Р. Мёрфи). Юнит 1: am/is/are.',
    },
  })

  // 4. Создаём новый Юнит 1
  const unit = await db.unit.create({
    data: {
      courseId: course.id,
      title: 'Юнит 1. am/is/are',
      subtitle: 'утвердительные и отрицательные предложения',
      sections: SECTIONS,
      order: 0,
    },
  })

  await db.word.createMany({
    data: WORDS.map((w, i) => ({ ...w, unitId: unit.id, order: i })),
  })

  for (let i = 0; i < GRAMMAR.length; i++) {
    const g = GRAMMAR[i]
    await db.grammarRule.create({
      data: { unitId: unit.id, title: g.title, explanation: g.explanation, examples: g.examples, order: i },
    })
  }

  for (const q of QUESTIONS) {
    await db.question.create({
      data: {
        unitId: unit.id,
        type: q.type,
        topic: q.topic,
        section: q.section,
        prompt: q.prompt,
        options: q.options ?? undefined,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        imageUrl: q.imageUrl ?? '',
        audioText: q.audioText ?? '',
      },
    })
  }

  const byTopic: Record<string, number> = {}
  for (const q of QUESTIONS) byTopic[q.topic] = (byTopic[q.topic] ?? 0) + 1
  console.log(`Юнит 1 создан: ${unit.id}`)
  console.log(`Слов: ${WORDS.length}, правил: ${GRAMMAR.length}, вопросов: ${QUESTIONS.length}`)
  console.log('По темам:', JSON.stringify(byTopic))
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
