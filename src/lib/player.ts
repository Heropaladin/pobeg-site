'use client'

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PromoState } from '@/lib/ranked'
import type { ThemeMode } from '@/lib/theme'

export type { PromoState } from '@/lib/ranked'
export type { ThemeMode } from '@/lib/theme'

export interface Profile {
  id: string
  name: string
  avatar: string
  avatarGen: number // ген серверного аватара: клиент пушит аватар только со свежим геном (см. applyServerStats)
  frame: string // выбранный id рамки ('' — без рамки)
  victoryFx: string // выбранная победная анимация ('' — без)
  xp: number // XP-баланс (кошелёк: ставки и покупки) — зеркалируется с сервера
  totalXp: number // накопленный опыт за всё время — с сервера
  rating: number // старые очки рейтинга (вкладка «Рейтинг» ладдера)
  streak: number
  bestStreak: number
  bestSpeedrun: number
  ownedItems: string[] // купленные предметы (зеркало с сервера)
  duelsPlayed: number
  duelsWon: number
  soloSessions: number
  soloCorrect: number
  soloTotal: number
  studyStreak: number // бипки подряд (дни учёбы без пропусков) — с сервера (эффективный, с обнулением за пропуск)
  studyStreakRaw: number // «сырой» стрик из БД — для god-панели (чтобы не затирать реальный стрик нулём)
  bestStudyStreak: number
  bips: number // всего бипок — с сервера
  lastBips: number // бипки до последней потери («last» в god-панели) — с сервера
  lastStudyDay: string // YYYY-MM-DD последнего учебного дня — индикатор «бипка за сегодня получена?»
  bunsEarned: number // сколько булочек Галлины заработано — с сервера
  unitsCompleted: number // сколько уникальных юнитов пройдено — с сервера
  wordsLearned: number // сколько слов выучено — с сервера
  // ── Рейтинговая система: лиги и дивизионы ──
  rankLeague: number // 0=Бронза 1=Серебро 2=Золото 3=Магическая
  rankDiv: number // 0=IV 1=III 2=II 3=I
  lp: number // очки лиги 0..100
  mmr: number // скрытый Эло-рейтинг
  demotionShield: number
  promo: PromoState | null // активная промо-серия
  frogs?: import('./frog').FrogSummary[] // все лягушки игрока (заполняет /api/player/state)
}

export interface Settings {
  sound: boolean
  msgSound: boolean // звонкое уведомление о новых сообщениях/заявках (отдельно от игровых звуков)
  homeworkSound: boolean // отдельный звук «домашних заданий» (отличается от сообщения)
  themeMode: ThemeMode // тема: «авто» — ночь/день по часам игрока, либо выбор вручную
  speechRate: number
  soloTimer: number // 0 — без таймера
  duelQuestions: number
  duelTime: number
  duelSetup: DuelSetup // последние настройки создания дуэли — не вводить заново
  navButtons: Record<NavButtonId, NavButtonSetting> // кнопки быстрой панели внизу
}

// ── Кнопки быстрой панели задач (нижняя навигация) ──
// Игрок сам решает, какие кнопки держать на панели: в Настройках — галочка
// «показывать», клик по строке — сразу открывает раздел, а через «Редактировать»
// можно переименовать кнопку и поставить свой значок (эмодзи). «Настройки» всегда
// на месте — иначе в панель больше не попасть.
export type NavButtonId = 'duels' | 'broccoli' | 'frog' | 'solo' | 'study' | 'galinki' | 'top' | 'profile' | 'friends' | 'homework' | 'trainers'

export interface NavButtonSetting {
  visible: boolean
  label: string
  icon: string // эмодзи
}

