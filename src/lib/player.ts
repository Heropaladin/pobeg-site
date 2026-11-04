'use client'

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface Profile {
  id: string
  name: string
  avatar: string
  xp: number
  duelsPlayed: number
  duelsWon: number
  soloSessions: number
  soloCorrect: number
  soloTotal: number
}

export interface Settings {
  sound: boolean
  speechRate: number
  soloTimer: number // 0 — без таймера
  duelQuestions: number
  duelTime: number
}

interface PlayerState {
  profile: Profile
  settings: Settings
  updateProfile: (patch: Partial<Profile>) => void
  updateSettings: (patch: Partial<Settings>) => void
  addXp: (n: number) => void
  registerSolo: (correct: number, total: number) => void
  registerDuel: (won: boolean) => void
  resetProgress: () => void
}

function makeId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'p-' + Math.random().toString(36).slice(2, 10)
}

const DEFAULT_PROFILE: Profile = {
  id: 'will-be-set-on-client',
  name: 'Игрок',
  avatar: '🦙',
  xp: 0,
  duelsPlayed: 0,
  duelsWon: 0,
  soloSessions: 0,
  soloCorrect: 0,
  soloTotal: 0,
}

const DEFAULT_SETTINGS: Settings = {
  sound: true,
  speechRate: 0.85,
  soloTimer: 25,
  duelQuestions: 20,
  duelTime: 20,
}

export const AVATARS = ['🦙', '🦜', '🐱', '🐶', '🐼', '🦊', '🐸', '🦁', '🐯', '🐨', '🐷', '🐵', '🦉', '🐙', '🦄', '🐢']

export const usePlayer = create<PlayerState>()(
  persist(
    (set) => ({
      profile: { ...DEFAULT_PROFILE, id: makeId() },
      settings: { ...DEFAULT_SETTINGS },
      updateProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      addXp: (n) => set((s) => ({ profile: { ...s.profile, xp: Math.max(0, s.profile.xp + n) } })),
      registerSolo: (correct, total) =>
        set((s) => ({
          profile: {
            ...s.profile,
            xp: s.profile.xp + correct * 10,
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
            xp: s.profile.xp + (won ? 100 : 30),
          },
        })),
      resetProgress: () =>
        set((s) => ({ profile: { ...DEFAULT_PROFILE, id: s.profile.id, name: s.profile.name, avatar: s.profile.avatar } })),
    }),
    { name: 'idioma-duels-player' },
  ),
)

export function levelFromXp(xp: number) {
  const level = Math.floor(xp / 500) + 1
  const inLevel = xp % 500
  return { level, inLevel, need: 500, progress: inLevel / 500 }
}
