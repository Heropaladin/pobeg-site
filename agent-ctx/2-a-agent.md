# Task 2-a — Редактор юнитов для учителя (god-режим)

## Выполнено

### A. Backend — шаги урока (новые маршруты)
- `src/app/api/units/[id]/steps/route.ts` — GET (список шагов orderBy order asc) + POST (создание: kind/title/subtitle/body/order; без order — последним (max+1); валидация kind по ['INTRO','THEORY','QUIZ','VOCABULARY','VOCAB_TEST']; body по умолчанию для каждого kind).
- `src/app/api/steps/[id]/route.ts` — PATCH (title/subtitle/kind/body как Prisma.InputJsonValue) + DELETE.
- `src/app/api/units/[id]/steps/reorder/route.ts` — POST { ids: string[] } → order=index; проверка, что все id принадлежат юниту (чужие → 400); $transaction.

### B. Backend — требования к ответу вопросов
- POST `/api/units/[id]/questions` и PATCH `/api/questions/[id]`: принимают minWords (int 0..50) и requiredTokens («a|b|c» или «a,b,c» → нормализация в «a|b|c», trim+lowercase).
- GET `/api/units/[id]`, POST `/api/questions/by-ids`, POST `/api/questions/generate` — возвращают minWords/requiredTokens (by-ids и generate дополнены явно).
- POST `/api/units/[id]/questions` теперь принимает ruleTag (раньше был только в PATCH).