export const DEFAULT_NAV_BUTTONS: Record<NavButtonId, NavButtonSetting> = {
  duels: { visible: true, label: 'Дуэли', icon: '⚔️' },
  broccoli: { visible: true, label: 'броуГалли', icon: '🥕' },
  frog: { visible: true, label: 'Побег', icon: '🐇' },
  solo: { visible: true, label: 'Соло', icon: '⚡' },
  study: { visible: true, label: 'Обучение', icon: '🎓' },
  // «ГалИНКИ» — тренажер слов (SRS-колоды): игральная карта в духе Anki
  galinki: { visible: true, label: 'ГалИНКИ', icon: '🎴' },
  top: { visible: true, label: 'Топ', icon: '🏆' },
  profile: { visible: true, label: 'Профиль', icon: '👤' },
  // «знакомы?» — кнопка панели друзей (лягушка из концепт-арта), стоит справа от Настроек
  friends: { visible: true, label: 'знакомы?', icon: '🐸' },
  // «Домашка» — папка домашних заданий: ученики видят свои работы и ревью
  // преподавателя, учитель (Li) — присланные на проверку работы
  homework: { visible: true, label: 'Домашка', icon: '📒' },
  // «Тренажёры» — времена английского / канна японского (отдельный раздел)
  trainers: { visible: true, label: 'Тренажёры', icon: '⏱️' },
}

// Сохранённые настройки создания дуэли (курс, юниты, кол-во вопросов, время, раскладка, ставка)
export interface DuelSetup {
  courseId: string
  unitIds: string[]
  total: number
  time: number
  dist: Partial<Record<string, number>>
  wager: number
}

// Запись об ошибке для режима «Работа над ошибками»
export interface MistakeEntry {
  qid: string
  prompt: string
  correct: string
  your: string
  topic: string
  at: number
}

// Ошибённый ВОПРОС юнита (тест/перевод в заданиях): попадает в «Работу над
// ошибками» сразу при ошибке. Дедуп по тексту вопроса: 10 одинаковых ошибок —
// одна запись со счётчиком. Уходит после 3 верных ответов подряд (в уроке или
// в тренировке «работы над ошибками») — тогда исчезает и из юнита.
export interface QuizMistakeEntry {
  key: string // нормализованный текст вопроса — уникальный ключ записи
  prompt: string // текст вопроса
  correct: string // правильный ответ (варианты через «|»)
  your: string // последний неверный ответ ученика
  topic: string
  unitId?: string
  unitTitle?: string
  wrongCount: number // сколько раз ошиблись (всего)
  streak: number // верных ответов подряд; 3 → вопрос покидает список
  updatedAt: number
}

// Сколько верных ответов подряд нужно, чтобы ошибённый ВОПРОС покинул список
export const QUIZ_MISTAKE_CLEAR_STREAK = 3

// Нормализованный ключ ошибки вопроса: регистр/пунктуация/пробелы не важны —
// правки формулировки учителем не плодят дубли, а «вопрос 1, ошибённый 10 раз» —
// это ОДНА запись
export function quizMistakeKey(prompt: string): string {
  return prompt
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?…]+$/, '')
}

// Ошибённое СЛОВО из теста слов (Анки-механика): попадает в «Работу над ошибками»
// сразу при ошибке и независимо от того, верно ли отвечен повтор. Слово уходит
// из списка, когда игрок отвечает на него верно 3 раза подряд (в любом тесте).
export interface WordMistakeEntry {
  term: string // слово на изучаемом языке
  translation: string // переводы через «|»
  transcription: string
  example: string
  wrongCount: number // сколько раз ошиблись (всего)
  streak: number // верных ответов подряд; 3 → слово покидает список
  unitId?: string
  unitTitle?: string
  updatedAt: number
}

// Сколько верных ответов подряд нужно, чтобы слово покинуло «работу над ошибками»
export const WORD_MISTAKE_CLEAR_STREAK = 3

// Итог сыгранной дуэли (история матчей в профиле)
export interface MatchHistoryEntry {
  id: string
  at: number
  opponentId: string // id соперника — по нему считаем личные встречи (для старых записей — пусто)
  opponentName: string
  opponentAvatar: string
  myScore: number
  oppScore: number
  won: boolean
  tie: boolean
  forfeit: boolean
  wager: number
  durationSec: number
  totalQuestions: number
  summary: {
    index: number
    prompt: string
    topic: string
    correctAnswer: string
    my: { answer: string; correct: boolean }
    opp: { answer: string; correct: boolean }
  }[]
}

