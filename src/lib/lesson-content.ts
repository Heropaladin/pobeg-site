// ─── Блочная модель юнита целиком (Notion/Stepik-стиль, «эталон Gemini») ───────
import type { IntroBody, QuizBody, TheoryBody, UnitDetail, VocabTestBody } from './types'
import { blocksOfBody, newBlockId } from './blocks'
// Весь контент юнита — один JSONB в колонке Unit.content:
//   { steps: [{ id, label, title, subtitle, completed, blocks: [...] }] }
// Шаги редактируются на ОДНОМ экране редактора (unit-content-editor.tsx),
// блоки перетаскиваются @dnd-kit, картинки/аудио грузятся в Supabase Storage
// (src/lib/media.ts) и хранятся ПРЯМОЙ публичной ссылкой (никаких base64/blob).
// Рендер в уроке ученика: blocks-view.tsx (LessonContentView).

// ── Блоки ──────────────────────────────────────────────────────────────────────

export type LessonBlockType =
  | 'text'
  | 'badge_rule'
  | 'vocabulary'
  | 'quiz'
  | 'table'
  | 'media'
  | 'word_assembly'
  | 'typing'
  | 'dictation'
  | 'matching'
  | 'pronunciation'
  | 'infinite_drill'
  | 'galinki'
  | 'assignment'

// Пример-фраза внутри плашки badge_rule: англ + транскрипция + рус + своя озвучка (mp3).
// Поля можно заполнить вручную или кнопкой «Выбрать из словаря» — тогда приезжают
// и перевод, и транскрипция, и MP3, и картинка из Глобального словаря.
export interface BadgeExample {
  id: string
  en: string
  /** Транскрипция примера (например «амиго») — показывается в скобках, необязательная */
  transcription: string
  ru: string
  audioUrl: string
  /** Картинка-подсказка из словаря (необязательная, показывается ученику рядом с примером) */
  imageUrl: string
}

// Плашка правила: бейдж (am/is/are) + описание + примеры со спойлером перевода
export interface BadgeRuleItem {
  id: string
  badge: string
  description: string
  examples: BadgeExample[]
}

// Слово карточки словаря: транскрипция, перевод под спойлером, картинка и mp3
export interface VocabularyWord {
  id: string
  word: string
  transcription: string
  translation: string
  example: string
  imageUrl: string
  audioUrl: string
}

// ── Вопрос инлайн-теста (хранится ПРЯМО в JSONB блока, не в банке вопросов) ──────
// Банк вопросов остаётся только для практики/дуэлей; урок целиком самодостаточен.
export type QuizQuestionType = 'multiple_choice' | 'input'

export interface InlineQuizQuestion {
  id: string
  /** «Выбор варианта» (радио-кружок) или «Ввод текста» (перевод) */
  type: QuizQuestionType
  /** Текст вопроса: «Выберите правильный вариант», «Переведи: Я дома» */
  text: string
  /** Варианты ответа (только для multiple_choice), правильный = correctAnswer */
  options: string[]
  /**
   * Правильный ответ. Для multiple_choice — текст одного из вариантов;
   * для input — принятые ответы через «|» или «,» (засчитывается любой).
   */
  correctAnswer: string
  /** Подсказка-спойлер для ученика */
  hint: string
  /** Объяснение после ответа */
  explanation: string
  /** Картинка вопроса — прямая публичная ссылка Supabase Storage */
  imageUrl: string
  /** Озвучка: mp3 автора (audioUrl) или текст для синтеза речи (audioText) */
  audioText: string
  audioUrl: string
}

// Фабрика пустого вопроса («+ Добавить вопрос»)
export function newInlineQuizQuestion(type: QuizQuestionType): InlineQuizQuestion {
  return {
    id: newId('q'),
    type,
    text: '',
    options: type === 'multiple_choice' ? ['', ''] : [],
    correctAnswer: '',
    hint: '',
    explanation: '',
    imageUrl: '',
    audioText: '',
    audioUrl: '',
  }
}

// Латинские буквы-двойники кириллицы: «СОК» мог быть набран ЛАТИНИЦЕЙ (копипаст
// из словаря/подсказки), а вариант ответа — кириллицей. Буквы визуально
// идентичны, но Unicode-разные, из-за чего ПРАВИЛЬНЫЙ вариант считался ошибкой
// («el jugo → сок» горело красным). Нормализация переводит двойники к кириллице.
// Замена СИММЕТРИЧНА (применяется и к эталону, и к ответу ученика), поэтому
// семантика сравнения не меняется — совпадать продолжают только одинаковые строки.
const HOMOGLYPH_TO_CYR: Record<string, string> = {
  a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у',
  A: 'а', B: 'в', C: 'с', E: 'е', H: 'н', K: 'к', M: 'м', O: 'о', P: 'р', T: 'т', X: 'х', Y: 'у',
}

// Ответ ученика к нормализации: регистр/ё/пробелы/невидимые символы/конечная
// пунктуация не важны; латинские двойники сводятся к кириллице; синонимы-двойники
// (somebody/someone…) унифицируются — у учителя в эталоне могло стоять любое из них
const SYNONYM_TOKEN_RE: [RegExp, string][] = [
  [/\bsomebody\b/g, 'someone'],
  [/\beverybody\b/g, 'everyone'],
  [/\banybody\b/g, 'anyone'],
  [/\bnobody\b/g, 'no one'],
  [/\bnoone\b/g, 'no one'],
]

