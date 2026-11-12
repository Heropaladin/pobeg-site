/**
 * Seed-скрипт: наполняет БД контентом для приложения-дуэли по языкам.
 * Запуск: cd /home/z/my-project && bun run prisma/seed.ts
 * Идемпотентен: сначала удаляет все строки (с учётом FK), затем вставляет заново.
 */

process.env.DATABASE_URL ||= 'file:/home/z/my-project/db/custom.db';

import { PrismaClient } from '@prisma/client';
import { extraEnglishUnits } from './english-units';

const prisma = new PrismaClient();

// ─────────────────────────────────────────────────────────────
// Типы
// ─────────────────────────────────────────────────────────────

type GrammarExample = { text: string; translation: string };

type WordSeed = {
  term: string;
  translation: string;
  transcription: string;
  example: string; // "Предложение на языке — перевод"
};

type GrammarSeed = {
  title: string;
  explanation: string;
  examples: GrammarExample[];
};

type QuestionSeed = {
  type: 'MULTIPLE_CHOICE' | 'TEXT_INPUT' | 'LISTENING';
  topic: 'VOCABULARY' | 'GRAMMAR' | 'LISTENING' | 'TRANSLATION';
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  audioText?: string;
};

type UnitSeed = {
  title: string;
  subtitle: string;
  words: WordSeed[];
  grammar: GrammarSeed[];
  questions: QuestionSeed[];
};

type CourseSeed = {
  name: string;
  emoji: string;
  speechLang: string;
  description: string;
  units: UnitSeed[];
};

// ─────────────────────────────────────────────────────────────
// КУРС 1: ИСПАНСКИЙ
// ─────────────────────────────────────────────────────────────