// Личные встречи с одним соперником (head-to-head)
export interface HeadToHead {
  key: string
  opponentId: string
  opponentName: string
  opponentAvatar: string
  wins: number
  losses: number
  ties: number
  lastAt: number
}

function h2hKey(entry: MatchHistoryEntry): string {
  return entry.opponentId || `name:${entry.opponentName}`
}

// Группируем историю матчей по соперникам: сколько побед/поражений/ничьих с каждым
export function rivalsSummary(history: MatchHistoryEntry[]): HeadToHead[] {
  const map = new Map<string, HeadToHead>()
  for (const h of history) {
    const key = h2hKey(h)
    let rec = map.get(key)
    if (!rec) {
      rec = {
        key,
        opponentId: h.opponentId,
        opponentName: h.opponentName,
        opponentAvatar: h.opponentAvatar,
        wins: 0,
        losses: 0,
        ties: 0,
        lastAt: h.at,
      }
      map.set(key, rec)
    }
    if (h.tie) rec.ties += 1
    else if (h.won) rec.wins += 1
    else rec.losses += 1
    rec.lastAt = Math.max(rec.lastAt, h.at)
    if (h.opponentAvatar) rec.opponentAvatar = h.opponentAvatar
    if (h.opponentName) rec.opponentName = h.opponentName
  }
  return [...map.values()].sort((a, b) => b.lastAt - a.lastAt)
}

// Личные встречи с конкретным соперником
export function headToHead(history: MatchHistoryEntry[], opponentId: string, opponentName: string): HeadToHead | null {
  const key = opponentId || `name:${opponentName}`
  return rivalsSummary(history).find((r) => r.key === key) ?? null
}

// Русские окончания: 1 победа, 2 победы, 5 побед
export function pluralRu(n: number, forms: [string, string, string]): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return forms[0]
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1]
  return forms[2]
}

interface PlayerState {
  profile: Profile
  settings: Settings
  history: MatchHistoryEntry[]
  mistakes: MistakeEntry[]
  wordMistakes: WordMistakeEntry[]
  quizMistakes: QuizMistakeEntry[]
  updateProfile: (patch: Partial<Profile>) => void
  updateSettings: (patch: Partial<Settings>) => void
  resetProfileFresh: () => void
  addXp: (n: number) => void
  registerSolo: (correct: number, total: number) => void
  registerDuel: (won: boolean) => void
  resetProgress: () => void
  addHistory: (entry: MatchHistoryEntry) => void
  addMistakes: (entries: MistakeEntry[]) => void
  addWordMistake: (entry: { term: string; translation: string; transcription?: string; example?: string; unitId?: string; unitTitle?: string }) => void
  markWordCorrect: (term: string) => void
  removeWordMistake: (term: string) => void
  // Ошибённый ВОПРОС юнита: дедуп по тексту, 3 верных подряд — вопрос уходит
  addQuizMistake: (entry: { prompt: string; correct: string; your?: string; topic?: string; unitId?: string; unitTitle?: string }) => void
  markQuizCorrect: (prompt: string) => void
  removeQuizMistake: (key: string) => void
  clearMistake: (qid: string) => void
  clearHistory: () => void
}

function makeId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'p-' + Math.random().toString(36).slice(2, 10)
}

const DEFAULT_PROFILE: Profile = {
  id: 'will-be-set-on-client',
  name: 'Игрок',
  avatar: '🦙',
  avatarGen: 0,
  frame: '',
  victoryFx: '',
  xp: 0,
  totalXp: 0,
  rating: 0,
  streak: 0,
  bestStreak: 0,
  bestSpeedrun: 0,
  ownedItems: [],
  duelsPlayed: 0,
  duelsWon: 0,
  soloSessions: 0,
  soloCorrect: 0,
  soloTotal: 0,
  studyStreak: 0,
  studyStreakRaw: 0,
  lastStudyDay: '',
  bestStudyStreak: 0,
  bips: 0,
  lastBips: 0,
  bunsEarned: 0,
  unitsCompleted: 0,
  wordsLearned: 0,
  rankLeague: 0,
  rankDiv: 0,
  lp: 0,
  mmr: 0,
  demotionShield: 0,
  promo: null,
}