function answerNorm(s: string): string {
  let out = s
    .replace(/[\u200b\u200c\u200d\ufeff\u00ad]/g, '') // невидимые zero-width символы из копипаста
    .replace(/[\u2018\u2019\u02BC\u00B4\u2032`]/g, "'") // типографские апострофы → клавиатурный
    .trim()
    .toLowerCase()
    .replaceAll('ё', 'е')
  for (const [re, to] of SYNONYM_TOKEN_RE) out = out.replace(re, to)
  return out
    .replace(/[abcehkmoptxy]/g, (ch) => HOMOGLYPH_TO_CYR[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .replace(/[.!?…]+$/, '')
    .replace(/^[«'"]+|[»'"]+$/g, '')
    .trim()
}

/**
 * Принятые ответы input-вопроса: учитель пишет несколько вариантов через «|»
 * или «,» — засчитывается любой. Целая строка тоже в списке, чтобы ответ
 * с легитимной запятой («Yes, I am») не разбивался зря.
 */
export function quizAcceptedAnswers(q: Pick<InlineQuizQuestion, 'correctAnswer'>): string[] {
  const raw = q.correctAnswer.trim()
  if (!raw) return []
  const parts = raw
    .split(/[|,]/)
    .map((s) => answerNorm(s))
    .filter(Boolean)
  const whole = answerNorm(raw)
  if (whole && !parts.includes(whole)) parts.unshift(whole)
  return parts
}

/** Сверка ответа ученика с правильным (input): без учёта регистра/пунктуации */
export function quizInputIsCorrect(q: Pick<InlineQuizQuestion, 'correctAnswer'>, answer: string): boolean {
  const accepted = quizAcceptedAnswers(q)
  const given = answerNorm(answer)
  return accepted.length > 0 && given.length > 0 && accepted.includes(given)
}

/** Свободное равенство двух вариантов: регистр/пунктуация в конце/ё/пробелы не важны.
 *  Для выбора варианта: эталон мог храниться в другом регистре («СОК» в словаре,
 *  «сок» в вариантах) — строгое === признавало верный клик ошибкой. */
export function looseEquals(a: string, b: string): boolean {
  const x = answerNorm(a)
  const y = answerNorm(b)
  return x.length > 0 && x === y
}

/** Вариант выбора варианта верен: сравнение без учёта регистра/пунктуации */
export function quizOptionIsCorrect(q: Pick<InlineQuizQuestion, 'correctAnswer'>, option: string): boolean {
  return looseEquals(option, q.correctAnswer)
}

/**
 * Вопрос можно решить (учитель заполнил его полностью):
 * MC — есть непустой правильный вариант и минимум два разных варианта;
 * input — есть хотя бы один принятый ответ.
 */
export function inlineQuestionAnswerable(q: InlineQuizQuestion): boolean {
  if (q.type === 'input') return q.correctAnswer.trim().length > 0
  const opts = q.options.map((o) => o.trim()).filter(Boolean)
  // Регистр не важен: эталон мог прийти из словаря в другом регистре («СОК» vs «сок»)
  return opts.length >= 2 && opts.some((o) => quizOptionIsCorrect(q, o))
}

interface BlockBase {
  id: string
}

// Текст/Теория: обычный абзац с форматированием (html) или оранжевая врезка
export interface TextLessonBlock extends BlockBase {
  type: 'text'
  variant: 'standard' | 'callout'
  /** Заголовок врезки (только для variant = 'callout') */
  calloutTitle: string
  html: string
  /** Текст для синтеза речи (если нет своего mp3) */
  audioText: string
  /** mp3 автора — звучит вместо синтеза речи */
  audioUrl: string
}

// Плашка правила: бейдж (am/is/are) + описание + примеры с переводом и озвучкой
// (перевод показывается СРАЗУ, без спойлера — примеры служат наглядным словарём урока)
export interface BadgeRuleBlock extends BlockBase {
  type: 'badge_rule'
  items: BadgeRuleItem[]
}

// Словарь: набор карточек слов с картинкой/аудио; перевод — под спойлером ИЛИ
// сразу виден (два вида блока: учитель выбирает в палитре «+ Добавить блок»)
export interface VocabularyBlock extends BlockBase {
  type: 'vocabulary'
  title: string
  /** Показ перевода: 'spoiler' — клик-спойлер (по умолчанию), 'visible' — перевод виден сразу */
  reveal?: 'spoiler' | 'visible'
  words: VocabularyWord[]
}

// Мини-тест: вопросы хранятся прямо в блоке (стопка карточек в редакторе):
// «Выбор варианта» (радио) и «Ввод текста» (перевод). Никаких ссылок на
// банк вопросов — урок самодостаточен в JSONB.
// penaltyQuestions — «штрафные» вопросы: при ошибке в обычном вопросе ученик
// проходит эти дополнительные, прежде чем двигаться дальше.
// penalty — блок целиком ШТРАФНЫЙ: добавляется кнопкой «+ Штрафное задание»,
// показывается ученику как отдельная страница за ошибку в обычном задании.
export interface QuizLessonBlock extends BlockBase {
  type: 'quiz'
  questions: InlineQuizQuestion[]
  penaltyQuestions: InlineQuizQuestion[]
  /** Штрафной блок уровня шага (за ошибку в обычном задании шага) */
  penalty?: boolean
  /** Название под-темы задания в навигации («Тест на сбор буквами»); пусто — метка типа */
  taskTitle?: string
}

// Таблица правил: шапка + строки (редактируется нормальным UI, не через «|»)
export interface TableLessonBlock extends BlockBase {
  type: 'table'
  headers: string[]
  rows: string[][]
}

// Медиа: картинка (загрузка drag&drop в Supabase) + подпись + аудиодорожка
export interface MediaLessonBlock extends BlockBase {
  type: 'media'
  imageUrl: string
  /** Путь объекта в бакете (справочно, показывается в редакторе) */
  storagePath: string
  caption: string
  audioText: string
  audioUrl: string
}

// ── Тренажеры ─────────────────────────────────────────────────────────────────

// Тренажёр произношения: ученик слушает эталон (mp3 автора или синтез речи),
// повторяет вслух в микрофон (MediaRecorder, 3–7 секунд), слушает свою запись
// и получает МЯГКИЙ вердикт («Отлично» / «Почти попал» / «Попробуй ещё раз») —
// без жёстких нулей за акцент. Проверка — через /api/pronunciation/check
// (сравнение транскрипта SpeechRecognition с эталоном), при отсутствии
// распознавания — мягкий фолбэк на самопроверку. Сырые записи в базу НЕ пишем.
export interface PronunciationBlock extends BlockBase {
  type: 'pronunciation'
  /** Целевое слово, звук или фраза (например «hola», «¿qué tal?») */
  targetText: string
  /** Перевод на русский (необязательный, показывается под эталоном) */
  translation: string
  /** Транскрипция IPA или практическая («[ˈo.la]», «ой-ля») */
  ipa: string
  /** Короткая подсказка по артикуляции («h не произносится…») */
  hint: string
  /** Язык эталона: синтез речи и язык распознавания SpeechRecognition */
  lang: 'en-US' | 'es-ES'
  /** mp3 эталона; пусто — браузерный синтез речи по targetText */
  audioUrl: string
  /** Картинка-подсказка (публичная ссылка) */
  imageUrl: string
  /** 'word' — слово, 'phrase' — фраза (подписи и строгость проверки) */
  mode: 'word' | 'phrase'
  /** Название под-темы задания в навигации; пусто — метка типа */
  taskTitle?: string
}

// Сборка слова из букв: ученик кликает буквы из перемешанного пула и собирает
// слово в пустые клеточки. Клик по букве в слове возвращает её в пул.
// Слово собрано верно → зелёная галочка, озвучка, кнопка «Собрать заново».
// penalty — блок целиком ШТРАФНЫЙ (аналогично quiz.penalty).
export interface WordAssemblyBlock extends BlockBase {
  type: 'word_assembly'
  /** Целевое слово (например «gracias») */
  word: string
  /** Подсказка/перевод (например «Спасибо») */
  hint: string
  /** Опциональная картинка-подсказка (публичная ссылка Supabase Storage) */
  imageUrl: string
  /** mp3 слова; пусто — синтез речи по word (звучит при правильной сборке) */
  audioUrl: string
  /** Штрафной блок уровня шага (за ошибку в обычном задании шага) */
  penalty?: boolean
  /** Название под-темы задания в навигации; пусто — метка типа */
  taskTitle?: string
}

// Ввод слова вручную: ученик печатает ответ ЦЕЛИКОМ на клавиатуре — без
// клеточек и пула букв. Засчитывается ЛЮБОЙ из принятых вариантов (эталон word
// плюс variants) без учёта регистра/пунктуации: «run» и «to run» оба верны.
// Учитель добавляет варианты удобными чипсами (Enter — добавить, клик по × —
// убрать), никаких «to run | run» через черточку.
export interface TypingBlock extends BlockBase {
  type: 'typing'
  /** Эталонное слово/фраза (главный ответ; по нему звучит озвучка без mp3) */
  word: string
  /** Дополнительные принятые варианты («run» при эталоне «to run») */
  variants: string[]
  /** Подсказка/перевод (например «бегать») */
  hint: string
  /** Опциональная картинка-подсказка */
  imageUrl: string
  /** mp3; пусто — синтез речи по word (звучит при верном вводе) */
  audioUrl: string
  /** Штрафной блок уровня шага (за ошибку в обычном задании шага) */
  penalty?: boolean
  /** Название под-темы задания в навигации; пусто — метка типа */
  taskTitle?: string
}

// Вопрос бесконечного тренажёра: предложение с пропуском «I ___ happy»,
// правильный ответ и варианты (в JSON — массив; учитель вводит через запятую)
export interface DrillItem {
  id: string
  sentence: string
  correct: string
  options: string[]
  /** Тема/категория («Present Simple») — по ней ученик фильтрует тренировку */
  topic: string
}

// ── Диктант: слушай и пиши ──────────────────────────────────────────────────
// Ученик слушает аудио (mp3 автора; без него — синтез речи по text) и пишет
// то, что услышал. Проверка МЯГКАЯ (запрос: «система не должна быть слишком
// строгой, чтобы можно было писать оба варианта и i am и i'm»):
//   • регистр, знаки препинания, лишние пробелы и ё/е не важны;
//   • сокращения равны полным формам: i'm = i am, don't = do not,
//     they're = they are… (эталон разворачивается так же, как ответ);
//   • в слове длиной 5+ букв прощается одна опечатка (расстояние ≤1) —
//     «hear» vs «hears» не прощается, а «happy» vs «hapy» — прощается.
export interface DictationBlock extends BlockBase {
  type: 'dictation'
  /** Эталонный текст под диктовку (по нему же звучит синтез речи без mp3) */
  text: string
  /** mp3 диктовки; пусто — синтез речи по text */
  audioUrl: string
  /** Подсказка-спойлер (перевод или описание ситуации: «диалог в кафе») */
  hint: string
  /** Картинка-контекст (необязательная) */
  imageUrl: string
  /** Язык озвучки TTS (код курса: en|es|…); пусто — язык курса из плеера */
  lang: string
  /** Штрафной блок уровня шага (за ошибку в обычном задании шага) */
  penalty?: boolean
  /** Название под-темы задания в навигации; пусто — метка типа */
  taskTitle?: string
}

// ── Сопоставление: соедини пары ───────────────────────────────────────────
// Две колонки: слева пары в порядке учителя, справа те же варианты ПЕРЕМЕШАНЫ.
// Ученик тапает вариант слева, затем его пару справа: верная пара блокируется
// зелёным, неверная — красная вспышка (и очередь штрафных как в других заданиях).
export interface MatchPair {
  id: string
  /** Левая колонка (слово/фраза изучаемого языка, определение…) */
  left: string
  /** Правая колонка (перевод/соответствие) */
  right: string
}

export interface MatchingBlock extends BlockBase {
  type: 'matching'
  /** Пары «левое ↔ правое»; для игры нужно минимум 2 непустые пары */
  pairs: MatchPair[]
  /** Подсказка-спойлер (необязательная) */
  hint: string
  /** Штрафной блок уровня шага (за ошибку в обычном задании шага) */
  penalty?: boolean
  /** Название под-темы задания в навигации; пусто — метка типа */
  taskTitle?: string
}

// Слово тренажёра «ГалИНКИ» внутри юнита: снимок слова юнита на момент вставки
// блока (или после «Собрать слова юнита заново»)
export interface GalinkiWord {
  id: string
  term: string
  translation: string
  transcription: string
  imageUrl: string
  audioUrl: string
}

// Тренажёр «ГалИНКИ» как блок юнита: учитель выбирает слова (по умолчанию — все
// слова юнита, можно править пикером словаря). В уроке — полноценный
// SRS-тренажёр с таймером (прогресс хранится локально по id юнита), ошибённые
// слова уходят в «Работу над ошибками».
// ЦЕЛЬ (goal): тренажёр-задание в начале/конце юнита — ученик может идти дальше,
// только когда достиг цели: 'levels' — довёл слова до 2-го уровня мастерства
// (у 10 слов; если в юните меньше 10 — у всех), 'points' — набрал goalPoints
// баллов (по скорости ответа) или 'time' — провёл в тренировке goalMinutes минут.
// Все тренажёры с целью ОДНОГО юнита связаны:
// общий SRS-прогресс слов + проблемные слова (ошибки/малые баллы) показываются
// чаще (см. src/lib/galinki-goal.ts). '' — свободный тренажёр без цели.
export interface GalinkiBlock extends BlockBase {
  type: 'galinki'
  title: string
  words: GalinkiWord[]
  /** Цель тренажёра: '' — свободный (без гейта), 'levels' — 2-й уровень у слов (по умолчанию), 'time' — минуты, 'points' — баллы */
  goal?: '' | 'time' | 'points' | 'levels'
  /** Минут тренировки для goal='time' (по умолчанию 5) */
  goalMinutes?: number
  /** Баллов набрать для goal='points' (по умолчанию 30) */
  goalPoints?: number
}

// Домашнее задание (форма-заготовка): сочинение или перевод текста. Учитель
// пишет название и условия; ученик выполняет и жмёт «Отправить на проверку» —
// работа уходит в папку «Домашка» преподавателя (аккаунт Li), тот вносит правки
// в редакторе, оставляет комментарий и оценку и отсылает работу обратно.
// Все работы хранятся в HomeworkSubmission (история в одной записи: текст
// ученика + ревью преподавателя на одной странице).
export interface AssignmentBlock extends BlockBase {
  type: 'assignment'
  /** 'essay' — сочинение, 'translation' — перевод текста (влияет только на подпись) */
  kind: 'essay' | 'translation'
  title: string
  instructions: string
}

// Бесконечный тренажёр: экран выбора тем → бесконечный цикл вопросов
// (авто-переход через 0.6–1 с, без кнопок «Проверить»/«Далее»),
// фиксированная панель статистики внизу и «Завершить тренировку».
export interface InfiniteDrillBlock extends BlockBase {
  type: 'infinite_drill'
  title: string
  items: DrillItem[]
}

/** Вопрос тренажёра можно решать: есть пропуск, правильный ответ и ≥2 варианта, включая правильный */
export function drillItemAnswerable(item: DrillItem): boolean {
  const opts = item.options.map((o) => o.trim()).filter(Boolean)
  return (
    item.sentence.trim().length > 0 &&
    item.correct.trim().length > 0 &&
    opts.length >= 2 &&
    opts.includes(item.correct.trim())
  )
}

/** Темы тренажёра по порядку появления (уникальные, непустые) */
export function drillTopics(items: DrillItem[]): string[] {
  const out: string[] = []
  for (const it of items) {
    const t = it.topic.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

export type LessonBlock =
  | TextLessonBlock
  | BadgeRuleBlock
  | VocabularyBlock
  | QuizLessonBlock
  | TableLessonBlock
  | MediaLessonBlock
  | WordAssemblyBlock
  | TypingBlock
  | DictationBlock
  | MatchingBlock
  | PronunciationBlock
  | InfiniteDrillBlock
  | GalinkiBlock
  | AssignmentBlock

// ── Задания шага (гейты «Дальше», очередь штрафных, серверная валидация) ──────

/** Решаемое задание внутри блока: вопросы quiz или сам блок (сборка/ввод/диктант/сопоставление/произношение) */
export interface InteractiveTaskRef {
  blockId: string
  type: 'quiz' | 'word_assembly' | 'typing' | 'dictation' | 'matching' | 'pronunciation' | 'galinki_goal'
  /** Штрафной блок — потребляется за ошибки, не входит в базовый минимум */
  penalty: boolean
  /** id задач, которые должны быть решены (вопросы quiz — по id вопроса;
   *  сборка/ввод/диктант/сопоставление/произношение — id самого блока). Пусто у штрафного quiz без вопросов. */
  taskIds: string[]
}

/** Все решаемые задания массива блоков по порядку расположения (обычные и штрафные вперемешку, как лежат) */
export function interactiveBlockTasks(blocks: LessonBlock[]): InteractiveTaskRef[] {
  const out: InteractiveTaskRef[] = []
  for (const b of blocks) {
    if (b.type === 'quiz') {
      const taskIds = b.questions.filter(inlineQuestionAnswerable).map((q) => q.id)
      if (taskIds.length > 0) out.push({ blockId: b.id, type: 'quiz', penalty: b.penalty === true, taskIds })
    } else if (b.type === 'word_assembly') {
      if (b.word.trim()) out.push({ blockId: b.id, type: 'word_assembly', penalty: b.penalty === true, taskIds: [b.id] })
    } else if (b.type === 'typing') {
      if (typingAnswerable(b)) out.push({ blockId: b.id, type: 'typing', penalty: b.penalty === true, taskIds: [b.id] })
    } else if (b.type === 'dictation') {
      // Диктант — задание с гейтом: есть эталонный текст — блок решаем
      if (b.text.trim()) out.push({ blockId: b.id, type: 'dictation', penalty: b.penalty === true, taskIds: [b.id] })
    } else if (b.type === 'matching') {
      // Сопоставление — минимум 2 полные пары
      if (matchingAnswerable(b)) out.push({ blockId: b.id, type: 'matching', penalty: b.penalty === true, taskIds: [b.id] })
    } else if (b.type === 'pronunciation') {
      // Тренажёр произношения — задание с мягкой проверкой: достаточно ввести
      // эталон. Решение — кнопкой «Дальше» после записи/прослушивания себя.
      if (b.targetText.trim()) out.push({ blockId: b.id, type: 'pronunciation', penalty: false, taskIds: [b.id] })
    } else if (b.type === 'galinki') {
      // Тренажёр «ГалИНКИ» с ЦЕЛЬЮ (время/баллы) — задание с гейтом: «Дальше»
      // загорается, когда цель набрана (продолжить тренировку можно и дальше).
      // Свободный тренажёр (без цели) гейтом не является.
      const hasWords = b.words.some((w) => w.term.trim() && w.translation.trim())
      if ((b.goal === 'time' || b.goal === 'points' || b.goal === 'levels') && hasWords) {
        out.push({ blockId: b.id, type: 'galinki_goal', penalty: false, taskIds: [b.id] })
      }
    }
  }
  return out
}

/** Штрафной блок уровня шага (quiz / word_assembly / typing / dictation / matching с флагом penalty) */
export function isPenaltyLessonBlock(b: LessonBlock): boolean {
  return (
    (b.type === 'quiz' || b.type === 'word_assembly' || b.type === 'typing' || b.type === 'dictation' || b.type === 'matching') &&
    b.penalty === true
  )
}

// ── Под-темы шага: задания, прикреплённые к теории ────────────────────────────
// Тест/сборка/ввод больше не живут отдельными ШАГАМИ (слишком много страниц):
// они — под-темы шага-теории. В навигации редактора они выводятся вложенно под
// своим шагом, у каждого задания есть необязательное имя (taskTitle).

const TASK_BLOCK_TYPES: LessonBlockType[] = ['quiz', 'word_assembly', 'typing', 'dictation', 'matching', 'pronunciation']

/** Решаемое задание (тест / сборка слова / ввод слова) — кандидат в под-темы */
export function isTaskLessonBlock(b: LessonBlock): boolean {
  return TASK_BLOCK_TYPES.includes(b.type)
}

/** Имя под-темы задания: имя от учителя или метка типа («Тест», «Сборка слова»…) */
export function taskBlockTitle(b: LessonBlock): string {
  if (!isTaskLessonBlock(b)) return ''
  const t = (b as { taskTitle?: string }).taskTitle?.trim() ?? ''
  if (t) return t
  // Тест, где все вопросы — ввод перевода: в навигации честнее «Перевод»,
  // чем «Тест» (учитель создаёт такие кнопкой «Перевод» в панели юнита)
  if (b.type === 'quiz' && b.questions.length > 0 && b.questions.every((q) => q.type === 'input')) return 'Перевод'
  return LESSON_BLOCK_LABEL[b.type]
}

const DEFAULT_STEP_LABEL_RE_MERGE = /^Шаг\s*\d+$/i

/**
 * Прикрепляет задания-шаги к предыдущей теории (топику).
 * Шаг, состоящий ТОЛЬКО из заданий (тест/сборка/ввод, штрафные тоже), больше не
 * нужен отдельной страницей: его блоки переезжают в ПРЕДЫДУЩИЙ шаг под-темами,
 * а сам шаг исчезает. Название съеденного шага становится именем первой
 * под-темы (taskTitle).
 * Если предыдущий шаг — тоже шаг-задание (в начале юнита теории ещё не было),
 * задание всё равно прикрепляется К НЕМУ: цепочка «т1 → т2 → т3» собирается
 * в одну страницу заданий, а не остаётся тремя отдельными шагами.
 * Шаг без предыдущего (самый первый) остаётся как есть.
 * Возвращает новый контент и число прикреплённых шагов.
 */
export function mergeTaskStepsIntoTheories(content: UnitContent): { content: UnitContent; merged: number } {
  const out: ContentStep[] = []
  let merged = 0
  for (const step of content.steps) {
    const isTaskOnly = step.blocks.length > 0 && step.blocks.every(isTaskLessonBlock)
    const host = out[out.length - 1]
    if (!isTaskOnly || !host) {
      out.push({ ...step, blocks: [...step.blocks] })
      continue
    }
    // Название шага-задания → имя первой под-темы («т1 / Сборка слов» → «Сборка слов»)
    const name = step.title.trim() || step.label.trim()
    const named = name && !DEFAULT_STEP_LABEL_RE_MERGE.test(name) ? name.slice(0, 120) : ''
    let first = true
    for (const raw of step.blocks) {
      const block: LessonBlock = { ...raw, ...(first && named && isTaskLessonBlock(raw) ? { taskTitle: named } : {}) }
      if (isPenaltyLessonBlock(block)) {
        host.blocks.push(block) // штрафные — в конец секции штрафных хоста
      } else {
        // обычное задание — после последнего обычного блока (перед штрафными)
        let insertAt = host.blocks.length
        while (insertAt > 0 && isPenaltyLessonBlock(host.blocks[insertAt - 1])) insertAt -= 1
        host.blocks.splice(insertAt, 0, block)
      }
      first = false
    }
    merged += 1
  }
  return { content: { steps: out }, merged }
}

/** Задание можно решать: учитель заполнил эталон и (хотя бы один) принятый вариант */
export function typingAnswerable(b: Pick<TypingBlock, 'word' | 'variants'>): boolean {
  return b.word.trim().length > 0 || b.variants.some((v) => v.trim().length > 0)
}

/** Все принятые варианты ввода: эталон + variants (нормализованные, без пустых) */
export function typingAcceptedAnswers(b: Pick<TypingBlock, 'word' | 'variants'>): string[] {
  const out: string[] = []
  for (const raw of [b.word, ...b.variants]) {
    const v = answerNorm(raw)
    if (v && !out.includes(v)) out.push(v)
  }
  return out
}

/** Сверка ответа ученика с эталоном и вариантами (без учёта регистра/пунктуации) */
export function typingIsCorrect(b: Pick<TypingBlock, 'word' | 'variants'>, input: string): boolean {
  const accepted = typingAcceptedAnswers(b)
  const given = answerNorm(input)
  return accepted.length > 0 && given.length > 0 && accepted.includes(given)
}

// ── Диктант: мягкая сверка «услышал — написал» ────────────────────────────────
// Сокращения → полные формы (применяются И к эталону, И к ответу ученика,
// поэтому «i'm» в эталоне = «i am» в ответе и наоборот). Применяем итеративно
// (после разворота могла появиться новая сокращённая форма — не бывает, но
// дёшево и надёжно).
const DICTATION_CONTRACTIONS: [RegExp, string][] = [
  [/\bcan'?not\b/g, 'can not'],
  [/\bi'm\b/gi, 'i am'], [/\bi've\b/gi, 'i have'], [/\bi'll\b/gi, 'i will'], [/\bi'd\b/gi, 'i would'],
  [/\byou're\b/gi, 'you are'], [/\byou've\b/gi, 'you have'], [/\byou'll\b/gi, 'you will'], [/\byou'd\b/gi, 'you would'],
  [/\bwe're\b/gi, 'we are'], [/\bwe've\b/gi, 'we have'], [/\bwe'll\b/gi, 'we will'], [/\bwe'd\b/gi, 'we would'],
  [/\bthey're\b/gi, 'they are'], [/\bthey've\b/gi, 'they have'], [/\bthey'll\b/gi, 'they will'], [/\bthey'd\b/gi, 'they would'],
  [/\blet's\b/gi, 'let us'],
  [/\bdon't/gi, 'do not'], [/\bdoesn't/gi, 'does not'], [/\bdidn't/gi, 'did not'],
  [/\bisn't/gi, 'is not'], [/\baren't/gi, 'are not'], [/\bwasn't/gi, 'was not'], [/\bweren't/gi, 'were not'],
  [/\bwon't/gi, 'will not'], [/\bwouldn't/gi, 'would not'], [/\bshan't/gi, 'shall not'],
  [/\bcan't/gi, 'can not'], [/\bcouldn't/gi, 'could not'], [/\bshouldn't/gi, 'should not'],
  [/\bmustn't/gi, 'must not'], [/\bhasn't/gi, 'has not'], [/\bhaven't/gi, 'have not'], [/\bhadn't/gi, 'had not'],
  [/\bgonna\b/gi, 'going to'], [/\bwanna\b/gi, 'want to'],
]

// Двусмысленное ’s (he's/she's/it's/that's/what's/who's/there's/here's):
// может значить и «is», и «has» (he's got = he has got, he's here = he is here).
// Эталон и ответ разворачиваются в ОБОИХ вариантах — совпадёт любая честная трактовка.
const AMBIGUOUS_S_RE = /\b(he|she|it|that|what|who|there|here)'s\b/gi

function expandContractions(s: string, sAsHas = false): string {
  let out = s
  for (const [re, to] of DICTATION_CONTRACTIONS) out = out.replace(re, to)
  return out.replace(AMBIGUOUS_S_RE, (_m, p1: string) => `${p1.toLowerCase()} ${sAsHas ? 'has' : 'is'}`)
}

/** Нормализация диктанта: регистр/пунктуация/пробелы не важны, сокращения развёрнуты */
function dictationNorm(s: string, sAsHas = false): string {
  let out = s
    .replace(/[\u200b\u200c\u200d\ufeff\u00ad]/g, '')
    // Типографские апострофы (’ ‘ ʼ ′ ´) → клавиатурный ': эталон с «I’m»,
    // набранный телефоном, и ответ с «I'm» должны совпадать (регэкспы
    // разворота сокращений знают только клавиатурный апостроф)
    .replace(/[\u2018\u2019\u02BC\u00B4\u2032`]/g, "'")
    .toLowerCase()
    .replaceAll('ё', 'е')
  for (const [re, to] of SYNONYM_TOKEN_RE) out = out.replace(re, to)
  out = expandContractions(out, sAsHas)
  // Пунктуация (включая оставшиеся апострофы) → пробел, схлопывание пробелов
  return out
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Расстояние Левенштейна (для прощения одиночной опечатки в длинном слове) */
function smallEditDistance(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 1) return 2
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

/** Точная или мягкая сверка одной пары нормализованных строк */
function dictationMatchLoose(expected: string, given: string): boolean {
  if (!expected || !given) return false
  if (expected === given) return true
  const expTokens = expected.split(' ')
  const givenTokens = given.split(' ')
  if (expTokens.length !== givenTokens.length) return false // пропустил/добавил слово — не то
  let forgiven = 0
  for (let i = 0; i < expTokens.length; i++) {
    if (expTokens[i] === givenTokens[i]) continue
    // Прощаем ТОЛЬКО одиночную опечатку в длинном слове (и только одну на текст)
    if (expTokens[i].length >= 5 && givenTokens[i].length >= 5 && smallEditDistance(expTokens[i], givenTokens[i]) <= 1) {
      forgiven += 1
      if (forgiven > 1) return false
      continue
    }
    return false
  }
  return true
}

/**
 * Мягкая проверка диктанта (запрос: «не слишком строго — можно писать и i am, и i'm»):
 * точное совпадение после нормализации/разворота сокращений — верно; иначе одна
 * опечатка в слове длиной 5+ букв (Levenshtein ≤ 1, максимум одна во всём тексте)
 * тоже засчитывается — короткие слова (hear/here) строго, опечатка в длинном — прощена.
 * Двусмысленное ’s (he's/she's/it's/…) трактуется и как «is», и как «has» — засчитается
 * любая честная интерпретация («he's got a key» = «he has got a key»). */
export function dictationIsCorrect(b: Pick<DictationBlock, 'text'>, input: string): boolean {
  for (const eHas of [false, true]) {
    for (const gHas of [false, true]) {
      if (dictationMatchLoose(dictationNorm(b.text, eHas), dictationNorm(input, gHas))) return true
    }
  }
  return false
}

/** Сопоставление можно решать: минимум 2 пары с обеими непустыми сторонами */
export function matchingAnswerable(b: Pick<MatchingBlock, 'pairs'>): boolean {
  const full = b.pairs.filter((p) => p.left.trim() && p.right.trim())
  return full.length >= 2
}

// ── Шаги и юнит ────────────────────────────────────────────────────────────────

export interface ContentStep {
  id: string
  /** Короткая плашка «Шаг 1» (пересчитывается автоматически) */
  label: string
  title: string
  subtitle: string
  completed: boolean
  blocks: LessonBlock[]
}

export interface UnitContent {
  steps: ContentStep[]
}

// ── Фабрика id ─────────────────────────────────────────────────────────────────

let seq = 0
export function newId(prefix: string): string {
  seq += 1
  return `${prefix}-${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

// ── Фабрика блоков («+ Добавить блок») ────────────────────────────────────────

export function createLessonBlock(type: LessonBlockType, variant?: 'standard' | 'callout'): LessonBlock {
  switch (type) {
    case 'text':
      // Пустые поля + СЕРЫЕ ПЛЕЙСХОЛДЕРЫ в редакторе: раньше текст был предзаполнен
      // («Введите текст объяснения…») — учителю приходилось стирать его перед вводом
      return variant === 'callout'
        ? { id: newId('blk'), type: 'text', variant: 'callout', calloutTitle: '', html: '', audioText: '', audioUrl: '' }
        : { id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: '', audioText: '', audioUrl: '' }
    case 'badge_rule':
      return {
        id: newId('blk'),
        type: 'badge_rule',
        items: [
          {
            id: newId('b'),
            badge: '',
            description: '',
            examples: [{ id: newId('ex'), en: '', transcription: '', ru: '', audioUrl: '', imageUrl: '' }],
          },
        ],
      }
    case 'vocabulary':
      return {
        id: newId('blk'),
        type: 'vocabulary',
        title: '',
        // Два вида блока (палитра «+ Добавить блок»): variant 'callout' — второй
        // вид «перевод виден сразу» (ученик не кликает спойлеры), 'standard' —
        // классический спойлер. Нормализация держит поле всегда заполненным.
        reveal: variant === 'callout' ? 'visible' : 'spoiler',
        // Карточки добавляются из Глобального словаря («+ Выбрать из словаря»):
        // MP3 грузится один раз в Supabase Storage и переиспользуется в уроках
        words: [],
      }
    case 'quiz': {
      return {
        id: newId('blk'),
        type: 'quiz',
        questions: [newInlineQuizQuestion('multiple_choice')],
        penaltyQuestions: [],
        taskTitle: '',
      }
    }
    case 'table':
      // Заголовки-плейсхолдеры: раньше стояли «КТО?/ФОРМА/ПРИМЕР» — их приходилось
      // стирать под свою таблицу; сейчас серые подсказки в редакторе
      return {
        id: newId('blk'),
        type: 'table',
        headers: ['', '', ''],
        rows: [
          ['', '', ''],
          ['', '', ''],
        ],
      }
    case 'media':
      return { id: newId('blk'), type: 'media', imageUrl: '', storagePath: '', caption: '', audioText: '', audioUrl: '' }
    case 'word_assembly':
      return { id: newId('blk'), type: 'word_assembly', word: '', hint: '', imageUrl: '', audioUrl: '', taskTitle: '' }
    case 'typing':
      return { id: newId('blk'), type: 'typing', word: '', variants: [], hint: '', imageUrl: '', audioUrl: '', taskTitle: '' }
    case 'dictation':
      // Язык озвучки подставит редактор (язык курса); фабрика возвращает пусто —
      // плеер тогда берёт язык курса из своих пропсов
      return { id: newId('blk'), type: 'dictation', text: '', audioUrl: '', hint: '', imageUrl: '', lang: '', taskTitle: '' }
    case 'matching':
      // Две пустые пары для старта: учителю сразу видно структуру «левое ↔ правое»
      return {
        id: newId('blk'),
        type: 'matching',
        pairs: [
          { id: newId('mp'), left: '', right: '' },
          { id: newId('mp'), left: '', right: '' },
        ],
        hint: '',
        taskTitle: '',
      }
    case 'pronunciation':
      // Дефолтный язык конкретного курса подставит редактор (course.speechLang);
      // фабрика не знает курс — безопасный дефолт en-US, режим «слово»
      return {
        id: newId('blk'),
        type: 'pronunciation',
        targetText: '',
        translation: '',
        ipa: '',
        hint: '',
        lang: 'en-US',
        audioUrl: '',
        imageUrl: '',
        mode: 'word',
        taskTitle: '',
      }
    case 'infinite_drill':
      return {
        id: newId('blk'),
        type: 'infinite_drill',
        title: '',
        items: [{ id: newId('d'), sentence: '', correct: '', options: ['', '', ''], topic: '' }],
      }
    case 'galinki':
      // Слова заполняются редактором сразу при вставке (снимок слов юнита):
      // фабрика не знает юнит — возвращает пустой список, наполнение в редакторе.
      // Новый блок по умолчанию — тренажёр-задание на 2-й уровень у слов
      // (запрос игрока: «не нужно до посинения одни и те же вопросы заучивать»).
      // goal='' — свободный тренажёр без гейта
      return { id: newId('blk'), type: 'galinki', title: '', words: [], goal: 'levels', goalPoints: 30, goalMinutes: 5 }
    case 'assignment':
      return { id: newId('blk'), type: 'assignment', kind: 'translation', title: '', instructions: '' }
  }
}

// ── Санитизация из JSON (БД может вернуть что угодно — пропускаем битое) ──────

function str(v: unknown, max = 8000): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

function arr<T>(v: unknown, map: (item: unknown, index: number) => T | null): T[] {
  if (!Array.isArray(v)) return []
  return v.map(map).filter((x): x is T => x !== null)
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

/** Нормализует вопрос теста из произвольного JSON (обычный или штрафной) */
function normalizeQuizQuestion(item: unknown): InlineQuizQuestion | null {
  const q = obj(item)
  if (!q) return null
  const type: QuizQuestionType = q.type === 'input' ? 'input' : 'multiple_choice'
  return {
    id: str(q.id, 60) || newId('q'),
    type,
    text: str(q.text, 2000),
    options: arr(q.options, (o) => (typeof o === 'string' ? o.slice(0, 500) : null)),
    correctAnswer: str(q.correctAnswer, 2000),
    hint: str(q.hint, 1000),
    explanation: str(q.explanation, 2000),
    imageUrl: str(q.imageUrl, 2000),
    audioText: str(q.audioText, 1000),
    audioUrl: str(q.audioUrl, 2000),
  }
}

/** Нормализует блок из произвольного JSON (битые блоки пропускаются) */
export function normalizeLessonBlock(raw: unknown): LessonBlock | null {
  const b = obj(raw)
  if (!b) return null
  const id = str(b.id, 60) || newId('blk')
  switch (b.type) {
    case 'text': {
      const variant = b.variant === 'callout' ? 'callout' : 'standard'
      return {
        id,
        type: 'text',
        variant,
        calloutTitle: variant === 'callout' ? str(b.calloutTitle, 300) : '',
        html: str(b.html),
        audioText: str(b.audioText, 1000),
        audioUrl: str(b.audioUrl, 2000),
      }
    }
    case 'badge_rule':
      return {
        id,
        type: 'badge_rule',
        items: arr(b.items, (item) => {
          const it = obj(item)
          if (!it) return null
          return {
            id: str(it.id, 60) || newId('b'),
            badge: str(it.badge, 100),
            description: str(it.description, 1000),
            examples: arr(it.examples, (ex) => {
              const e = obj(ex)
              if (!e) return null
              return { id: str(e.id, 60) || newId('ex'), en: str(e.en, 500), transcription: str(e.transcription, 200), ru: str(e.ru, 500), audioUrl: str(e.audioUrl, 2000), imageUrl: str(e.imageUrl, 2000) }
            }),
          }
        }),
      }
    case 'vocabulary':
      return {
        id,
        type: 'vocabulary',
        title: str(b.title, 300),
        // Старые юниты без поля — классический спойлер; поле всегда заполнено
        reveal: b.reveal === 'visible' ? 'visible' : 'spoiler',
        words: arr(b.words, (w) => {
          const word = obj(w)
          if (!word) return null
          return {
            id: str(word.id, 60) || newId('w'),
            word: str(word.word, 300),
            transcription: str(word.transcription, 200),
            translation: str(word.translation, 500),
            example: str(word.example, 500),
            imageUrl: str(word.imageUrl, 2000),
            audioUrl: str(word.audioUrl, 2000),
          }
        }),
      }
    case 'quiz': {
      // Новый формат: стопка вопросов прямо в блоке (multiple_choice / input)
      const questions = arr(b.questions, normalizeQuizQuestion)
      // Штрафные вопросы (при ошибке — дополнительные вопросы ученику)
      const penaltyQuestions = arr(b.penaltyQuestions, normalizeQuizQuestion)
      // Легаси-блок (один вопрос полями блока) → превращаем в первый вопрос стопки:
      // старые юниты в JSONB продолжают открываться и работать без ручной конвертации
      if (questions.length === 0 && str(b.question, 2000).trim()) {
        const legacyOpts = arr(b.options, (o) => {
          const opt = obj(o)
          if (!opt) return null
          return { id: str(opt.id, 60), text: str(opt.text, 500) }
        })
        const legacyCorrectId = str(b.correctOptionId, 60)
        const correctText = legacyOpts.find((o) => o.id === legacyCorrectId)?.text ?? ''
        questions.push({
          id: newId('q'),
          type: 'multiple_choice',
          text: str(b.question, 2000),
          options: legacyOpts.map((o) => o.text),
          correctAnswer: correctText,
          hint: str(b.hint, 1000),
          explanation: str(b.explanation, 2000),
          imageUrl: str(b.imageUrl, 2000),
          audioText: str(b.audioText, 1000),
          audioUrl: str(b.audioUrl, 2000),
        })
      }
      return {
        id,
        type: 'quiz',
        questions,
        penaltyQuestions,
        // Штрафной блок уровня шага (за ошибку в обычном задании) — у старых
        // юнитов поля нет, поэтому undefined → false
        penalty: b.penalty === true,
        // Имя под-темы задания (пусто — в навигации показывается метка типа)
        taskTitle: str(b.taskTitle, 120),
      }
    }
    case 'table': {
      const headers = arr(b.headers, (h) => (typeof h === 'string' ? h.slice(0, 300) : null))
      const rows = arr(b.rows, (r) =>
        Array.isArray(r)
          ? r.map((c) => (typeof c === 'string' ? c.slice(0, 300) : ''))
          : null,
      )
      return {
        id,
        type: 'table',
        headers: headers.length ? headers : ['', ''],
        rows: rows.map((r) => (r.length === headers.length ? r : [...r, ...headers.slice(r.length).map(() => '')])),
      }
    }
    case 'media':
      return {
        id,
        type: 'media',
        imageUrl: str(b.imageUrl, 2000),
        storagePath: str(b.storagePath, 500),
        caption: str(b.caption, 500),
        audioText: str(b.audioText, 1000),
        audioUrl: str(b.audioUrl, 2000),
      }
    case 'word_assembly':
      return {
        id,
        type: 'word_assembly',
        word: str(b.word, 300),
        hint: str(b.hint, 500),
        imageUrl: str(b.imageUrl, 2000),
        audioUrl: str(b.audioUrl, 2000),
        penalty: b.penalty === true,
        taskTitle: str(b.taskTitle, 120),
      }
    case 'typing': {
      // Варианты — массив строк; на всякий случай принимаем и строку через «|»
      // (старые черновики), но нормальный путь — чипсы в редакторе
      const rawVariants = Array.isArray(b.variants)
        ? b.variants.map((v) => (typeof v === 'string' ? v.slice(0, 300) : ''))
        : typeof b.variants === 'string'
          ? (b.variants as string).split('|').map((v) => v.trim().slice(0, 300))
          : []
      return {
        id,
        type: 'typing',
        word: str(b.word, 300),
        variants: rawVariants.filter((v) => v.trim()).slice(0, 12),
        hint: str(b.hint, 500),
        imageUrl: str(b.imageUrl, 2000),
        audioUrl: str(b.audioUrl, 2000),
        penalty: b.penalty === true,
        taskTitle: str(b.taskTitle, 120),
      }
    }
    case 'pronunciation':
      return {
        id,
        type: 'pronunciation',
        targetText: str(b.targetText, 500),
        translation: str(b.translation, 500),
        ipa: str(b.ipa, 300),
        hint: str(b.hint, 1000),
        lang: b.lang === 'es-ES' ? 'es-ES' : 'en-US',
        audioUrl: str(b.audioUrl, 2000),
        imageUrl: str(b.imageUrl, 2000),
        mode: b.mode === 'phrase' ? 'phrase' : 'word',
        taskTitle: str(b.taskTitle, 120),
      }
    case 'dictation':
      return {
        id,
        type: 'dictation',
        text: str(b.text, 1000),
        audioUrl: str(b.audioUrl, 2000),
        hint: str(b.hint, 500),
        imageUrl: str(b.imageUrl, 2000),
        lang: str(b.lang, 10),
        penalty: b.penalty === true,
        taskTitle: str(b.taskTitle, 120),
      }
    case 'matching':
      return {
        id,
        type: 'matching',
        pairs: arr(b.pairs, (p) => {
          const pair = obj(p)
          if (!pair) return null
          return {
            id: str(pair.id, 60) || newId('mp'),
            left: str(pair.left, 300),
            right: str(pair.right, 300),
          }
        }),
        hint: str(b.hint, 500),
        penalty: b.penalty === true,
        taskTitle: str(b.taskTitle, 120),
      }
    case 'infinite_drill': {
      // Варианты в JSON — массив строк; на всякий случай принимаем и строку
      // «am, is, are» (учитель мог ввести варианты через запятую напрямую в JSON)
      const items = arr(b.items, (it) => {
        const d = obj(it)
        if (!d) return null
        const rawOptions = Array.isArray(d.options)
          ? d.options.map((o) => (typeof o === 'string' ? o.slice(0, 300) : ''))
          : typeof d.options === 'string'
            ? (d.options as string).split(',').map((o) => o.trim().slice(0, 300))
            : []
        return {
          id: str(d.id, 60) || newId('d'),
          sentence: str(d.sentence, 1000),
          correct: str(d.correct, 300),
          options: rawOptions,
          topic: str(d.topic, 200),
        }
      })
      return { id, type: 'infinite_drill', title: str(b.title, 300), items }
    }
    case 'galinki': {
      // МИГРАЦИЯ цели «30 баллов» (старое значение по умолчанию, вставленное
      // автоматически) → «2-й уровень у слов»: запрос игрока — в юнитах работает
      // система уровней, заучивать вопросы до посинения не нужно. Явно настроенный
      // учителем другой счёт баллов сохраняется как был.
      const legacyPoints = b.goal === 'points' && (b.goalPoints === undefined || b.goalPoints === 30)
      let goal: '' | 'time' | 'points' | 'levels' = ''
      if (b.goal === 'time') goal = 'time'
      else if (b.goal === 'points') goal = legacyPoints ? 'levels' : 'points'
      else if (b.goal === 'levels') goal = 'levels'
      const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
        const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback
        return Math.min(max, Math.max(min, n))
      }
      return {
        id,
        type: 'galinki',
        title: str(b.title, 300),
        words: arr(b.words, (w) => {
          const word = obj(w)
          if (!word) return null
          return {
            id: str(word.id, 60) || newId('g'),
            term: str(word.term, 300),
            translation: str(word.translation, 500),
            transcription: str(word.transcription, 200),
            imageUrl: str(word.imageUrl, 2000),
            audioUrl: str(word.audioUrl, 2000),
          }
        }),
        goal,
        goalMinutes: clampInt(b.goalMinutes, 1, 60, 5),
        goalPoints: clampInt(b.goalPoints, 5, 500, 30),
      }
    }
    case 'assignment':
      return {
        id,
        type: 'assignment',
        kind: b.kind === 'essay' ? 'essay' : 'translation',
        title: str(b.title, 300),
        instructions: str(b.instructions, 4000),
      }
    default:
      return null
  }
}

/** Нормализует произвольный JSON в UnitContent (шаги без блоков → пустой массив) */
export function normalizeUnitContent(raw: unknown): UnitContent {
  const root = obj(raw)
  if (!root) return { steps: [] }
  const steps = arr(root.steps, (s, i) => {
    const step = obj(s)
    if (!step) return null
    return {
      id: str(step.id, 60) || newId('step'),
      label: str(step.label, 40) || `Шаг ${i + 1}`,
      title: str(step.title, 300),
      subtitle: str(step.subtitle, 300),
      completed: step.completed === true,
      blocks: arr(step.blocks, normalizeLessonBlock),
    }
  })
  return { steps }
}

// ── Конвертация legacy-шагов LessonStep → UnitContent (первое открытие редактора) ─

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Примеры legacy → плашки с примерами (badge_rule без бейджа-плашки) */
function examplesToBadgeBlock(items: { text: string; translation?: string; audioUrl?: string }[]): LessonBlock | null {
  const examples = items
    .filter((e) => String(e.text ?? '').trim())
    .map((e) => ({ id: newId('ex'), en: e.text, transcription: '', ru: e.translation ?? '', audioUrl: e.audioUrl ?? '', imageUrl: '' }))
  if (!examples.length) return null
  return { id: newId('blk'), type: 'badge_rule', items: [{ id: newId('b'), badge: '💬', description: 'Примеры употребления', examples }] }
}

/**
 * Собирает UnitContent из UnitDetail (legacy шаги, грамматика, слова, вопросы).
 * Используется при первом открытии редактора, если Unit.content ещё пуст:
 * учитель сразу видит свой урок в блоках и может перестроить его под новый формат.
 */
export function stepsToContent(unit: UnitDetail): UnitContent {
  const steps: ContentStep[] = []
  let n = 0
  const push = (title: string, subtitle: string, blocks: LessonBlock[]) => {
    n += 1
    steps.push({ id: newId('step'), label: `Шаг ${n}`, title, subtitle, completed: false, blocks })
  }

  // Сначала блочные шаги (BLOCKS) — их блоки конвертируются почти 1:1
  const legacyBlockSteps = unit.steps.filter((s) => s.kind === 'BLOCKS')
  const legacyOthers = unit.steps.filter((s) => s.kind !== 'BLOCKS')

  for (const step of legacyOthers) {
    const blocks: LessonBlock[] = []
    if (step.kind === 'INTRO') {
      const body = step.body as IntroBody
      const objectives = (body.objectives ?? []).filter((o) => String(o).trim())
      const applications = (body.applications ?? []).filter((o) => String(o).trim())
      if (objectives.length) {
        blocks.push({
          id: newId('blk'),
          type: 'text',
          variant: 'callout',
          calloutTitle: 'Чему вы научитесь',
          html: objectives.map((o) => `• ${escapeHtml(o)}`).join('<br/>'),
          audioText: '',
          audioUrl: '',
        })
      }
      if (applications.length) {
        blocks.push({
          id: newId('blk'),
          type: 'text',
          variant: 'standard',
          calloutTitle: '',
          html: `<b>Где применить эти знания:</b><br/>${applications.map((o) => `• ${escapeHtml(o)}`).join('<br/>')}`,
          audioText: '',
          audioUrl: '',
        })
      }
    } else if (step.kind === 'THEORY') {
      const body = step.body as TheoryBody
      const html = String(body.html ?? '').trim()
      if (html) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html, audioText: '', audioUrl: '' })
      const secs = body.sections ?? []
      for (const section of secs) {
        if (section.heading?.trim()) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: `<h2>${escapeHtml(section.heading.trim())}</h2>`, audioText: '', audioUrl: '' })
        for (const p of section.paragraphs ?? []) {
          if (p.trim()) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: `<p>${escapeHtml(p).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>')}</p>`, audioText: '', audioUrl: '' })
        }
        for (const bullet of section.bullets ?? []) {
          const lead = bullet.lead?.trim() ? `<b>${escapeHtml(bullet.lead.trim())}</b> — ` : ''
          const text = bullet.text?.trim() ? escapeHtml(bullet.text.trim()) : ''
          if (lead || text) blocks.push({ id: newId('blk'), type: 'text', variant: 'standard', calloutTitle: '', html: `<p>${lead}${text}</p>`, audioText: '', audioUrl: '' })
          const ex = examplesToBadgeBlock(bullet.examples ?? [])
          if (ex) blocks.push(ex)
        }
        const secEx = examplesToBadgeBlock(section.examples ?? [])
        if (secEx) blocks.push(secEx)
        if (section.table?.headers?.length) {
          blocks.push({ id: newId('blk'), type: 'table', headers: section.table.headers, rows: section.table.rows ?? [] })
        }
        if (section.callout?.text?.trim()) {
          blocks.push({
            id: newId('blk'),
            type: 'text',
            variant: 'callout',
            calloutTitle: section.callout.title?.trim() ?? 'Важно запомнить',
            html: escapeHtml(section.callout.text.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>'),
            audioText: '',
            audioUrl: '',
          })
        }
      }
    } else if (step.kind === 'QUIZ') {
      // Legacy QUIZ-шаг был привязан к банку вопросов — урок больше не зависит
      // от банка: реально используемые вопросы копируем прямо в инлайн-блок теста
      const body = step.body as QuizBody
      const wanted = new Set(body.questionIds ?? [])
      const picked = unit.questions.filter((q) => wanted.has(q.id) || wanted.size === 0)
      const inline = picked
        .filter((q) => String(q.prompt ?? '').trim() && String(q.correctAnswer ?? '').trim())
        .map((q) => {
          const mc = q.type !== 'TEXT_INPUT'
          const options = mc
            ? (q.options ?? []).map((o) => String(o)).filter((o) => o.trim())
            : []
          return {
            id: newId('q'),
            type: (mc ? 'multiple_choice' : 'input') as QuizQuestionType,
            text: String(q.prompt ?? ''),
            options,
            correctAnswer: String(q.correctAnswer ?? ''),
            hint: '',
            explanation: String(q.explanation ?? ''),
            imageUrl: String(q.imageUrl ?? ''),
            audioText: String(q.audioText ?? ''),
            audioUrl: String(q.audioUrl ?? ''),
          }
        })
      if (inline.length) {
        blocks.push({ id: newId('blk'), type: 'quiz', questions: inline, penaltyQuestions: [] })
      } else {
        blocks.push({
          id: newId('blk'),
          type: 'text',
          variant: 'callout',
          calloutTitle: 'Проверка юнита',
          html: 'Добавьте сюда блок «Тест» и создайте вопросы прямо внутри него — банк вопросов больше не нужен для уроков.',
          audioText: '',
          audioUrl: '',
        })
      }
    } else if (step.kind === 'VOCABULARY') {
      const vocab: VocabularyBlock = {
        id: newId('blk'),
        type: 'vocabulary',
        title: 'Слова и фразы юнита',
        words: unit.words.map((w) => ({
          id: newId('w'),
          word: w.term,
          transcription: w.transcription ?? '',
          translation: w.translation,
          example: w.example ?? '',
          imageUrl: '',
          audioUrl: w.audioUrl ?? '',
        })),
      }
      blocks.push(vocab)
    } else if (step.kind === 'VOCAB_TEST') {
      const body = step.body as VocabTestBody
      const count = (body.words ?? []).length || unit.words.length
      blocks.push({
        id: newId('blk'),
        type: 'text',
        variant: 'callout',
        calloutTitle: 'Тест на слова',
        html: `Шаг-тест на ${count} слов юнита остаётся в уроке ученика: он создаётся автоматически из словаря юнита.`,
        audioText: '',
        audioUrl: '',
      })
    }
    if (blocks.length) push(step.title, step.subtitle, blocks)
  }

  for (const step of legacyBlockSteps) {
    const blocks = blocksOfBody(step.body).map((b): LessonBlock | null => {
      switch (b.type) {
        case 'text':
          return { id: b.id, type: 'text', variant: 'standard', calloutTitle: '', html: `<p>${escapeHtml(b.content).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>')}</p>`, audioText: '', audioUrl: '' }
        case 'callout':
          return { id: b.id, type: 'text', variant: 'callout', calloutTitle: 'Важно запомнить', html: `<p>${escapeHtml(b.content).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br/>')}</p>`, audioText: '', audioUrl: '' }
        case 'table':
          return { id: b.id, type: 'table', headers: b.headers, rows: b.rows }
        case 'example':
          return {
            id: b.id,
            type: 'badge_rule',
            items: [{ id: newId('b'), badge: '💬', description: 'Пример употребления', examples: [{ id: newId('ex'), en: b.text, transcription: '', ru: b.translation, audioUrl: b.audioUrl ?? '', imageUrl: '' }] }],
          }
        case 'wordCard':
          return {
            id: b.id,
            type: 'vocabulary',
            title: 'Карточки слов',
            words: [{ id: newId('w'), word: b.word, transcription: b.transcription ?? '', translation: b.translation, example: '', imageUrl: b.imageUrl ?? '', audioUrl: b.audioUrl ?? '' }],
          }
        case 'quiz':
          return {
            id: b.id,
            type: 'quiz',
            questions: [
              {
                id: newId('q'),
                type: 'multiple_choice',
                text: b.question,
                options: b.options.map((o) => o.text),
                correctAnswer: b.options.find((o) => b.correctIds.includes(o.id))?.text ?? '',
                hint: '',
                explanation: b.explanation ?? '',
                imageUrl: '',
                audioText: '',
                audioUrl: '',
              },
            ],
            penaltyQuestions: [],
          }
      }
    })
    const list = blocks.filter((b): b is LessonBlock => Boolean(b))
    if (list.length) push(step.title, step.subtitle, list)
    else push(step.title, step.subtitle, [])
  }

  // Совсем пустой юнит — один чистый шаг без названия: учитель сразу видит серые
  // подсказки-плейсхолдеры («Название шага…», «Введите текст теории…»), ничего
  // стирать не нужно
  if (!steps.length) {
    push('', '', [createLessonBlock('text')])
  }

  return { steps }
}

