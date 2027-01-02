'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { BottomNav, type Tab } from './bottom-nav'
import { SoloView, type SoloPreset } from './solo-view'
import { StudyView } from './study-view'
import { DecksView } from './decks-view'
import { TrainersView } from './trainers-view'
import { DuelView } from './duel-view'
import { BroccoliView } from './broccoli-view'
import { FrogView } from './frog-view'
import { ProfileView } from './profile-view'
import { LeaderboardView } from './leaderboard-view'
import { SettingsView } from './settings-view'
import { FriendsPanel, useFriendsBadge } from './friends-panel'
import { HomeworkView } from './homework-view'
import { GameLogo } from './game-logo'
import { DictionaryView } from './dictionary-view'
import { warmUpVoices } from '@/lib/speech'
import { attachAudioUnlock } from '@/lib/audio-unlock'
import { useMounted } from '@/lib/use-mounted'
import { usePlayer, applyServerStats, localDayKey, localTzOffset } from '@/lib/player'
import { useFrogStatusPoll } from '@/lib/frog-status'
import { flushStudyDayQueue } from '@/lib/study-day-queue'
import { initXpSync } from '@/lib/xp-sync'
import { initUserActivityTracking, isUserActive } from '@/lib/user-activity'
import { useHomeworkBadge } from '@/lib/homework-badge'
import { useBugReportsBadge } from '@/lib/bug-reports-badge'
import { XpSyncBanner } from './xp-sync-banner'
import { BugReportButton } from './bug-report'
import { resetBugContext } from '@/lib/bug-context'
import { api } from '@/lib/api'
import { isGodAccount } from '@/lib/god-mode'
import {
  dismissAuthGate,
  isAuthGateDismissed,
  syncAccountOnLaunch,
  useAuthState,
} from '@/lib/account'
import { AuthScreen } from './auth-screen'
import { useToast } from '@/hooks/use-toast'
import { Loader2, Mail } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { applyTheme, effectiveThemeOf } from '@/lib/theme'

