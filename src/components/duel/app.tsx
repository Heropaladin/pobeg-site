'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { BottomNav, type Tab } from './bottom-nav'
import { SoloView, type SoloPreset } from './solo-view'
import { StudyView } from './study-view'
import { DuelView } from './duel-view'
import { BroccoliView } from './broccoli-view'
import { FrogView } from './frog-view'
import { ProfileView } from './profile-view'
import { LeaderboardView } from './leaderboard-view'
import { SettingsView } from './settings-view'
import { FriendsPanel, useFriendsBadge } from './friends-panel'
import { GameLogo } from './game-logo'
import { warmUpVoices } from '@/lib/speech'
import { useMounted } from '@/lib/use-mounted'
import { usePlayer, applyServerStats } from '@/lib/player'
import { useFrogStatusPoll } from '@/lib/frog-status'
import { restoreBroccoliLists } from '@/lib/broccoli-backup'
import { restoreContent } from '@/lib/content-backup'
import { restoreSocial } from '@/lib/social-backup'
import { flushStudyDayQueue } from '@/lib/study-day-queue'
import { api } from '@/lib/api'
import { syncGodAutoEnable } from '@/lib/god-mode'
import {
  dismissAuthGate,
  isAuthGateDismissed,
  syncAccountOnLaunch,
  useAuthState,
} from '@/lib/account'
import { AuthScreen } from './auth-screen'
import { useToast } from '@/hooks/use-toast'
import { Loader2 } from 'lucide-react'

// Корневой SPA-компонент: вкладки Дуэли / броуГалли / Соло / Обучение / Топ / Профиль / Настройки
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
  const { toast } = useToast()
  // ── Панель «знакомы?» (друзья + все игроки) и бейджи на пилюле ──
  const [friendsOpen, setFriendsOpen] = useState(false)
  // Клик по уведомлению «новое сообщение»: открыть диалог с этим другом
  const [chatTarget, setChatTarget] = useState<string | null>(null)
  const profileId = usePlayer((s) => s.profile.id)
  // Глобальный полл (15с): лампочка онлайна друзей, входящие заявки (тост + бейдж),
  // непрочитанные чаты — всё в одном ответе /api/player/friends
  const friendsBadge = useFriendsBadge(profileId)

  // Значок «Побега» на панели задач живой (таймер/сытая жаба/надгробие): глобальный полл статуса
  useFrogStatusPoll()

  useEffect(() => {
    warmUpVoices()
  }, [])

  // God-режим включается сам во вкладке владельца (аккаунт Li): при входе в
  // аккаунт в ЛЮБОЙ вкладке — превью или обычное окно — правки контента доступны
  // сразу, без ручного переключателя в Настройках.
  useEffect(() => {
    syncGodAutoEnable(auth?.username)
  }, [auth?.username])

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

  // Защита контента курсов от сброса базы при деплое: при запуске проверяем
  // «эпоху» базы и, если файл БД пересоздавался, поднимаем правки юнитов
  // (слова/грамматика/вопросы) из localStorage-снапшота по постоянным id.
  // Ждём завершения до показа вкладок — чтобы «Обучение» сразу открылось
  // с восстановленным контентом. Таймаут-страховка: зависший сервер не блокирует старт.
  useEffect(() => {
    if (!mounted) return
    let alive = true
    void (async () => {
      const report = await Promise.race([
        restoreContent(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 9000)),
      ])
      if (!alive) return
      if (report?.changed) {
        const s = report.stats
        const words = s.words.created + s.words.updated
        const questions = s.questions.created + s.questions.updated
        const parts = [
          words ? `слов: ${words}` : '',
          s.grammar.created + s.grammar.updated ? `правил: ${s.grammar.created + s.grammar.updated}` : '',
          questions ? `вопросов: ${questions}` : '',
          s.units.created ? `юнитов: ${s.units.created}` : '',
        ].filter(Boolean)
        toast({
          title: '📚 Правки контента восстановлены',
          description: `После обновления приложения вернулись ваши изменения${parts.length ? ` (${parts.join(', ')})` : ''}.`,
        })
      }
    })()
    void restoreBroccoliLists().catch(() => undefined)
  }, [mounted, toast])

  // Защита друзей и переписки от сброса базы при деплое: при запуске сверяем
  // «эпоху» базы и, если файл БД пересоздавался, возвращаем друзей и чаты из
  // localStorage-бэкапа (/api/player/social/restore вставляет только недостающее).
  // Ждёт accountReady — ид профиля мог смениться при тихом входе в аккаунт.
  useEffect(() => {
    if (!mounted || !accountReady) return
    const playerId = usePlayer.getState().profile.id
    if (!playerId) return
    void restoreSocial(playerId)
      .then((report) => {
        if (report?.restored && (report.friends > 0 || report.messages > 0)) {
          toast({
            title: '👥 Друзья и переписка восстановлены',
            description: `После обновления приложения вернулись: друзей ${report.friends}, сообщений ${report.messages}.`,
          })
          window.dispatchEvent(new CustomEvent('galina:friends-badge-refresh'))
        }
      })
      .catch(() => undefined)
  }, [mounted, accountReady, toast])

  // Защита от сброса базы при обновлении приложения: при каждом запуске
  // проверяем «Мои списки» броуГалли и восстанавливаем их из localStorage-бэкапа,
  // если сервер после деплоя потерял данные (эффект выше; там же — контент курсов).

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
    window.addEventListener('galina:open-friends', onOpenFriends)
    window.addEventListener('galina:open-friends-chat', onOpenChat)
    return () => {
      window.removeEventListener('galina:open-friends', onOpenFriends)
      window.removeEventListener('galina:open-friends-chat', onOpenChat)
    }
  }, [])

  // Во время матча/лобби мини-игры прячем нижнюю навигацию: игровое окно крупнее,
  // а случайные тапы по вкладкам всё равно заблокированы гейтом
  const hideNav = duelBusy || broccoliBusy

  // Первый запуск без аккаунта: предлагаем зарегистрироваться или войти.
  // После «Играть без аккаунта» гейт больше не показывается.
  const showAuthGate = mounted && accountReady && authChecked && !auth && !gateDismissed

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-[#FFF8EA] via-[#FFF3E2] to-[#E7F6F1]">
      <main className={`flex-1 ${hideNav ? 'pb-4' : 'pb-24'} pt-5`}>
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
    </div>
  )
}