// ── UnitContent → шаги урока ученика (kind = 'BLOCKS') ─────────────────────────

/** Превращает блочный контент юнита в LessonStepItem[] для страницы урока:
 * каждый шаг становится BLOCKS-шагом с body { blocks, format: 'gemini' }.
 * Рендер — LessonContentView (blocks-view.tsx), блокировка «Дальше» — по тест-блокам. */
export function contentToStepItems(content: UnitContent): import('./types').LessonStepItem[] {
  // Задания-шаги прикрепляются к предыдущей теории и в уроке ученика: страницы
  // «теория → задания» собираются в один шаг даже ДО сохранения из редактора
  const merged = mergeTaskStepsIntoTheories(content).content
  return merged.steps.map((step, i) => ({
    id: step.id,
    order: i,
    kind: 'BLOCKS' as const,
    title: step.title || step.label,
    subtitle: step.subtitle,
    label: step.label,
    body: { blocks: step.blocks, format: 'gemini' } as import('./types').ContentStepsBody,
  }))
}

// ── Шаги урока юнита: единая логика для страницы урока и серверной валидации ────
// Приоритет: блочный контент (Unit.content) → шаги из таблицы LessonStep →
// авто-сборка из материалов юнита (fallback). Одинаковый порядок и ids на
// клиенте и на сервере — иначе «Завершить урок» не сойдётся с тем, что прошёл
// ученик (бипка начисляется только за шаги, которые видит сервер).

