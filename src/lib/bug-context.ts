'use client'

import { create } from 'zustand'

// ─── Контекст баг-репорта (куда приложить автоматически) ────────────────────────
// Кнопка «🐞» доступна с любого экрана; чтобы учителю не приходилось угадывать,
// О КАКОМ задании/вопросе пишут, компоненты сами обновляют контекст:
//   • app.tsx кладёт текущую вкладку (базовый view);
//   • урок/соло/блоки уточняют: юнит, задание, текст вопроса;
//   • «Побег»/«Домашка» и прочие — просто своё имя экрана.
// Репорт уезжает на сервер вместе с этим снимком экрана.

export interface BugContext {
  /** Экран/вкладка: «Обучение», «Соло», «Урок», «Побег», «Домашка»… */
  view: string
  /** Название юнита, если известно */
  unitTitle?: string
  /** Задание/шаг (название теста, «Шаг 3 · Проверка»…) */
  taskTitle?: string
  /** Текст вопроса/слова, с которым игрок был в момент репорта */
  prompt?: string
}

interface BugContextState {
  context: BugContext | null
  /** Патч поверх текущего контекста: undefined-поля не перетираются */
  set: (patch: Partial<BugContext> & { view?: string }) => void
}

export const useBugContext = create<BugContextState>((set) => ({
  context: null,
  set: (patch) =>
    set((s) => {
      const prev = s.context ?? { view: '' }
      // undefined-поля НЕ стирают прежние значения: урок уточняет вопрос,
      // не теряя юнит; смена вкладки сбрасывает остальное сама (view + undefined)
      return {
        context: {
          view: patch.view ?? '',
          unitTitle: patch.unitTitle ?? prev.unitTitle,
          taskTitle: patch.taskTitle ?? prev.taskTitle,
          prompt: patch.prompt ?? prev.prompt,
        },
      }
    }),
}))

// Смена вкладки: сбрасываем уточнения и ставим новый экран
export function resetBugContext(view: string): void {
  useBugContext.setState({ context: { view } })
}

// Компонент-экран обновляет только уточнения (юнит/задание/вопрос)
export function updateBugContext(patch: Partial<Omit<BugContext, 'view'>> & { view?: string }): void {
  useBugContext.getState().set(patch)
}
