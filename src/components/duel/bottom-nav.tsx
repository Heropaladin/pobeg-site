'use client'

import { useEffect, useRef, useState } from 'react'
import { DEFAULT_NAV_BUTTONS, usePlayer, type NavButtonId } from '@/lib/player'
import { msUntilMidnight, useFrogStatus } from '@/lib/frog-status'
import { useThemePrefs } from '@/lib/theme-prefs'
import { ChevronRight, Settings } from 'lucide-react'

export type Tab = 'duels' | 'broccoli' | 'frog' | 'solo' | 'study' | 'galinki' | 'top' | 'profile' | 'settings' | 'homework' | 'trainers'

// Порядок обычных кнопок на панели задач. «Настройки» закреплены отдельной
// кнопкой ВНЕ зоны скролла (скрывать нельзя — иначе в настройки не попасть),
// а пилюля «знакомы?» стоит СПРАВА ОТ Настроек, как просил игрок, и открывает
// панель друзей.
// «Домашка» — папка домашних заданий: у учеников свои работы и ревью, у учителя
// (Li) — присланные на проверку. Значок есть у ВСЕХ пользователей.
// «Тренажёры» — отдельный раздел: времена английского / канна японского
// (настройки — скрытая панель, выбор рядов каны, пул ведёт учитель)
const NAV_ORDER: NavButtonId[] = ['duels', 'broccoli', 'frog', 'solo', 'study', 'galinki', 'homework', 'trainers', 'top', 'profile']

// ─── Живой значок «Побега» на панели задач ────────────────────────────────────
// Не кормил(а) — таймер до прихода Оли; покормил(а) — сытая жаба; съели — надгробие.
function FrogNavIcon() {
  const state = useFrogStatus((s) => s.state)
  // КАСТОМИЗАЦИЯ: своя картинка кнопки «Побега» (Настройки → Кастомизация)
  const theme = useThemePrefs()
  const [now, setNow] = useState<number | null>(null)

  // Тикаем только пока лягушка жива и не сыта: таймер до полуночи
  const needTimer = Boolean(state?.exists && state.alive && !state.rationDone)
  useEffect(() => {
    if (!needTimer) return
    const tick = () => setNow(Date.now())
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [needTimer])

  if (!state?.exists) return '🐇' // лягушки нет — обычный значок
  if (!state.alive) return '⚰️' // съедена Олей — надгробие
  if (state.rationDone) return '🐸' // сыта и рада — ждёт следующего дня
  if (theme.pobegBtn) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={theme.pobegBtn} alt="" aria-hidden className="h-6 w-6 object-contain" />
  }
  return (
    <span className="font-mono text-[9px] font-black leading-none tracking-tight text-amber-600 sm:text-[11px]" aria-label="Таймер до прихода Оли">
      {now === null ? '--:--' : formatNavCountdown(msUntilMidnight(new Date(now)))}
    </span>
  )
}

function formatNavCountdown(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  return `${m}:${String(total % 60).padStart(2, '0')}`
}

interface BottomNavProps {
  active: Tab
  onTabChange: (tab: Tab) => void
  // ПОВТОРНЫЙ КЛИК ЗАКРЫВАЕТ: клик по пилюле «знакомы?» переключает панель
  // (открыта → скрыть, скрыта → показать), как просил игрок.
  onToggleFriends: () => void
  friendsOpen: boolean // панель сейчас открыта (для aria-expanded)
  friendsOnline: number // сколько друзей онлайн — лампочка на пилюле «знакомы?»
  friendRequests: number // входящие заявки в друзья — красный бейдж на пилюле
  jopaOnline: number // сколько из списка «Жопа» онлайн — значок пилюли становится ЖОПА-бейджем
  homeworkBadge: number // работы: ждут проверки у учителя / новые ревью у ученика — красный бейдж на «Домашке»
  bugReportsBadge: number // новые баг-репорты игроков — красный бейдж на «Настройках» (только у учителя)
}

