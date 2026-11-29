import type {
  CourseWithUnits,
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
import type { ServerStats, BunDto, PublicProfile, UnitsProgress } from './player'
import type { RivalrySummary } from './server/rivalry'
import type { FrogFeedStatus, FrogStateDto } from './frog'
import { usePlayer, localTzOffset } from './player'
import type { CustomShopAvatar } from './shop'
import {
  captureStatsBackup,
  captureBunsBackup,
  captureBunBackupOne,
  readStatsBackup,
  readBunsBackup,
  readShopAvatarsBackup,
  shouldRestoreStats,
  readMyAvatarBackup,
  captureMyAvatarBackupFromUrl,
  captureMyAvatarBackupFromDataUrl,
} from './stats-backup'
import {
  captureFriendsBackup,
  captureChatBackup,
  captureChatBackupOne,
  readSocialBackup,
} from './social-backup'

// ─── Хук «контент изменился»: после правок курса/юнитов/слов снимаем снапшот ───
// Регистрируется из content-backup.ts (обратный импорт из api.ts создал бы цикл).
let contentChangedHook: (() => void) | null = null
export function setContentChangedHook(fn: () => void): void {
  contentChangedHook = fn
}

// URL-префиксы мутирующих контент-эндпоинтов (после успешного вызова — снапшот)
const CONTENT_MUTATION_RE = /^\/api\/(courses|units|steps|words|grammar|questions|import|content\/restore)/
// Только-чтение POST-эндпоинты, которые не меняют контент
const CONTENT_READONLY_POST = new Set(['/api/questions/by-ids'])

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

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? 'GET'
  // ── God-заголовки для правок контента ──
  // Сервер разрешает править контент (курсы/юниты/слова/вопросы/шаги/аудио)
  // ТОЛЬКО аккаунту владельца (Li): каждый мутирующий запрос несёт учётные
  // данные тихого входа (x-god-user/x-god-pass), сервер сверяет пароль.
  // Для всех остальных игроков правка честно отклоняется 403.
  const isContentMutation = method !== 'GET' && (CONTENT_MUTATION_RE.test(url) || url.startsWith('/api/audio/upload'))
  const godHeaders = isContentMutation ? api.godAuthHeaders() : {}
  const res = await fetch(url, {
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
    ...filterAvatarPush(init),
  })
  if (
    res.ok &&
    method !== 'GET' &&
    CONTENT_MUTATION_RE.test(url) &&
    !CONTENT_READONLY_POST.has(url) &&
    !url.startsWith('/api/content/restore')
  ) {
    // Правка контента прошла — обновляем защитный снапшот (дебаунс внутри хука)
    try {
      contentChangedHook?.()
    } catch {
      // снапшот не критичен
    }
  }
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = {}
  }
  if (!res.ok) {
    const msg = (data as { error?: string })?.error || `Ошибка ${res.status}`
    throw new Error(msg)
  }
  return data as T
}

