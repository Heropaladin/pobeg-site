'use client'

// Разблокировка звука на iOS/iPadOS (WebKit).
//
// WebKit разрешает звук только «из жеста пользователя»: первый успешный
// проигрывание из тапа открывает звуковую сессию — после этого программные
// вызовы тоже заиграют. Без разблокировки на iPhone молчат:
//  - автопроигрывание аудирования при появлении вопроса (setTimeout 250–350 мс
//    после тапа «Начать урок» — формально уже НЕ жест);
//  - фолбэк на синтез речи после неудачного mp3 (обратный вызов внутри .catch — тоже не жест);
//  - финальные звуки игр (win.mp3 / game-over.mp3 с autoPlay).
//
// Классический приём: на ПЕРВОМ касании страницы тихо проиграть короткий
// тиши-звук и подать «пустую» фразу синтеза — движок считает звук разрешённым
// на всю сессию. Делается один раз, на слух не ощущается (volume = 0).

let armed = false

// Мини-хранилище для единственного тихого wav (создаётся лениво)
let silentUrl: string | null = null

// Генерируем валидный WAV-файл с 8 сэмплами 8-bit PCM тишины (44 байта заголовка
// + 8 байт данных). Готовить руками в JS надёжнее, чем полагаться на data-URI
// из интернета: структура чанков RIFF/fmt/data собирается побайтово.
function silentWavUrl(): string | null {
  if (silentUrl) return silentUrl
  try {
    const sampleRate = 8000
    const samples = 8
    const buf = new ArrayBuffer(44 + samples)
    const v = new DataView(buf)
    const str = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i))
    }
    str(0, 'RIFF')
    v.setUint32(4, 36 + samples, true)
    str(8, 'WAVE')
    str(12, 'fmt ')
    v.setUint32(16, 16, true) // размер fmt-чанка
    v.setUint16(20, 1, true) // PCM
    v.setUint16(22, 1, true) // моно
    v.setUint32(24, sampleRate, true)
    v.setUint32(28, sampleRate, true) // byte rate = rate * blockAlign
    v.setUint16(32, 1, true) // blockAlign
    v.setUint16(34, 8, true) // 8 бит
    str(36, 'data')
    v.setUint32(40, samples, true)
    for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128) // 128 = тишина в 8-bit PCM
    silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
    return silentUrl
  } catch {
    return null
  }
}

export function armAudioUnlock(): void {
  if (armed || typeof window === 'undefined') return
  armed = true
  // 1) Медиаэлемент: тихий wav из самого жеста — открывает медиа-сессию.
  const url = silentWavUrl()
  if (url) {
    try {
      const a = new Audio(url)
      a.volume = 0
      void a.play().catch(() => undefined)
    } catch {
      // ignore
    }
  }
  // 2) Синтез речи: «пустая» фраза с нулевой громкостью из самого жеста —
  //    WebKit считает сессию речи разрешённой; дальше speak() из таймеров играет.
  try {
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(' ')
      u.volume = 0
      window.speechSynthesis.speak(u)
    }
  } catch {
    // ignore
  }
  // 3) WebAudio (короткие сигналы sfx): контекст, созданный не в жесте,
  //    стартует suspended — снимаем блокировку и даём тихий «тик».
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (Ctor) {
      const ac = new Ctor()
      if (ac.state === 'suspended') void ac.resume()
      const g = ac.createGain()
      g.gain.value = 0
      g.connect(ac.destination)
      const osc = ac.createOscillator()
      osc.connect(g)
      osc.start()
      osc.stop(ac.currentTime + 0.02)
    }
  } catch {
    // ignore
  }
}

// Вешается один раз на корневом компоненте: первый тап в любом месте приложения
// разблокирует звук (touchend/pointerup/click — whichever придёт первым;
// pointerdown/touchstart в WebKit жестом для звука НЕ считаются).
export function attachAudioUnlock(): void {
  if (typeof window === 'undefined') return
  const handler = () => {
    armAudioUnlock()
    window.removeEventListener('touchend', handler, true)
    window.removeEventListener('pointerup', handler, true)
    window.removeEventListener('click', handler, true)
  }
  window.addEventListener('touchend', handler, true)
  window.addEventListener('pointerup', handler, true)
  window.addEventListener('click', handler, true)
}
