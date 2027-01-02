import type {
  CourseWithUnits,
  CourseWordsDto,
  GrammarItem,
  QuestionItem,
  GeneratedSet,
  QuizConfig,
  UnitDetail,
  WordItem,
  QuestionTopic,
  QuestionType,
  LessonStepItem,
  LessonStepKind,
  BroccoliListSummary,
  BroccoliListDetail,
} from './types'
import type { ServerStats, BunDto, PublicProfile, UnitsProgress, StudyStatsDto } from './player'
import type { RivalrySummary } from './server/rivalry'
import type { FrogStateDto } from './frog'
import { usePlayer, localTzOffset } from './player'
import type { CustomShopAvatar } from './shop'

// Слово Глобального словаря (таблица vocabulary): единое хранилище слов курса.
// В блок «Карточки слов» урока копируются значения полей — аудио грузится один раз.
// language — код языка курса (es|en|…, '' — не указан): пикер курса показывает
// только слова языка текущего курса (+ слова без языка).
export interface VocabularyEntryDto {
  id: string
  word: string
  translation: string
  transcription: string
  audioUrl: string
  imageUrl: string
  /** сверхлёгкая миниатюра (≤6 КБ) для строк списков; пусто — показываем imageUrl */
  imageThumbUrl?: string
  language: string
  /** Папка-подпись автора: «Мои слова (Vasya)» — слова, созданные игроками. '' — основная папка владельца */
  folder?: string
}

// Результат «Умного добавления» (/api/vocabulary/auto-enrich): черновик слова
// с переводом/транскрипцией/медиа из Storage + предупреждения о шагах, которые
// не удались (нет ключа Pixabay, нет фото и т.п. — не ошибки сохранения).
export interface SmartEnrichResult {
  word: {
    word: string
    translation: string
    transcription: string
    audioUrl: string
    imageUrl: string
    imageThumbUrl?: string
    language: string
  }
  warnings: string[]
  meta: { audioSource: string; dictionary: string }
}

// ─── ГалИНКИ: колоды и SRS ──────────────────────────────────────────────────────
export interface DeckDto {
  id: string
  name: string
  language: string
  createdAt: string
  /** сколько слов в колоде */
  total: number
  /** сколько слов пора повторить (srs_due <= текущего времени) */
  due: number
}

// Единый прогресс слова у игрока (word_progress): уровни/баллы из «Побега»
// (+1 за повтор) и «ГалИНКИ» (1–3 по скорости), срок следующего повтора, ошибки.
// Показывается в словаре курса; у каждого игрока свой, чужой не виден.
export interface WordProgressEntryDto {
  masteryLevel: number
  levelProgress: number
  totalPoints: number
  srsDue: string | null
  srsInterval: number
  corrects: number
  mistakes: number
}

export interface SrsItemDto {
  masteryLevel: number // 1–5
  levelProgress: number // очки к следующему уровню
  srsInterval: number // секунды (≥ 86 400 — режим «Повторение»)
  srsDue: string // ISO
}

export interface DeckItemDto extends SrsItemDto {
  id: string
  vocabulary: VocabularyEntryDto
}

export interface DeckTrainItemDto {
  id: string
  masteryLevel: number
  levelProgress: number
  srsInterval: number
  srsDue: number // epoch ms
  word: string
  translation: string
  transcription: string
  audioUrl: string
  imageUrl: string
}

// ─── Экзамены на языковой уровень + попытки юнитов ─────────────────────────────
// Лестница уровней — src/lib/language-levels.ts (pre-A1, A1-, A1 … C2).
export interface ExamAdmissionDto {
  wordsKnown: number
  minWords: number
  minWordLevel: number
  units: { id: string; title: string; done: boolean }[]
  missingUnits: string[]
  eligible: boolean
  passedAlready: boolean
  myLevel: string
  myLevelLabel: string
  /** Подпись предыдущего экзамена лестницы; пусто — экзамен первый, допуск открыт */
  prevLevelLabel?: string
}

export interface ExamDto {
  id: string
  language: string
  code: string
  title: string
  description: string
  unitIdList: string[]
  minWords: number
  minWordLevel: number
  questionCount: number
  passPercent: number
  order: number
  admission: ExamAdmissionDto
  /** Секции с собственными пулами (новая система): метаданные без эталонов */
  sections?: ExamSectionMetaDto[]
}

// Метаданные секции экзамена (без вопросов): сколько берётся из пула и минимум
export interface ExamSectionMetaDto {
  key: 'listening' | 'reading' | 'vocabulary' | 'grammar'
  title: string
  pick: number
  minCorrect: number
  poolSize: number
}

export interface LanguageLevelDefDto {
  code: string
  label: string
}

export interface ExamQuestionDto {
  id: string
  type: string
  topic: string
  prompt: string
  options: string[] | null
  correctAnswer: string
  explanation: string
  audioText: string
  audioUrl: string
  imageUrl: string
}

// ─── Экзамен юнита: 4 секции × 9 вопросов = 36 ─────────────────────────────────
// Вопрос пула (редактор учителя: answer/explanation видны; ученику — нет)
export interface UnitExamQuestionDto {
  id: string
  prompt: string
  passage: string
  audioUrl: string
  audioText: string
  mode: 'choice' | 'text'
  options: string[]
  answer?: string
  explanation?: string
}

// Секция полного конфига (god-редактор)
export interface UnitExamSectionFullDto {
  key: 'listening' | 'reading' | 'vocabulary' | 'grammar'
  pick: number
  minCorrect: number
  questions: UnitExamQuestionDto[]
}

// Payload сохранения из редактора
export interface UnitExamSectionPayload {
  key: 'listening' | 'reading' | 'vocabulary' | 'grammar'
  pick: number
  minCorrect: number
  questions: UnitExamQuestionDto[]
}

export interface UnitExamFullDto {
  id: string
  unitId: string
  title: string
  description: string
  passPercent: number
  sections: UnitExamSectionFullDto[]
}

// Метаданные для ученика (без эталонов)
export interface UnitExamMetaDto {
  id: string
  unitId: string
  title: string
  description: string
  passPercent: number
  sections: { key: string; title: string; pick: number; minCorrect: number; poolSize: number }[]
}

// ═══ Экзамен уровня языка (секции с пулами — как в экзамене юнита) ═══
// Полный конфиг для god-редактора
export interface ExamFullDto {
  id: string
  language: string
  code: string
  title: string
  description: string
  passPercent: number
  minWords: number
  minWordLevel: number
  unitIdList: string[]
  sections: import('./api').UnitExamSectionFullDto[]
}

// Старт попытки экзамена уровня: вопросы БЕЗ эталонов (проверка на сервере)
export interface ExamStartDto {
  attemptId: string
  passPercent: number
  total: number
  sections: {
    key: string
    title: string
    pick: number
    minCorrect: number
    questions: import('./api').UnitExamQuestionDto[]
  }[]
}

// Результат попытки экзамена уровня: итог + секции + разбор + уровень
export interface ExamResultDto {
  attempt: { id: string; correct: number; total: number; percent: number; passed: boolean; createdAt: string }
  passPercent: number
  sections: { key: string; title: string; correct: number; total: number; minCorrect: number; passed: boolean }[]
  review: import('./api').UnitExamReviewRowDto[]
  nextGate: import('./api').UnitExamStatusDto
  prevBest: import('./api').PrevBestDto | null
  levelAwarded: { code: string; label: string } | null
}

// Настройка практики юнита (учитель): лимит всего и по типам вопросов
export interface UnitPracticeConfigDto {
  total?: number
  bySection?: Partial<Record<'listening' | 'reading' | 'vocabulary' | 'grammar', number>>
}

// Статистика вопроса игрока (умная выдача практики)
export interface QuestionProgressDto {
  questionId: string
  seenCount: number
  correctCount: number
  errorCount: number
  correctStreak: number
  lastSeenAt: string | null
  lastWrongAt: string | null
}

// Врата попытки: кулдаун, номер попытки, подряд неудач, лучший результат
export interface UnitExamStatusDto {
  canStart: boolean
  cooldownRemainingMs: number
  cooldownLabel: string
  nextAttemptNumber: number
  failedStreak: number
  attempts: number
  passed: boolean
  bestPercent: number
  lastAttemptAt: string | null
}

// Старт попытки: вопросы БЕЗ эталонов (проверка на сервере)
export interface UnitExamStartDto {
  attemptId: string
  passPercent: number
  sections: {
    key: string
    title: string
    pick: number
    minCorrect: number
    questions: Omit<UnitExamQuestionDto, 'answer' | 'explanation'>[]
  }[]
}

// Результат попытки: итог + секции + разбор каждого вопроса
export interface UnitExamReviewRowDto {
  questionId: string
  sectionKey: string
  prompt: string
  passage: string
  mode: 'choice' | 'text'
  options: string[]
  given: string
  expected: string
  correct: boolean
  explanation: string
}

export interface UnitExamResultDto {
  attempt: { id: string; correct: number; total: number; percent: number; passed: boolean; createdAt: string }
  passPercent: number
  sections: { key: string; title: string; correct: number; total: number; minCorrect: number; passed: boolean }[]
  review: UnitExamReviewRowDto[]
  nextGate: UnitExamStatusDto
}

// Результат попытки (юнит или экзамен): правильно/неправильно/процент.
// prevBest — лучшая ПРОШЛАЯ попытка (для подсветки лучше/хуже/поровну).
export interface AttemptResultDto {
  id: string
  correct: number
  wrong?: number
  total?: number
  percent: number
  passed?: boolean
  createdAt: string
}

export interface PrevBestDto {
  correct: number
  wrong?: number
  total?: number
  percent: number
  passed?: boolean
}

export interface LanguageStatsDto {
  levels: { language: string; level: string; label: string }[]
  languages: {
    language: string
    counts: { 1: number; 2: number; 3: number; 4: number; 5: number; review: number; total: number }
  }[]
}