export const api = {
  getCourses: () => json<{ courses: CourseWithUnits[] }>('/api/courses'),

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
    return data as { url: string }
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
    const out = data as { url: string; size: number; width?: number; height?: number }
    // Сразу бэкапим СВОЮ аватарку: сразу после загрузки файл на сервере точно жив —
    // скачаем копию в localStorage, чтобы пережить деплой (см. playerState)
    try {
      const playerId = usePlayer.getState().profile.id
      if (playerId && out.url) void captureMyAvatarBackupFromUrl(playerId, out.url)
    } catch {
      // бэкап не критичен
    }
    return out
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

  generateQuestions: (config: QuizConfig) =>
    json<GeneratedSet>('/api/questions/generate', { method: 'POST', body: JSON.stringify(config) }),

  exportData: () => json<unknown>('/api/export'),

  importData: (payload: unknown) =>
    json<{ stats: { courses: number; units: number; words: number; grammar: number; questions: number } }>(
      '/api/import',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  // Восстановление контента курсов по постоянным id после сброса базы (деплой)
  restoreContent: (data: { courses: unknown[] }) =>
    json<{ ok: boolean; stats: {
      courses: { created: number; updated: number }
      units: { created: number; updated: number }
      words: { created: number; updated: number; deleted: number }
      grammar: { created: number; updated: number; deleted: number }
      questions: { created: number; updated: number; deleted: number }
    } }>('/api/content/restore', { method: 'POST', body: JSON.stringify(data) }),

  // Восстановление друзей и переписки из localStorage-бэкапа после сброса базы
  socialRestore: (data: {
    playerId: string
    friends?: { friendId: string; createdAt?: string }[]
    messages?: { id?: string; fromId: string; toId: string; text: string; createdAt?: string; editedAt?: string | null }[]
  }) =>
    json<{ ok: boolean; friends: number; messages: number; dbEpoch: string }>(
      '/api/player/social/restore',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // --- игроки, лиги, магазин ---------------------------------------------

  // Загружаем состояние профиля; попутно защищаем его от сброса базы при деплое:
  // если серверная строка пересоздана ПОЗЖЕ предыдущего бэкапа (верный признак
  // деплоя с перезаливкой БД) — восстанавливаем статистику на сервере из бэкапа.
  // Порядок важен: сначала читаем СТАРЫЙ бэкап и решаем, был ли сброс,
  // и только потом обновляем бэкап актуальным ответом сервера.
  playerState: async (player: { id: string; name?: string; avatar?: string }) => {
    const res = await json<{ stats: ServerStats }>('/api/player/state', {
      method: 'POST',
      body: JSON.stringify({ playerId: player.id, name: player.name, avatar: player.avatar }),
    })
    const prevBackup = readStatsBackup()
    // Восстанавливаем только бэкап ЭТОГО профиля: на одном устройстве могут
    // по очереди входить разные аккаунты — чужой бэкап заливать нельзя.
    const isSamePlayer = prevBackup?.stats?.id === player.id
    const needRestore = isSamePlayer && shouldRestoreStats(res.stats)

    if (needRestore && prevBackup) {
      try {
        const restored = await json<{ stats: ServerStats }>('/api/player/restore', {
          method: 'POST',
          body: JSON.stringify({
            playerId: player.id,
            name: player.name,
            avatar: player.avatar,
            savedAt: prevBackup.savedAt,
            savedServerMs: prevBackup.savedServerMs,
            // Эпоха базы на момент бэкапа: сервер сравнит с текущей — смена
            // эпохи однозначно доказывает сброс базы (перезаливку файла БД).
            savedEpoch: prevBackup.dbEpoch ?? '',
            // Свидетельство сброса: каким был серверный lastSeen в ответе state.
            // Сам вызов state уже обновил lastSeen, поэтому сервер обязан доверять
            // этому значению, а не перечитывать строку (она уже «освежена»).
            rowLastSeenMs: res.stats.rowLastSeenMs,
            stats: prevBackup.stats,
            lastStudyDay: prevBackup.lastStudyDay,
            buns: readBunsBackup(player.id),
            shopAvatars: readShopAvatarsBackup(),
            // СВОЯ загруженная аватарка: после сброса базы её файл и строка
            // CustomAvatar пропадали — картинка по url не открывалась
            myAvatar: readMyAvatarBackup(player.id),
          }),
        })
        captureStatsBackup(restored.stats)
        return restored
      } catch {
        // Восстановить не удалось (например, сервер отдаёт 500 сразу после деплоя).
        // НЕ перезаписываем бэкап пустым серверным состоянием — попробуем снова
        // при следующем вызове, иначе бэкап «самоуничтожится» и прогресс пропадёт.
        return res
      }
    }

    captureStatsBackup(res.stats)
    // Своя загруженная аватарка (url из /avatars/custom/): держим base64-копию
    // в localStorage — после сброса базы restore вернёт файл и строку на сервер
    if (typeof res.stats.avatar === 'string' && res.stats.avatar.startsWith('/avatars/custom/')) {
      void captureMyAvatarBackupFromUrl(player.id, res.stats.avatar)
    }
    return res
  },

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

  // Текущая «эпоха» базы: сменилась — база пересоздавалась (деплой),
  // и «Мои списки» надо восстановить из localStorage-бэкапа.
  getDbEpoch: () => json<{ epoch: string }>('/api/db-epoch'),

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

  // Публичный профиль игрока (для просмотра через ладдер)
  getPlayerProfile: (playerId: string) =>
    json<{ profile: PublicProfile; buns: BunDto[] }>(`/api/player/profile?id=${encodeURIComponent(playerId)}`),

  // Булочки Галлины игрока (заодно обновляем бэкап желаний — защита от сброса базы)
  getBuns: async (playerId: string) => {
    const res = await json<{ buns: BunDto[] }>(`/api/player/buns?playerId=${encodeURIComponent(playerId)}`)
    captureBunsBackup(playerId, res.buns.map((b) => ({ index: b.index, giftText: b.giftText, giftState: b.giftState })))
    return res
  },

  // Обменять булочку на подарок: вписать/изменить желание или отметить «уже получил».
  // Успешная правка сразу попадает в бэкап желаний — правка, сделанная прямо перед
  // деплоем, не потеряется до ближайшего GET /api/player/buns.
  updateBun: async (data: { playerId: string; bunId: string; giftText?: string; giftState?: 'WISH' | 'RECEIVED' }) => {
    const res = await json<{ bun: BunDto }>('/api/player/buns', { method: 'PATCH', body: JSON.stringify(data) })
    try {
      captureBunBackupOne(data.playerId, { index: res.bun.index, giftText: res.bun.giftText, giftState: res.bun.giftState })
    } catch {
      // бэкап не критичен
    }
    return res
  },

  // Соперничество в дуэлях: дневной счёт с каждым соперником, желанные бипки, булочки.
  // Булочки за соперничество (индексы 1000+) тоже попадают в бэкап желаний:
  // раньше их желания при деплое терялись навсегда.
  getRivalry: async (playerId: string) => {
    const res = await json<RivalrySummary>(`/api/player/rivalry?playerId=${encodeURIComponent(playerId)}`)
    try {
      captureBunsBackup(playerId, res.rivalryBuns.map((b) => ({ index: b.index, giftText: b.giftText, giftState: b.giftState })))
    } catch {
      // бэкап не критичен
    }
    return res
  },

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
  // аватар (god смена чужого аватара: сервер инкрементирует ген, устройство игрока не перетрёт)
  godEdit: (data: {
    playerId: string
    xp?: number
    totalXp?: number
    bips?: number
    studyStreak?: number
    bestStudyStreak?: number
    isTest?: boolean
    removeItem?: string
    avatar?: string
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
  godFrogState: (targetPlayerId: string) =>
    json<{ state: FrogStateDto | null }>(`/api/frog/god?playerId=${encodeURIComponent(targetPlayerId)}`, {
      headers: api.godAuthHeaders(),
    }),

  // God-действие с чужой лягушкой: rename (имя) / unlock (снять дневной лимит) / lock
  godFrogAction: (data: { targetPlayerId: string; action: 'rename' | 'unlock' | 'lock'; frogName?: string }) =>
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
  // backup — снапшот лягушки с устройства: при пересоздании базы сервер
  // восстановит лягушку по нему (имя, словарь забега, рекорды).
  getFrogState: (data: { playerId: string; name?: string; avatar?: string; tzOffset: number; backup?: unknown }) =>
    json<{ state: FrogStateDto; rollover: { kind: 'none' | 'escaped' | 'died' }; stats: ServerStats }>('/api/frog/state', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Новый забег: выбор имени (после смерти — рестарт забега).
  // force: true — бросить живую лягушку и завести новую (забег завершится как смерть).
  createFrogRun: (data: { playerId: string; frogName: string; tzOffset: number; name?: string; avatar?: string; force?: boolean }) =>
    json<{ state: FrogStateDto; stats: ServerStats }>('/api/frog/create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Скормить пару слов: сервер проверяет существование (LLM+кэш) и начисляет +2 XP.
  // Подсказка перевода не выдаётся — игрок вспоминает его сам.
  feedFrog: (data: { playerId: string; ru: string; en: string; tzOffset: number; name?: string; avatar?: string }) =>
    json<{ status: FrogFeedStatus; message: string; state: FrogStateDto | null; stats: ServerStats | null }>(
      '/api/frog/feed',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // Обряд воскрешения погибшей лягушки: start / answer / cancel.
  // Слова погибшего забега предлагаются по одному вразнобой; верный ответ спасает
  // слово, ошибка сжигает его навсегда. Очередь пуста — лягушка воскрешается.
  frogRitual: (data: { playerId: string; action: 'start' | 'answer' | 'cancel'; answer?: string; tzOffset: number; name?: string; avatar?: string }) =>
    json<{ status: import('./frog').FrogRitualStatus; message: string; state: FrogStateDto | null; stats: ServerStats | null }>(
      '/api/frog/ritual',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  // ─── Друзья, заявки и чат ─────────────────────────────────────────────────

  // Список друзей + заявки + непрочитанные. Дружба появляется ТОЛЬКО после
  // принятия заявки (обе стороны должны подтвердить).
  // «был(а) N назад» клиент считает сам из lastSeen — текст с сервера не гоняем.
  // Каждый ответ снимает соц-бэкап (друзья) — переживает сброс базы при деплое.
  friends: async (playerId: string) => {
    const res = await json<{
      friends: FriendDto[]
      friendCount: number
      // НЕ-друзья с непрочитанными сообщениями: писать можно любому игроку,
      // так что непрочитанное может прийти и не от друга (для «динь-дона»)
      others: FriendDto[]
      incoming: FriendRequestDto[]
      outgoing: FriendRequestDto[]
      dbEpoch?: string
    }>(`/api/player/friends?playerId=${encodeURIComponent(playerId)}`)
    try {
      captureFriendsBackup(playerId, res.friends, String(res.dbEpoch ?? ''))
    } catch {
      // бэкап не критичен
    }
    return res
  },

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

  // Чат с другом: последние 100 сообщений (markRead — гасит бейдж непрочитанного).
  // Каждый ответ снимает соц-бэкап переписки — сообщения переживают деплой.
  chat: async (playerId: string, peerId: string, markRead = false) => {
    const res = await json<{ messages: ChatMessageDto[]; peer: FriendDto; dbEpoch?: string }>(
      `/api/player/chat?playerId=${encodeURIComponent(playerId)}&peerId=${encodeURIComponent(peerId)}${markRead ? '&markRead=1' : ''}`,
    )
    try {
      captureChatBackup(playerId, peerId, res.messages, String(res.dbEpoch ?? ''))
    } catch {
      // бэкап не критичен
    }
    return res
  },

  // Отправить сообщение другу (сервер проверяет взаимную дружбу).
  // replyToId — ответ на конкретное сообщение переписки (цитата в пузыре).
  // Успех сразу попадает в соц-бэкап: сообщение, отправленное прямо перед
  // деплоем, не потеряется до ближайшего GET чата.
  sendChat: async (playerId: string, peerId: string, text: string, replyToId?: string) => {
    const res = await json<{ message: ChatMessageDto }>('/api/player/chat', {
      method: 'POST',
      body: JSON.stringify({ playerId, peerId, text, replyToId: replyToId || undefined }),
    })
    try {
      captureChatBackupOne(playerId, peerId, res.message)
    } catch {
      // бэкап не критичен
    }
    return res
  },

  // Правка СВОЕГО отправленного сообщения (сервер ставит штамп editedAt).
  // Отредактированный текст тоже сразу в соц-бэкап.
  editChat: async (playerId: string, messageId: string, text: string) => {
    const res = await json<{ message: ChatMessageDto }>('/api/player/chat', {
      method: 'PATCH',
      body: JSON.stringify({ playerId, messageId, text }),
    })
    try {
      // peerId ищем в соц-бэкапе: чаты лежат по собеседнику, а в ответе PATCH
      // сервер ид собеседника не отдаёт
      const bak = readSocialBackup(playerId)
      let peerId = ''
      if (bak) {
        for (const [pid, list] of Object.entries(bak.chats)) {
          if (list.some((m) => m.id === messageId)) {
            peerId = pid
            break
          }
        }
      }
      if (peerId) captureChatBackupOne(playerId, peerId, res.message)
    } catch {
      // бэкап не критичен
    }
    return res
  },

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
