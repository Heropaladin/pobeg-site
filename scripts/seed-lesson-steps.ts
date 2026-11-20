// Сид пошагового урока для юнита «Юнит 1. am/is/are» (английский курс).
// Запуск: bun scripts/seed-lesson-steps.ts
// Идемпотентно: пересоздаёт шаги юнита при повторном запуске.
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const INTRO_BODY = {
  objectives: [
    'Понимать, что такое глагол to be и зачем он нужен в английском предложении',
    'Правильно выбирать форму am, is или are по подлежащему',
    'Свободно использовать краткие формы: I’m, he’s, she’s, it’s, we’re, you’re, they’re',
    'Строить отрицания: I’m not, isn’t, aren’t',
    'Задавать вопросы Am I…? Is he…? Are they…? и давать краткие ответы: Yes, I am. / No, he isn’t.',
    'Запомнить 12 полезных бытовых фраз с am / is / are',
  ],
  applications: [
    'Знакомство и представление себя: «I’m Stas. I’m from Russia.» — самые первые фразы в любом разговоре',
    'Рассказ о людях и вещах: «She’s my sister.», «He’s tired.», «It’s cold today.» — описания, эмоции, погода, время («It’s ten o’clock.»)',
    'Сказать, где вы или кто где находится: «I’m at home.», «They’re at the bakery.»',
    'Простые вопросы и ответы в диалоге: «Are you tired? — Yes, I am. / No, I’m not.»',
    'Понимание живой английской речи: краткие формы he’s, she’s, they’re звучат почти в каждой фразе носителей',
    'Фундамент для следующих тем: there is / are, Present Continuous, возраст и профессии — всё строится на to be',
  ],
}

const STEP1_BODY = {
  sections: [
    {
      paragraphs: [
        '**am**, **is** и **are** — это три формы одного и того же английского глагола **to be** («быть», «являться», «находиться»).',
        'В русском языке в настоящем времени мы это слово почти всегда пропускаем. Мы говорим: «Я дома», «Он прав», «Мы друзья». В английском так делать нельзя — там в предложении обязательно должен быть глагол-связка, который соединяет, **кто** действует, с тем, **какой** он или **где** он.',
        'Какое именно слово выбрать из трёх, зависит только от того, о ком идёт речь:',
      ],
    },
    {
      bullets: [
        {
          lead: 'am',
          text: 'используется только для «я» (I).',
          examples: [
            { text: 'I am Stas.', translation: 'Я [есть] Стас.' },
            { text: 'I am at home.', translation: 'Я [нахожусь] дома.' },
          ],
        },
        {
          lead: 'is',
          text: 'используется для одного человека или предмета (he — он, she — она, it — оно/это).',
          examples: [
            { text: 'He is tired.', translation: 'Он [есть] уставший.' },
            { text: 'It is cold.', translation: '[Оно есть] холодно.' },
          ],
        },
        {
          lead: 'are',
          text: 'используется для многих людей/предметов (we — мы, they — они) и всегда для слова «ты / вы» (you).',
          examples: [
            { text: 'You are right.', translation: 'Ты [есть] прав / Вы [есть] правы.' },
            { text: 'They are ready.', translation: 'Они [есть] готовы.' },
          ],
        },
      ],
    },
    {
      table: {
        headers: ['Кто?', 'Форма', 'Пример'],
        rows: [
          ['I (я)', 'am', 'I am Stas.'],
          ['he / she / it (он / она / оно)', 'is', 'He is tired.'],
          ['we / you / they (мы / вы / они)', 'are', 'They are ready.'],
        ],
      },
    },
    {
      callout: {
        title: 'Главное правило проверки',
        text: 'если в русском предложении нет глагола действия (бежать, спит, читает), значит, в английском на этом месте почти наверняка стоит am, is или are.',
      },
    },
  ],
}

const STEP2_BODY = {
  sections: [
    {
      paragraphs: [
        'Форма ставится сразу после подлежащего: **I am**, **he is**, **she is**, **it is**, **we are**, **you are**, **they are**.',
        'В живой речи их почти всегда сокращают и «приклеивают» к местоимению, как клей: **I am → I’m**, **he is → he’s**, **she is → she’s**, **it is → it’s**, **we are → we’re**, **you are → you’re**, **they are → they’re**.',
      ],
    },
    {
      table: {
        headers: ['Полная форма', 'Краткая форма', 'Пример', 'Перевод'],
        rows: [
          ['I am', 'I’m', 'I’m cold.', 'Мне холодно.'],
          ['He is', 'He’s', 'He’s in bed.', 'Он в постели.'],
          ['She is', 'She’s', 'She’s my sister.', 'Она моя сестра.'],
          ['It is', 'It’s', 'It’s ten o’clock.', 'Десять часов.'],
          ['We are', 'We’re', 'We’re tired.', 'Мы устали.'],
          ['You are', 'You’re', 'You’re late again.', 'Ты опять опоздал.'],
          ['They are', 'They’re', 'They’re ready.', 'Они готовы.'],
        ],
      },
    },
    {
      callout: {
        title: 'Обратите внимание',
        text: 'апостроф заменяет пропущенные буквы: I’m = I am, he’s = he is. Оба варианта правильные, но в разговоре краткая форма звучит естественно, а полная — подчёркнуто и слегка официально.',
      },
    },
  ],
}