const spanish: CourseSeed = {
  name: 'Испанский',
  emoji: '🇪🇸',
  speechLang: 'es-ES',
  description: 'Лексика, грамматика и аудирование по испанскому языку',
  units: [
    // ── Юнит 1. Приветствия и знакомство ────────────────────
    {
      title: 'Юнит 1. Приветствия и знакомство',
      subtitle: 'Saludos y presentaciones',
      words: [
        { term: 'hola', translation: 'привет', transcription: '[о́ла]', example: '¡Hola! ¿Qué tal? — Привет! Как дела?' },
        { term: 'buenos días', translation: 'добрый день', transcription: '[буэ́нос ди́ас]', example: 'Buenos días, señora. — Добрый день, сеньора.' },
        { term: 'buenas noches', translation: 'добрый вечер / доброй ночи', transcription: '[буэ́нас но́чэс]', example: 'Buenas noches, hasta mañana. — Доброй ночи, до завтра.' },
        { term: 'adiós', translation: 'до свидания', transcription: '[адьё́с]', example: 'Adiós, hasta luego. — До свидания, до встречи.' },
        { term: 'gracias', translation: 'спасибо', transcription: '[гра́сиас]', example: 'Muchas gracias. — Большое спасибо.' },
        { term: 'por favor', translation: 'пожалуйста', transcription: '[пор фаво́р]', example: 'Un café, por favor. — Кофе, пожалуйста.' },
        { term: 'me llamo…', translation: 'меня зовут…', transcription: '[мэ я́мо]', example: 'Me llamo Ana. — Меня зовут Ана.' },
        { term: '¿cómo te llamas?', translation: 'как тебя зовут?', transcription: '[ко́мо тэ я́мас]', example: '¿Cómo te llamas, chico? — Как тебя зовут, парень?' },
        { term: 'mucho gusto', translation: 'очень приятно', transcription: '[му́чо гу́сто]', example: 'Mucho gusto, soy Juan. — Очень приятно, я Хуан.' },
        { term: '¿cómo estás?', translation: 'как дела?', transcription: '[ко́мо эстэ́с]', example: 'Hola, ¿cómo estás? — Привет, как дела?' },
        { term: 'bien, gracias', translation: 'хорошо, спасибо', transcription: '[бье́н гра́сиас]', example: 'Estoy bien, gracias. — Я в порядке, спасибо.' },
        { term: 'hasta luego', translation: 'до встречи', transcription: '[а́ста луэ́го]', example: 'Hasta luego, amigos. — До встречи, друзья.' },
        { term: 'soy de Rusia', translation: 'я из России', transcription: '[сой дэ ру́сиа]', example: 'Soy de Rusia, de Moscú. — Я из России, из Москвы.' },
      ],
      grammar: [
        {
          title: 'Глагол SER (быть)',
          explanation:
            'Спряжение в настоящем времени: yo soy (я есть), tú eres (ты есть), él/ella es (он/она есть), nosotros somos (мы есть), vosotros sois (вы есть), ellos/ellas son (они есть). Глагол ser используют для постоянных признаков: имя, происхождение, профессия.',
          examples: [
            { text: 'Yo soy Ana.', translation: 'Я Ана.' },
            { text: 'Nosotros somos amigos.', translation: 'Мы друзья.' },
            { text: '¿De dónde eres?', translation: 'Откуда ты?' },
          ],
        },
        {
          title: 'Вопросительные слова',
          explanation:
            '¿Cómo? — как?; ¿Qué? — что? какой?; ¿Dónde? — где?; ¿Cuántos? — сколько? Вопросительное предложение начинается с перевёрнутого знака ¿ и заканчивается знаком ?.',
          examples: [
            { text: '¿Cómo estás?', translation: 'Как дела?' },
            { text: '¿Qué significa esta palabra?', translation: 'Что значит это слово?' },
            { text: '¿Dónde está Madrid?', translation: 'Где Мадрид?' },
          ],
        },
      ],
      questions: [
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как переводится «hola»?',
          options: ['привет', 'пока', 'спасибо', 'добрый вечер'],
          correctAnswer: 'привет',
          explanation: '«hola» — универсальное приветствие: и «привет», и «здравствуйте».',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Что означает «mucho gusto»?',
          options: ['очень приятно', 'большое спасибо', 'как дела?', 'до встречи'],
          correctAnswer: 'очень приятно',
          explanation: '«Mucho gusto» — дословно «много удовольствия», то есть «очень приятно».',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как сказать «до свидания»?',
          options: ['adiós', 'hola', 'gracias', 'por favor'],
          correctAnswer: 'adiós',
          explanation: '«Adiós» — прощание, а «hola» — приветствие.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-испански: «привет»',
          correctAnswer: 'hola|¡hola',
          explanation: '«Hola» — самое частое приветствие в испанском языке.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-испански: «спасибо»',
          correctAnswer: 'gracias',
          explanation: '«Gracias» — спасибо; усиленная форма — muchas gracias.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'Yo ___ Ana.',
          options: ['soy', 'eres', 'es', 'son'],
          correctAnswer: 'soy',
          explanation: 'yo → soy: Yo soy Ana. — Я Ана.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: '¿___ te llamas?',
          options: ['Cómo', 'Qué', 'Dónde', 'Cuántos'],
          correctAnswer: 'Cómo',
          explanation: '¿Cómo te llamas? — Как тебя зовут?',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'Nosotros ___ amigos.',
          options: ['somos', 'sois', 'son', 'es'],
          correctAnswer: 'somos',
          explanation: 'nosotros → somos: Nosotros somos amigos. — Мы друзья.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'GRAMMAR',
          prompt: 'Вставь нужную форму глагола ser: Yo ___ María.',
          correctAnswer: 'soy',
          explanation: 'С местоимением yo всегда используется форма soy.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Как зовут девушку?',
          audioText: '¡Hola! Me llamo María. ¿Cómo te llamas?',
          options: ['María', 'Ana', 'Lucía', 'Sofía'],
          correctAnswer: 'María',
          explanation: 'Me llamo María — Меня зовут Мария.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Что спросили?',
          audioText: 'Buenos días, ¿cómo estás?',
          options: ['Как дела?', 'Как тебя зовут?', 'Откуда ты?', 'Сколько тебе лет?'],
          correctAnswer: 'Как дела?',
          explanation: '¿Cómo estás? — Как дела?',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на испанский: «очень приятно»',
          correctAnswer: 'mucho gusto',
          explanation: 'Mucho gusto — устойчивое выражение при знакомстве.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на испанский: «спасибо»',
          correctAnswer: 'gracias',
          explanation: 'Gracias — «спасибо»; вежливо добавить por favor и muchas gracias.',
        },
      ],
    },

    // ── Юнит 2. Семья ────────────────────────────────────────
    {
      title: 'Юнит 2. Семья',
      subtitle: 'La familia',
      words: [
        { term: 'la madre', translation: 'мама, мать', transcription: '[ла ма́дрэ]', example: 'Mi madre es profesora. — Моя мама — учительница.' },
        { term: 'el padre', translation: 'папа, отец', transcription: '[эль па́дрэ]', example: 'Mi padre trabaja mucho. — Мой папа много работает.' },
        { term: 'el hermano', translation: 'брат', transcription: '[эль эрма́но]', example: 'Mi hermano se llama Pedro. — Моего брата зовут Педро.' },
        { term: 'la hermana', translation: 'сестра', transcription: '[ла эрма́на]', example: 'Mi hermana tiene diez años. — Моей сестре десять лет.' },
        { term: 'el hijo', translation: 'сын', transcription: '[эль и́хо]', example: 'Su hijo es muy alto. — Их сын очень высокий.' },
        { term: 'la hija', translation: 'дочь', transcription: '[ла и́ха]', example: 'Nuestra hija estudia español. — Наша дочь учит испанский.' },
        { term: 'la familia', translation: 'семья', transcription: '[ла фами́лиа]', example: 'Tengo una familia grande. — У меня большая семья.' },
        { term: 'el abuelo', translation: 'дедушка', transcription: '[эль абвэ́ло]', example: 'Mi abuelo vive en Rusia. — Мой дедушка живёт в России.' },
        { term: 'la abuela', translation: 'бабушка', transcription: '[ла абвэ́ла]', example: 'Mi abuela cocina muy bien. — Моя бабушка очень хорошо готовит.' },
        { term: 'el esposo', translation: 'муж, супруг', transcription: '[эль эспо́со]', example: 'Su esposo es médico. — Её муж — врач.' },
        { term: 'la esposa', translation: 'жена, супруга', transcription: '[ла эспо́са]', example: 'La esposa de Juan es abogada. — Жена Хуана — адвокат.' },
        { term: 'los padres', translation: 'родители', transcription: '[лос па́дрэс]', example: 'Mis padres viven en Madrid. — Мои родители живут в Мадриде.' },
        { term: 'el hermano menor', translation: 'младший брат', transcription: '[эль эрма́но мэнно́р]', example: 'Mi hermano menor tiene cinco años. — Моему младшему брату пять лет.' },
      ],
      grammar: [
        {
          title: 'Притяжательные местоимения',
          explanation:
            'mi/mis (мой/мои), tu/tus (твой/твои), su/sus (его, её, их), nuestro/nuestra (наш/наша). Притяжательное местоимение согласуется в числе со следующим существительным, а не с владельцем: mi hermano — mis hermanos.',
          examples: [
            { text: 'Mi hermana se llama Elena.', translation: 'Мою сестру зовут Элена.' },
            { text: '¿Cómo se llama tu padre?', translation: 'Как зовут твоего отца?' },
            { text: 'Nuestra familia es grande.', translation: 'Наша семья большая.' },
          ],
        },
        {
          title: 'Артикль el и la',
          explanation:
            'В испанском у существительных есть род: el — мужской (el padre), la — женский (la madre). Часто слова на -o — мужского рода, на -a — женского. Во множественном числе артикли меняются: los/las (los padres — родители).',
          examples: [
            { text: 'el padre', translation: 'отец' },
            { text: 'la madre', translation: 'мать' },
            { text: 'los padres', translation: 'родители (мн. ч.)' },
          ],
        },
      ],
      questions: [
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как переводится «la madre»?',
          options: ['мама, мать', 'папа, отец', 'сестра', 'бабушка'],
          correctAnswer: 'мама, мать',
          explanation: '«La madre» — мать; слово женского рода, поэтому артикль la.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Что означает «el hermano»?',
          options: ['брат', 'сестра', 'сын', 'дедушка'],
          correctAnswer: 'брат',
          explanation: '«El hermano» — брат; «la hermana» — сестра.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как сказать «семья»?',
          options: ['la familia', 'la hija', 'la esposa', 'la abuela'],
          correctAnswer: 'la familia',
          explanation: '«La familia» — семья; el/la — это артикли.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-испански: «сестра»',
          correctAnswer: 'hermana|la hermana',
          explanation: '«Hermana» — сестра; слово женского рода, артикль la.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-испански: «дедушка»',
          correctAnswer: 'abuelo|el abuelo',
          explanation: '«Abuelo» — дедушка; «abuela» — бабушка.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: '___ hermana se llama Elena.',
          options: ['Mi', 'Tu', 'Su', 'Mis'],
          correctAnswer: 'Mi',
          explanation: '«Mi hermana» — моя сестра; mi не меняется по роду: mi hermano, mi hermana.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'Tengo dos ___. (братьев)',
          options: ['hermanos', 'hermanas', 'hermano', 'hermana'],
          correctAnswer: 'hermanos',
          explanation: 'Множественное число: hermano → hermanos.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: '___ familia es grande.',
          options: ['Nuestra', 'Nuestro', 'Mis', 'Tu'],
          correctAnswer: 'Nuestra',
          explanation: 'Nuestra — «наша»: familia — слово женского рода.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'GRAMMAR',
          prompt: 'Вставь притяжательное местоимение: ___ padre es médico. (мой)',
          correctAnswer: 'mi',
          explanation: '«Mi padre» — мой папа; mi используется и с мужским, и с женским родом.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Как зовут сестру говорящего?',
          audioText: 'Mi hermana se llama Elena. ¿Cómo se llama tu hermana?',
          options: ['Elena', 'Ana', 'María', 'Lucía'],
          correctAnswer: 'Elena',
          explanation: 'Mi hermana se llama Elena — Мою сестру зовут Элена.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Кого нет у говорящего?',
          audioText: 'Tengo un hermano y una hermana.',
          options: ['сына', 'брата', 'сестры', 'отца'],
          correctAnswer: 'сына',
          explanation: 'Tengo un hermano y una hermana — У меня есть брат и сестра.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на испанский: «семья»',
          correctAnswer: 'familia|la familia',
          explanation: '«Familia» — слово женского рода, часто употребляется с артиклем: la familia.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на испанский: «моя мама»',
          correctAnswer: 'mi madre',
          explanation: '«Mi madre» — моя мама; притяжательное mi не зависит от рода существительного.',
        },
      ],
    },

    // ── Юнит 3. Числа и возраст ──────────────────────────────
    {
      title: 'Юнит 3. Числа и возраст',
      subtitle: 'Números y edad',
      words: [
        { term: 'uno', translation: 'один', transcription: '[у́но]', example: 'Uno, dos, tres, ¡ya! — Раз, два, три, начали!' },
        { term: 'dos', translation: 'два', transcription: '[дос]', example: 'Dos cafés, por favor. — Два кофе, пожалуйста.' },
        { term: 'tres', translation: 'три', transcription: '[трэс]', example: 'Tengo tres hermanos. — У меня три брата.' },
        { term: 'cuatro', translation: 'четыре', transcription: '[куа́тро]', example: 'Son las cuatro. — Сейчас четыре часа.' },
        { term: 'cinco', translation: 'пять', transcription: '[си́нко]', example: 'Tengo cinco libros. — У меня пять книг.' },
        { term: 'seis', translation: 'шесть', transcription: '[сэйс]', example: 'Mi hermana tiene seis años. — Моей сестре шесть лет.' },
        { term: 'siete', translation: 'семь', transcription: '[сье́тэ]', example: 'La semana tiene siete días. — В неделе семь дней.' },
        { term: 'ocho', translation: 'восемь', transcription: '[о́чо]', example: 'Son las ocho de la mañana. — Сейчас восемь утра.' },
        { term: 'nueve', translation: 'девять', transcription: '[нуэ́вэ]', example: 'El tren sale a las nueve. — Поезд отправляется в девять.' },
        { term: 'diez', translation: 'десять', transcription: '[дьес]', example: 'Tengo diez euros. — У меня десять евро.' },
        { term: '¿cuántos años tienes?', translation: 'сколько тебе лет?', transcription: '[куа́нтос а́ньос тье́нэс]', example: '¿Cuántos años tienes, Miguel? — Сколько тебе лет, Мигель?' },
        { term: 'tengo … años', translation: 'мне … лет', transcription: '[тэ́нго … а́ньос]', example: 'Tengo veinte años. — Мне двадцать лет.' },
      ],
      grammar: [
        {
          title: 'Глагол TENER (иметь)',
          explanation:
            'Спряжение: yo tengo, tú tienes, él/ella tiene, nosotros tenemos, vosotros tenéis, ellos/ellas tienen. В испанском возраст выражают через tener (иметь): Tengo 20 años — буквально «Я имею 20 лет».',
          examples: [
            { text: 'Tengo veinte años.', translation: 'Мне двадцать лет.' },
            { text: '¿Cuántos años tienes?', translation: 'Сколько тебе лет?' },
            { text: 'Ella tiene dos hijos.', translation: 'У неё двое детей.' },
          ],
        },
        {
          title: 'Числа 1–10',
          explanation:
            'uno, dos, tres, cuatro, cinco, seis, siete, ocho, nueve, diez. Перед существительным мужского рода uno → un: un hermano (один брат).',
          examples: [
            { text: 'Tengo un hermano.', translation: 'У меня (один) брат.' },
            { text: 'Tengo tres hermanos.', translation: 'У меня три брата.' },
            { text: 'Dos cafés, por favor.', translation: 'Два кофе, пожалуйста.' },
          ],
        },
      ],
      questions: [
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как по-испански «пять»?',
          options: ['cinco', 'cuatro', 'seis', 'siete'],
          correctAnswer: 'cinco',
          explanation: '«Cinco» — пять; рядом: cuatro (4) и seis (6).',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Что означает «diez»?',
          options: ['десять', 'девять', 'два', 'двенадцать'],
          correctAnswer: 'десять',
          explanation: '«Diez» — десять; звучит как «дьес».',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как сказать «три»?',
          options: ['tres', 'dos', 'cuatro', 'trece'],
          correctAnswer: 'tres',
          explanation: '«Tres» — три; trece — это уже тринадцать.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-испански цифру 7',
          correctAnswer: 'siete',
          explanation: '«Siete» — семь.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-испански цифру 10',
          correctAnswer: 'diez',
          explanation: '«Diez» — десять.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'Вставь глагол tener: ¿Cuántos años ___ tú?',
          options: ['tienes', 'tengo', 'tiene', 'tenemos'],
          correctAnswer: 'tienes',
          explanation: 'С tú используем tienes: ¿Cuántos años tienes? — Сколько тебе лет?',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'Ella ___ dos hijos.',
          options: ['tiene', 'tienes', 'tengo', 'tenemos'],
          correctAnswer: 'tiene',
          explanation: 'él/ella → tiene: Ella tiene dos hijos. — У неё двое детей.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'Tengo ___ hermano. (один)',
          options: ['un', 'uno', 'una', 'dos'],
          correctAnswer: 'un',
          explanation: 'Перед существительным мужского рода uno → un: un hermano.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'GRAMMAR',
          prompt: 'Вставь нужную форму глагола tener: Yo ___ veinte años.',
          correctAnswer: 'tengo',
          explanation: 'yo → tengo: Tengo veinte años. — Мне двадцать лет.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Сколько у меня братьев?',
          audioText: 'Tengo dos hermanos.',
          options: ['один', 'два', 'три', 'десять'],
          correctAnswer: 'два',
          explanation: 'Tengo dos hermanos — У меня два брата.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Сколько лет сестре?',
          audioText: 'Mi hermana tiene cinco años.',
          options: ['пять', 'четыре', 'шесть', 'семь'],
          correctAnswer: 'пять',
          explanation: 'Tiene cinco años — Ей пять лет.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на испанский: «мне десять лет»',
          correctAnswer: 'tengo diez años',
          explanation: 'Возраст по-испански: tengo + число + años.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на испанский: «сколько тебе лет?»',
          correctAnswer: '¿cuántos años tienes?|cuántos años tienes|cuantos años tienes',
          explanation: '¿Cuántos años tienes? — стандартный вопрос о возрасте.',
        },
      ],
    },
  ],
};

