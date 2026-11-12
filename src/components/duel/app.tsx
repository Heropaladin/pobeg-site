'use client'

import { useCallback, useEffect, useState } from 'react'
import { BottomNav, type Tab } from './bottom-nav'
import { SoloView, type SoloPreset } from './solo-view'
import { StudyView } from './study-view'
import { DuelView } from './duel-view'
import { ProfileView } from './profile-view'
import { LeaderboardView } from './leaderboard-view'
import { SettingsView } from './settings-view'
import { warmUpVoices } from '@/lib/speech'
import { useMounted } from '@/lib/use-mounted'
import { usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { Loader2, Swords } from 'lucide-react'

// Корневой SPA-компонент: вкладки Дуэли / Соло / Обучение / Топ / Профиль / Настройки
export default function App() {
  const mounted = useMounted()
  // Приглашение по ссылке (?duel=КОД): сразу открываем вкладку дуэлей
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('duel')) {
      return 'duels'
    }
    return 'study'
  })
  const [courseId, setCourseId] = useState<string | null>(null)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [soloPreset, setSoloPreset] = useState<SoloPreset | null>(null)
  const [duelBusy, setDuelBusy] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    warmUpVoices()
  }, [])

  const handleTabChange = useCallback(
    (next: Tab) => {
      if (duelBusy && next !== 'duels') {
        toast({
          title: 'Идёт дуэль!',
          description: 'Завершите её или нажмите «выйти» в шапке дуэли.',
        })
        return
      }
      setTab(next)
    },
    [duelBusy, toast],
  )

  const startUnitPractice = useCallback((cid: string, uid: string) => {
    setSoloPreset({ courseId: cid, unitIds: [uid], key: Date.now() })
    setTab('solo')
  }, [])

  const onBusyChange = useCallback((busy: boolean) => setDuelBusy(busy), [])

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-[#FFF8EA] via-[#FFF3E2] to-[#E7F6F1]">
      <main className="flex-1 pb-24 pt-5">
        {!mounted ? (
          <div className="grid place-items-center py-24 text-teal-500">
            <div className="text-center">
              <div className="mx-auto mb-3 grid h-16 w-16 place-items-center rounded-3xl bg-teal-500 text-white shadow-lg">
                <Swords className="h-8 w-8" />
              </div>
              <div className="flex items-center gap-2 font-black text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Языковые дуэли…
              </div>
            </div>
          </div>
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
            {tab === 'duels' && <DuelView onBusyChange={onBusyChange} />}
            {tab === 'profile' && <ProfileView />}
            {tab === 'top' && <LeaderboardView />}
            {tab === 'settings' && <SettingsView />}
          </>
        )}
      </main>
      <BottomNav active={tab} onTabChange={handleTabChange} />
    </div>
  )
}
