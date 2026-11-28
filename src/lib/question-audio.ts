'use client'

import { speak, stopSpeak } from './speech'

// Воспроизведение аудио вопроса/слова:
//  - если задан audioUrl — играем MP3-файл пользователя (public/audio/...);
//  - иначе — синтез речи (Web Speech API) по audioText.
// Один общий HTMLAudioElement: запуск нового звука глушит предыдущий.

let currentAudio: HTMLAudioElement | null = null

function stopFileAudio(): void {
  if (!currentAudio) return
  try {
    currentAudio.pause()
    currentAudio.currentTime = 0
  } catch {
    // ignore
  }
  currentAudio = null
}

// Полная остановка звука: и файл, и синтез речи
export function stopQuestionAudio(): void {
  stopFileAudio()
  stopSpeak()
}

// q.audioUrl — файл пользователя, q.audioText — резерв для синтеза
export function playQuestionAudio(
  q: { audioUrl?: string | null; audioText?: string | null },
  lang: string,
  rate = 0.85,
): void {
  // ВАЖНО: гасим и отложенные фразы синтеза (в speak() подача идёт с паузой
  // после cancel) — иначе «хвост» прошлого клика мог звучать поверх файла.
  stopSpeak()
  stopFileAudio()
  const url = (q.audioUrl ?? '').trim()
  if (url) {
    try {
      const audio = new Audio(url)
      currentAudio = audio
      void audio.play().catch(() => {
        // файл не заиграл (сеть/формат) — падаем на синтез речи
        if (currentAudio === audio) currentAudio = null
        speak(q.audioText ?? '', lang, rate)
      })
      return
    } catch {
      currentAudio = null
    }
  }
  speak(q.audioText ?? '', lang, rate)
}

// Кнопка 🔊 у слова в уроке: MP3 пользователя, если он есть
export function playWordAudio(
  w: { term: string; audioUrl?: string | null },
  lang: string,
  rate = 0.85,
): void {
  playQuestionAudio({ audioUrl: w.audioUrl, audioText: w.term }, lang, rate)
}
