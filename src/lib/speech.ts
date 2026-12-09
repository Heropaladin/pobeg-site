'use client'

// Озвучка через встроенный в браузер синтез речи (Web Speech API):
// мгновенно, бесплатно и без серверных задержек.
//
// ⚠️ ГЛАВНАЯ ЛОВУШКА (фикс «читает лишние слова после клика»): в Chrome
// speechSynthesis.cancel() выполняется АСИНХРОННО. Если сразу после cancel()
// подать новую фразу, она встаёт в очередь ВМЕСТЕ с «отменённой» — и после
// текущего слова браузер продолжает зачитывать накопившиеся ранее фразы
// (получается «читает слово, а потом непонятно откуда другие слова»).
//
// Решение — генерационный токен + пауза после cancel():
//  1) каждый вызов speak() увеличивает счётчик поколения и запоминает своё;
//  2) cancel() отдаётся сразу (гасит текущую фразу);
//  3) новая фраза подаётся с задержкой ~90 мс и ТОЛЬКО если её поколение
//     всё ещё последнее (быстрые клики не копятся — играет ровно один клик);
//  4) stopSpeak() инкрементирует поколение, чтобы отложенные фразы не звучали
//     после остановки.

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

// Поколение последнего запроса на озвучку. Всё, что моложе — игнорируется.
let speakGen = 0

// Пауза между cancel() и speak(): за это время Chrome успевает вычистить очередь
const SPEAK_DELAY_MS = 90

function pickVoice(lang: string): SpeechSynthesisVoice | null {
  try {
    const target = lang.toLowerCase().replace('_', '-')
    const prefix = target.slice(0, 2)
    const voices = window.speechSynthesis.getVoices()
    // Порядок предпочтения: 1) точная локаль («es-ES» — Castilian произношение);
    // 2) любая другая локаль того же языка («es-MX», «es-419»); 3) null —
    // utter.lang подскажет движку язык. ВАЖНО: голос ДОЛЖЕН быть голосом
    // изучаемого языка — русский/английский голос прочитает испанское «vino»
    // как [вино], хотя в испанском это [бино] (звука [в] там нет).
    return (
      voices.find((v) => v.lang.toLowerCase().replace('_', '-') === target) ??
      voices.find((v) => v.lang.toLowerCase().replace('_', '-').startsWith(prefix)) ??
      null
    )
  } catch {
    return null
  }
}

export function speak(text: string, lang = 'en-US', rate = 0.85): void {
  if (!speechSupported() || !text) return
  const gen = ++speakGen
  try {
    window.speechSynthesis.cancel()
  } catch {
    // синтез речи недоступен — молча пропускаем
  }
  window.setTimeout(() => {
    if (gen !== speakGen) return // пока ждали, пришёл новый запрос или stopSpeak()
    try {
      const utter = new SpeechSynthesisUtterance(text)
      utter.lang = lang
      utter.rate = rate
      const voice = pickVoice(lang)
      if (voice) utter.voice = voice
      // Повторный cancel() прямо перед подачей: гарантия, что в очереди ровно
      // одна фраза — наша. Отложенная «хвостатая» фраза уже вышла из очереди.
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(utter)
    } catch {
      // синтез недоступен — молча пропускаем
    }
  }, SPEAK_DELAY_MS)
}

export function stopSpeak(): void {
  speakGen++ // отложенные фразы больше не звучат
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