const LESSON_STEP_KINDS = ['INTRO', 'THEORY', 'QUIZ', 'VOCABULARY', 'VOCAB_TEST', 'BLOCKS'] as const

/** Минимальные материалы юнита для сборки шагов урока (Prisma-строки сойдёт) */
export interface UnitMaterialsForSteps {
  content?: unknown
  steps: { id: string; order?: number; kind: string; title: string; subtitle: string; body: unknown }[]
  words: { id: string; term: string; translation: string }[]
  grammar: { id: string; title: string; explanation: string; examples: unknown }[]
  questions: { id: string }[]
}

/** Для юнитов без сохранённых шагов собираем урок автоматически из их контента:
 * обзор → правила грамматики → проверка → слова и фразы */
export function composeFallbackSteps(unit: UnitMaterialsForSteps): import('./types').LessonStepItem[] {
  const steps: import('./types').LessonStepItem[] = []

  const objectives: string[] = []
  if (unit.words.length > 0) {
    objectives.push(`Запомнить ${unit.words.length} слов/фраз юнита и научиться слышать их`)
  }
  for (const g of unit.grammar) {
    objectives.push(`Разобрать правило: ${g.title}`)
  }
  if (unit.questions.length > 0) {
    objectives.push(`Проверить себя на ${unit.questions.length} вопросах`)
  }
  if (objectives.length === 0) {
    objectives.push('Познакомиться с темой юнита')
  }
  steps.push({
    id: 'fallback-intro',
    order: 0,
    kind: 'INTRO',
    title: 'Обзор юнита',
    subtitle: 'Короткий обзор урока',
    body: {
      objectives,
      applications: [
        'В практике юнита: эти слова и правила сразу встретятся в вопросах после урока',
        'В дуэлях: быстрые вопросы на скорость помогут закрепить материал',
        'В реальной жизни: чтение, письмо и разговор на языке курса',
      ],
    },
  })

  let order = 1
  for (const g of unit.grammar) {
    steps.push({
      id: `fallback-grammar-${g.id}`,
      order: order++,
      kind: 'THEORY',
      title: g.title,
      subtitle: 'Грамматика',
      body: {
        sections: [
          {
            paragraphs: [g.explanation],
            examples: Array.isArray(g.examples) ? (g.examples as { text: string; translation?: string }[]) : [],
          },
        ],
      },
    })
  }

  if (unit.questions.length > 0) {
    steps.push({
      id: 'fallback-quiz',
      order: order++,
      kind: 'QUIZ',
      title: 'Проверка',
      subtitle: 'Ответьте на вопросы юнита',
      body: { questionIds: unit.questions.map((q) => q.id), intro: 'Пройдите проверку, чтобы завершить урок.' },
    })
  }

  if (unit.words.length > 0) {
    steps.push({
      id: 'fallback-vocab',
      order: order++,
      kind: 'VOCABULARY',
      title: 'Слова и фразы юнита',
      subtitle: 'Нажмите на 🔊, чтобы прослушать',
      body: {},
    })
  }

  return steps
}