const DEFAULT_SETTINGS: Settings = {
  sound: true,
  msgSound: true,
  homeworkSound: true,
  themeMode: 'light', // по умолчанию светлая — так приложение выглядит сейчас
  speechRate: 0.85,
  soloTimer: 25,
  duelQuestions: 20,
  duelTime: 20,
  duelSetup: { courseId: '', unitIds: [], total: 20, time: 20, dist: {}, wager: 0 },
  navButtons: { ...DEFAULT_NAV_BUTTONS },
}

export const AVATARS = ['🦙', '🦜', '🐱', '🐶', '🐼', '🦊', '🐸', '🦁', '🐯', '🐨', '🐷', '🐵', '🦉', '🐙', '🦄', '🐢']

export const usePlayer = create<PlayerState>()(
  persist(
    (set) => ({
      profile: { ...DEFAULT_PROFILE, id: makeId() },
      settings: { ...DEFAULT_SETTINGS },
      history: [],
      mistakes: [],
      wordMistakes: [],
      quizMistakes: [],
      updateProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      addXp: (n) => set((s) => ({ profile: { ...s.profile, xp: Math.max(0, s.profile.xp + n), totalXp: Math.max(0, s.profile.totalXp + n) } })),
      registerSolo: (correct, total) =>
        set((s) => ({
          profile: {
            ...s.profile,
            soloSessions: s.profile.soloSessions + 1,
            soloCorrect: s.profile.soloCorrect + correct,
            soloTotal: s.profile.soloTotal + total,
          },
        })),
      registerDuel: (won) =>
        set((s) => ({
          profile: {
            ...s.profile,
            duelsPlayed: s.profile.duelsPlayed + 1,
            duelsWon: s.profile.duelsWon + (won ? 1 : 0),
          },
        })),
      resetProgress: () =>
        set((s) => ({
          profile: {
            ...DEFAULT_PROFILE,
            id: s.profile.id,
            name: s.profile.name,
            avatar: s.profile.avatar,
            frame: s.profile.frame,
            victoryFx: s.profile.victoryFx,
          },
        })),
      // «Начать с чистого профиля»: НОВЫЙ playerId + пустая статистика. Старый
      // профиль остаётся на сервере (вход по имени и паролю), а устройство
      // отвязывается от него — иначе сервер не даст создать новый аккаунт на
      // профиле, уже привязанном к другому логину. Настройки устройства
      // (звук, таймеры) сохраняем — они к аккаунту не привязаны.
      resetProfileFresh: () =>
        set((s) => ({
          profile: { ...DEFAULT_PROFILE, id: makeId() },
          history: [],
          mistakes: [],
          wordMistakes: [],
          quizMistakes: [],
          settings: s.settings,
        })),
      addHistory: (entry) =>
        set((s) => ({ history: [entry, ...s.history.filter((h) => h.id !== entry.id)].slice(0, 20) })),
      addMistakes: (entries) =>
        set((s) => {
          const byId = new Map(s.mistakes.map((m) => [m.qid, m]))
          for (const e of entries) byId.set(e.qid, e)
          const list = [...byId.values()].sort((a, b) => b.at - a.at).slice(0, 100)
          return { mistakes: list }
        }),
      clearMistake: (qid) => set((s) => ({ mistakes: s.mistakes.filter((m) => m.qid !== qid) })),
      // Ошибённый ВОПРОС юнита: одна запись на уникальный вопрос (дедуп по тексту),
      // счётчик ошибок растёт, стрик верных сбрасывается
      addQuizMistake: (entry) =>
        set((s) => {
          const key = quizMistakeKey(entry.prompt)
          if (!key) return s
          const list = [...s.quizMistakes]
          const idx = list.findIndex((m) => m.key === key)
          if (idx >= 0) {
            const old = list[idx]!
            list[idx] = {
              ...old,
              wrongCount: old.wrongCount + 1,
              streak: 0,
              correct: entry.correct || old.correct,
              your: entry.your ?? old.your,
              unitId: entry.unitId ?? old.unitId,
              unitTitle: entry.unitTitle ?? old.unitTitle,
              updatedAt: Date.now(),
            }
          } else {
            list.push({
              key,
              prompt: entry.prompt.trim(),
              correct: entry.correct,
              your: entry.your ?? '',
              topic: entry.topic ?? '',
              unitId: entry.unitId,
              unitTitle: entry.unitTitle,
              wrongCount: 1,
              streak: 0,
              updatedAt: Date.now(),
            })
          }
          list.sort((a, b) => b.updatedAt - a.updatedAt)
          return { quizMistakes: list.slice(0, 300) }
        }),
      // Верный ответ на вопрос: стрик +1; 3 подряд — вопрос уходит из списка
      markQuizCorrect: (prompt) =>
        set((s) => {
          const key = quizMistakeKey(prompt)
          const idx = s.quizMistakes.findIndex((m) => m.key === key)
          if (idx < 0) return s
          const old = s.quizMistakes[idx]!
          const streak = old.streak + 1
          if (streak >= QUIZ_MISTAKE_CLEAR_STREAK) {
            return { quizMistakes: s.quizMistakes.filter((_, i) => i !== idx) }
          }
          const list = [...s.quizMistakes]
          list[idx] = { ...old, streak, updatedAt: Date.now() }
          return { quizMistakes: list }
        }),
      // Ручное удаление вопроса из «работы над ошибками»
      removeQuizMistake: (key) =>
        set((s) => ({ quizMistakes: s.quizMistakes.filter((m) => m.key !== key) })),
      // Слово ошибено: создаём/освежаем запись «работы над ошибками» (стрик сбрасывается)
      addWordMistake: (entry) =>
        set((s) => {
          const key = entry.term.trim().toLowerCase()
          if (!key) return s
          const list = [...s.wordMistakes]
          const idx = list.findIndex((m) => m.term.trim().toLowerCase() === key)
          if (idx >= 0) {
            const old = list[idx]!
            list[idx] = {
              ...old,
              wrongCount: old.wrongCount + 1,
              streak: 0,
              translation: entry.translation || old.translation,
              transcription: entry.transcription ?? old.transcription,
              example: entry.example ?? old.example,
              unitId: entry.unitId ?? old.unitId,
              unitTitle: entry.unitTitle ?? old.unitTitle,
              updatedAt: Date.now(),
            }
          } else {
            list.push({
              term: entry.term.trim(),
              translation: entry.translation,
              transcription: entry.transcription ?? '',
              example: entry.example ?? '',
              wrongCount: 1,
              streak: 0,
              unitId: entry.unitId,
              unitTitle: entry.unitTitle,
              updatedAt: Date.now(),
            })
          }
          list.sort((a, b) => b.updatedAt - a.updatedAt)
          return { wordMistakes: list.slice(0, 300) }
        }),
      // Верный ответ на слово: стрик +1; 3 подряд — слово уходит из списка навсегда
      markWordCorrect: (term) =>
        set((s) => {
          const key = term.trim().toLowerCase()
          const idx = s.wordMistakes.findIndex((m) => m.term.trim().toLowerCase() === key)
          if (idx < 0) return s
          const old = s.wordMistakes[idx]!
          const streak = old.streak + 1
          if (streak >= WORD_MISTAKE_CLEAR_STREAK) {
            return { wordMistakes: s.wordMistakes.filter((_, i) => i !== idx) }
          }
          const list = [...s.wordMistakes]
          list[idx] = { ...old, streak, updatedAt: Date.now() }
          return { wordMistakes: list }
        }),
      // Ручное удаление слова из «работы над ошибками» (крестик в списке)
      removeWordMistake: (term) =>
        set((s) => ({
          wordMistakes: s.wordMistakes.filter((m) => m.term.trim().toLowerCase() !== term.trim().toLowerCase()),
        })),
      clearHistory: () => set({ history: [] }),
    }),
    {
      name: 'idioma-duels-player',
      // migracja: у старых профилей добавляем новые поля
      merge: (persisted, current) => {
        const p = persisted as Partial<PlayerState> | undefined
        const merged = { ...current, ...(p ?? {}) } as PlayerState
        merged.profile = { ...DEFAULT_PROFILE, ...current.profile, ...(p?.profile ?? {}) }
        merged.settings = { ...DEFAULT_SETTINGS, ...current.settings, ...(p?.settings ?? {}) }
        // вложенный duelSetup: объединяем с дефолтом, чтобы старые записи получили новые поля
        merged.settings.duelSetup = {
          ...DEFAULT_SETTINGS.duelSetup,
          ...(current.settings?.duelSetup ?? {}),
          ...(p?.settings?.duelSetup ?? {}),
        }
        // вложенные кнопки панели задач: у старых записей берём дефолт, у новых —
        // сохранённые видимость/имена/значки (поразкнопочно — чтобы добавление
        // новой кнопки в следующей версии не терялось)
        merged.settings.navButtons = {
          ...DEFAULT_NAV_BUTTONS,
          ...(current.settings?.navButtons ?? {}),
          ...(p?.settings?.navButtons ?? {}),
        }
        merged.history = p?.history ?? []
        merged.mistakes = p?.mistakes ?? []
        merged.wordMistakes = p?.wordMistakes ?? []
        merged.quizMistakes = p?.quizMistakes ?? []
        return merged
      },
    },
  ),
)

