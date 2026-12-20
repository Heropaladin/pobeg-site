'use client'

// Озвучка через встроенный в браузер синтез речи (Web Speech API):
// мгновенно, бесплатно и без серверных задержек.
//
// ⚠️ ЛОВУШКА №1 (Chrome, «читает лишние слова после клика»): в Chrome
// speechSynthesis.cancel() выполняется АСИНХРОННО. Если сразу после cancel()
// подать новую фразу, она встаёт в очередь ВМЕСТЕ с «отменённой» — и после
// текущего слова браузер продолжает зачитывать накопившиеся ранее фразы.
//
// ⚠️ ЛОВУШКА №2 (iPhone/iPad, «нажимаю динамик — и ничего не играет»): WebKit
// разрешает speechSynthesis.speak() ТОЛЬКО синхронно из обработчика жеста
// пользователя (тап/клик). Вызов через setTimeout() WebKit молча блокирует —
// звук не играет вообще, без ошибок. Под всех браузеров iOS/iPadOS (Chrome,
// Firefox на iOS — тоже WebKit) и настольный Safari фраза подаётся СИНХРОННО.
//
// Решение — генерационный токен + платформозависимая подача:
//  1) каждый вызов speak() увеличивает счётчик поколения и запоминает своё;
//  2) cancel() отдаётся сразу (гасит текущую фразу);
//  3) на WebKit фраза подаётся немедленно (жест ещё «жив»), и только если
//     что-то реально играет/в очереди — лёгкий cancel (старые iOS ломаются
//     от cancel() на пустой очереди);
//  4) в остальных движках (Chrome) новая фраза подаётся с задержкой ~90 мс и
//     ТОЛЬКО если её поколение всё ещё последнее (быстрые клики не копятся —
//     играет ровно один клик);
//  5) stopSpeak() инкрементирует поколение, чтобы отложенные фразы не звучали
//     после остановки.

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

// Поколение последнего запроса на озвучку. Всё, что моложе — игнорируется.
let speakGen = 0

// Пауза между cancel() и speak() в Chrome: за это время он успевает вычистить очередь
const SPEAK_DELAY_MS = 90

// Движок WebKit: Safari на macOS + ВСЕ браузеры iPhone/iPad (включая Chrome и
// Firefox на iOS — они тоже на WebKit, «like Safari» в UA). iPad в «настольном»
// режиме прикидывается Macintosh — распознаём по мультитачу.
function isAppleEngine(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isIOS = /iP(hone|ad|od)/.test(ua) || (ua.includes('Macintosh') && (navigator.maxTouchPoints ?? 0) > 1)
  const isSafariDesktop = ua.includes('Safari') && !ua.includes('Chrom') && !ua.includes('Edg') && !ua.includes('FxiOS')
  return isIOS || isSafariDesktop
}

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
  const synth = window.speechSynthesis
  try {
    // WebKit: cancel() на пустой очереди может «заложить» следующий speak()
    // (баг старых iOS) — глушим только реально играющее/стоящее в очереди.
    if (synth.speaking || synth.pending) synth.cancel()
  } catch {
    // синтез речи недоступен — молча пропускаем
  }
  const deliver = () => {
    if (gen !== speakGen) return // пока ждали, пришёл новый запрос или stopSpeak()
    try {
      const utter = new SpeechSynthesisUtterance(text)
      utter.lang = lang
      utter.rate = rate
      const voice = pickVoice(lang)
      if (voice) utter.voice = voice
      // Повторный cancel() прямо перед подачей: гарантия, что в очереди ровно
      // одна фраза — наша (актуально для отложенной подачи в Chrome).
      if (synth.speaking || synth.pending) synth.cancel()
      synth.speak(utter)
    } catch {
      // синтез недоступен — молча пропускаем
    }
  }
  if (isAppleEngine()) {
    // ВАЖНО: только синхронно — пользовательский жест ещё «жив».
    // Любая пауза (setTimeout) => iOS молча блокирует speak() => «динамик не играет».
    deliver()
  } else {
    window.setTimeout(deliver, SPEAK_DELAY_MS)
  }
}

export function stopSpeak(): void {
  speakGen++ // отложенные фразы больше не звучат
  if (!speechSupported()) return
  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel()
    }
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