// ─────────────────────────────────────────────────────────────
// КУРС 2: АНГЛИЙСКИЙ
// ─────────────────────────────────────────────────────────────

const english: CourseSeed = {
  name: 'Английский',
  emoji: '🇬🇧',
  speechLang: 'en-US',
  description: 'Лексика, грамматика и аудирование по английскому языку',
  units: [
    // ── Юнит 1. Знакомство ───────────────────────────────────
    {
      title: 'Юнит 1. Знакомство',
      subtitle: 'Meeting people',
      words: [
        { term: 'hello', translation: 'привет, здравствуйте', transcription: '[хэлло́у]', example: 'Hello, world! — Привет, мир!' },
        { term: 'good morning', translation: 'доброе утро', transcription: '[гуд мо́онинг]', example: 'Good morning, class! — Доброе утро, класс!' },
        { term: 'goodbye', translation: 'до свидания', transcription: '[гудба́й]', example: 'Goodbye, see you soon! — До свидания, скоро увидимся!' },
        { term: 'thank you', translation: 'спасибо', transcription: '[сэнк ю́]', example: 'Thank you very much. — Большое спасибо.' },
        { term: 'please', translation: 'пожалуйста', transcription: '[пли́из]', example: 'A cup of tea, please. — Чашку чая, пожалуйста.' },
        { term: 'my name is…', translation: 'меня зовут…', transcription: '[май нэ́йм из]', example: 'My name is Alex. — Меня зовут Алекс.' },
        { term: 'what is your name?', translation: 'как тебя зовут?', transcription: '[уо́т из ё нэ́йм]', example: 'What is your name, Tom? — Как тебя зовут, Том?' },
        { term: 'nice to meet you', translation: 'приятно познакомиться', transcription: '[найс ту ми́т ю]', example: 'Nice to meet you, Anna. — Приятно познакомиться, Анна.' },
        { term: 'how are you?', translation: 'как дела?', transcription: '[ха́у ар ю]', example: 'Hi! How are you? — Привет! Как дела?' },
        { term: "I'm fine", translation: 'я в порядке', transcription: '[айм фа́йн]', example: "I'm fine, thank you. — Я в порядке, спасибо." },
        { term: 'see you later', translation: 'увидимся позже', transcription: '[си ю ле́йтэ]', example: 'See you later, guys! — Увидимся позже, ребята!' },
        { term: 'where are you from?', translation: 'откуда ты?', transcription: '[уэ́ар ар ю фром]', example: 'Where are you from, Kate? — Откуда ты, Кейт?' },
      ],
      grammar: [
        {
          title: 'Глагол to be (am / is / are)',
          explanation:
            'I am, you are, he/she/it is, we are, they are. В разговорной речи формы сокращаются: I\u2019m, you\u2019re, he\u2019s. Сам глагол to be дословно не переводится — он связывает подлежащее и сказуемое: I am a student — Я студент.',
          examples: [
            { text: 'I am Alex.', translation: 'Я Алекс.' },
            { text: 'She is my sister.', translation: 'Она моя сестра.' },
            { text: 'We are friends.', translation: 'Мы друзья.' },
          ],
        },
        {
          title: 'Вопросы с What / How / Where',
          explanation:
            'What is your name? — Как тебя зовут?; How are you? — Как дела?; Where are you from? — Откуда ты? В вопросах глагол to be встаёт перед подлежащим: You are… → Are you…?',
          examples: [
            { text: 'What is your name?', translation: 'Как тебя зовут?' },
            { text: 'How are you?', translation: 'Как дела?' },
            { text: 'Where are you from?', translation: 'Откуда ты?' },
          ],
        },
      ],
      questions: [
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как переводится «hello»?',
          options: ['привет', 'пока', 'спасибо', 'доброй ночи'],
          correctAnswer: 'привет',
          explanation: '«Hello» — универсальное приветствие: и «привет», и «здравствуйте».',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Что означает «good morning»?',
          options: ['доброе утро', 'добрый день', 'добрый вечер', 'спокойной ночи'],
          correctAnswer: 'доброе утро',
          explanation: '«Good morning» говорят до полудня.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'VOCABULARY',
          prompt: 'Как сказать «спасибо»?',
          options: ['thank you', 'please', 'goodbye', 'hello'],
          correctAnswer: 'thank you',
          explanation: '«Thank you» — спасибо; разговорный короткий вариант — thanks.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-английски: «пожалуйста»',
          correctAnswer: 'please',
          explanation: '«Please» — пожалуйста; вежливое слово для любых просьб.',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'VOCABULARY',
          prompt: 'Напишите по-английски: «до свидания»',
          correctAnswer: 'goodbye|good bye|bye',
          explanation: '«Goodbye» — до свидания; разговорный вариант — bye.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'I ___ Alex.',
          options: ['am', 'is', 'are', 'be'],
          correctAnswer: 'am',
          explanation: 'С I используем am: I am Alex. — Я Алекс.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: 'She ___ my sister.',
          options: ['is', 'am', 'are', 'be'],
          correctAnswer: 'is',
          explanation: 'he/she/it → is: She is my sister. — Она моя сестра.',
        },
        {
          type: 'MULTIPLE_CHOICE',
          topic: 'GRAMMAR',
          prompt: '___ are you from?',
          options: ['Where', 'What', 'Who', 'When'],
          correctAnswer: 'Where',
          explanation: 'Where are you from? — Откуда ты?',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'GRAMMAR',
          prompt: 'Вставь нужную форму глагола to be: We ___ friends.',
          correctAnswer: 'are',
          explanation: 'we → are: We are friends. — Мы друзья.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Как зовут говорящего?',
          audioText: 'Hello! My name is Tom. Nice to meet you.',
          options: ['Tom', 'Alex', 'John', 'Mark'],
          correctAnswer: 'Tom',
          explanation: 'My name is Tom — Меня зовут Том.',
        },
        {
          type: 'LISTENING',
          topic: 'LISTENING',
          prompt: 'Что спросили?',
          audioText: 'Hi! How are you?',
          options: ['Как дела?', 'Как тебя зовут?', 'Откуда ты?', 'Сколько тебе лет?'],
          correctAnswer: 'Как дела?',
          explanation: 'How are you? — Как дела?',
        },
        {
          type: 'TEXT_INPUT',
          topic: 'TRANSLATION',
          prompt: 'Переведи на английский: «спасибо»',
          correctAnswer: 'thank you|thanks',
          explanation: '«Thank you» — полная форма, «thanks» — разговорная.',
        },
      ],
    },
    // Юниты 2-4 живут в prisma/english-units.ts — общий источник для seed и аддитивной вставки
    ...extraEnglishUnits,
  ],
};