// ─── Нижняя навигация ─────────────────────────────────────────────────────────
// Обычные кнопки живут в свайп-зоне слева; «Настройки» ЗАКРЕПЛЕНЫ вне зоны
// скролла — открываются ВСЕГДА, даже когда значков столько, что они не влезают
// в узкий экран телефона (раньше настройки уезжали за край и выключить лишние
// значки было невозможно). Пилюля «знакомы?» прижата к САМОМУ ПРАВОМУ КРАЮ
// экрана (в угол) и живёт вне зоны скролла — видна всегда, как просил игрок.
// Значки сами подгоняются под ширину панели: чем их больше, тем они уже
// (вплоть до 26px) — на iPhone влезают почти все; если всё равно не влезли —
// зона листается свайпом, справа горит градиентная подсказка со стрелкой.
export function BottomNav({ active, onTabChange, onToggleFriends, friendsOpen, friendsOnline, friendRequests, jopaOnline, homeworkBadge, bugReportsBadge }: BottomNavProps) {
  const navButtons = usePlayer((s) => s.settings.navButtons)
  const friendsBtn = navButtons.friends ?? DEFAULT_NAV_BUTTONS.friends
  const items = NAV_ORDER.filter((id) => navButtons[id]?.visible !== false).map((id) => ({
    id: id as Exclude<NavButtonId, 'friends'>,
    label: navButtons[id]?.label ?? DEFAULT_NAV_BUTTONS[id].label,
    icon: navButtons[id]?.icon ?? DEFAULT_NAV_BUTTONS[id].icon,
  }))
  const lampOn = friendsOnline > 0

  // Автоподгон ширины значков + индикатор «есть скрытые значки → листай свайпом».
  // Смотрим реальную ширину свайп-зоны и делим её между значками: минимум 26px
  // (уже не влезает эмодзи), максимум 44px (десктоп). Если даже при минимуме
  // всё не влезло — зона скроллится, справа показываем подсказку-стрелку.
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [btnMin, setBtnMin] = useState(34)
  const [scrollable, setScrollable] = useState(false)
  const [atEnd, setAtEnd] = useState(false)
  const count = items.length
  // Пережатие: значков столько, что каждому досталось меньше 34px — подписи
  // прячем (остаются иконка, бейджи и aria-label), иначе ряд превращается в «Ду… бр…»
  const squeeze = btnMin < 34
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      if (count > 0) {
        const per = Math.floor((el.clientWidth - 2) / count)
        setBtnMin(Math.max(26, Math.min(44, per)))
      }
      const overflow = el.scrollWidth - el.clientWidth > 2
      setScrollable(overflow)
      setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    const onScroll = () => setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
  }, [count])

  return (
    <nav
      aria-label="Основная навигация"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-orange-100 bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-3xl items-stretch px-0.5 sm:px-1">
        {/* Свайп-зона: обычные кнопки (листается, если значки не влезли) */}
        <div className="relative flex min-w-0 flex-1 items-stretch">
          <div
            ref={scrollRef}
            className="nice-scroll flex flex-1 items-stretch overflow-x-auto"
            style={{ WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain', touchAction: 'pan-x' }}
          >
            {items.map(({ id, label, icon }) => {
              const isActive = active === id
              const isFrog = id === 'frog'
              // «Домашка»: красный бейдж с числом работ (учитель — ждут проверки,
              // ученик — новые ревью). Значок есть у всех, бейдж только когда есть что смотреть
              const badgeCount = id === 'homework' ? homeworkBadge : 0
              return (
                <button
                  key={id}
                  onClick={() => onTabChange(id as Tab)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={label}
                  style={{ minWidth: btnMin }}
                  className={`relative flex flex-1 basis-0 flex-col items-center justify-center gap-0.5 py-1.5 text-[9px] font-bold transition sm:text-[10px] ${
                    isActive ? 'text-teal-600' : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  {isActive && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-teal-500" />}
                  <span className="flex h-6 items-center justify-center text-lg leading-none sm:text-xl" aria-hidden>
                    {isFrog ? <FrogNavIcon /> : icon}
                  </span>
                  {!squeeze && <span className="max-w-full truncate px-0.5 sm:max-w-[58px]">{label}</span>}
                  {badgeCount > 0 && (
                    <span className="absolute -right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full border border-white bg-red-500 px-0.5 text-[9px] font-black leading-none text-white">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {/* Подсказка «листай»: градиент + стрелка справа, когда значки не влезли.
              pointer-events-none — свайп проходит сквозь неё; у края зоны исчезает. */}
          {scrollable && !atEnd && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-0 flex w-7 items-center justify-end bg-gradient-to-l from-white via-white/85 to-transparent"
            >
              <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
            </div>
          )}
        </div>

        {/* Настройки — ЗАКРЕПЛЕНЫ вне свайп-зоны: видны и кликабельны всегда,
            даже когда значков больше, чем влезает на экран телефона */}
        <button
          onClick={() => onTabChange('settings')}
          aria-current={active === 'settings' ? 'page' : undefined}
          aria-label="Настройки"
          className={`relative flex min-w-[34px] flex-none basis-auto flex-col items-center justify-center gap-0.5 py-1.5 text-[9px] font-bold transition sm:min-w-[44px] sm:text-[10px] ${
            active === 'settings' ? 'text-teal-600' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          {active === 'settings' && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-teal-500" />}
          <Settings className="h-[18px] w-[18px] sm:h-5 sm:w-5" strokeWidth={active === 'settings' ? 2.5 : 2} aria-hidden />
          {!squeeze && <span className="max-w-full truncate px-0.5 sm:max-w-[58px]">Настройки</span>}
          {/* Бейдж новых баг-репортов (только у учителя): репорты из кнопки «🐞»
              больше не молчат — учитель видит их число прямо на панели задач */}
          {bugReportsBadge > 0 && (
            <span className="absolute -right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full border border-white bg-red-500 px-0.5 text-[9px] font-black leading-none text-white">
              {bugReportsBadge > 99 ? '99+' : bugReportsBadge}
            </span>
          )}
        </button>

        {/* «знакомы?» — в ПРАВОМ УГЛЕ панели (вне скролла, видна всегда).
            НА МОБИЛЬНОМ — квадратик размера обычного значка: подпись скрыта,
            остаётся только лягушка (плюс лампочка/бейдж) — иначе панель задач
            не влезала в узкий экран. На десктопе (sm+) — полноценная пилюля с текстом.
            Лампочка горит ТОЛЬКО когда кто-то из друзей онлайн (иначе индикатора нет),
            а красный бейдж показывает входящие заявки в друзья.
            КОГДА КТО-ТО ИЗ СПИСКА «ЖОПА» ОНЛАЙН — значок «знакомы?» целиком
            становится ЖОПА-бейджем: на десктопе — вся пилюля с жабой и надписью,
            на мобильном — только значок-жаба без надписи. */}
        {friendsBtn.visible !== false && (
          <button
            onClick={onToggleFriends}
            aria-expanded={friendsOpen}
            aria-label={
              jopaOnline > 0
                ? `Панель «${friendsBtn.label}»: кто-то из списка «Жопа» онлайн — ${jopaOnline}. Повторный клик скрывает панель.`
                : `Панель «${friendsBtn.label}»: друзей онлайн — ${friendsOnline}, заявок — ${friendRequests}. Повторный клик скрывает панель.`
            }
            title={jopaOnline > 0 ? `${friendsBtn.label}: кто-то из «Жопы» онлайн` : friendsBtn.label}
            className={
              jopaOnline > 0
                ? // ЖОПА-режим: фон кнопки не нужен — пилюля-бейдж сама и есть кнопка
                  'relative mx-1.5 my-1 flex h-11 w-11 shrink-0 items-center justify-center self-center transition active:scale-95 sm:h-auto sm:w-auto'
                : 'relative mx-0.5 my-1 flex h-11 w-11 shrink-0 items-center justify-center self-center rounded-full bg-teal-900 shadow-[0_4px_14px_-4px_rgba(13,84,73,0.6)] transition hover:bg-teal-800 active:scale-95 sm:mx-1.5 sm:h-auto sm:w-auto sm:gap-1.5 sm:px-3 sm:py-2'
            }
          >
            {jopaOnline > 0 ? (
              <>
                {/* Мобильный: только значок-жаба, без надписи */}
                <img
                  src="/jopa-icon.png"
                  alt=""
                  aria-hidden
                  className="h-7 w-7 rounded-full object-cover sm:hidden"
                />
                {/* Десктоп: вся пилюля-бейдж с жабой и надписью ЖОПА */}
                <img
                  src="/jopa-badge.png"
                  alt=""
                  aria-hidden
                  className="hidden h-10 w-auto drop-shadow-[0_4px_14px_-4px_rgba(13,84,73,0.7)] sm:block"
                />
              </>
            ) : (
              <>
                <span className="text-xl leading-none sm:text-2xl" aria-hidden>
                  {friendsBtn.icon}
                </span>
                <span className="hidden max-w-[96px] truncate text-xs font-black text-white sm:inline">{friendsBtn.label}</span>
              </>
            )}
            {/* Лампочка онлайна друзей: светится только когда кто-то есть в онлайне */}
            {lampOn && (
              <span
                aria-hidden
                className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.85)]"
              />
            )}
            {/* Бейдж входящих заявок (красный, с числом) */}
            {friendRequests > 0 && (
              <span className="absolute -left-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-red-500 px-1 text-[10px] font-black text-white">
                {friendRequests}
              </span>
            )}
          </button>
        )}
      </div>
    </nav>
  )
}
