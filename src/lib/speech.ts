'use client'

// Озвучка через встроенный в браузер синтез речи (Web Speech API):
// мгновенно, бесплатно и без серверных задержек.

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function speak(text: string, lang: string, rate = 0.85): void {
  if (!speechSupported() || !text) return
  try {
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = lang
    utter.rate = rate
    const prefix = lang.slice(0, 2).toLowerCase()
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => v.lang.toLowerCase().replace('_', '-').startsWith(prefix))
    if (voice) utter.voice = voice
    window.speechSynthesis.speak(utter)
  } catch {
    // синтез речи недоступен — молча пропускаем
  }
}

export function stopSpeak(): void {
  if (!speechSupported()) return
  try {
    window.speechSynthesis.cancel()
  } catch {
    // ignore
  }
}

// Прогрев списка голосов (в Chrome voices подгружаются асинхронно)
export function warmUpVoices(): void {
  if (!speechSupported()) return
  try {
    window.speechSynthesis.getVoices()
  } catch {
    // ignore
  }
}