// Синхронизация локального профиля с серверным состоянием (XP-кошелёк, ранг, серии)
export interface ServerStats {
  id: string
  name: string
  avatar: string
  avatarGen?: number // ген аватара (undefined — старый сервер без этой колонки)
  xp: number
  totalXp: number
  rating: number
  wins: number
  losses: number
  ties: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  owned: string[]
  studyStreak: number
  bestStudyStreak: number
  bips: number
  lastBips?: number // бипки до последней потери серии («last» в god-панели)
  bunsEarned: number
  unitsCompleted: number
  wordsLearned: number
  rankLeague: number
  rankDiv: number
  lp: number
  mmr: number
  demotionShield: number
  promo: PromoState | null
  promoted?: boolean
  // ── Для клиентского бэкапа/восстановления профиля ──
  lastStudyDay?: string // последний учебный день (UTC YYYY-MM-DD)
  studyStreakRaw?: number // «сырой» стрик из БД (god-панель; бэкап восстанавливает именно его)
  createdAt?: string // когда создана строка на сервере (детект сброса базы)
  unitsDone?: string[] // id пройденных юнитов — восстанавливаются при сбросе базы
  // ── Детект сброса базы (деплой с перезаливкой) ──
  serverNowMs?: number // серверное время ответа — часы бэкапа без перекоса клиентских часов
  rowLastSeenMs?: number // серверный lastSeen строки ДО этого запроса; сильно старше бэкапа — база откатилась
  dbEpoch?: string // «эпоха» базы (DbMeta): сменилась — файл БД перезалили (деплой); только у state/restore
  frogs?: import('./frog').FrogSummary[] // все лягушки игрока (имя, язык, слова)
}

