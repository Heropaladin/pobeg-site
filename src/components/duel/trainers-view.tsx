'use client'

// ─── Тренажёры: выбор языка (времена английского / канна японского) ──────────
// Хаб раздела: сверху переключатель языка — английский открывает тренажёр
// времён, японский — тренажёр каны. Выбор запоминается в localStorage.

import { useCallback, useState } from 'react'
import { usePlayer } from '@/lib/player'
import { TensesTrainer } from './tenses-trainer'
import { KanaTrainer } from './kana-trainer'

type TrainerLang = 'en' | 'ja'

const LS_KEY = 'trainers-lang-v1'

export function TrainersView() {
  const playerId = usePlayer((s) => s.profile.id)
  // Язык тренажёра: ленивое чтение localStorage (без setState в эффекте)
  const [lang, setLang] = useState<TrainerLang>(() => {
    if (typeof window === 'undefined') return 'en'
    try {
      const raw = localStorage.getItem(LS_KEY)
      if (raw === 'en' || raw === 'ja') return raw
    } catch {
      // ignore
    }
    return 'en'
  })

  const pick = useCallback((l: TrainerLang) => {
    setLang(l)
    try {
      localStorage.setItem(LS_KEY, l)
    } catch {
      // ignore
    }
  }, [])

  return (
    <div className="mx-auto max-w-3xl px-3 pb-24 pt-4">
      {/* Переключатель языка */}
      <div className="mb-3 flex items-center justify-center gap-1.5 rounded-2xl border border-orange-100 bg-white p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => pick('en')}
          aria-pressed={lang === 'en'}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-black transition ${
            lang === 'en' ? 'bg-teal-500 text-white shadow-sm' : 'text-gray-400 hover:bg-gray-50'
          }`}
        >
          🇬🇧 Английский · времена
        </button>
        <button
          type="button"
          onClick={() => pick('ja')}
          aria-pressed={lang === 'ja'}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-black transition ${
            lang === 'ja' ? 'bg-blue-500 text-white shadow-sm' : 'text-gray-400 hover:bg-gray-50'
          }`}
        >
          🇯🇵 Японский · канна
        </button>
      </div>

      {lang === 'en' ? <TensesTrainer playerId={playerId} /> : <KanaTrainer playerId={playerId} />}
    </div>
  )
}
