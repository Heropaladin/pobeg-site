# duel-service

Мини-сервис real-time дуэлей (Bun + socket.io) для приложения изучения языков. Два игрока подключаются к комнате, получают одинаковый набор вопросов, отвечают независимо, видят прогресс соперника в реальном времени и получают результат.

## Запуск

```bash
bun install
bun run dev   # bun --hot index.ts
```

Сервис слушает порт **3003**, socket.io `path: '/'` (используется гейтвеем/Caddy — не менять). Все состояния дуэлей хранятся в памяти. Комнаты автоматически удаляются: старше 3 часов либо в статусе FINISHED старше 30 минут (проверка раз в 10 минут).

## Получение вопросов

При создании дуэли сервис делает server-to-server запрос в основное Next.js-приложение:

```
POST http://localhost:3000/api/questions/generate
{ courseId, unitIds, totalQuestions, timePerQuestion, distribution }
```

При неудаче — ack `{ ok: false, error: "Не удалось собрать вопросы. Проверьте, что основное приложение запущено." }`.

## Протокол

### Клиент → сервер

| Событие | Payload | Ack |
| --- | --- | --- |
| `duel:create` | `{ settings: { courseId, unitIds, totalQuestions (1..50), timePerQuestion (5..120), distribution }, player: { id, name (1..24), avatar } }` | `{ ok, code }` |
| `duel:join` | `{ code, player: { id, name, avatar } }` | `{ ok }` / `{ ok: false, error }` |
| `duel:answer` | `{ code, playerId, index, answer }` | `{ ok, correct, correctAnswer, explanation, scoreGained, score, finished, totalScore }` |
| `duel:timeout` | `{ code, playerId, index }` | как `duel:answer`, но засчитывается неверный пустой ответ |
| `duel:leave` | `{ code, playerId }` | — |

Код комнаты — 4 символа из алфавита `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (без похожих символов). Повторный `duel:join` с тем же `playerId` — реконнект: обновляется socketId.

Ошибки `duel:join`: «Дуэль не найдена», «Дуэль уже началась», «В дуэли уже два игрока», «Вы уже в этой дуэли» (→ реконнект, ok).

### Сервер → клиент

| Событие | Payload |
| --- | --- |
| `duel:lobby` | `{ room: { code, status, settings: { courseName, courseEmoji, unitTitles, totalQuestions, timePerQuestion }, players: [{ slot, name, avatar }] } }` |
| `duel:countdown` | `{ seconds: 3 }` — после подключения второго игрока |
| `duel:start` | `{ questions: [{ id, index, type, topic, prompt, options, audioText, speechLang }], totalQuestions, timePerQuestion, startedAt }` — без correctAnswer/explanation |
| `duel:opponentProgress` | `{ index, score, correctCount, finished }` — только сопернику |
| `duel:opponentLeft` | `{ reason: "Соперник покинул дуэль" }` |
| `duel:results` | `{ winnerSlot: 'p1'\|'p2'\|'tie', forfeit?, players: [{ slot, playerId, name, avatar, score, correctCount, finished }], summary: [{ index, prompt, topic, correctAnswer, p1: { answer, correct }, p2: { answer, correct } }], settings }` |

### Жизненный цикл

1. `duel:create` → комната WAITING, создатель — slot 1.
2. `duel:join` → slot 2, `duel:lobby` + `duel:countdown` (3 с), затем `duel:start`.
3. Ответы: очки за верный ответ `100 + round(50 * timeLeftMs / (timePerQuestion*1000))`. Для TEXT_INPUT нормализация (нижний регистр, пробелы, пунктуация `¡!¿?.,;:"«»()-`), `correctAnswer` может содержать варианты через `|`. Просрочка — `duel:timeout`.
4. Когда оба завершили → `duel:results`. Если соперник вышел из ACTIVE-дуэли — победа оставшегося игрока с флагом `forfeit: true`.