/** Шаги урока юнита (страница урока и валидация «Завершить урок» — из одной точки) */
export function unitLessonSteps(unit: UnitMaterialsForSteps): import('./types').LessonStepItem[] {
  const content = normalizeUnitContent(unit.content)
  const contentUsable = content.steps.some((s) => s.blocks.length > 0)
  if (contentUsable) return contentToStepItems(content)
  if (unit.steps.length > 0) {
    return unit.steps.map((raw) => {
      const kind = (LESSON_STEP_KINDS as readonly string[]).includes(raw.kind)
        ? (raw.kind as (typeof LESSON_STEP_KINDS)[number])
        : 'THEORY'
      return {
        id: raw.id,
        order: raw.order ?? 0,
        kind,
        title: raw.title,
        subtitle: raw.subtitle,
        body: (raw.body ?? {}) as import('./types').LessonStepBody,
      }
    })
  }
  return composeFallbackSteps(unit)
}

/** Есть ли в контенте юнита отвечаемые тест-блоки (для блокировки «Дальше») */
export function contentHasAnswerableQuiz(content: UnitContent): boolean {
  return content.steps.some((step) =>
    step.blocks.some((b) => b.type === 'quiz' && b.questions.some(inlineQuestionAnswerable)),
  )
}

/**
 * Есть ли в шаге интерактивные задания, блокирующие «К следующему шагу» в уроке:
 * тест с заполненными вопросами, сборка слова или ввод слова (пока они не решены
 * — шаг нельзя перепрыгнуть). Понимает оба формата: legacy-блоки (correctIds)
 * и «эталон Gemini» (Unit.content). Штрафные блоки тоже блокируют: их нужно
 * пройти, прежде чем шаг считается завершённым.
 */