// Корневой SPA-компонент: вкладки Дуэли / броуГалли / Соло / Обучение / ГалИНКИ / Топ / Профиль / Настройки
export default function App() {
  const mounted = useMounted()
  // Вкладка вычисляется из URL один раз при инициализации: useSearchParams
  // даёт одинаковый результат на сервере и клиенте — без расслоения гидратации.
  // Приглашение по ссылке (?duel=КОД или ?broccoli=КОД) сразу открывает нужную вкладку.
  const searchParams = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => {
    if (searchParams.get('duel')) return 'duels'
    if (searchParams.get('broccoli')) return 'broccoli'
    if (searchParams.get('frog')) return 'frog'
    return 'study'
  })
  // Актуальная вкладка для сердцебиения занятий: ref, чтобы интервал не
  // пересоздавался на каждую смену вкладки
  const tabRef = useRef<Tab>(tab)
  tabRef.current = tab
  const [courseId, setCourseId] = useState<string | null>(null)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [soloPreset, setSoloPreset] = useState<SoloPreset | null>(null)
  const [duelBusy, setDuelBusy] = useState(false)
  const [broccoliBusy, setBroccoliBusy] = useState(false)
  // Автоматический вход в аккаунт: до его завершения вкладки не рендерим,
  // чтобы дуэли/профиль обращались к серверу уже с правильным playerId.
  const [accountReady, setAccountReady] = useState(false)
  // Экран входа/регистрации при первом запуске (пока игрок не выбрал «Играть без аккаунта»)
  const auth = useAuthState((s) => s.auth)
  const authChecked = useAuthState((s) => s.checked)
  const [gateDismissed, setGateDismissed] = useState(false)
  // Диалог входа/регистрации, открываемый из Профиля
  const [authDialog, setAuthDialog] = useState<{ open: boolean; mode: 'create' | 'login' }>({
    open: false,
    mode: 'create',
  })
  // Одноразовое системное сообщение игроку (DbMeta «sysmsg:<id>»): забираем при
  // запуске, показываем диалогом, подтверждаем показ — сервер удаляет ключ
  const [sysMessage, setSysMessage] = useState<string | null>(null)
  const { toast } = useToast()
  // ── Панель «знакомы?» (друзья + все игроки) и бейджи на пилюле ──
  const [friendsOpen, setFriendsOpen] = useState(false)
  // Страница «Словарь курса» (god): центральное хранилище слов и их MP3.
  // Открывается из Настроек (событие galina:open-dictionary) поверх всего интерфейса.
  const [dictionaryOpen, setDictionaryOpen] = useState(false)
  // Клик по уведомлению «новое сообщение»: открыть диалог с этим другом
  const [chatTarget, setChatTarget] = useState<string | null>(null)
  const profileId = usePlayer((s) => s.profile.id)
  // Глобальный полл (15с): лампочка онлайна друзей, входящие заявки (тост + бейдж),
  // непрочитанные чаты — всё в одном ответе /api/player/friends
  const friendsBadge = useFriendsBadge(profileId)
  // Бейдж «Домашки» (15с): учитель — работы, ждущие проверки; ученик — новые
  // ревью. Звук уведомления — при заходе, если работы ждут, и при новых в онлайне
  const homeworkBadge = useHomeworkBadge(profileId)
  const homeworkBadgeCount = homeworkBadge.isTeacher ? homeworkBadge.pendingTeacher : homeworkBadge.newStudent
  // Бейдж «Баг-репорты» (30с): только у учителя (god-аккаунт Li). Красный бейдж на
  // значке «Настройки» + тост/звук — репорты учеников больше не лежат незамеченными
  const isTeacherAccount = isGodAccount(auth?.username)
  const bugReportsCount = useBugReportsBadge(isTeacherAccount)

  // Значок «Побега» на панели задач живой (таймер/сытая жаба/надгробие): глобальный полл статуса
  useFrogStatusPoll()

  // Системное сообщение: после готовности аккаунта забираем непрочитанное и показываем.
  // Кнопка «Понятно» подтверждает показ на сервере — на следующий вход не повторится.
  useEffect(() => {
    if (!mounted || !accountReady) return
    let alive = true
    const p = usePlayer.getState().profile
    api
      .getSystemMessage(p.id)
      .then((res) => {
        if (alive && res.message) setSysMessage(res.message)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [mounted, accountReady])

  const dismissSysMessage = useCallback(() => {
    const p = usePlayer.getState().profile
    setSysMessage(null)
    void api.ackSystemMessage(p.id).catch(() => undefined)
  }, [])

  // ── Тема (светлая / тёмная / авто «ночь-день») ──
  // В авто-режиме тема следует за локальными часами игрока: проверяем каждые
  // 30 секунд и при возврате на вкладку (ночь 21:00–08:00 — тёмная).
  const themeMode = usePlayer((s) => s.settings.themeMode)
  useEffect(() => {
    const reapply = () => applyTheme(effectiveThemeOf(themeMode))
    reapply()
    if (themeMode !== 'auto') return
    const timer = window.setInterval(reapply, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') reapply()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [themeMode])

  // Контекст баг-репорта: смена вкладки сбрасывает уточнения и ставит экран.
  // Внутри вкладок урок/соло уточняют контекст (юнит/задание/вопрос сами)
  useEffect(() => {
    resetBugContext(TAB_TITLES[tab] ?? tab)
  }, [tab])

  useEffect(() => {
    warmUpVoices()
    // Первый тап где угодно в приложении разблокирует звук на iPhone/iPad:
    // без этого iOS молчит на автопроигрывании аудирования и фолбэках синтеза
    attachAudioUnlock()
  }, [])

  // Движок доставки XP/бипок: ретраи раз в секунду, плашка статуса синхронизации
  useEffect(() => {
    initXpSync()
  }, [])

  // God-режим включается ВРУЧНУЮ через меню кнопки баг-репорта («🐞» → GOD MODE):
  // автовключение при входе под Li убрано — теперь владелец сам решает, когда
  // инструмент правки активен (переключатель из «Настроек» тоже убран).

  useEffect(() => {
    if (!mounted) return
    let alive = true
    void (async () => {
      try {
        const sync = await syncAccountOnLaunch()
        if (alive && sync?.recovered) {
          toast({
            title: 'Аккаунт восстановлен',
            description: `Профиль «${sync.username}» снова закреплён за устройством, прогресс возвращён.`,
          })
        }
        if (alive && sync?.deleted) {
          toast({
            title: 'Аккаунт удалён',
            description: `Профиль «${sync.username}» удалён с сервера — играем без аккаунта. Новый можно создать в Профиле или Настройках.`,
          })
        }
        if (alive && sync?.stalePassword) {
          // Сохранённый пароль сервер отклонил (сменили на другом устройстве?).
          // Разлогинили честно — иначе игрок «в аккаунте», а god-режим и вход не работают.
          toast({
            title: 'Нужен повторный вход',
            description: `Пароль аккаунта «${sync.username}» не подошёл. Войдите заново в Настройках → Аккаунт, иначе god-режим тоже не сработает.`,
          })
        }
      } catch {
        // авто-вход не критичен — работаем как гость
      } finally {
        if (alive) {
          useAuthState.getState().refresh()
          setGateDismissed(isAuthGateDismissed())
          setAccountReady(true)
        }
      }
      // Бипки, не долетевшие до сервера в прошлые сессии (сбой сети/деплоя):
      // дОтправляем сразу после входа — серия бипок не теряется
      if (!alive) return
      const res = await flushStudyDayQueue((streak) => {
        if (!alive) return
        toast({
          title: '⚡ Бипка догружена',
          description: `Отметка учебного дня сохранена на сервере. Бипок: ${streak}.`,
        })
      })
      if (alive && res.left > 0) {
        toast({
          title: '⚡ Бипки ждут отправки',
          description: `Сервер недоступен: ${res.left} отметок сохранены и догрузятся автоматически.`,
        })
      }
    })()
    return () => {
      alive = false
    }
  }, [mounted, toast])

  // ── Живой синк статистики ──
  // Пока вкладка открыта, раз в 2 минуты: обновляем профиль с сервера (XP,
  // бипки, ранг, «заходил…» в ладдере) и дОтправляем накопленные бипки.
  // Только при видимой вкладке и вне активной дуэли/броуГалли — чтобы не
  // мешать игре; сбои тихие (следующий тик повторит).
  useEffect(() => {
    if (!mounted || !accountReady) return
    let alive = true
    const syncOnce = async () => {
      if (!alive) return
      if (document.visibilityState !== 'visible') return
      try {
        const p = usePlayer.getState().profile
        const res = await api.playerState({ id: p.id, name: p.name, avatar: p.avatar })
        if (!alive) return
        applyServerStats(res.stats)
      } catch {
        // сеть моргнула — повторим на следующем тике
      }
      await flushStudyDayQueue((streak) => {
        if (!alive) return
        toast({
          title: '⚡ Бипка догружена',
          description: `Отметка учебного дня сохранена на сервере. Бипок: ${streak}.`,
        })
      })
    }
    void syncOnce()
    const timer = window.setInterval(() => void syncOnce(), 120_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncOnce()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [mounted, accountReady, toast])

  // ── Сердцебиение занятий (вкладка «Статистика» профиля) ──
  // ВРЕМЯ ИДЁТ ТОЛЬКО КОГДА ЧЕЛОВЕК ЗАНИМАЕТСЯ (запрос учителя: «сидел в
  // приложении 4.5 часа — всё по нулям… после минуты без активности таймер
  // перестает мотать»):
  //  • считаются только учебные вкладки (Обучение/Соло/Тренажёры/ГалИНКИ/
  //    Домашка/Побег) — профиль/настройки/топ занятием не считаются;
  //  • тик раз в 20 секунд: +20 сек — только если вкладка видима И за последние
  //    60 секунд была реальная активность (клик/клавиши/скролл/тач).
  //    Открыл юнит и сидит АФК — время не идёт; пошевелился — продолжается.
  // Сбои тихие: минута пропущена — не страшно, следующие тики продолжат счёт.
  useEffect(() => {
    if (!mounted || !accountReady) return
    initUserActivityTracking()
    const STUDY_TABS = new Set(['study', 'solo', 'trainers', 'galinki', 'homework', 'frog'])
    const TICK = 20
    const beat = () => {
      if (document.visibilityState !== 'visible') return
      if (!STUDY_TABS.has(tabRef.current)) return
      if (!isUserActive(60)) return // минута без активности — таймер стоит
      const p = usePlayer.getState().profile
      if (!p.id) return
      void api
        .sendStudyHeartbeat({ playerId: p.id, day: localDayKey(), seconds: TICK })
        .catch(() => undefined)
    }
    const timer = window.setInterval(beat, TICK * 1000)
    return () => window.clearInterval(timer)
  }, [mounted, accountReady])

  // Примечание: раньше здесь был набор «восстановлений» из localStorage-бэкапов
  // (контент, друзья, чаты, списки броуГалли) — каждая копия приложения
  // перезаписывала сервер своими данными, отсюда дубли юнитов и «свои профили»
  // на каждом устройстве. Теперь серверная база — единственная правда, её
  // целость охраняют снапшоты и бутстрап на сервере (см. src/lib/server/db-persistence.ts).

  const handleTabChange = useCallback(
    (next: Tab) => {
      if (duelBusy && next !== 'duels') {
        toast({
          title: 'Идёт дуэль!',
          description: 'Завершите её или нажмите «выйти» в шапке дуэли.',
        })
        return
      }
      if (broccoliBusy && next !== 'broccoli') {
        toast({
          title: 'Идёт игра «броуГалли»!',
          description: 'Завершите игру или выйдите в меню мини-игры.',
        })
        return
      }
      setTab(next)
    },
    [duelBusy, broccoliBusy, toast],
  )

  const startUnitPractice = useCallback((cid: string, uid: string) => {
    setSoloPreset({ courseId: cid, unitIds: [uid], key: Date.now() })
    setTab('solo')
  }, [])

  const onDuelBusyChange = useCallback((busy: boolean) => setDuelBusy(busy), [])
  const onBroccoliBusyChange = useCallback((busy: boolean) => setBroccoliBusy(busy), [])

  // «Играть без аккаунта»: больше не показываем гейт при запуске,
  // вход/регистрация остаются в Профиле и Настройках
  const skipAuthGate = useCallback(() => {
    dismissAuthGate()
    setGateDismissed(true)
  }, [])

  const openAuthDialog = useCallback((mode: 'create' | 'login') => {
    setAuthDialog({ open: true, mode })
  }, [])

  // «В меню» с экрана смерти «Побега от Оли» — возврат на вкладку «Обучение»
  const exitFrogToMenu = useCallback(() => handleTabChange('study'), [handleTabChange])

  // Обновить бейджи пилюли после действий в панели друзей (приняли/отклонили заявку и т.п.)
  const refreshFriendsBadge = useCallback(() => {
    window.dispatchEvent(new CustomEvent('galina:friends-badge-refresh'))
  }, [])

  // Клик по уведомлению: «заявка в друзья» → панель «знакомы?»,
  // «новое сообщение» → сразу диалог с автором (FriendsPanel по chatWithPeerId)
  useEffect(() => {
    const onOpenFriends = () => setFriendsOpen(true)
    const onOpenChat = (e: Event) => {
      const peerId = (e as CustomEvent<{ peerId?: string }>).detail?.peerId
      if (!peerId) return
      setChatTarget(peerId)
      setFriendsOpen(true)
    }
    const onOpenDictionary = () => setDictionaryOpen(true)
    window.addEventListener('galina:open-friends', onOpenFriends)
    window.addEventListener('galina:open-friends-chat', onOpenChat)
    window.addEventListener('galina:open-dictionary', onOpenDictionary)
    return () => {
      window.removeEventListener('galina:open-friends', onOpenFriends)
      window.removeEventListener('galina:open-friends-chat', onOpenChat)
      window.removeEventListener('galina:open-dictionary', onOpenDictionary)
    }
  }, [])

  // Во время матча/лобби мини-игры прячем нижнюю навигацию: игровое окно крупнее,
  // а случайные тапы по вкладкам всё равно заблокированы гейтом
  const hideNav = duelBusy || broccoliBusy

  // Первый запуск без аккаунта: предлагаем зарегистрироваться или войти.
  // После «Играть без аккаунта» гейт больше не показывается.
  const showAuthGate = mounted && accountReady && authChecked && !auth && !gateDismissed

  return (
    <div className="app-shell-bg flex min-h-screen flex-col">
      {/* pb-32: контент обязан прокручиваться ЦЕЛИКОМ выше панели задач —
          раньше при pb-24 последняя строка страницы («знакомы?» в настройках)
          навсегда оставалась наполовину видна как «полоса» над/за навбаром */}
      <main className={`flex-1 ${hideNav ? 'pb-4' : 'pb-32'} pt-5`}>
        {!mounted || !accountReady ? (
          <div className="grid place-items-center py-24 text-teal-500">
            <div className="text-center">
              <GameLogo size={64} className="mx-auto mb-3 rounded-3xl shadow-lg" />
              <div className="flex items-center justify-center gap-2 font-black text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Битва за булочки Галлины…
              </div>
            </div>
          </div>
        ) : showAuthGate ? (
          <AuthScreen variant="gate" onSkip={skipAuthGate} />
        ) : (
          <>
            {tab === 'study' && (
              <StudyView
                courseId={courseId}
                setCourseId={setCourseId}
                unitId={unitId}
                setUnitId={setUnitId}
                onStartPractice={startUnitPractice}
              />
            )}
            {tab === 'galinki' && <DecksView />}
            {tab === 'trainers' && <TrainersView />}
            {tab === 'homework' && <HomeworkView />}
            {tab === 'solo' && <SoloView preset={soloPreset} onPresetConsumed={() => setSoloPreset(null)} />}
            {tab === 'duels' && <DuelView onBusyChange={onDuelBusyChange} />}
            {tab === 'broccoli' && <BroccoliView onBusyChange={onBroccoliBusyChange} />}
            {tab === 'frog' && <FrogView onExitMenu={exitFrogToMenu} />}
            {tab === 'profile' && <ProfileView onOpenAuth={openAuthDialog} />}
            {tab === 'top' && <LeaderboardView />}
            {tab === 'settings' && (
              <SettingsView onNavigate={handleTabChange} onOpenFriends={() => setFriendsOpen(true)} />
            )}
          </>
        )}
      </main>
      {!hideNav && !showAuthGate && (
        <BottomNav
          active={tab}
          onTabChange={handleTabChange}
          // Повторный клик по пилюле «знакомы?» закрывает панель (toggle),
          // клики по уведомлениям/настройкам — только открывают (см. ниже)
          onToggleFriends={() => setFriendsOpen((o) => !o)}
          friendsOpen={friendsOpen}
          friendsOnline={friendsBadge.online}
          friendRequests={friendsBadge.requests}
          jopaOnline={friendsBadge.jopaOnline}
          homeworkBadge={homeworkBadgeCount}
          bugReportsBadge={bugReportsCount}
        />
      )}
      {/* Панель «знакомы?» — плавающая над панелью задач (кроме режима игры во весь экран) */}
      {!hideNav && !showAuthGate && (
        <FriendsPanel
          open={friendsOpen}
          onClose={() => {
            setFriendsOpen(false)
            setChatTarget(null)
          }}
          onBadgeRefresh={refreshFriendsBadge}
          chatWithPeerId={chatTarget}
          onChatHandled={() => setChatTarget(null)}
        />
      )}
      <AuthScreen
        variant="dialog"
        open={authDialog.open}
        initialMode={authDialog.mode}
        onOpenChange={(open) => setAuthDialog((s) => ({ ...s, open }))}
      />
      {/* Страница «Словарь курса» (god): слова и MP3 в одном месте, переиспользуются в уроках */}
      {mounted && dictionaryOpen && <DictionaryView onClose={() => setDictionaryOpen(false)} />}
      {/* Плашка «Отправляем прогресс… / Нет связи — повтор отправки… / Доставлено»: */}
      {/* честный статус доставки XP и бипок вместо молчаливых потерь */}
      {mounted && !showAuthGate && <XpSyncBanner lifted={hideNav} />}
      {/* Быстрая кнопка баг-репорта: доступна на любом экране, без отрыва от урока */}
      {mounted && !showAuthGate && <BugReportButton lifted={hideNav} />}
      {/* Одноразовое системное сообщение игроку (например возврат бипок) */}
      {sysMessage !== null && (
        <AlertDialog open>
          <AlertDialogContent className="max-w-sm rounded-3xl">
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-500">
                  <Mail className="h-5 w-5" aria-hidden />
                </span>
                Сообщение
              </AlertDialogTitle>
              <AlertDialogDescription className="whitespace-pre-line text-sm font-semibold text-gray-600">
                {sysMessage}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction onClick={dismissSysMessage} className="rounded-full bg-amber-500 font-black text-white hover:bg-amber-600">
                Понятно
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}

// Подписи вкладок для контекста баг-репорта (что видит учитель в репорте)
const TAB_TITLES: Record<string, string> = {
  duels: 'Дуэли',
  broccoli: 'броуГалли',
  frog: 'Побег',
  solo: 'Соло',
  study: 'Обучение',
  galinki: 'ГалИНКИ',
  homework: 'Домашка',
  trainers: 'Тренажёры',
  top: 'Топ',
  profile: 'Профиль',
  settings: 'Настройки',
}
