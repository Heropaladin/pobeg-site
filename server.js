// ---------------------------------------------------------------------------
// Единый сервер приложения: Next.js + socket.io (дуэли + броуГалли) на ОДНОМ
// порту. Заменяет двухпроцессную схему «Next :3000 + отдельные мини-сервисы на
// 3003/3004», которая несовместима с single-port хостингами (Render): там
// доступен только один порт и одна команда старта.
//
// Режимы:
// - dev  (NODE_ENV !== 'production'): next({ dev: true }) — HMR и всё прочее.
// - prod (NODE_ENV=production, Render): классический production-режим Next.
//
// socket.io прикрепляется к тому же http-серверу на пути /socket.io — ровно
// тот путь, который использует socket.io-client по умолчанию. Клиентские
// страницы (duel-client/broccoli-client) не менялись: на старом z.ai-хостинге
// они по-прежнему работают через шлюз ?XTransformPort=3003/3004 (запросы с
// этим query Caddy проксирует на мини-сервисы), а здесь и на Render тот же
// самый запрос попадает в io ниже — XTransformPort просто игнорируется
// engine.io как неизвестный параметр.
//
// Логика комнат дуэлей и броуГалли не продублирована: она живёт в
// mini-services/*/index.ts (источник правды) и вкомпиливается в socket-dist/
// (см. `bun run build:sockets`). Мини-сервисы продолжают запускаться отдельно
// там, где есть шлюз (dev-стенд), здесь — работают встроенно.
// ---------------------------------------------------------------------------

const { createServer } = require('node:http')
const next = require('next')
const { Server } = require('socket.io')

const port = parseInt(process.env.PORT || '3000', 10)
const hostname = process.env.HOSTNAME || '0.0.0.0'
const dev = process.env.NODE_ENV !== 'production'

const app = next({ dev, hostname, port })
const handle = app.getRequestHandler()

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    handle(req, res)
  })

  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: { origin: '*', methods: ['GET', 'POST'] },
    pingTimeout: 60000,
    pingInterval: 25000,
  })

  // Встроенные socket-сервисы: та же логика, что и в мини-сервисах.
  process.env.SOCKET_EMBEDDED = '1'
  const duel = require('./socket-dist/duel.cjs')
  const broccoli = require('./socket-dist/broccoli.cjs')
  duel.startDuelService({ io })
  broccoli.startBroccoliService({ io })

  httpServer.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port} (Next.js + socket.io: duels + broccoli embedded)`)
  })
}).catch((err) => {
  console.error('[server] fatal error during startup:', err)
  process.exit(1)
})
