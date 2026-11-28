/**
 * Испанский юнит 0 «Произношение: первые звуки» — выгрузка живого контента в seed.
 * Нужен, чтобы полное пересеивание (seed.ts) не теряло юнит 0, созданный
 * через редактор юнитов. Порядок юнита: order = -1 (идёт перед юнитом 1).
 */

import type { UnitSeed } from './english-units';

export const spanishUnit0: UnitSeed & { order: number } = {
  order: -1,
  title: 'Юнит 0. Произношение: первые звуки',
  subtitle: 'La pronunciación: гласные и ударение, h / ñ / ll / j, c / z / s / b / v / g',
  words: [
    { term: 'hola', translation: 'привет; здравствуйте', transcription: '', example: 'звучит «óла» — читается целиком, просто' },
    { term: 'hijo', translation: 'сын', transcription: '', example: 'h молчит: «ихо»' },
    { term: 'hombre', translation: 'мужчина', transcription: '', example: 'h молчит: «омбре»' },
    { term: 'mujer', translation: 'женщина', transcription: '', example: 'j как «х»: «мухéр»' },
    { term: 'joven', translation: 'молодой', transcription: '', example: 'j как «х»: «хóвен»' },
    { term: 'niño', translation: 'ребёнок; мальчик', transcription: '', example: 'ñ как «нь»: «ниньо»' },
    { term: 'señora', translation: 'госпожа; женщина', transcription: '', example: 'ñ как «нь»: «сеньóра»' },
    { term: 'bailarín', translation: 'танцор', transcription: '', example: 'ударение на последний слог из-за í: «баилари́н»' },
    { term: 'camarero', translation: 'официант', transcription: '', example: 'c перед a как [к]: «камарéро»' },
    { term: 'gracias', translation: 'спасибо', transcription: '', example: 'в Испании «гратсиас», в Латинской Америке «грасиас»' },
    { term: 'gente', translation: 'люди', transcription: '', example: 'g перед e как «х»: «хéнте»' },
    { term: 'padre', translation: 'отец', transcription: '', example: '«пáдре»' },
    { term: 'modelo', translation: 'модель; образец', transcription: '', example: '«модéло»' },
    { term: 'arte', translation: 'искусство', transcription: '', example: '«áрте»' },
  ],
  grammar: [
    {
      title: 'Три опоры испанского чтения: молчаливое h, [нь] ñ, [х] j/g и ударение',
      explanation:
        'h не читается никогда: hijo — «ихо», hombre — «омбре». ñ — мягкое [нь]: niño — «ниньо». j (и g перед e, i) — звук «х»: mujer — «мухéр», gente — «хéнте». Ударение падает на последний слог, если слово кончается на согласную (кроме n и s), иначе — на предпоследний; значок á/é/í/ó/ú переносит ударение на себя: bailarín.',
      examples: [
        { text: 'el hijo — «элихо»', translation: 'сын — h молчит' },
        { text: 'la señora — «ла сеньóра»', translation: 'госпожа — ñ как «нь»' },
        { text: 'la mujer — «ла мухéр»', translation: 'женщина — j как «х»' },
        { text: 'bailarín — «баилари́н»', translation: 'танцор — ударение на í' },
      ],
    },
  ],
  questions: [
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Как читается начало слова hijo?',
      options: ['михо', 'ихо', 'хихо'],
      correctAnswer: 'ихо',
      explanation: 'h в испанском всегда молчит: hijo — «ихо».',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Какой звук даёт ñ в слове niño?',
      options: ['[н]', '[нь]', '[м]'],
      correctAnswer: '[нь]',
      explanation: 'ñ — мягкое [нь], как в «пеньюар».',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Где ударение в слове bailarín?',
      options: ['на «ба»', 'на «ла»', 'на «ри́» — последний слог'],
      correctAnswer: 'на «ри́» — последний слог',
      explanation: 'Значок í переносит ударение на себя — последний слог.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Как звучит j в слове mujer?',
      options: ['как «й»', 'как «ж»', 'как «х»'],
      correctAnswer: 'как «х»',
      explanation: 'j — звук «х» с лёгкой хрипотцой: «мухéр».',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Как читается c перед e в слове gracias в Испании?',
      options: ['как [к]', 'как межзубное [θ] — как th в think', 'как [ч]'],
      correctAnswer: 'как межзубное [θ] — как th в think',
      explanation: 'В Испании c/z перед e, i — межзубное [θ]; в Латинской Америке — [с].',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'b и v в испанском…',
      options: ['звучат совершенно по-разному', 'звучат одинаково — как [б]', 'v всегда молчит'],
      correctAnswer: 'звучат одинаково — как [б]',
      explanation: 'b и v произносятся одинаково; разница только на письме.',
    },
    {
      type: 'MULTIPLE_CHOICE',
      topic: 'GRAMMAR',
      prompt: 'Как читается слово hombre?',
      options: ['«омбре»', '«хомбре»', '«гомбре»'],
      correctAnswer: '«омбре»',
      explanation: 'h молчит: hombre — «омбре».',
    },
  ],
};