export function hasGateBlocks(body: unknown): boolean {
  if (body && typeof body === 'object' && (body as { format?: string }).format === 'gemini') {
    const blocks = arr((body as { blocks?: unknown }).blocks, normalizeLessonBlock)
    return interactiveBlockTasks(blocks).length > 0
  }
  return blocksOfBody(body).some((b) => b.type === 'quiz')
}

// ── Метки блоков для меню «Добавить блок» и структуры ──────────────────────────

export const LESSON_BLOCK_TYPES: {
  type: LessonBlockType
  variant?: 'standard' | 'callout'
  title: string
  desc: string
  icon: string
  color: string
}[] = [
  { type: 'text', variant: 'standard', title: 'Текст / Теория', desc: 'Абзац с форматированием и озвучкой', icon: '📝', color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { type: 'text', variant: 'callout', title: 'Важное правило (Врезка)', desc: 'Оранжевый акцентный блок для правил', icon: '⚡', color: 'bg-orange-50 text-orange-600 border-orange-200' },
  { type: 'badge_rule', title: 'Бейджи + Примеры', desc: 'Плашки (am/is/are) и фразы с переводом и озвучкой', icon: '🏷️', color: 'bg-teal-50 text-teal-600 border-teal-200' },
  { type: 'vocabulary', title: 'Карточки слов (Словарь)', desc: 'Карточки из Глобального словаря: слово, перевод, аудио и фото', icon: '📚', color: 'bg-sky-50 text-sky-600 border-sky-200' },
  { type: 'quiz', title: 'Тест (вопросы внутри блока)', desc: 'Несколько вопросов инлайн: выбор варианта и ввод перевода', icon: '🎯', color: 'bg-amber-50 text-amber-600 border-amber-200' },
  { type: 'table', title: 'Таблица правил', desc: 'Визуальная сетка строк и столбцов', icon: '📊', color: 'bg-indigo-50 text-indigo-600 border-indigo-200' },
  { type: 'media', title: 'Медиа (Фото / Аудио)', desc: 'Загрузка картинки и аудиоплеер', icon: '🖼️', color: 'bg-rose-50 text-rose-600 border-rose-200' },
  { type: 'pronunciation', title: 'Произношение', desc: 'Послушай эталон — повтори вслух — мягкая проверка записи', icon: '🎙️', color: 'bg-cyan-50 text-cyan-600 border-cyan-200' },
  { type: 'word_assembly', title: 'Сборка слова из букв', desc: 'Ученик кликами собирает слово из перемешанных букв', icon: '🧩', color: 'bg-violet-50 text-violet-600 border-violet-200' },
  { type: 'typing', title: 'Ввод слова вручную', desc: 'Ученик печатает слово целиком; можно задать несколько принятых вариантов', icon: '⌨️', color: 'bg-cyan-50 text-cyan-600 border-cyan-200' },
  { type: 'dictation', title: 'Диктант (слушай и пиши)', desc: 'Ученик слушает аудио и записывает услышанное; мягкая проверка: i am = i’m', icon: '🎧', color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { type: 'matching', title: 'Сопоставление (соедини пары)', desc: 'Две колонки: слева варианты, справа перемешанные — ученик соединяет пары', icon: '🔗', color: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' },
  { type: 'infinite_drill', title: 'Бесконечный тренажер', desc: 'Выбор тем и бесконечный цикл вопросов со статистикой', icon: '⚡', color: 'bg-yellow-50 text-yellow-600 border-yellow-200' },
]

export const LESSON_BLOCK_LABEL: Record<LessonBlockType, string> = {
  text: 'Текст',
  badge_rule: 'Бейджи',
  vocabulary: 'Словарь',
  quiz: 'Тест',
  table: 'Таблица',
  media: 'Медиа',
  word_assembly: 'Сборка слова',
  typing: 'Ввод слова',
  dictation: 'Диктант',
  matching: 'Сопоставление',
  pronunciation: 'Произношение',
  infinite_drill: 'Тренажер',
  galinki: 'ГалИНКИ',
  assignment: 'Задание',
}

/** Короткая сводка состава шага для структуры: «Текст · Тест ×2» */
export function lessonBlocksSummary(blocks: LessonBlock[]): string {
  if (!blocks.length) return 'пусто'
  const counts = new Map<LessonBlockType, number>()
  for (const b of blocks) counts.set(b.type, (counts.get(b.type) ?? 0) + 1)
  return [...counts.entries()].map(([t, n]) => (n > 1 ? `${LESSON_BLOCK_LABEL[t]} ×${n}` : LESSON_BLOCK_LABEL[t])).join(' · ')
}