// ─── Домашние задания: работа ученика + ревью преподавателя ──────────────────────
// История в ОДНОЙ записи: текст ученика (studentText) + правки/комментарий/
// оценка учителя (reviewHtml/reviewComment/grade) показываются на одной странице.
// status: 'submitted' — ждёт проверки; 'returned' — проверена и отослана ученику.
export interface HomeworkSubmissionDto {
  id: string
  blockId: string
  unitId: string
  unitTitle: string
  taskTitle: string
  taskInstructions: string
  kind: 'essay' | 'translation'
  studentId: string
  studentName: string
  studentAvatar: string
  studentText: string
  reviewHtml: string
  reviewComment: string
  grade: string
  status: 'submitted' | 'returned'
  submittedAt: string
  reviewedAt: string | null
  studentReadAt: string | null
  updatedAt: string
}

// URL-префиксы мутирующих контент-эндпоинтов (только для god-заголовков).
// homework — здесь потому, что ОТПРАВКА РЕВЬЮ (/api/homework/review) закрыта
// god-режимом: учётные данные Li прикладываются автоматически, сервер сверяет
// пароль. bugreport — ЧТЕНИЕ списка (/api/bugreport GET) закрыто god-режимом;
// отправка репорта игроком заголовков не требует — лишние заголовки безвредны.
// Сабмит ученика заголовки не проверяет — лишние заголовки безвредны.
// exams — создание/удаление экзаменов закрыто god-режимом (ученик только сдаёт).
const CONTENT_MUTATION_RE = /^\/api\/(courses|units|steps|words|grammar|questions|vocabulary|import|homework|bugreport|exams)/

// ─── Пуш аватара только при изменении ────────────────────────────────────────
// Раньше каждый запрос к player-эндпоинтам нёс текущий аватар: два устройства с
// разошедшимися аватарами «воевали» — последний пуш перетирал чужой. Теперь аватар
// уходит на сервер только когда он отличается от последнего отправленного:
// конфликтов почти не остаётся, а ген-механика на сервере остаётся страховкой.
let avatarPushed: { id: string; avatar: string } | null = null

function filterAvatarPush(init?: RequestInit): RequestInit | undefined {
  if (!init?.body || typeof init.body !== 'string') return init
  try {
    const parsed = JSON.parse(init.body) as Record<string, unknown>
    if (typeof parsed.playerId === 'string' && typeof parsed.avatar === 'string' && parsed.avatar) {
      if (avatarPushed?.id === parsed.playerId && avatarPushed.avatar === parsed.avatar) {
        // Аватар без изменений — не пушим (сервер его не трогает)
        const { avatar: _omit, ...rest } = parsed
        return { ...init, body: JSON.stringify(rest) }
      }
      avatarPushed = { id: parsed.playerId, avatar: parsed.avatar }
    }
  } catch {
    // тело не JSON (multipart и т.п.) — не трогаем
  }
  return init
}

// ─── God-заголовки: base64-кодировка значений ────────────────────────────────
// HTTP-заголовки допускают только ISO-8859-1. Пароль Li содержит кириллицу —
// fetch падал ЕЩЁ ДО отправки запроса («Failed to read the 'headers' property
// from 'RequestInit': String contains non ISO-8859-1 code point»), и Соло/
// тренировка не стартовала вовсе. Кодируем значения в base64 с маркером «b64:»,
// сервер (src/lib/server/god.ts) декодирует обратно в UTF-8.
function encodeGodHeaderValue(value: string): string {
  try {
    const bytes = new TextEncoder().encode(value)
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    return 'b64:' + btoa(bin)
  } catch {
    return ''
  }
}

// Типизированная ошибка API: несёт HTTP-статус ответа.
// status === undefined — сеть недоступна/таймаут (fetch упал, ответа нет):
// такие ошибки имеют смысл ретраить. 4xx — сервер отказал по существу
// (нет игрока, неверные данные) — ретрай бессмыслен, событие можно смело
// снимать с очереди. 5xx — инфраструктура (база недоступна) — ретраить.
export class ApiError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

// Таймаут по умолчанию для JSON-запросов: fetch в браузере НЕ имеет своего
// таймаута — зависшее соединение (сонный Render, рваная мобильная сеть) висело
// бы вечно, а спиннеры на экранах ждали бы ответа бесконечно. 30 секунд
// достаточно даже холодному Render-инстансу с внешней базой.
const DEFAULT_TIMEOUT_MS = 30_000

async function json<T>(url: string, init?: RequestInit, opts?: { timeoutMs?: number }): Promise<T> {
  const method = init?.method ?? 'GET'
  // ── God-заголовки для правок контента ──
  // Сервер разрешает править контент (курсы/юниты/слова/вопросы/шаги/аудио)
  // ТОЛЬКО аккаунту владельца (Li): каждый мутирующий запрос несёт учётные
  // данные тихого входа (x-god-user/x-god-pass), сервер сверяет пароль.
  // Для всех остальных игроков правка честно отклоняется 403.
  // god-эндпоинты: заголовки Li нужны и на GET (чтение списка баг-репортов —
  // god-данные), и на мутации. Публичным эндпоинтам лишние заголовки безвредны.
  const isGodEndpoint = CONTENT_MUTATION_RE.test(url) || url.startsWith('/api/audio/upload')
  const isContentMutation = method !== 'GET' && isGodEndpoint
  const godHeaders = isGodEndpoint ? api.godAuthHeaders() : {}
  // AbortController: по истечении таймаута рвём зависший запрос — вместо
  // бесконечного «грузит» игрок честно получает ошибку и может повторить.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...godHeaders,
        // Ген аватара: сервер принимает пуш аватара только со свежим геном —
        // иначе god-правка аватара другого игрока перетёрлась бы при его синке
        'x-avatar-gen': String(usePlayer.getState().profile.avatarGen ?? 0),
        // Часовой пояс ученика на каждом запросе: сервер держит его в БД,
        // чтобы эффективный стрик бипок считал «сегодня/вчера» по календарю
        // ученика, а не по устаревшему поясу последней бипки
        'x-tz-offset': String(localTzOffset()),
      },
      cache: 'no-store',
      signal: controller.signal,
      ...filterAvatarPush(init),
    })
  } catch (e) {
    // abort() прилетает сюда: сеть рвётся/зависает — понятная ошибка вместо вечной загрузки
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new ApiError('Сервер долго не отвечает — проверьте связь и попробуйте ещё раз', 0)
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = {}
  }
  if (!res.ok) {
    const msg = (data as { error?: string })?.error || `Ошибка ${res.status}`
    throw new ApiError(msg, res.status)
  }
  return data as T
}

