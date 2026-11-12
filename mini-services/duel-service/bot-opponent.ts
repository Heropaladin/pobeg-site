// Тестовый бот-соперник для проверки дуэлей: bun bot-opponent.ts <КОД>
import { io } from 'socket.io-client'

const code = (process.argv[2] ?? '').toUpperCase()
if (!code) {
  console.error('usage: bun bot-opponent.ts <CODE>')
  process.exit(1)
}

const socket = io('http://localhost:3003', {
  transports: ['websocket', 'polling'],
  forceNew: true,
  reconnection: true,
  reconnectionAttempts: 5,
  timeout: 10000,
})

let questions: {
  index: number
  type: string
  options: string[] | null
}[] = []

socket.on('connect', () => {
  console.log('[bot] connected, joining', code)
  socket.emit(
    'duel:join',
    { code, player: { id: 'bot-test-1', name: 'Бот Тод', avatar: '🤖' } },
    (res: { ok: boolean; error?: string }) => {
      console.log('[bot] join ack:', JSON.stringify(res))
      if (res.ok === false) process.exit(1)
    },
  )
})

socket.on('duel:lobby', (data: unknown) => {
  const room = (data as { room: { players: { playerId: string; ready: boolean }[] } }).room
  console.log('[bot] lobby:', JSON.stringify(room.players))
  // Новая логика лобби: бот тоже жмёт «Готов», когда присоединился
  const me = room.players.find((p) => p.playerId === 'bot-test-1')
  if (room.players.length === 2 && me && !me.ready) {
    setTimeout(() => {
      console.log('[bot] pressing ready')
      socket.emit('duel:ready', { code, playerId: 'bot-test-1', ready: true }, (res: { ok: boolean; error?: string }) =>
        console.log('[bot] ready ack:', JSON.stringify(res)),
      )
    }, 1500)
  }
})

socket.on('duel:countdown', (d: unknown) => console.log('[bot] countdown', JSON.stringify(d)))

socket.on('duel:start', (data: unknown) => {
  const d = data as { questions: { index: number; type: string; options: string[] | null }[] }
  questions = d.questions
  console.log(`[bot] START: ${questions.length} questions`)
  void answerNext(0)
})

async function answerNext(index: number) {
  if (index >= questions.length) {
    console.log('[bot] all answered, waiting for results')
    return
  }
  const q = questions[index]
  await new Promise((r) => setTimeout(r, 900 + Math.random() * 900))
  let answer: string | null = null
  if (q.type === 'TEXT_INPUT') {
    answer = 'hola'
  } else if (q.options && q.options.length) {
    answer = Math.random() < 0.7 ? q.options[0] : q.options[Math.floor(Math.random() * q.options.length)]
  } else {
    answer = ''
  }
  socket.emit(
    'duel:answer',
    { code, playerId: 'bot-test-1', index, answer: answer ?? '' },
    (res: { ok: boolean; correct: boolean; score: number; finished: boolean; error?: string }) => {
      if (res.ok === false) {
        console.log(`[bot] answer ${index} error:`, res.error)
        return
      }
      console.log(
        `[bot] q${index + 1}: ${res.correct ? '✓' : '✗'} score=${res.score}${res.finished ? ' FINISHED' : ''}`,
      )
    },
  )
  void answerNext(index + 1)
}

socket.on('duel:opponentProgress', (d: unknown) => {
  console.log('[bot] opponent progress:', JSON.stringify(d))
})

socket.on('duel:results', (d: unknown) => {
  const r = d as { winnerSlot: string; players: { name: string; score: number }[] }
  console.log('[bot] RESULTS:', r.winnerSlot, JSON.stringify(r.players.map((p) => `${p.name}:${p.score}`)))
  setTimeout(() => process.exit(0), 500)
})

socket.on('duel:error', (d: unknown) => console.log('[bot] error:', JSON.stringify(d)))
socket.on('disconnect', (reason: string) => console.log('[bot] disconnected:', reason))

setTimeout(() => {
  console.log('[bot] timeout exit')
  process.exit(2)
}, 120000)