// Прогресс по курсам: сколько юнитов пройдено в каждом (графы профиля)
export interface UnitsProgress {
  total: number
  courses: {
    courseId: string
    name: string
    emoji: string
    done: number
    total: number
  }[]
}

// ── Статистика и история занятий (вкладки «Статистика»/«История» профиля) ──
// ПРИВАТНО: сервер отдаёт только владельцу профиля и god-аккаунту (Li)
export interface StudyStatsDto {
  god?: boolean // ответ получен с god-заголовками (просмотр чужой статистики)
  days: {
    day: string // YYYY-MM-DD (календарь ученика)
    seconds: number // время занятий за день
    attempts: number // завершений уроков
    repeats: number // из них повторов (юнит уже был пройден)
    correct: number
    wrong: number
  }[]
  events: {
    id: string
    day: string
    at: string // ISO
    unitId: string
    unitTitle: string
    courseName: string
    courseEmoji: string
    correct: number
    wrong: number
    percent: number
    repeat: boolean // юнит уже был пройден раньше
    // Разбор ошибок попытки (клик по плашке в «Истории»): что спрашивали,
    // что ответил ученик, что было правильно
    mistakes: { prompt: string; your: string; correct: string }[]
  }[]
  totals: {
    seconds: number // время занятий всего
    attempts: number // всего завершений уроков
    units: number // УНИКАЛЬНЫЕ юниты
    repeats: number // повторы юнитов
    correct: number
    wrong: number
    percent: number | null // процент верных
    avgWrongPerUnit: number | null // средних ошибок на юнит
  }
  unitErrors: {
    unitId: string
    title: string
    courseName: string
    courseEmoji: string
    totalErrors: number
  }[]
}