export const api = {
  // playerId — персональный статус экзаменов юнитов на плашках (сдан/попытки/лучший)
  getCourses: (playerId = '') =>
    json<{ courses: CourseWithUnits[] }>(`/api/courses${playerId ? `?playerId=${encodeURIComponent(playerId)}` : ''}`),

  // ─── Экзамен юнита: 4 секции × 9 вопросов, пул + анти-повтор + кулдаун ──────
  // Метаданные экзамена (без эталонов) + врата следующей попытки игрока
  getUnitExam: (unitId: string, playerId = '') =>
    json<{
      exam: import('./api').UnitExamMetaDto | null
      status: import('./api').UnitExamStatusDto | null
    }>(`/api/units/${encodeURIComponent(unitId)}/exam${playerId ? `?playerId=${encodeURIComponent(playerId)}` : ''}`),

  // Полный конфиг с эталонами — редактор учителя (god); 403 для остальных
  getUnitExamForGod: (unitId: string) =>
    json<{ exam: import('./api').UnitExamFullDto | null }>(
      `/api/units/${encodeURIComponent(unitId)}/exam?god=1`,
      { headers: api.godAuthHeaders() },
    ),

  // Сохранить экзамен юнита (upsert по юниту; god)
  saveUnitExam: (
    unitId: string,
    data: { title: string; description: string; passPercent?: number; sections: import('./api').UnitExamSectionPayload[] },
  ) =>
    json<{ ok: boolean; id: string }>(`/api/units/${encodeURIComponent(unitId)}/exam`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Удалить экзамен юнита вместе с попытками (god)
  deleteUnitExam: (unitId: string) =>
    json<{ ok: boolean }>(`/api/units/${encodeURIComponent(unitId)}/exam`, {
      method: 'DELETE',
      headers: api.godAuthHeaders(),
    }),

  // СТАРТ попытки: вопросы без эталонов (анти-повтор на сервере), attemptId
  // для сабмита; 423 = кулдаун (ошибка несёт cooldownLabel)
  startUnitExamAttempt: (unitId: string, playerId: string) =>
    json<import('./api').UnitExamStartDto>(`/api/units/${encodeURIComponent(unitId)}/exam/attempt`, {
      method: 'POST',
      body: JSON.stringify({ action: 'start', playerId }),
    }),

  // САБМИТ: сервер проверяет ответы → итог, секции, разбор, врата следующей попытки
  submitUnitExamAttempt: (
    unitId: string,
    data: { playerId: string; attemptId: string; answers: Record<string, string> },
  ) =>
    json<import('./api').UnitExamResultDto>(`/api/units/${encodeURIComponent(unitId)}/exam/attempt`, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit', ...data }),
    }),

  // ─── Начать юнит заново: сброс UnitProgress + LessonProgress юнита ────────
  resetUnitProgress: (playerId: string, unitId: string) =>
    json<{ ok: boolean; deleted: { unitProgress: number; lessonProgress: number } }>(
      '/api/player/unit-progress/reset',
      { method: 'POST', body: JSON.stringify({ playerId, unitId }) },
    ),

  // ─── Глобальный словарь (страница «Словарь курса» + модалка в редакторе) ───
  // Чтение публичное; правки сервер закрывает god-режимом (заголовки прикладываются
  // автоматически — vocabulary добавлен в CONTENT_MUTATION_RE).
  // lang — код языка курса: сервер отдаёт только слова этого языка (+ без языка).
  getVocabulary: (q = '', lang = '') => {
    const params: string[] = []
    if (q.trim()) params.push(`q=${encodeURIComponent(q.trim())}`)
    if (lang.trim()) params.push(`lang=${encodeURIComponent(lang.trim())}`)
    return json<{ words: VocabularyEntryDto[]; total: number }>(
      `/api/vocabulary${params.length ? `?${params.join('&')}` : ''}`,
    )
  },

  // Создание слова. Владелец (god-заголовки прикладываются сами) кладёт слово
  // в основную папку словаря; обычный игрок обязан назвать СВОЮ папку
  // (folderName) и передать playerId — сервер подпишет папку его логином:
  // «Мои слова (Vasya)». Дубликат слова сервер отклоняет 409.
  createVocabularyWord: (data: {
    word: string
    translation?: string
    transcription?: string
    audioUrl?: string
    imageUrl?: string
    imageThumbUrl?: string
    language?: string
    playerId?: string
    folderName?: string
  }) => json<{ word: VocabularyEntryDto }>('/api/vocabulary', { method: 'POST', body: JSON.stringify(data) }),

  // «Умное добавление» (Smart Add): сервер сам ищет перевод, транскрипцию,
  // озвучку (Free Dictionary API → Edge TTS) и картинку (Pixabay), заливает
  // медиа в Supabase Storage и возвращает готовую карточку на проверку.
  // Сохранение в словарь — отдельный createVocabularyWord (дубликат-чек там).
  // transcriptionLang: 'ru' — русская практическая («о́-ла»), 'en' — IPA.
  // existingId — ДОЗАПОЛНЕНИЕ уже лежащего в словаре слова (правка карточки):
  // сервер собирает только пустые поля, заполненные не трогает.
  // Конвейер длинный (LLM + словари + TTS + скачивание картинок) — таймаут 3 минуты.
  autoEnrichWord: (word: string, lang: string, transcriptionLang: 'ru' | 'en' = 'ru', existingId?: string) =>
    json<SmartEnrichResult>('/api/vocabulary/auto-enrich', {
      method: 'POST',
      body: JSON.stringify({ word, lang, transcriptionLang, existingId: existingId || undefined }),
    }, { timeoutMs: 180_000 }),

  // ─── ГалИНКИ: колоды и интервальное повторение (SRS) ──────────────────────

  listDecks: (playerId: string) =>
    json<{ decks: DeckDto[] }>(`/api/decks?playerId=${encodeURIComponent(playerId)}`),

  // Создание колоды: vocabularyIds — слова Глобального словаря; либо courseId +
  // wordIds — слова юнитов курса (модалка «Слова курса», кнопка «Создать колоду ГалИНКИ»)
  createDeck: (data: { playerId: string; name: string; language: string; vocabularyIds?: string[]; courseId?: string; wordIds?: string[] }) =>
    json<{ deck: { id: string; name: string; language: string }; added: number }>('/api/decks', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Единый прогресс слов курса у ЭТОГО игрока (ключ — id слова юнита): уровни,
  // баллы, срок повтора, ошибки. Личный — сервер отдаёт только свой прогресс.
  getWordProgress: (playerId: string, courseId: string) =>
    json<{ progress: Record<string, WordProgressEntryDto> }>(
      `/api/word-progress?playerId=${encodeURIComponent(playerId)}&courseId=${encodeURIComponent(courseId)}`,
    ),

  getDeck: (deckId: string, playerId: string) =>
    json<{ deck: Omit<DeckDto, 'total' | 'due'>; items: DeckItemDto[] }>(
      `/api/decks/${encodeURIComponent(deckId)}?playerId=${encodeURIComponent(playerId)}`,
    ),

  deleteDeck: (deckId: string, playerId: string) =>
    json<{ ok: boolean }>(`/api/decks/${encodeURIComponent(deckId)}?playerId=${encodeURIComponent(playerId)}`, {
      method: 'DELETE',
    }),

  addDeckItems: (deckId: string, playerId: string, vocabularyIds: string[]) =>
    json<{ added: number }>(`/api/decks/${encodeURIComponent(deckId)}/items`, {
      method: 'POST',
      body: JSON.stringify({ playerId, vocabularyIds }),
    }),

  deleteDeckItem: (deckId: string, itemId: string, playerId: string) =>
    json<{ ok: boolean }>(
      `/api/decks/${encodeURIComponent(deckId)}/items?playerId=${encodeURIComponent(playerId)}&itemId=${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    ),

  // Массовое удаление слов из колоды (топик юнита убрали одним кликом в пикере)
  deleteDeckItemsByVocabulary: (deckId: string, playerId: string, vocabularyIds: string[]) =>
    json<{ ok: boolean; removed: number }>(
      `/api/decks/${encodeURIComponent(deckId)}/items?playerId=${encodeURIComponent(playerId)}&vocabularyIds=${encodeURIComponent(vocabularyIds.join(','))}`,
      { method: 'DELETE' },
    ),

  // Ответ на карточку: rating уже посчитан клиентом из времени ответа
  // (ratingFromLatency). Уходит фоном (fire-and-forget) — серверная правда.
  answerDeckItem: (deckId: string, playerId: string, itemId: string, rating: 'again' | 'hard' | 'good' | 'easy') =>
    json<{ item: SrsItemDto }>(`/api/decks/${encodeURIComponent(deckId)}/answer`, {
      method: 'POST',
      body: JSON.stringify({ playerId, itemId, rating }),
    }),

  // Payload тренировки одним запросом: карточки + SRS + пул дистракторов языка
  trainDeck: (deckId: string, playerId: string) =>
    json<{ deck: { id: string; name: string; language: string }; items: DeckTrainItemDto[]; pool: { id: string; translation: string }[] }>(
      `/api/decks/${encodeURIComponent(deckId)}/train?playerId=${encodeURIComponent(playerId)}`,
    ),

  // Лёгкий пул дистракторов СТРОГО языка курса (для inline-тренажёра «ГалИНКИ»
  // в юните, где серверной колоды нет и пул из 3 слов давал только 3 варианта)
  vocabularyPool: (lang: string) =>
    json<{ pool: { id: string; translation: string }[]; total: number }>(
      `/api/vocabulary?pool=1&lang=${encodeURIComponent(lang)}`,
    ),

  // ─── Домашние задания (Homework) ─────────────────────────────────────────────

  // Сдача работы из блока «Задание» в уроке: текст ученика уезжает в папку
  // «Домашка» преподавателя (аккаунт Li). Одна запись на пару (блок, ученик) —
  // повторная сдача обновляет ту же запись (история в одном месте).
  submitHomework: (data: {
    playerId: string
    studentName?: string
    studentAvatar?: string
    blockId: string
    unitId: string
    unitTitle?: string
    taskTitle: string
    taskInstructions?: string
    kind?: string
    text: string
  }) => json<{ submission: HomeworkSubmissionDto }>('/api/homework', { method: 'POST', body: JSON.stringify(data) }),

  // Список работ: ученику — свои; учителю (аккаунт Li) — все присланные.
  // counts — счётчики для бейджа значка «Домашка».
  getHomework: (playerId: string) =>
    json<{ mode: 'teacher' | 'student'; submissions: HomeworkSubmissionDto[]; counts: { pendingTeacher: number; newStudent: number } }>(
      `/api/homework?playerId=${encodeURIComponent(playerId)}`,
    ),

  // Лёгкий бейдж для поллинга значка (раз в ~15с, вместе с друзьями)
  getHomeworkBadge: (playerId: string) =>
    json<{ pendingTeacher: number; newStudent: number; isTeacher: boolean }>(
      `/api/homework/badge?playerId=${encodeURIComponent(playerId)}`,
    ),

  // Работа конкретного ученика по блоку задания (для формы в уроке)
  getHomeworkByBlock: (blockId: string, playerId: string) =>
    json<{ submission: HomeworkSubmissionDto | null }>(
      `/api/homework/by-block?blockId=${encodeURIComponent(blockId)}&playerId=${encodeURIComponent(playerId)}`,
    ),

  // Ревью преподавателя: правки в тексте (rich HTML), комментарий, оценка.
  // Сервер требует god-права (заголовки прикладываются сами) — ревьюит только Li.
  reviewHomework: (data: { submissionId: string; reviewHtml: string; reviewComment?: string; grade?: string }) =>
    json<{ submission: HomeworkSubmissionDto }>('/api/homework/review', { method: 'POST', body: JSON.stringify(data) }),

  // Ученик открыл возвращённую работу — бейдж гаснет
  markHomeworkRead: (submissionId: string, playerId: string) =>
    json<{ ok: boolean }>('/api/homework/read', { method: 'POST', body: JSON.stringify({ submissionId, playerId }) }),

  // Убрать работу ИЗ СПИСКА (мягкое удаление): запись в базе остаётся — текст
  // ученика и ревью сохраняются; учителю исчезает из его списка, ученику — из его.
  deleteHomework: (submissionId: string, playerId: string) =>
    json<{ ok: boolean; scope: 'teacher' | 'student' }>(`/api/homework/${encodeURIComponent(submissionId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ playerId }),
    }),

  // ─── Баг-репорты (быстрая кнопка «🐞») ───────────────────────────────────────

  // Отправка репорта любым игроком (в том числе гостем): текст + автоконтекст
  // экрана (вкладка/юнит/задание/вопрос — из useBugContext) + опциональный
  // скриншот-DataURL (клиент сжимает до ~150 КБ: ≤1100px, JPEG 0.72)
  submitBugReport: (data: {
    playerId?: string
    playerName?: string
    message: string
    context?: { view?: string; unitTitle?: string; taskTitle?: string; prompt?: string }
    screenshot?: string
  }) =>
    json<{ ok: boolean; id: string }>('/api/bugreport', { method: 'POST', body: JSON.stringify(data) }),

  // Список репортов: god видит ВСЕ (заголовки Li прикладываются сами),
  // игрок — только СВОИ (mine=1 + свой playerId): активные и исправленные,
  // удалённых в списке нет (удаление убирает строку из базы).
  // Скриншоты в списке — только флагом hasScreenshot: поллинг бейджа не таскает
  // мегабайты картинок; сама картинка — getBugReportScreenshot(id)
  getBugReports: (opts?: { minePlayerId?: string }) => {
    const mine = opts?.minePlayerId ? `mine=1&playerId=${encodeURIComponent(opts.minePlayerId)}` : ''
    return json<{
      reports: {
        id: string
        playerId: string
        playerName: string
        message: string
        context: { view: string; unitTitle: string; taskTitle: string; prompt: string }
        hasScreenshot: boolean
        status: 'new' | 'fixed'
        createdAt: string
        fixedAt: string | null
      }[]
      newCount: number
      scope?: 'all' | 'mine'
    }>(`/api/bugreport?${mine}${mine ? '&' : ''}t=${Date.now()}`)
  },

  // Скриншот репорта (god — любой, автор — свой): data-URL по явному запросу
  getBugReportScreenshot: (id: string, opts?: { minePlayerId?: string }) =>
    json<{ dataUrl: string }>(
      `/api/bugreport/${encodeURIComponent(id)}/screenshot${opts?.minePlayerId ? `?playerId=${encodeURIComponent(opts.minePlayerId)}` : ''}`,
    ),

  // Пометить репорт исправленным / вернуть в новые (god). notified=true —
  // автору репорта ушёл одноразовый диалог «баг исправлен»
  setBugReportStatus: (id: string, status: 'new' | 'fixed') =>
    json<{ ok: boolean; status: string; notified?: boolean }>(`/api/bugreport/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // Удалить репорт (god)
  deleteBugReport: (id: string) =>
    json<{ ok: boolean }>(`/api/bugreport/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  updateVocabularyWord: (
    id: string,
    data: { word?: string; translation?: string; transcription?: string; audioUrl?: string; imageUrl?: string; imageThumbUrl?: string; language?: string },
  ) => json<{ word: VocabularyEntryDto }>(`/api/vocabulary/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Пересжатие всех картинок словаря в лёгкие WebP (display ≤15 КБ + thumb ≤6 КБ).
  // Повторный запуск безопасен: уже сжатые слова пропускаются.
  compressVocabularyImages: () =>
    json<{ total: number; updated: number; skipped: number; failed: number; errors: string[] }>('/api/vocabulary/compress-images', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  deleteVocabularyWord: (id: string) =>
    json<{ ok: boolean }>(`/api/vocabulary/${id}`, { method: 'DELETE' }),

  createCourse: (data: { name: string; emoji: string; speechLang: string; description?: string }) =>
    json<{ course: { id: string } }>('/api/courses', { method: 'POST', body: JSON.stringify(data) }),

  updateCourse: (id: string, data: { name?: string; emoji?: string; speechLang?: string; description?: string }) =>
    json<{ course: { id: string } }>(`/api/courses/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  deleteCourse: (id: string) => json<{ ok: boolean }>(`/api/courses/${id}`, { method: 'DELETE' }),

  createUnit: (courseId: string, data: { title: string; subtitle?: string }) =>
    json<{ unit: { id: string } }>(`/api/courses/${courseId}/units`, { method: 'POST', body: JSON.stringify(data) }),

  getUnit: (id: string) => json<{ unit: UnitDetail; stepsAreFallback?: boolean }>(`/api/units/${id}`),

  deleteUnit: (id: string) => json<{ ok: boolean }>(`/api/units/${id}`, { method: 'DELETE' }),

  addWords: (unitId: string, words: Partial<WordItem>[]) =>
    json<{ added: number; total: number }>(`/api/units/${unitId}/words`, {
      method: 'POST',
      body: JSON.stringify({ words }),
    }),

  deleteWord: (id: string) => json<{ ok: boolean }>(`/api/words/${id}`, { method: 'DELETE' }),

  // Правка слова: текстовые поля + аудио (свой звук вместо синтеза речи, '' — убрать)
  updateWord: (id: string, data: { term?: string; translation?: string; transcription?: string; example?: string; audioUrl?: string; kind?: string }) =>
    json<{ word: unknown }>(`/api/words/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Правка вопроса: все поля редактора (тип/тема/текст/варианты/эталон/пояснение) + медиа.
  // options: null — очистить варианты (для TEXT_INPUT); audioUrl: '' — вернуть синтез речи.
  updateQuestion: (
    id: string,
    data: {
      type?: QuestionType
      topic?: QuestionTopic
      prompt?: string
      options?: string[] | null
      correctAnswer?: string
      explanation?: string
      audioUrl?: string
      audioText?: string
      imageUrl?: string
      ruleTag?: string
      // Требования к текстовому ответу (Task 2-a): минимум слов и обязательные слова
      minWords?: number
      requiredTokens?: string
    },
  ) => json<{ question: unknown }>(`/api/questions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Загрузка аудиофайла в public/audio/ → { url: "/audio/…" }
  uploadAudio: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/audio/upload', { method: 'POST', body: form, headers: api.godAuthHeaders() })
    const data: unknown = await res.json().catch(() => ({}))
    if (!res.ok) {
      const msg = (data as { error?: string })?.error || `Ошибка ${res.status}`
      throw new Error(msg)
    }
    // permanent=false — файл в рантайм-хранилище сервера: живёт до редеплоя Render
    return data as { url: string; storage?: string; permanent?: boolean }
  },

  // Загрузка картинки в public/images/ → { url: "/images/…" } (карточки слов)
  uploadImage: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/images/upload', { method: 'POST', body: form, headers: api.godAuthHeaders() })
    const data: unknown = await res.json().catch(() => ({}))
    if (!res.ok) {
      const msg = (data as { error?: string })?.error || `Ошибка ${res.status}`
      throw new Error(msg)
    }
    return data as { url: string; storage?: string; permanent?: boolean }
  },

  // Загрузка своей аватарки в public/avatars/custom/ → { url, size, width?, height? }
  uploadAvatar: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/avatar/upload', { method: 'POST', body: form })
    const data: unknown = await res.json().catch(() => ({}))
    if (!res.ok) {
      const msg = (data as { error?: string })?.error || `Ошибка ${res.status}`
      throw new Error(msg)
    }
    return data as { url: string; size: number; width?: number; height?: number }
  },

  // Список уже загруженных своих аватарок (public/avatars/custom/), свежие первыми
  listCustomAvatars: () =>
    json<{ avatars: { url: string; size: number; mtime: string }[] }>('/api/avatar/upload'),

  // Удалить свою аватарку (god-режим) по публичному пути
  deleteCustomAvatar: (url: string) =>
    json<{ ok: boolean }>(`/api/avatar/upload?url=${encodeURIComponent(url)}`, { method: 'DELETE' }),

  addGrammar: (
    unitId: string,
    data: { title: string; explanation: string; examples: { text: string; translation: string }[] },
  ) =>
    json<{ rule: GrammarItem }>(`/api/units/${unitId}/grammar`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteGrammar: (id: string) => json<{ ok: boolean }>(`/api/grammar/${id}`, { method: 'DELETE' }),

  addQuestion: (
    unitId: string,
    data: {
      type: string
      topic: string
      prompt: string
      options?: string[]
      correctAnswer: string
      explanation?: string
      audioText?: string
      audioUrl?: string
      imageUrl?: string
      ruleTag?: string
      // Требования к текстовому ответу (Task 2-a): минимум слов и обязательные слова
      minWords?: number
      requiredTokens?: string
    },
  ) =>
    json<{ question: QuestionItem }>(`/api/units/${unitId}/questions`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteQuestion: (id: string) => json<{ ok: boolean }>(`/api/questions/${id}`, { method: 'DELETE' }),

  // playerId (опционально) — для умной выдачи практики: сервер учитывает ошибки,
  // новые и давно не показывавшиеся вопросы конкретного игрока
  generateQuestions: (config: QuizConfig & { playerId?: string }) => {
    const { playerId, ...rest } = config
    return json<GeneratedSet>('/api/questions/generate', {
      method: 'POST',
      body: JSON.stringify(playerId ? { ...rest, playerId } : rest),
    })
  },

  exportData: () => json<unknown>('/api/export'),

  // Словарные слова курса, сгруппированные по юнитам (браузер слов, экспорт в Anki)
  getCourseWords: (courseId: string) =>
    json<CourseWordsDto>(`/api/courses/${encodeURIComponent(courseId)}/words`),

  // Массовая смена типа словарных записей (god): перенос ПРЕДЛОЖЕНИЙ из словаря
  // в папку «Вопросы» курса (kind QUESTION) и обратно (WORD/PHRASE)
  bulkSetWordKind: (data: { ids: string[]; kind: 'WORD' | 'PHRASE' | 'QUESTION' }) =>
    json<{ ok: boolean; updated: number }>('/api/words/bulk-kind', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: api.godAuthHeaders(),
    }),

  // ─── Кастомизация оформления (темы): god-кнопка, «Побег», Ольга, лягушка, фон ──
  getThemePrefs: (playerId: string) =>
    json<{ prefs: Record<string, string> }>(`/api/player/theme-prefs?playerId=${encodeURIComponent(playerId)}`),

  setThemePrefs: (data: { playerId: string; patch: Record<string, string> }) =>
    json<{ ok: boolean; prefs: Record<string, string> }>('/api/player/theme-prefs', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Картинка темы: multipart/form-data, поле file. Отдаёт публичный URL
  // (Supabase Storage на проде, public/images локально)
  uploadThemeImage: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/player/theme-upload', { method: 'POST', body: form })
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(data.error || 'Не удалось загрузить картинку')
    }
    return res.json() as Promise<{ url: string; storage: string; permanent: boolean }>
  },

  // Скачать колоду Anki (.apkg) из выбранных слов: сервер собирает zip
  // (collection.anki2 + media), клиент сохраняет файл через <a download>.
  // words — произвольный список (мини-колода «Работа над ошибками»), иначе wordIds.
  downloadAnkiDeck: async (data: {
    courseName: string
    wordIds?: string[]
    words?: { term: string; translation: string; transcription?: string; example?: string; audioUrl?: string }[]
  }): Promise<void> => {
    const res = await fetch('/api/anki/deck', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    if (!res.ok) {
      const out = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(out.error || `Ошибка ${res.status}`)
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(data.courseName || 'deck').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'deck'}.apkg`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  },

  importData: (payload: unknown) =>
    json<{ stats: { courses: number; units: number; steps: number; words: number; grammar: number; questions: number } }>(
      '/api/import',
      { method: 'POST', body: JSON.stringify(payload) },
      { timeoutMs: 180_000 }, // объёмный импорт курсов — не рвём по 30 секундам
    ),

  // ─── Прогресс по юнитам (меню юнитов: пройден / ошибки / слова 43/72) ────

  getUnitProgress: (playerId: string) =>
    json<{
      progress: Record<string, { completed: boolean; totalErrors: number; wordsDone: string[] }>
    }>(`/api/player/unit-progress?playerId=${encodeURIComponent(playerId)}`),

  saveUnitProgress: (data: {
    playerId: string
    unitId: string
    errors?: number
    correctWordIds?: string[]
    completed?: boolean
  }) =>
    json<{ ok: boolean; progress: { completed: boolean; totalErrors: number; wordsDone: string[] } }>(
      '/api/player/unit-progress',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // ─── Детальный прогресс урока по шагам (перезагрузка не сбрасывает задания) ─

  getLessonProgress: (playerId: string, unitId: string) =>
    json<{ steps: Record<string, import('./lesson-progress').StoredStepProgress> }>(
      `/api/player/lesson-progress?playerId=${encodeURIComponent(playerId)}&unitId=${encodeURIComponent(unitId)}`,
    ),

  saveLessonProgress: (data: {
    playerId: string
    unitId: string
    stepId: string
    data: import('./lesson-progress').StoredStepProgress
  }) =>
    json<{ ok: boolean; data: import('./lesson-progress').StoredStepProgress }>('/api/player/lesson-progress', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Завершение урока с серверной проверкой: бипка ставится только если
  // сервер видит решёнными ВСЕ задания урока (нельзя допрыгнуть до конца).
  // unsolvedTitles — названия недоведённых шагов (для понятного тоста)
  completeLesson: (data: { playerId: string; unitId: string }) =>
    json<{ ok: boolean; unsolved?: number; unsolvedTitles?: string[]; error?: string }>('/api/player/lesson-complete', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // ─── Попытка юнита (статистика на экране завершения + прошлая лучшая) ────
  // mistakes — разбор ошибок попытки: [{ prompt, your, correct }]. Клик по
  // плашке юнита в «Истории» разворачивает этот список
  saveUnitAttempt: (data: {
    playerId: string
    unitId: string
    correct: number
    wrong: number
    mistakes?: { prompt: string; your: string; correct: string }[]
  }) =>
    json<{ attempt: import('./api').AttemptResultDto; prevBest: import('./api').PrevBestDto | null }>(
      '/api/player/unit-attempt',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // ─── Экзамены на языковой уровень ─────────────────────────────────────────
  listExams: (playerId: string, language?: string) =>
    json<{ exams: import('./api').ExamDto[]; levels: import('./api').LanguageLevelDefDto[] }>(
      `/api/exams?playerId=${encodeURIComponent(playerId)}${language ? `&language=${encodeURIComponent(language)}` : ''}`,
    ),

  // Полный конфиг экзамена для god-редактора (с эталонами)
  getExamForGod: (examId: string) =>
    json<{ exam: import('./api').ExamFullDto }>(
      `/api/exams/${encodeURIComponent(examId)}?god=1`,
    ),

  getExam: (examId: string, playerId: string) =>
    json<{ exam: import('./api').ExamDto; questions: import('./api').ExamQuestionDto[] }>(
      `/api/exams/${encodeURIComponent(examId)}?playerId=${encodeURIComponent(playerId)}`,
    ),

  createExam: (data: {
    language: string
    code: string
    title?: string
    description?: string
    unitIds?: string[]
    minWords?: number
    minWordLevel?: number
    questionIds?: string[]
    sections?: import('./api').UnitExamSectionPayload[]
    passPercent?: number
  }) =>
    json<{ ok: boolean; exam: { id: string } }>('/api/exams', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteExam: (examId: string) =>
    json<{ ok: boolean }>(`/api/exams/${encodeURIComponent(examId)}`, { method: 'DELETE' }),

  // Старт попытки экзамена уровня: сервер выдаёт вопросы секций без эталонов
  startExamAttempt: (examId: string, playerId: string) =>
    json<import('./api').ExamStartDto>(`/api/exams/${encodeURIComponent(examId)}/attempt`, {
      method: 'POST',
      body: JSON.stringify({ action: 'start', playerId }),
    }),

  // Сабмит попытки: сервер проверяет ответы → разбор + врата следующей
  submitExamAttempt: (examId: string, data: { playerId: string; attemptId: string; answers: Record<string, string> }) =>
    json<import('./api').ExamResultDto>(`/api/exams/${encodeURIComponent(examId)}/attempt`, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit', ...data }),
    }),

  // ─── Настройка практики юнита (god): лимиты по типам вопросов ────────────
  saveUnitPracticeConfig: (unitId: string, config: import('./api').UnitPracticeConfigDto | null) =>
    json<{ ok: boolean }>(`/api/units/${encodeURIComponent(unitId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ practiceConfig: config }),
    }),

  // ─── Прогресс вопросов (умная выдача практики) ──────────────────────────
  getQuestionProgress: (playerId: string, unitIds: string[]) =>
    json<{ progress: import('./api').QuestionProgressDto[] }>(
      `/api/player/question-progress?playerId=${encodeURIComponent(playerId)}&unitIds=${encodeURIComponent(unitIds.join(','))}`,
    ),

  // Отчёт о пройденной практике: по каждому вопросу — верно/неверно
  reportQuestionProgress: (data: { playerId: string; results: { questionId: string; correct: boolean }[] }) =>
    json<{ ok: boolean }>('/api/player/question-progress', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Языковая статистика игрока: уровни по языкам + слова по уровням SRS (для профиля)
  getLanguageStats: (playerId: string) =>
    json<import('./api').LanguageStatsDto>(`/api/player/language-stats?playerId=${encodeURIComponent(playerId)}`),


  // ─── Похожие вопросы для пенальти (ошибка → +5 похожих) ──────────────────

  getSimilarQuestions: (data: { questionId: string; excludeIds?: string[]; count?: number }) =>
    json<{ questions: QuestionItem[] }>('/api/questions/similar', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Правка заголовка/подзаголовка юнита прямо со страницы урока (god-режим)
  updateUnitMeta: (id: string, data: { title: string; subtitle?: string }) =>
    json<{ ok: boolean }>(`/api/units/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Блочный контент юнита целиком (шаги + блоки) → JSONB Unit.content (god-режим).
  // Одной кнопкой «Сохранить» из блочного редактора (unit-content-editor.tsx).
  saveUnitContent: (id: string, content: { steps: unknown[] }) =>
    json<{ ok: boolean; content: unknown }>(`/api/units/${id}/content`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),

  // --- игроки, лиги, магазин ---------------------------------------------

  // Загружаем состояние профиля. Серверная база — единственная правда о данных:
  // никакого перезаписывания сервера локальными копиями профиля (именно
  // localStorage-«зеркала» раньше устраивали «у каждого своя копия профиля»:
  // бипки 7→3→0→7, аватарки слетали, XP откатывался).
  playerState: (player: { id: string; name?: string; avatar?: string }) =>
    json<{ stats: ServerStats }>('/api/player/state', {
      method: 'POST',
      body: JSON.stringify({ playerId: player.id, name: player.name, avatar: player.avatar }),
    }),

  // ─── Аккаунт: один профиль на всех устройствах ──────────────────────────

  // mode 'link' — закрепить аккаунт за текущим профилем (создание из Настроек);
  // mode 'login' — вход с другого устройства по имени и паролю.
  authAccount: (data: {
    username: string
    password: string
    mode: 'login' | 'link'
    playerId?: string
    name?: string
    avatar?: string
  }) =>
    json<{ playerId: string; username: string; name: string; avatar: string; created: boolean }>(
      '/api/auth/account',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // Смена пароля: требует подтверждения старого. После успеха клиент обязан
  // обновить сохранённую пару логин+пароль (localStorage) для тихого входа.
  changePassword: (data: { username: string; oldPassword: string; newPassword: string }) =>
    json<{ ok: boolean; username: string }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Отметить учебный день (юнит пройден): бипка, стрик, булочка за 30 подряд.
  // bip: false — засчитать только юнит без бипки (дозасчитывание задним числом).
  // localDay/tzOffset — календарь ученика: стрик считается по его дням, не по UTC.
  recordStudyDay: (data: {
    playerId: string
    name?: string
    avatar?: string
    unitId?: string
    bip?: boolean
    localDay?: string
    tzOffset?: number
  }) =>
    json<{ stats: ServerStats; countedToday: boolean; streak: number; bun: BunDto | null }>(
      '/api/player/study-streak',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // Прогресс по курсам: сколько юнитов пройдено в каждом (графы в профиле)
  getPlayerUnitsProgress: (playerId: string) =>
    json<UnitsProgress>(`/api/player/units-progress?playerId=${encodeURIComponent(playerId)}`),

  // ── Статистика и история занятий (вкладки профиля) ──
  // Сердцебиение: клиент раз в минуту добавляет минуту занятий к дню ученика
  sendStudyHeartbeat: (data: { playerId: string; day: string; seconds: number }) =>
    json<{ ok: boolean; seconds: number; capped?: boolean }>('/api/player/study-heartbeat', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Статистика и история (дни, события-юниты, сводка, ошибки юнитов).
  // СЕРВЕР отдаёт её только владельцу профиля и god-аккаунту: чужие вкладки
  // в интерфейсе отсутствуют, а god=true в ответе подтверждает права Li
  getStudyStats: (playerId: string) =>
    json<StudyStatsDto>(`/api/player/study-stats?playerId=${encodeURIComponent(playerId)}`, {
      headers: api.godAuthHeaders(),
    }),

  // Системное сообщение игроку (одноразовое, хранится в DbMeta «sysmsg:<playerId>»):
  // забрать непрочитанное при запуске приложения…
  getSystemMessage: (playerId: string) =>
    json<{ message: string | null }>(`/api/player/system-message?playerId=${encodeURIComponent(playerId)}`),
  // …и подтвердить показ (сообщение удаляется — больше не всплывёт)
  ackSystemMessage: (playerId: string) =>
    json<{ ok: boolean }>('/api/player/system-message', {
      method: 'POST',
      body: JSON.stringify({ playerId }),
    }),

  // Публичный профиль игрока (для просмотра через ладдер)
  getPlayerProfile: (playerId: string) =>
    json<{ profile: PublicProfile; buns: BunDto[] }>(`/api/player/profile?id=${encodeURIComponent(playerId)}`),

  // ─── Состав капсул-граф профиля (DbMeta «chips:<playerId>») ─────────────────
  // Какие чипсы показывать: shown — включённые вручную (в т.ч. нулевые),
  // hidden — убранные вручную. Выбор живёт на сервере: виден на всех устройствах,
  // god может править состав капсул чужого профиля.
  getChipsPrefs: (playerId: string) =>
    json<{ prefs: { shown: string[]; hidden: string[] } | null }>(
      `/api/player/chips-prefs?playerId=${encodeURIComponent(playerId)}&t=${Date.now()}`,
    ),

  setChipsPrefs: (data: { playerId: string; shown: string[]; hidden: string[] }) =>
    json<{ ok: boolean }>('/api/player/chips-prefs', { method: 'POST', body: JSON.stringify(data) }),

  // Булочки Галлины игрока
  getBuns: (playerId: string) =>
    json<{ buns: BunDto[] }>(`/api/player/buns?playerId=${encodeURIComponent(playerId)}`),

  // Обменять булочку на подарок: вписать/изменить желание или отметить «уже получил».
  updateBun: (data: { playerId: string; bunId: string; giftText?: string; giftState?: 'WISH' | 'RECEIVED' }) =>
    json<{ bun: BunDto }>('/api/player/buns', { method: 'PATCH', body: JSON.stringify(data) }),

  // Соперничество в дуэлях: дневной счёт с каждым соперником, желанные бипки, булочки.
  getRivalry: (playerId: string) =>
    json<RivalrySummary>(`/api/player/rivalry?playerId=${encodeURIComponent(playerId)}`),

  // ─── God-режим (тестирование): правка профилей и уборка тестовых ─────────
  // Сервер разрешает god-операции ТОЛЬКО аккаунту Li: каждый запрос несёт
  // учётные данные из тихого входа (galina:auth-v1), сервер сверяет пароль.
  // Читаем localStorage напрямую — без импорта account.ts (там цикл: account → api).

  godAuthHeaders(): Record<string, string> {
    try {
      const raw = window.localStorage.getItem('galina:auth-v1')
      if (!raw) return {}
      const parsed = JSON.parse(raw) as { username?: string; password?: string }
      if (!parsed?.username || !parsed?.password) return {}
      // base64 с маркером «b64:»: пароль с кириллицей раньше ронял fetch
      // ещё до запроса (не-ISO-8859-1 символы в заголовке) — «Соло не работает»
      const user = encodeGodHeaderValue(parsed.username)
      const pass = encodeGodHeaderValue(parsed.password)
      if (!user || !pass) return {}
      return { 'x-god-user': user, 'x-god-pass': pass }
    } catch {
      return {}
    }
  },

  // Список тестовых профилей (для кнопки уборки в настройках)
  getGodInfo: () =>
    json<{
      testCount: number
      testPlayers: {
        id: string
        name: string
        username: string | null
        avatar: string
        xp: number
        bips: number
        studyStreak: number
        lastSeen: string
      }[]
    }>('/api/player/god', { headers: api.godAuthHeaders() }),

  // Прописать игроку значения: XP-кошелёк, весь XP, бипки, стрик учёбы, метка «тестовый»,
  // аватар (god смена чужого аватара: сервер инкрементирует ген, устройство игрока не перетрёт),
  // sysMessage — одноразовое системное сообщение (диалог при следующем входе игрока),
  // lastBips — «бипки до последней потери» (графа «last» в god-панели)
  godEdit: (data: {
    playerId: string
    xp?: number
    totalXp?: number
    bips?: number
    lastBips?: number
    studyStreak?: number
    bestStudyStreak?: number
    isTest?: boolean
    removeItem?: string
    avatar?: string
    sysMessage?: string
  }) =>
    // 403 сервера = «сохранённый вход не подходит»: вместо голого «God-режим доступен
    // только аккаунту Li» даём понятную подсказку, что делать
    json<{ stats: ServerStats }>('/api/player/god', { method: 'POST', headers: api.godAuthHeaders(), body: JSON.stringify(data) }).catch(
      (e: unknown) => {
        if (e instanceof Error && e.message.includes('доступен только аккаунту')) {
          throw new Error(
            'God-запрос отклонён: сохранённый пароль Li не подошёл. Выйдите из аккаунта и войдите заново (Настройки → Аккаунт), затем повторите.',
          )
        }
        throw e
      },
    ),

  // Удалить один профиль (god-панель в чужом профиле)
  godDeletePlayer: (playerId: string) =>
    json<{ ok: boolean; deleted: number }>(`/api/player/god?playerId=${encodeURIComponent(playerId)}`, {
      method: 'DELETE',
      headers: api.godAuthHeaders(),
    }),

  // Удалить все тестовые профили разом
  godDeleteTestProfiles: () =>
    json<{ ok: boolean; deleted: number }>('/api/player/god?allTests=1', {
      method: 'DELETE',
      headers: api.godAuthHeaders(),
    }),

  // Лягушка чужого профиля для god-панели: состояние читается без закрытия дня
  // и без записи часового пояса (state = null — у игрока ещё нет лягушки)
  godFrogState: (targetPlayerId: string, frogId?: string) =>
    json<{ state: FrogStateDto | null }>(`/api/frog/god?playerId=${encodeURIComponent(targetPlayerId)}`, {
      headers: api.godAuthHeaders(),
    }),

  // God-действие с чужой лягушкой: rename / unlock / lock / extend (+1ч отсрочка,
  // одноразовая) / cancel_extend / resurrect (мгновенное) / delete
  godFrogAction: (data: {
    targetPlayerId: string
    action: 'rename' | 'unlock' | 'lock' | 'extend' | 'cancel_extend' | 'resurrect' | 'delete'
    frogName?: string
    frogId?: string
  }) =>
    json<{ ok: boolean; state: FrogStateDto }>('/api/frog/god', {
      method: 'POST',
      headers: api.godAuthHeaders(),
      body: JSON.stringify(data),
    }),

  earnXp: (data: {
    playerId: string
    name?: string
    avatar?: string
    xp: number
    source?: 'solo' | 'speedrun'
    speedrunScore?: number
    eventId?: string // id события для идемпотентности: ретрай не задваивает начисление
  }) =>
    json<{ stats: ServerStats; promoted?: boolean }>('/api/player/earn', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  spendXp: (data: { playerId: string; name?: string; avatar?: string; itemId: string; cost: number }) =>
    json<{ stats: ServerStats }>('/api/player/spend', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  leaderboard: (mode: 'ranked' | 'rating' | 'xp' | 'bips' | 'bipsBest' | 'units' | 'words') =>
    json<{
      mode: string
      players: (ServerStats & {
        rank: number
        duels: number
        bestSpeedrun: number
        bunsCount: number
        lastSeen: string
      })[]
    }>(`/api/leaderboard?mode=${mode}`),

  // ─── Кастомные аватарки в магазине (god-режим: публикация/цена/удаление) ───

  // Список опубликованных кастомных аватарок (для вкладки «Аватары»)
  listShopAvatars: () =>
    json<{ items: CustomShopAvatar[] }>('/api/shop/custom'),

  // base64-копия картинки аватарки из БД (для защитного бэкапа купленных аватарок)
  getShopAvatarImage: (id: string) =>
    json<{ dataUrl: string }>(`/api/shop/custom/image?id=${encodeURIComponent(id)}`),

  // Опубликовать свою аватарку в магазине: { url, name?, price? } (url из «Своих аватарок»)
  publishShopAvatar: (data: { url: string; name?: string; price?: number }) =>
    json<{ item: CustomShopAvatar }>('/api/shop/custom', { method: 'POST', body: JSON.stringify(data) }),

  // Править цену/название опубликованной аватарки
  updateShopAvatar: (id: string, data: { name?: string; price?: number }) =>
    json<{ item: CustomShopAvatar }>(`/api/shop/custom`, { method: 'PATCH', body: JSON.stringify({ id, ...data }) }),

  // Убрать аватарку из магазина (файл остаётся: купившие продолжают носить)
  unpublishShopAvatar: (id: string) =>
    json<{ ok: boolean }>(`/api/shop/custom?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getQuestionsByIds: (ids: string[]) =>
    json<{ questions: QuestionItem[] }>('/api/questions/by-ids', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  // --- списки слов для мини-игры «броуГалли» -------------------------

  getBroccoliLists: () => json<{ lists: BroccoliListSummary[] }>('/api/broccoli-lists'),

  getBroccoliList: (id: string) =>
    json<{ list: BroccoliListDetail }>(`/api/broccoli-lists/${encodeURIComponent(id)}`),

  createBroccoliList: (data: {
    name: string
    emoji?: string
    words: { term: string; translation: string }[]
  }) =>
    json<{ list: BroccoliListSummary }>('/api/broccoli-lists', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateBroccoliList: (
    id: string,
    data: { name?: string; emoji?: string; words?: { term: string; translation: string }[] },
  ) =>
    json<{ list: BroccoliListSummary }>(`/api/broccoli-lists/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  deleteBroccoliList: (id: string) =>
    json<{ ok: boolean }>(`/api/broccoli-lists/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ─── Мини-игра «Побег от Оли» ─────────────────────────────────────────────

  // Состояние лягушки + закрытие вчерашнего дня (побег/смерть на сервере).
  // frogId — какая именно лягушка (у игрока их несколько, по одной на язык);
  // без него — первая (самая старая).
  getFrogState: (data: { playerId: string; frogId?: string; name?: string; avatar?: string; tzOffset: number }) =>
    json<{ state: FrogStateDto; rollover: { kind: 'none' | 'escaped' | 'died' }; stats: ServerStats }>('/api/frog/state', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Завести лягушку. Без frogId — НОВАЯ ДОПОЛНИТЕЛЬНАЯ лягушка (свой язык и
  // кастомизация иконки: эмодзи/цвет); с frogId — рестарт конкретной (после
  // смерти или force-бросок живой).
  createFrogRun: (data: {
    playerId: string
    frogName: string
    tzOffset: number
    name?: string
    avatar?: string
    force?: boolean
    frogId?: string
    lang?: string
    emoji?: string
    color?: string
  }) =>
    json<{ state: FrogStateDto; stats: ServerStats }>('/api/frog/create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Все лягушки игрока — переключатель в «Побеге» и карточки в профиле
  getFrogList: (playerId: string) =>
    json<{ ok: boolean; frogs: import('./frog').FrogSummary[] }>(
      `/api/frog/list?playerId=${encodeURIComponent(playerId)}`,
    ),

  // Кастомизация лягушки: имя, эмодзи, цвет кружка иконки, язык + цели рациона
  // (repeatGoal — сколько верных повторов в день, newWordsGoal — сколько новых слов;
  // игрок вводит сам, по умолчанию 10 + 3)
  customizeFrog: (data: {
    playerId: string
    frogId: string
    frogName?: string
    emoji?: string
    color?: string
    lang?: string
    repeatGoal?: number
    newWordsGoal?: number
  }) =>
    json<{ ok: boolean; frog: import('./frog').FrogSummary }>('/api/frog/customize', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Удалить лягушку (владелец): подтверждение в интерфейсе, на сервере — необратимо
  deleteFrog: (data: { playerId: string; frogId: string }) =>
    json<{ ok: boolean }>('/api/frog/delete', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Ежедневное повторение слов из списка: лягушка предъявляет слово (проблемные
  // чаще), игрок вводит перевод; op 'answer'/'skip'/'next'. Верный ответ —
  // +1 к повторам дня, слово показывается реже (система ГалИНКИ); ошибка —
  // повтор не засчитан, лягушка сразу даёт ДРУГОЕ слово (ошибочное вернётся
  // раньше — и завтра в первую очередь).
  submitFrogRepeat: (data: {
    playerId: string
    frogId?: string
    op: 'answer' | 'skip' | 'next'
    answer?: string
    tzOffset: number
    name?: string
    avatar?: string
  }) =>
    json<{ ok: boolean; status: import('./frog').FrogRepeatStatus; message: string; wasCorrect: boolean | null; expected: string | null; word: import('./frog').FrogRepeatWord | null; state: FrogStateDto | null; stats: ServerStats | null }>(
      '/api/frog/repeat',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // Сдать пары слов в ОЧЕРЕДЬ кормления: ответ мгновенный — пары становятся
  // строками со статусом PENDING, фоновый воркер проверяет их батчами и сам
  // докармливает лягушку. Пока идёт проверка — игрок вводит новые пары.
  // Стороны каждой пары в ЛЮБОМ порядке: a='книга', b='book' или наоборот.
  submitFrogFeed: (data: {
    playerId: string
    frogId?: string
    pairs: { a: string; b: string }[]
    tzOffset: number
    name?: string
    avatar?: string
  }) =>
    json<{ ok: boolean; queued: import('./frog').FrogCheckDto[]; rejected: { a: string; b: string; status: import('./frog').FrogCheckStatus; message: string }[]; message: string; state: FrogStateDto | null; stats: ServerStats | null }>(
      '/api/frog/feed',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // Статусы очереди + свежее состояние лягушки (полл раз в 2 секунды)
  pollFrogFeed: (playerId: string, frogId?: string, tzOffset = 0) =>
    json<{ ok: boolean; checks: import('./frog').FrogCheckDto[]; state: FrogStateDto | null; stats: ServerStats | null }>(
      `/api/frog/feed?playerId=${encodeURIComponent(playerId)}${frogId ? `&frogId=${encodeURIComponent(frogId)}` : ''}&tzOffset=${tzOffset}`,
    ),

  // Вердикт БРАУЗЕРА по «недоступной» (DOWN) паре: сервер не смог проверить
  // (нет LLM/сети с сервера) — браузер проверил Викисловарь сам и присылает
  // результат. exists=true — слова существуют: пара принимается (+2 XP).
  frogCheckVerdict: (data: { playerId: string; checkId: string; exists: boolean }) =>
    json<{ ok: boolean; status: string; note: string }>('/api/frog/check-verdict', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Обряд воскрешения погибшей лягушки: start / answer / cancel.
  // Слова погибшего забега предлагаются по одному вразнобой; верный ответ спасает
  // слово, ошибка сжигает его навсегда. Очередь пуста — лягушка воскрешается.
  frogRitual: (data: { playerId: string; frogId?: string; action: 'start' | 'answer' | 'cancel'; answer?: string; tzOffset: number; name?: string; avatar?: string }) =>
    json<{ status: import('./frog').FrogRitualStatus; message: string; state: FrogStateDto | null; stats: ServerStats | null }>(
      '/api/frog/ritual',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // ─── Тренажёры: времена английского / канна японского ─────────────────────

  // Пул предложений тренажёра времён (публично — ученикам нужен пул).
  // authorId/authorName — кто добавил: свои карточки игрок правит/удаляет сам.
  listTenseCards: () =>
    json<{ ok: boolean; cards: { id: string; tense: string; sentenceType: string; ru: string; en: string; authorId: string | null; authorName: string | null }[] }>(
      '/api/trainers/tenses',
    ),

  // Добавить карточку в пул — МОЖЕТ КАЖДЫЙ игрок (не только god):
  // ru-предложение + перевод (обычно подсказан автоматически) + playerId автора
  createTenseCard: (data: { tense: string; sentenceType: string; ru: string; en: string; playerId: string }) =>
    json<{ ok: boolean; card: { id: string; tense: string; sentenceType: string; ru: string; en: string; authorId: string | null; authorName: string | null } }>(
      '/api/trainers/tenses',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // Поправить карточку: свои — любому игроку, чужие — только god
  updateTenseCard: (id: string, data: { en?: string; ru?: string; tense?: string; sentenceType?: string }, playerId: string) =>
    json<{ ok: boolean; card: { id: string; tense: string; sentenceType: string; ru: string; en: string; authorId: string | null; authorName: string | null } }>(
      `/api/trainers/tenses/${encodeURIComponent(id)}`,
      { method: 'PATCH', headers: api.godAuthHeaders(), body: JSON.stringify({ ...data, playerId }) },
    ),

  // Удалить карточку из пула: свои — любому игроку, чужие — только god
  deleteTenseCard: (id: string, playerId: string) =>
    json<{ ok: boolean }>(`/api/trainers/tenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: api.godAuthHeaders(),
      body: JSON.stringify({ playerId }),
    }),

  // Статистика ответов тренажёра (ошибки → задание показывается чаще)
  getTrainerStats: (playerId: string, kind: 'tense' | 'kana') =>
    json<{ ok: boolean; stats: { key: string; correct: number; wrong: number; lastWrongAt: string | null; lastSeenAt: string | null }[] }>(
      `/api/trainers/stats?playerId=${encodeURIComponent(playerId)}&kind=${kind}`,
    ),

  // Записать ответ тренажёра (fire-and-forget с клиента)
  recordTrainerAnswer: (data: { playerId: string; kind: 'tense' | 'kana'; key: string; correct: boolean }) =>
    json<{ ok: boolean }>('/api/trainers/stats', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // ─── Друзья, заявки и чат ─────────────────────────────────────────────────

  // Список друзей + заявки + непрочитанные. Дружба появляется ТОЛЬКО после
  // принятия заявки (обе стороны должны подтвердить).
  // ДРУЗЬЯ И ЖОПЫ ОБЪЕДИНЕНЫ: жопа автоматически друг, у каждой строки друга
  // поле jopa — бейдж «жопа» у ОБОИХ ('mine' — он в моём списке, 'theirs' — я в его).
  // «был(а) N назад» клиент считает сам из lastSeen — текст с сервера не гоняем.
  friends: (playerId: string) =>
    json<{
      friends: FriendDto[]
      friendCount: number
      // Все жопы в обе стороны (для значка пилюли «знакомы?»)
      jopas: FriendDto[]
      // Сколько жоп онлайн — значок пилюли «знакомы?» меняется на ЖОПА-бейдж
      jopaOnline: number
      // «Будешь моей жопой?» — заявки, где Я жертва (ответ ЛЮБОЙ — я всё равно в списке)
      jopaIncoming: FriendRequestDto[]
      // Мои исходящие jopa-заявки (жертва ещё не ответила)
      jopaOutgoing: FriendRequestDto[]
      // НЕ-друзья с непрочитанными сообщениями: писать можно любому игроку,
      // так что непрочитанное может прийти и не от друга (для «динь-дона»)
      others: FriendDto[]
      incoming: FriendRequestDto[]
      outgoing: FriendRequestDto[]
    }>(`/api/player/friends?playerId=${encodeURIComponent(playerId)}`),

  // Отправить заявку в друзья: по id игрока (клик в списке) или по логину (ручной ввод)
  requestFriend: (data: { playerId: string; friendId?: string; username?: string }) =>
    json<{ ok: boolean; request: FriendRequestDto; message: string }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ ...data, action: 'request' }),
    }),

  // Принять входящую заявку — обе стороны становятся друзьями
  acceptFriendRequest: (playerId: string, requestId: string) =>
    json<{ ok: boolean; friend: FriendDto; message: string }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: 'accept', requestId }),
    }),

  // Отклонить входящую заявку
  declineFriendRequest: (playerId: string, requestId: string) =>
    json<{ ok: boolean }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: 'decline', requestId }),
    }),

  // Отозвать свою исходящую заявку
  cancelFriendRequest: (playerId: string, requestId: string) =>
    json<{ ok: boolean }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: 'cancel', requestId }),
    }),

  // Удалить друга по id (обе стороны; удаление — POST action:'remove')
  removeFriend: (playerId: string, friendId: string) =>
    json<{ ok: boolean }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: 'remove', friendId }),
    }),

  // ── Список «Жопа» ─────────────────────────────────────────────────────────

  // Послать жертве заявку «Будешь моей жопой?» (по id или по логину).
  // Ответ жертвы ни на что не влияет — любой клик добавит её в список зовущего.
  jopaAdd: (data: { playerId: string; friendId?: string; username?: string }) =>
    json<{ ok: boolean; message: string }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ ...data, action: 'jopaAdd' }),
    }),

  // Отозвать свою исходящую jopa-заявку
  jopaCancel: (playerId: string, requestId: string) =>
    json<{ ok: boolean }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: 'jopaCancel', requestId }),
    }),

  // Ответ жертвы «Будешь моей жопой?» — ЛЮБОЙ (✓ или ✗): результат один —
  // жертва в списке зовущего + сообщение «Как будто у тебя был выбор...»
  jopaAnswer: (playerId: string, requestId: string) =>
    json<{ ok: boolean; message: string }>('/api/player/friends', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: 'jopaAnswer', requestId }),
    }),

  // Убрать из «Жопы» — ТОЛЬКО god (аккаунт Li): список пожизненный, обычные
  // игроки (включая владельца списка) получить отказ 403. Заголовки x-god-*
  // прикладываются явным headers: (json() не мержит init.headers с базовыми —
  // полностью заменяет, но Content-Type для req.json() и не обязателен).
  godJopaRemove: (playerId: string, friendId: string) =>
    json<{ ok: boolean }>('/api/player/friends', {
      method: 'POST',
      headers: api.godAuthHeaders(),
      body: JSON.stringify({ playerId, action: 'jopaRemove', friendId }),
    }),

  // Чат с другом: последние 100 сообщений (markRead — гасит бейдж непрочитанного).
  chat: (playerId: string, peerId: string, markRead = false) =>
    json<{ messages: ChatMessageDto[]; peer: FriendDto }>(
      `/api/player/chat?playerId=${encodeURIComponent(playerId)}&peerId=${encodeURIComponent(peerId)}${markRead ? '&markRead=1' : ''}`,
    ),

  // Отправить сообщение другу (сервер проверяет взаимную дружбу).
  // replyToId — ответ на конкретное сообщение переписки (цитата в пузыре).
  sendChat: (playerId: string, peerId: string, text: string, replyToId?: string) =>
    json<{ message: ChatMessageDto }>('/api/player/chat', {
      method: 'POST',
      body: JSON.stringify({ playerId, peerId, text, replyToId: replyToId || undefined }),
    }),

  // Правка СВОЕГО отправленного сообщения (сервер ставит штамп editedAt).
  editChat: (playerId: string, messageId: string, text: string) =>
    json<{ message: ChatMessageDto }>('/api/player/chat', {
      method: 'PATCH',
      body: JSON.stringify({ playerId, messageId, text }),
    }),

  // Подтвердить текущую активность ('' — сбросить): сердцебиение хука useActivity
  setActivity: (playerId: string, key: string, label: string) =>
    json<{ ok: boolean }>('/api/player/activity', {
      method: 'POST',
      body: JSON.stringify({ playerId, key, label }),
    }),

  // ─── Панель «знакомы?» (друзья + все игроки) ──────────────────────────────

  // Все игроки сервера: присутствие (онлайн/«был(а) N назад»), свежая активность
  // и флаг «уже в друзьях» — панель делит список на «Друзья» и «Все игроки» сама.
  players: (playerId: string) =>
    json<{ players: PlayerListItem[] }>(`/api/players?playerId=${encodeURIComponent(playerId)}`),

  // Диагностика хранилища: метка среды (песочница/прод). С god-заголовками —
  // полный разбор: путь живой базы, записываемость, зеркала, число игроков.
  storageInfo: () => json<StorageInfo>('/api/system/storage', { headers: api.godAuthHeaders() }),

  // ─── Редактор юнитов (Task 2-a) ───────────────────────────────────────────

  // Список шагов урока юнита (в порядке order сверху вниз)
  getUnitSteps: (unitId: string) => json<{ steps: LessonStepItem[] }>(`/api/units/${unitId}/steps`),

  // Создать шаг урока: { kind, title, subtitle?, body? } — без order ставится последним
  createStep: (unitId: string, data: { kind: LessonStepKind; title: string; subtitle?: string; body?: unknown }) =>
    json<{ step: LessonStepItem }>(`/api/units/${unitId}/steps`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Правка шага: title / subtitle / kind / body (JSON, структура зависит от kind)
  updateStep: (id: string, data: { kind?: LessonStepKind; title?: string; subtitle?: string; body?: unknown }) =>
    json<{ step: LessonStepItem }>(`/api/steps/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Удалить шаг урока
  deleteStep: (id: string) => json<{ ok: boolean }>(`/api/steps/${id}`, { method: 'DELETE' }),

  // Порядок шагов: ids сверху вниз — каждый шаг получит order = индекс в списке
  reorderSteps: (unitId: string, ids: string[]) =>
    json<{ ok: boolean }>(`/api/units/${unitId}/steps/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  // Правка правила грамматики: заголовок, объяснение, примеры [{ text, translation }]
  updateGrammar: (
    id: string,
    data: { title?: string; explanation?: string; examples?: { text: string; translation: string }[] },
  ) =>
    json<{ rule: GrammarItem }>(`/api/grammar/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
}

// ─── Друзья и чат: типы ───────────────────────────────────────────────────────

// Друг в списке друзей (форма ответа GET /api/player/friends)
export interface FriendDto {
  id: string
  name: string
  avatar: string
  online: boolean // lastSeen свежее 3 минут
  lastSeen: string // ISO — «был(а) N назад» клиент считает сам
  activityKey: string // frog | study | duel | broccoli | quiz | ''
  activityLabel: string // напр. «играет в Побег», «учит Юнит 2…»
  activityFresh: boolean // активность подтверждалась менее 15 минут назад
  unread: number // непрочитанные сообщения в чате с этим другом
  jopa?: 'mine' | 'theirs' | null // бейдж «жопа»: он в моём списке / я в его (видят оба)
}

// Заявка в друзья (входящая или исходящая) — игрок + id заявки
export interface FriendRequestDto {
  id: string
  createdAt: string
  player: Omit<FriendDto, 'unread'>
}

// Сообщение чата
export interface ChatMessageDto {
  id: string
  fromId: string
  mine: boolean
  text: string
  createdAt: string
  read: boolean // для своих: доставлено/прочитано
  editedAt: string | null // штамп правки — рядом со временем показываем «изменено»
  replyTo: { id: string; fromId: string; text: string } | null // цитата (reply)
}

// Строка «Все игроки» панели «знакомы?» — статус + флаги и состояние заявки
export interface PlayerListItem extends Omit<FriendDto, 'unread'> {
  isFriend: boolean // уже в списке друзей у этого игрока
  isJopa: boolean // игрок в моём списке «Жопа»
  isTest: boolean // тестовый профиль (god-режим) — помечаем серым чипом
  requestState: 'none' | 'sent' | 'received' // заявка: отправлена мной / пришла от него / нет
}

// Диагностика хранилища (/api/system/storage): базовая часть — всем,
// god-часть — только аккаунту Li (заголовки x-god-user/x-god-pass)
export interface StorageInfo {
  env: 'sandbox' | 'prod'
  serverTime: string
  god?: boolean
  activeDb?: string
  dirWritable?: boolean
  playerCount?: number
  mirrors?: { dir: string; exists: boolean; writable: boolean }[]
  error?: string
}

export function distributionToPayload(distribution: Partial<Record<QuestionTopic, number>>) {
  const payload: Record<string, number> = {}
  for (const [k, v] of Object.entries(distribution)) {
    const n = Math.floor(Number(v) || 0)
    if (n > 0) payload[k] = n
  }
  return payload
}