### C. Проверка требований к ответу (frontend)
- `src/lib/answer-match.ts`: добавлены `AnswerRequirements`, `AnswerEvaluationWithRequirements`, `evaluateTextAnswerWithRequirements(typed, correctAnswer, req?)` и `textRequirementsOf(q)` (разбор полей вопроса в req; undefined, если требований нет).
  Логика: сначала evaluateTextAnswer (мягкое сравнение); если совпало — требования по normalizeAnswer(typed) (краткие формы раскрыты): слов >= minWords; каждый requiredToken присутствует целым словом (составной токен «I'm» → «i am» — как последовательные слова). requiredTokens = «достаточно ОДНОГО из списка» (am|is|are для present continuous — вспомогательный глагол зависит от подлежащего). Не выполнено → correct=false + requirementHint по-русски.
- Переключены проверки TEXT_INPUT там, где есть объект вопроса:
  - `lesson-stepper.tsx`: LessonQuiz + AdaptiveQuiz (evaluateTextAnswerWithRequirements; requirementHint добавляется к explanation в QuizReveal; toQuizQuestion прокидывает minWords/requiredTokens в QuizQuestion). VOCAB_TEST оставлен на evaluateTextAnswer (у слов нет требований).
  - `quiz-runner.tsx` (соло): requirements + hint в explanation.
  - `speedrun-runner.tsx` (спринт): requirements учитываются в верности (hint не показывается — нет экрана разбора).
  - `duel-match.tsx` НЕ менялся: дуэли проверяются на сервере duel-service.
- Синхронизация копий: в `mini-services/duel-service/answer-match.ts` и `mini-services/broccoli-service/answer-match.ts` дописана самодостаточная версия (существующие exports сохранены, логика вызовов НЕ менялась). Оба сервиса компилируются (`bun build --target=bun` OK).

### D. Редактор юнита (главное)
- `src/components/duel/unit-editor.tsx` (новый, ~2080 строк, 'use client'): полноэкранная замена контента юнита; шапка «Редактор: <юнит>» + выход; табы «Шаги урока / Вопросы / Слова / Грамматика»; после каждого сохранения — reload GET /api/units/[id].
  - Шаги: карточки с бейджем kind (Обзор/Теория/Проверка/Слова/Тест слов), стрелки вверх/вниз (reorderSteps всем списком), Редактировать (Dialog по kind), Удалить (AlertDialog). Пустой список → «Шаги не настроены — урок собирается автоматически; добавьте первый шаг». Добавление — кнопки-иконки 5 видов (создаётся с дефолтным title и сразу открывается форма).
    - INTRO: objectives/applications (списки строк, пустые черновики чистятся при сохранении), аудио (body.audioUrl).
    - THEORY: аудио + секции (добавить/удалить/переместить): heading, абзацы (строки; **жирный**), примеры «text | translation», bullets (lead+text, существующие examples пунктов сохраняются), callout (title+text), таблица (первая строка — заголовки, ячейки через «|»).
    - QUIZ: intro, batchSize, чекбокс-выбор вопросов юнита (prompt + бейджи type/topic). body.rules сохраняется как есть (не редактируется).
    - VOCABULARY: intro. VOCAB_TEST: intro + слова (term + переводы «пол|этаж»).
  - Вопросы: список (prompt, бейджи, число эталонов, значок требований ShieldCheck с tooltip, аудио-превью), Редактировать/Удалить (подтверждение). Диалог: тип/тема (Select), prompt; MULTIPLE_CHOICE/LISTENING — варианты-строки с радио «правильный»; TEXT_INPUT — «Принимаемые ответы» (список эталонов, склеиваются «|», подсказка про мягкое сравнение), «Минимум слов» (0 = нет), «Обязательные слова» (запятая/«|», достаточно одного), explanation, audioText/audioUrl (+ загрузка mp3), imageUrl, ruleTag. Тестер ответа: input + «Проверить» → evaluateTextAnswerWithRequirements (верно/неверно, строго/мягко, issues, requirementsMet, hint) — учитель сразу видит, как оценится ответ ученика.
  - Слова: список (термин—перевод, бейдж слово/фраза, прослушивание), инлайн-правка (term/translation/transcription/example/kind/audioUrl), загрузка/удаление аудио прямо в строке, форма добавления.
  - Грамматика: список + диалог добавления/правки (title, explanation, примеры «text — translation» построчно), удаление с подтверждением.
- `unit-view.tsx`: компактная кнопка «Редактор» (Settings2) в шапке юнита — ТОЛЬКО при useGodMode.enabled && isGodAccount(useAuthState.auth?.username) (паттерн godActive из profile-view); открытие — полноэкранная замена (UnitEditor), выход — reload контента юнита.
- `src/lib/api.ts`: блок «// ─── Редактор юнитов (Task 2-a) ───» в конце объекта api: getUnitSteps, createStep, updateStep, deleteStep, reorderSteps, updateGrammar; расширены updateQuestion/addQuestion (minWords/requiredTokens, ruleTag) и updateWord (kind); CONTENT_MUTATION_RE дополнен steps (снапшот контента).
- `src/lib/types.ts`: QuestionItem и QuizQuestion получили minWords?: number; requiredTokens?: string.
- words: POST `/api/units/[id]/words` принимает kind/audioUrl; PATCH `/api/words/[id]` принимает kind (WORD|PHRASE, валидация).
- grammar: PATCH `/api/grammar/[id]` (новый обработчик: title/explanation/examples).

## Проверки
- `bun run lint` — 0 ошибок, 0 предупреждений.
- `bunx tsc --noEmit`: в моих файлах 0 ошибок (в репо осталось 17 ПРЕД-существующих ошибок в чужих файлах: avatar/upload Buffer-типы, content/restore options:null, frog-scene, api.ts CustomShopAvatar без импорта — были до задачи, не трогал, чтобы не конфликтовать с 2-b).
- curl-тесты на :3000 (юнит cmw1ufuk30001v58uaxmjvb4i): GET/POST/PATCH/DELETE шагов, reorder (включая 400 на чужой id), POST/PATCH вопроса с требованиями (запятая → «|»), by-ids/units/generate отдают minWords/requiredTokens, words kind+audioUrl, grammar PATCH — всё OK. Тестовые данные УДАЛЕНЫ.
- Тест логики answer-match (временный bun-скрипт, удалён): 11 кейсов — строго/мягко/артикли/маячки/minWords/requiredTokens/краткие формы — поведение соответствует ТЗ.
- dev.log — ошибок компиляции нет; GET / 200.
- Временные скрипты удалены (*.tmp.js не осталось).

## Не сделано / решения
- Правила QUIZ (body.rules) не редактируются — сохраняются как есть (разрешено ТЗ: «редактирование правил можно опустить»).
- requiredTokens трактуются как «достаточно ОДНОГО из перечисленных» (по примеру ТЗ «am|is|are для present continuous» — требовать все три в одном ответе невозможно); подсказка учителю в форме поясняет это.
- Дуэли (duel-service) по-прежнему проверяют ответы без требований — проверка на сервере, логику сервиса менять запрещено ТЗ.
- Пред-существующие tsc-ошибки в чужих файлах не исправлял (зона 2-b / риск конфликтов).

## Файлы
Созданы: `src/app/api/units/[id]/steps/route.ts`, `src/app/api/units/[id]/steps/reorder/route.ts`, `src/app/api/steps/[id]/route.ts`, `src/components/duel/unit-editor.tsx`.
Изменены: `src/lib/answer-match.ts`, `src/lib/types.ts`, `src/lib/api.ts`, `src/app/api/units/[id]/questions/route.ts`, `src/app/api/questions/[id]/route.ts`, `src/app/api/questions/by-ids/route.ts`, `src/app/api/questions/generate/route.ts`, `src/app/api/units/[id]/words/route.ts`, `src/app/api/words/[id]/route.ts`, `src/app/api/grammar/[id]/route.ts`, `src/components/duel/lesson-stepper.tsx`, `src/components/duel/quiz-runner.tsx`, `src/components/duel/speedrun-runner.tsx`, `src/components/duel/unit-view.tsx`, `mini-services/duel-service/answer-match.ts`, `mini-services/broccoli-service/answer-match.ts`.
НЕ трогал (по ТЗ): prisma/schema.prisma, src/lib/server/*, src/instrumentation.ts, package.json, start.sh, leaderboard-view.tsx, profile-view.tsx.