// Булочка Галлины (DTO с сервера)
export interface BunDto {
  id: string
  index: number // слот склада: 1..4 (за бипки); 1000+ — булочки за соперничество
  source: 'streak' | 'rivalry' // streak — за учебные бипки; rivalry — за 7-дневные циклы дуэлей
  giftText: string
  giftState: 'WISH' | 'RECEIVED'
  unlocked: boolean // получена (стрик дошёл до порога слота; rivalry — всегда true)
  giftUpdatedAt: string | null
  createdAt: string
}

// Публичный профиль другого игрока (просмотр через ладдер)
export interface PublicProfile {
  id: string
  name: string
  avatar: string
  totalXp: number
  xp: number
  rating: number
  wins: number
  losses: number
  ties: number
  duels: number
  streak: number
  bestStreak: number
  bestSpeedrun: number
  studyStreak: number
  bestStudyStreak: number
  bips: number
  lastBips?: number // бипки до последней потери («last» в god-панели)
  bunsEarned: number
  unitsCompleted: number
  wordsLearned: number
  bunsCount: number
  rankLeague: number
  rankDiv: number
  lp: number
  mmr: number
  demotionShield: number
  isTest: boolean // тестовый профиль (god-режим)
  studyStreakRaw: number // «сырой» стрик без учёта пропуска дня (для god-панели)
  /** Последний учебный день игрока (YYYY-MM-DD): чип «⚡1/0» — бипка за сегодня */
  lastStudyDay: string
  promo: PromoState | null
  frogs?: import('./frog').FrogSummary[] // все лягушки игрока (имя, язык, сколько слов скормлено)
  lastSeen: string
  createdAt: string
}

export const BUN_STREAK_AT = 30 // каждые 30 бипок подряд — булочка Галлины
export const BUN_SLOTS = 4 // сколько булочек на складе

// ─── Прогресс к следующей булочке ────────────────────────────────────────────
// Бипки текущего слота: стрик минус порог уже заработанных булочек. Не «стрик % 30»:
// при стрике ровно 30 (булочка ещё не отмечена заработанной) мод давал 0/30.
export function bunSlotProgress(studyStreak: number, bunsEarned: number): number {
  return Math.max(0, Math.min(BUN_STREAK_AT, (Number(studyStreak) || 0) - (Number(bunsEarned) || 0) * BUN_STREAK_AT))
}

// Сколько бипок осталось до следующей булочки (минимум 1 — для подписей)
export function daysToNextBun(studyStreak: number, bunsEarned: number): number {
  return Math.max(1, BUN_STREAK_AT - bunSlotProgress(studyStreak, bunsEarned))
}

// ─── Локальный календарь ученика ────────────────────────────────────────────
// Стрик считается по календарю устройства ученика, а не по UTC сервера: иначе
// занятие утром до 07:00 (при UTC+7) попадает на вчерашний UTC-день — бипка
// не начисляется, а серия «перепрыгивает» и сбрасывается.
export function localDayKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Смещение часового пояса в минутах (new Date().getTimezoneOffset(); UTC+7 = -420)
export function localTzOffset(): number {
  return new Date().getTimezoneOffset()
}

