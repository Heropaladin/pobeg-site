'use client'

import { speak, stopSpeak } from './speech'

// Воспроизведение аудио вопроса/слова:
//  - если задан audioUrl — играем MP3-файл пользователя (Supabase Storage);
//  - иначе — синтез речи (Web Speech API) по audioText.
// Один общий HTMLAudioElement: запуск нового звука глушит предыдущий.
//
// Хуки (onFileStart/onFileEnd/onFileError) нужны интерфейсу: пока файл
// загружается/играет — кнопка 🔊 показывает спиннер, а если файл не заиграл
// (не скачался/формат не поддержан) — редактор показывает честное предупреждение
// вместо молчаливого «робот прочитал текст и кажется это мой файл».

export interface FileAudioHooks {
  /** Файл начал загружаться/играть (показать спиннер на кнопке) */
  onFileStart?: () => void
  /** Файл доиграл до конца ИЛИ его заглушил следующий звук (снять спиннер) */
  onFileEnd?: () => void
  /** Файл НЕ заиграл (сеть/формат/404) — играем синтез речи и честно сообщаем */
  onFileError?: () => void
}

let currentAudio: HTMLAudioElement | null = null
let currentHooks: FileAudioHooks | null = null

function stopFileAudio(): void {
  if (!currentAudio) return
  try {
    currentAudio.pause()
    currentAudio.currentTime = 0
  } catch {
    // ignore
  }
  currentAudio = null
  // Вытесненный звук больше не играет — снимаем его спиннер (если был)
  const displaced = currentHooks
  currentHooks = null
  displaced?.onFileEnd?.()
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
  hooks?: FileAudioHooks,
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
      currentHooks = hooks ?? null
      hooks?.onFileStart?.()
      audio.onended = () => {
        if (currentAudio === audio) {
          currentAudio = null
          currentHooks = null
        }
        hooks?.onFileEnd?.()
      }
      void audio.play().catch(() => {
        // файл не заиграл (сеть/формат/404) — падаем на синтез речи,
        // но наружу отдаём честную ошибку (редактор покажет предупреждение)
        if (currentAudio === audio) {
          currentAudio = null
          currentHooks = null
        }
        hooks?.onFileError?.()
        speak(q.audioText ?? '', lang, rate)
      })
      return
    } catch {
      currentAudio = null
      currentHooks = null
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