const courses: CourseSeed[] = [spanish, english];

// ─────────────────────────────────────────────────────────────
// Валидация перед вставкой
// ─────────────────────────────────────────────────────────────

function validateQuestions(unitTitle: string, questions: QuestionSeed[]): void {
  const prompts = new Set<string>();
  for (const q of questions) {
    if (prompts.has(q.prompt)) {
      throw new Error(`[${unitTitle}] Дублирующийся prompt: «${q.prompt}»`);
    }
    prompts.add(q.prompt);

    if (!q.explanation || q.explanation.trim().length === 0) {
      throw new Error(`[${unitTitle}] Нет explanation у вопроса: «${q.prompt}»`);
    }

    if (q.type === 'MULTIPLE_CHOICE' || q.type === 'LISTENING') {
      if (!q.options || q.options.length !== 4 || new Set(q.options).size !== 4) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: нужно ровно 4 различных варианта`);
      }
      if (!q.options.includes(q.correctAnswer)) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: correctAnswer не совпадает ни с одним вариантом`);
      }
      if (q.type === 'LISTENING' && (!q.audioText || q.audioText.trim().length === 0)) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у LISTENING должен быть audioText`);
      }
    } else if (q.type === 'TEXT_INPUT') {
      if (q.options) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть options`);
      }
      if (q.correctAnswer !== q.correctAnswer.toLowerCase()) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: correctAnswer у TEXT_INPUT должен быть в нижнем регистре`);
      }
      if (q.audioText) {
        throw new Error(`[${unitTitle}] «${q.prompt}»: у TEXT_INPUT не должно быть audioText`);
      }
    } else {
      throw new Error(`[${unitTitle}] Неизвестный тип вопроса: ${q.type}`);
    }
  }
}

function validateAll(): void {
  for (const course of courses) {
    for (const unit of course.units) {
      validateQuestions(`${course.name} / ${unit.title}`, unit.questions);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Seed
// ─────────────────────────────────────────────────────────────

async function seed(): Promise<void> {
  validateAll();
  console.log('✅ Валидация контента пройдена');

  // Удаляем старые данные в порядке, безопасном для внешних ключей
  await prisma.question.deleteMany();
  await prisma.grammarRule.deleteMany();
  await prisma.word.deleteMany();
  await prisma.unit.deleteMany();
  await prisma.course.deleteMany();
  console.log('🧹 Старые данные удалены');

  for (const [ci, course] of courses.entries()) {
    await prisma.course.create({
      data: {
        name: course.name,
        emoji: course.emoji,
        speechLang: course.speechLang,
        description: course.description,
        order: ci,
        units: {
          create: course.units.map((unit, ui) => ({
            title: unit.title,
            subtitle: unit.subtitle,
            order: ui,
            words: {
              create: unit.words.map((w, wi) => ({
                term: w.term,
                translation: w.translation,
                transcription: w.transcription,
                example: w.example,
                order: wi,
              })),
            },
            grammar: {
              create: unit.grammar.map((g, gi) => ({
                title: g.title,
                explanation: g.explanation,
                examples: g.examples,
                order: gi,
              })),
            },
            questions: {
              create: unit.questions.map((q) => ({
                type: q.type,
                topic: q.topic,
                prompt: q.prompt,
                options: q.options ?? undefined,
                correctAnswer: q.correctAnswer,
                explanation: q.explanation,
                audioText: q.audioText ?? '',
              })),
            },
          })),
        },
      },
    });
    console.log(`📚 Курс создан: ${course.emoji} ${course.name}`);
  }
}

async function report(): Promise<void> {
  const [coursesCount, unitsCount, wordsCount, grammarCount, questionsCount] = await Promise.all([
    prisma.course.count(),
    prisma.unit.count(),
    prisma.word.count(),
    prisma.grammarRule.count(),
    prisma.question.count(),
  ]);

  console.log('\n══════════════ ИТОГИ СИДА ══════════════');
  console.log(`Курсов:          ${coursesCount}`);
  console.log(`Юнитов:          ${unitsCount}`);
  console.log(`Слов:            ${wordsCount}`);
  console.log(`Грамм. правил:   ${grammarCount}`);
  console.log(`Вопросов:        ${questionsCount}`);

  const courseRows = await prisma.course.findMany({
    orderBy: { order: 'asc' },
    include: {
      units: {
        orderBy: { order: 'asc' },
        include: { _count: { select: { words: true, grammar: true, questions: true } } },
      },
    },
  });

  for (const course of courseRows) {
    const words = course.units.reduce((s, u) => s + u._count.words, 0);
    const grammar = course.units.reduce((s, u) => s + u._count.grammar, 0);
    const questions = course.units.reduce((s, u) => s + u._count.questions, 0);
    console.log(`\n${course.emoji} ${course.name} (${course.speechLang}) — юнитов: ${course.units.length}, слов: ${words}, правил: ${grammar}, вопросов: ${questions}`);
    for (const unit of course.units) {
      console.log(
        `   • ${unit.title} — слов: ${unit._count.words}, правил: ${unit._count.grammar}, вопросов: ${unit._count.questions}`,
      );
    }
  }
  console.log('\n🌱 Сид завершён успешно!');
}

async function main(): Promise<void> {
  await seed();
  await report();
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('❌ Ошибка сидирования:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
