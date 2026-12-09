'use client'

// Короткие звуковые сигналы через WebAudio — без аудиофайлов и задержек.

let ctx: AudioContext | null = null

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
    }
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function playSequence(freqs: number[], step = 0.09, dur = 0.14, type: OscillatorType = 'sine', gain = 0.12) {
  const ac = audioContext()
  if (!ac) return
  const now = ac.currentTime
  freqs.forEach((f, i) => {
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = type
    osc.frequency.value = f
    g.gain.setValueAtTime(0, now + i * step)
    g.gain.linearRampToValueAtTime(gain, now + i * step + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * step + dur)
    osc.connect(g).connect(ac.destination)
    osc.start(now + i * step)
    osc.stop(now + i * step + dur + 0.02)
  })
}

export const sfx = {
  correct() {
    playSequence([523.25, 659.25, 783.99], 0.07, 0.16, 'triangle')
  },
  wrong() {
    playSequence([277.18, 220], 0.09, 0.2, 'sawtooth', 0.06)
  },
  finish() {
    playSequence([523.25, 659.25, 783.99, 1046.5], 0.11, 0.22, 'triangle')
  },
  countdown() {
    playSequence([440], 0, 0.12, 'square', 0.05)
  },
  start() {
    playSequence([659.25, 880], 0.08, 0.18, 'triangle')
  },
  // Уведомление о новом сообщении / заявке: мягкий двухтакт «динь-дон»
  // (ноты A5 → D6, синус с медленным затуханием — звучит как дверной колокольчик,
  // не режет ухо и не путается с игровыми сигналами «верно/неверно»).
  notify() {
    playSequence([880, 1174.66], 0.14, 0.3, 'sine', 0.16)
  },
  // Совсем короткий «тик» — новое сообщение в УЖЕ ОТКРЫТОМ чате (не перекрикивает собеседника)
  notifySoft() {
    playSequence([1174.66], 0, 0.18, 'sine', 0.09)
  },
  // Уведомление о ДОМАШНИХ ЗАДАНИЯХ (сознательно другой мелодией): бодрый
  // восходящий «пим-пим-пииим» (C5 → G5 → C6, треугольная волна) — не путается
  // ни с дверным колокольчиком сообщений, ни с игровыми сигналами верно/неверно.
  homework() {
    playSequence([523.25, 783.99, 1046.5], 0.16, 0.26, 'triangle', 0.15)
  },
}