const NEG_QUESTIONS_BODY = {
  sections: [
    {
      heading: 'Отрицание: добавляем not',
      paragraphs: ['Чтобы сказать «не», ставим **not** сразу после am, is или are:'],
      table: {
        headers: ['Полная форма', 'Краткая форма', 'Пример', 'Перевод'],
        rows: [
          ['I am not', 'I’m not', 'I’m not hungry.', 'Я не голоден.'],
          ['It is not', 'It isn’t', 'It isn’t warm today.', 'Сегодня не тепло.'],
          ['They are not', 'They aren’t', 'They aren’t at home.', 'Они не дома.'],
        ],
      },
    },
    {
      heading: 'Вопрос: форма выходит вперёд',
      paragraphs: ['Чтобы задать вопрос, am / is / are выходит на первое место, перед подлежащим:'],
      examples: [
        { text: 'Is Steve ill?', translation: 'Стив болен?' },
        { text: 'Are you tired?', translation: 'Ты устал?' },
        { text: 'Is the bakery new?', translation: 'Булочная новая?' },
      ],
    },
    {
      heading: 'Краткие ответы',
      paragraphs: ['На такие вопросы отвечают коротко, повторяя форму из вопроса:'],
      table: {
        headers: ['Вопрос', 'Да (+)', 'Нет (−)'],
        rows: [
          ['Are you cold?', 'Yes, I am.', 'No, I’m not.'],
          ['Is he ill?', 'Yes, he is.', 'No, he isn’t.'],
          ['Are they ready?', 'Yes, they are.', 'No, they aren’t.'],
        ],
      },
    },
    {
      callout: {
        title: 'Запомните',
        text: 'I am → I’m not (никогда не «I amn’t»); is not → isn’t; are not → aren’t.',
      },
    },
  ],
}

async function main() {
  const unit = await db.unit.findFirst({
    where: { title: { contains: 'am/is/are' } },
    include: { course: true },
  })
  if (!unit) throw new Error('Юнит am/is/are не найден в базе')

  // В проверку (шаг 3) идут вопросы на грамматику am/is/are — опрос по форме глагола
  const grammarQuestions = await db.question.findMany({
    where: { unitId: unit.id, topic: 'GRAMMAR' },
    orderBy: { createdAt: 'asc' },
    select: { id: true, prompt: true },
  })

  await db.lessonStep.deleteMany({ where: { unitId: unit.id } })

  const steps = [
    {
      order: 0,
      kind: 'INTRO',
      title: 'Обзор юнита',
      subtitle: 'am / is / are — чему научитесь и где это пригодится',
      body: INTRO_BODY,
    },
    {
      order: 1,
      kind: 'THEORY',
      title: 'Шаг 1. Что такое to be: am, is, are',
      subtitle: 'Три формы одного глагола',
      body: STEP1_BODY,
    },
    {
      order: 2,
      kind: 'THEORY',
      title: 'Шаг 2. Как используется: I am, he is, she is + краткие формы',
      subtitle: 'Полная и краткая форма: I’m, he’s, they’re',
      body: STEP2_BODY,
    },
    {
      order: 3,
      kind: 'THEORY',
      title: 'Шаг 3. Отрицательные и вопросительные предложения',
      subtitle: 'I’m not, isn’t, aren’t · Am I…? Is he…? Are they…?',
      body: NEG_QUESTIONS_BODY,
    },
    {
      order: 4,
      kind: 'QUIZ',
      title: 'Шаг 4. Проверка',
      subtitle: `${grammarQuestions.length} вопросов на am / is / are`,
      body: {
        questionIds: grammarQuestions.map((q) => q.id),
        intro: 'Ответьте на вопросы — они проверят, как вы усвоили шаги 1–3, включая отрицания и вопросы.',
      },
    },
    {
      order: 5,
      kind: 'VOCABULARY',
      title: 'Шаг 5. Вокабуляр: 12 фраз',
      subtitle: 'Ваш список фраз этого юнита',
      body: { intro: 'Нажмите 🔊, чтобы прослушать фразу. Эти фразы встретятся вам в практике и дуэлях.' },
    },
  ]

  for (const s of steps) {
    await db.lessonStep.create({ data: { unitId: unit.id, ...s } })
  }

  console.log(`Готово: создано шагов ${steps.length} для юнита «${unit.title}» (${unit.id})`)
  console.log(`Вопросов в проверке: ${grammarQuestions.length}`)
  await db.$disconnect()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