// Склад булочек Галлины: 4 именные булочки, значки в public/buns/
export interface BunKind {
  name: string
  emoji: string
  img: string
}
export const BUN_CATALOG: BunKind[] = [
  { name: 'Пышка-упружка', emoji: '🥯', img: '/buns/bun-1.png' }, // верхняя левая
  { name: 'Сердечная булочка', emoji: '💛', img: '/buns/bun-2.png' }, // верхняя правая
  { name: 'Подтянутая плюшка', emoji: '🎀', img: '/buns/bun-3.png' }, // нижняя левая
  { name: 'Персик в глазури', emoji: '🍑', img: '/buns/bun-4.png' }, // нижняя правая
]

export function bunKind(index: number): BunKind {
  return BUN_CATALOG[index - 1] ?? BUN_CATALOG[BUN_CATALOG.length - 1]
}

// Синхронизация локального профиля с серверным состоянием (XP-кошелёк, ранг, серии).
// Серверная база — единственная правда: локально ничего не «бэкапим» и не
// перезаписываем сервер (localStorage-зеркала устраивали «свою копию профиля
// на каждом устройстве», которая затирала чужие правки при входе).
export function applyServerStats(stats: ServerStats) {
  const s = usePlayer.getState()
  // Чужие статы не применяем никогда: без этой проверки событие из очереди XP
  // другого игрока (общий браузер, смена аккаунта) затирало бы локальный
  // профиль чужим XP/рангом до следующего синка. Серверные статы обязаны
  // соответствовать текущему локальному профилю.
  if (stats.id && s.profile.id && stats.id !== s.profile.id) {
    console.warn('[player] чужие статы отклонены (', stats.id, '≠', s.profile.id, ')')
    return
  }
  // Аватар меняем локально ТОЛЬКО если сервер сменил его удалённо (ген другой):
  // god-панель в чужом устройстве или вход на другом устройстве. Иначе оставляем
  // локальный — пользователь мог только что выбрать аватар, а его пуш ещё в пути.
  const serverGen = Number(stats.avatarGen) || 0
  const localGen = Number(s.profile.avatarGen) || 0
  const avatarPatch = serverGen !== localGen ? { avatar: stats.avatar, avatarGen: serverGen } : undefined
  s.updateProfile({
    ...avatarPatch,
    xp: stats.xp,
    totalXp: stats.totalXp,
    rating: stats.rating,
    streak: stats.streak,
    bestStreak: stats.bestStreak,
    bestSpeedrun: stats.bestSpeedrun,
    ownedItems: stats.owned ?? [],
    studyStreak: stats.studyStreak ?? 0,
    studyStreakRaw: stats.studyStreakRaw ?? 0,
    lastStudyDay: stats.lastStudyDay ?? '',
    bestStudyStreak: stats.bestStudyStreak ?? 0,
    bips: stats.bips ?? 0,
    lastBips: stats.lastBips ?? 0,
    bunsEarned: stats.bunsEarned ?? 0,
    unitsCompleted: stats.unitsCompleted ?? 0,
    wordsLearned: stats.wordsLearned ?? 0,
    rankLeague: stats.rankLeague ?? 0,
    rankDiv: stats.rankDiv ?? 0,
    lp: stats.lp ?? 0,
    mmr: stats.mmr ?? 0,
    demotionShield: stats.demotionShield ?? 0,
    promo: stats.promo ?? null,
    // Лягушки приходят только из /api/player/state: другие эндпоинты их не
    // отдают, и затирать сводку undefined'ом нельзя — поэтому строго по !== undefined.
    ...(stats.frogs !== undefined ? { frogs: stats.frogs } : {}),
  })
}

export function levelFromXp(totalXp: number) {
  const level = Math.floor(totalXp / 500) + 1
  const inLevel = totalXp % 500
  return { level, inLevel, need: 500, progress: inLevel / 500 }
}
