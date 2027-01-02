'use client'

// ─── Блочный редактор юнита «эталон Gemini» (Notion/Craft/Stepik-стиль) ────────
// ОДИН экран: сверху — перетаскиваемые плашки шагов, ниже — блоки активного
// шага (текст, врезка, бейджи+примеры, карточки слов, мини-тест, таблица,
// медиа). Блоки перетаскиваются @dnd-kit/core, между ними и внизу «+ Добавить
// блок». Никаких боковых меню и отдельных роутов: переключение «Редактор /
// Режим ученика» — пилюлей в шапке, превью рендерится на том же экране.
//
// Медиа (картинки/MP3) при выборе файла уезжают в Supabase Storage, в стейт
// блока сохраняется ПРЯМАЯ публичная ссылка (publicUrl) — никакой base64 и
// blob:-ссылок (см. src/lib/media.ts).
//
// Кнопка «Сохранить» ОДНА (липкая в шапке, Ctrl+S): отправляет весь объект
// юнита (шаги + блоки) в колонку Unit.content (JSONB) через PUT
// /api/units/[id]/content. Заголовок/категория юнита сохраняются тем же
// кликом (PATCH /api/units/[id]).
//
// ИСТОРИЯ ПРАВОК: Ctrl+Z / Ctrl+Shift+Z (и кнопки ↶/↷ в шапке) откатывают и
// возвращают действия редактора — удаление блока/шага, добавление, правки.
// В полях ввода работает нативный undo браузера; набор текста склеивается в
// один шаг истории. Каждый ТИП блока имеет свой цвет шапки (тест — фиолетовый,
// словарь — небесный, сборка — оранжевый…) — раньше все были бирюзовыми.
// У примеров бейджей кнопка загрузки MP3 заменена на АВТОЗАПОЛНЕНИЕ из словаря
// (Sparkles): перевод, транскрипция, MP3 и картинка одним тапом.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { pluralRu } from '@/lib/player'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { api } from '@/lib/api'
import type { VocabularyEntryDto } from '@/lib/api'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { langFromSpeechLang, langSamples } from '@/lib/langs'
import { uploadLessonMedia, type MediaKind } from '@/lib/media'
import {
  createLessonBlock,
  drillItemAnswerable,
  drillTopics,
  inlineQuestionAnswerable,
  isPenaltyLessonBlock,
  isTaskLessonBlock,
  lessonBlocksSummary,
  mergeTaskStepsIntoTheories,
  newInlineQuizQuestion,
  normalizeUnitContent,
  quizAcceptedAnswers,
  stepsToContent,
  taskBlockTitle,
  type BadgeExample,
  type ContentStep,
  type DrillItem,
  type GalinkiBlock,
  type AssignmentBlock,
  type InlineQuizQuestion,
  type LessonBlock,
  type LessonBlockType,
  type QuizLessonBlock,
  type QuizQuestionType,
  type TypingBlock,
  type UnitContent,
  type WordAssemblyBlock,
} from '@/lib/lesson-content'
import type { UnitDetail } from '@/lib/types'
import { AudioChip, LessonContentView } from './blocks-view'
import { VocabularyPickerDialog } from './vocabulary-picker-dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bold,
  Check,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  Copy,
  FileCode2,
  Gamepad2,
  GripVertical,
  Headphones,
  Highlighter,
  HelpCircle,
  Image as ImageIcon,
  Italic,
  Keyboard,
  Languages,
  Layers,
  Link2,
  List,
  ListChecks,
  Loader2,
  Mic,
  Music,
  Pencil,
  Plus,
  Puzzle,
  Redo2,
  RefreshCw,
  Sparkles,
  Table as TableIcon,
  Trash2,
  Type,
  Undo2,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react'

// ── Палитра типов блоков («+ Добавить блок») ───────────────────────────────────

// Палитра «Добавить блок» — только КОНТЕНТНЫЕ блоки (теория, словарь, таблица…).
// Решаемые задания (тест, сборка слова, ввод слова) собраны в отдельную кнопку
// «+ Задание», а их штрафные версии — в «+ Штрафное задание» (см. TaskPickerMenu):
// учитель на одной странице набирает обычные задания, а ниже отдельным блоком —
// штрафные.
const BLOCK_PALETTE: {
  type: LessonBlockType
  variant?: 'standard' | 'callout'
  title: string
  desc: string
  icon: ReactNode
  color: string
}[] = [
  { type: 'text', variant: 'standard', title: 'Текст / Теория', desc: 'Абзац с форматированием и озвучкой', icon: <Type className="h-4 w-4" />, color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { type: 'text', variant: 'callout', title: 'Важное правило (Врезка)', desc: 'Оранжевый акцентный блок для правил', icon: <AlertCircle className="h-4 w-4" />, color: 'bg-orange-50 text-orange-600 border-orange-200' },
  { type: 'badge_rule', title: 'Бейджи + Примеры', desc: 'Плашки (am/is/are) и фразы с переводом и озвучкой', icon: <Layers className="h-4 w-4" />, color: 'bg-teal-50 text-teal-600 border-teal-200' },
  { type: 'vocabulary', title: 'Карточки слов (Словарь)', desc: 'Карточки из Глобального словаря: слово, перевод под спойлером, аудио и фото', icon: <BookOpen className="h-4 w-4" />, color: 'bg-sky-50 text-sky-600 border-sky-200' },
  { type: 'vocabulary', variant: 'callout', title: 'Карточки слов — перевод сразу', desc: 'Тот же словарь, но перевод виден сразу, без спойлеров', icon: <BookOpen className="h-4 w-4" />, color: 'bg-sky-50 text-sky-600 border-sky-200' },
  { type: 'table', title: 'Таблица правил', desc: 'Визуальная сетка строк и столбцов', icon: <TableIcon className="h-4 w-4" />, color: 'bg-indigo-50 text-indigo-600 border-indigo-200' },
  { type: 'media', title: 'Медиа (Фото / Аудио)', desc: 'Загрузка картинки и аудиоплеер', icon: <ImageIcon className="h-4 w-4" />, color: 'bg-rose-50 text-rose-600 border-rose-200' },
  { type: 'pronunciation', title: 'Произношение', desc: 'Послушай эталон — повтори вслух — мягкая проверка записи', icon: <Mic className="h-4 w-4" />, color: 'bg-cyan-50 text-cyan-600 border-cyan-200' },
  { type: 'dictation', title: 'Диктант (слушай и пиши)', desc: 'Ученик слушает аудио и записывает услышанное; мягкая проверка: i am = i’m', icon: <Headphones className="h-4 w-4" />, color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  { type: 'matching', title: 'Сопоставление (соедини пары)', desc: 'Две колонки: слева варианты, справа перемешанные — ученик соединяет пары', icon: <Link2 className="h-4 w-4" />, color: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' },
  { type: 'infinite_drill', title: 'Бесконечный тренажер', desc: 'Выбор тем, бесконечный цикл вопросов и живая статистика', icon: <Zap className="h-4 w-4" />, color: 'bg-yellow-50 text-yellow-600 border-yellow-200' },
  { type: 'galinki', title: 'Тренажёр «ГалИНКИ»', desc: 'SRS-карточки: слова юнита или свои из словаря; цель «5 минут / 30 баллов» — Дальше загорается по цели, тренажёры юнита связаны', icon: <Gamepad2 className="h-4 w-4" />, color: 'bg-teal-50 text-teal-600 border-teal-200' },
  { type: 'assignment', title: 'Домашнее задание', desc: 'Форма «сочинение / перевод текста»: ученик пишет работу и отправляет на проверку', icon: <ClipboardList className="h-4 w-4" />, color: 'bg-fuchsia-50 text-fuchsia-600 border-fuchsia-200' },
]

// Решаемые задания: обычные (кнопка «+ Задание») и штрафные
// (кнопка «+ Штрафное задание» — для теста/сборки/ввода/диктанта/сопоставления;
// произношение всегда обычное — проверка мягкая и штрафов за акцент не бывает)
export type TaskBlockType = 'quiz' | 'word_assembly' | 'typing' | 'dictation' | 'matching' | 'pronunciation'
const TASK_TYPES: { type: TaskBlockType; title: string; desc: string; icon: string }[] = [
  { type: 'quiz', title: 'Тест (4 варианта)', desc: 'Вопросы с выбором варианта и вводом текста, по одному на странице', icon: '🎯' },
  { type: 'word_assembly', title: 'Сборка слова', desc: 'Ученик собирает слово из перемешанных букв', icon: '🧩' },
  { type: 'typing', title: 'Ввод слова вручную', desc: 'Ученик печатает ответ целиком; можно задать несколько принятых вариантов', icon: '⌨️' },
  { type: 'dictation', title: 'Диктант (слушай и пиши)', desc: 'Ученик слушает аудио и записывает услышанное; проверка мягкая: и i am, и i’m — верно', icon: '🎧' },
  { type: 'matching', title: 'Сопоставление', desc: 'Соедини пары: слева варианты, справа перемешанные', icon: '🔗' },
  { type: 'pronunciation', title: 'Произношение', desc: 'Послушать эталон → повторить вслух → мягкая проверка записи', icon: '🎙️' },
]

const BLOCK_TYPE_LABEL: Record<LessonBlockType, string> = {
  text: 'Текст / Теория',
  badge_rule: 'Бейджи и примеры',
  vocabulary: 'Карточки слов (Словарь)',
  quiz: 'Тест',
  table: 'Таблица',
  media: 'Медиа (Фото + Аудио)',
  word_assembly: 'Сборка слова',
  typing: 'Ввод слова',
  dictation: 'Диктант',
  matching: 'Сопоставление',
  pronunciation: 'Произношение',
  infinite_drill: 'Бесконечный тренажёр',
  galinki: 'Тренажёр «ГалИНКИ»',
  assignment: 'Домашнее задание',
}

// ── Цветовая система типов блоков ─────────────────────────────────────────────
// Раньше все карточки были бирюзовыми: шапки, кнопки, подсказки сливались в одно
// пятно одного цвета, глазу не за что зацепиться. Теперь ТИП блока читается по
// цвету шапки и акцентов: теория — зелёная, правила — бирюза, словарь — небесный,
// тест — фиолетовый, сборка слова — оранжевая, ввод — лаймовый, таблица —
// индиго, медиа — розовое, тренажёр — янтарный; штрафные по-прежнему красные.
// Первичные действия страницы (Сохранить, «+ Задание», «Выбрать из словаря»)
// остаются бирюзовыми — это цвет продукта, а не конкретного блока.
interface BlockTheme {
  /** рамка карточки */
  border: string
  /** рамка при наведении */
  borderHover: string
  /** шапка: фон + нижняя граница */
  head: string
  /** квадратик иконки типа */
  icon: string
  /** подпись типа в шапке */
  label: string
  /** мягкая акцентная кнопка «+ …» в теле блока */
  add: string
}

const BLOCK_THEME: Record<LessonBlockType, BlockTheme> = {
  text: {
    border: 'border-emerald-200/80',
    borderHover: 'hover:border-emerald-400',
    head: 'border-emerald-100 bg-emerald-50/60',
    icon: 'bg-emerald-100 text-emerald-600',
    label: 'text-emerald-700',
    add: 'bg-emerald-100 text-emerald-700 hover:bg-emerald-500 hover:text-white',
  },
  badge_rule: {
    border: 'border-[#A7E8DC]',
    borderHover: 'hover:border-[#00B49D]',
    head: 'border-[#C6EFE7] bg-[#E6F7F4]/50',
    icon: 'bg-[#C6EFE7] text-[#00775F]',
    label: 'text-[#00775F]',
    add: 'bg-[#E6F7F4] text-[#009682] hover:bg-[#00B49D] hover:text-white',
  },
  vocabulary: {
    border: 'border-sky-200',
    borderHover: 'hover:border-sky-400',
    head: 'border-sky-100 bg-sky-50/60',
    icon: 'bg-sky-100 text-sky-600',
    label: 'text-sky-700',
    add: 'bg-sky-100 text-sky-700 hover:bg-sky-500 hover:text-white',
  },
  quiz: {
    border: 'border-violet-200',
    borderHover: 'hover:border-violet-400',
    head: 'border-violet-100 bg-violet-50/60',
    icon: 'bg-violet-100 text-violet-600',
    label: 'text-violet-700',
    add: 'bg-violet-100 text-violet-700 hover:bg-violet-500 hover:text-white',
  },
  table: {
    border: 'border-indigo-200',
    borderHover: 'hover:border-indigo-400',
    head: 'border-indigo-100 bg-indigo-50/60',
    icon: 'bg-indigo-100 text-indigo-600',
    label: 'text-indigo-700',
    add: 'bg-indigo-100 text-indigo-700 hover:bg-indigo-500 hover:text-white',
  },
  media: {
    border: 'border-rose-200',
    borderHover: 'hover:border-rose-400',
    head: 'border-rose-100 bg-rose-50/60',
    icon: 'bg-rose-100 text-rose-600',
    label: 'text-rose-700',
    add: 'bg-rose-100 text-rose-700 hover:bg-rose-500 hover:text-white',
  },
  word_assembly: {
    border: 'border-orange-200',
    borderHover: 'hover:border-orange-400',
    head: 'border-orange-100 bg-orange-50/60',
    icon: 'bg-orange-100 text-orange-600',
    label: 'text-orange-700',
    add: 'bg-orange-100 text-orange-700 hover:bg-orange-500 hover:text-white',
  },
  typing: {
    border: 'border-lime-300',
    borderHover: 'hover:border-lime-500',
    head: 'border-lime-200 bg-lime-50/70',
    icon: 'bg-lime-200 text-lime-700',
    label: 'text-lime-700',
    add: 'bg-lime-100 text-lime-700 hover:bg-lime-500 hover:text-white',
  },
  dictation: {
    border: 'border-emerald-300',
    borderHover: 'hover:border-emerald-500',
    head: 'border-emerald-200 bg-emerald-50/70',
    icon: 'bg-emerald-200 text-emerald-700',
    label: 'text-emerald-700',
    add: 'bg-emerald-100 text-emerald-700 hover:bg-emerald-500 hover:text-white',
  },
  matching: {
    border: 'border-fuchsia-300',
    borderHover: 'hover:border-fuchsia-500',
    head: 'border-fuchsia-200 bg-fuchsia-50/70',
    icon: 'bg-fuchsia-200 text-fuchsia-700',
    label: 'text-fuchsia-700',
    add: 'bg-fuchsia-100 text-fuchsia-700 hover:bg-fuchsia-500 hover:text-white',
  },
  pronunciation: {
    border: 'border-cyan-200',
    borderHover: 'hover:border-cyan-400',
    head: 'border-cyan-100 bg-cyan-50/60',
    icon: 'bg-cyan-100 text-cyan-600',
    label: 'text-cyan-700',
    add: 'bg-cyan-100 text-cyan-700 hover:bg-cyan-500 hover:text-white',
  },
  infinite_drill: {
    border: 'border-amber-200',
    borderHover: 'hover:border-amber-400',
    head: 'border-amber-100 bg-amber-50/70',
    icon: 'bg-amber-100 text-amber-600',
    label: 'text-amber-700',
    add: 'bg-amber-100 text-amber-700 hover:bg-amber-500 hover:text-white',
  },
  galinki: {
    border: 'border-teal-300',
    borderHover: 'hover:border-teal-500',
    head: 'border-teal-200 bg-teal-50/60',
    icon: 'bg-teal-100 text-teal-600',
    label: 'text-teal-700',
    add: 'bg-teal-100 text-teal-700 hover:bg-teal-500 hover:text-white',
  },
  assignment: {
    border: 'border-fuchsia-200',
    borderHover: 'hover:border-fuchsia-400',
    head: 'border-fuchsia-100 bg-fuchsia-50/60',
    icon: 'bg-fuchsia-100 text-fuchsia-600',
    label: 'text-fuchsia-700',
    add: 'bg-fuchsia-100 text-fuchsia-700 hover:bg-fuchsia-500 hover:text-white',
  },
}

/** Иконка типа блока для шапки карточки (цвет задаёт BLOCK_THEME) */
function blockIcon(type: LessonBlockType): ReactNode {
  switch (type) {
    case 'text':
      return <Type className="h-3.5 w-3.5" />
    case 'badge_rule':
      return <Layers className="h-3.5 w-3.5" />
    case 'vocabulary':
      return <BookOpen className="h-3.5 w-3.5" />
    case 'quiz':
      return <ListChecks className="h-3.5 w-3.5" />
    case 'table':
      return <TableIcon className="h-3.5 w-3.5" />
    case 'media':
      return <ImageIcon className="h-3.5 w-3.5" />
    case 'word_assembly':
      return <Puzzle className="h-3.5 w-3.5" />
    case 'typing':
      return <Keyboard className="h-3.5 w-3.5" />
    case 'dictation':
      return <Headphones className="h-3.5 w-3.5" />
    case 'matching':
      return <Link2 className="h-3.5 w-3.5" />
    case 'pronunciation':
      return <Mic className="h-3.5 w-3.5" />
    case 'infinite_drill':
      return <Zap className="h-3.5 w-3.5" />
    case 'galinki':
      return <Gamepad2 className="h-3.5 w-3.5" />
    case 'assignment':
      return <ClipboardList className="h-3.5 w-3.5" />
  }
}

// Ограничения истории undo/redo: 60 шагов; быстрая серия правок (набор текста)
// склеивается в один шаг истории, если между правками меньше 700 мс
const HISTORY_LIMIT = 60
const HISTORY_COALESCE_MS = 700

// Прилагательное языка курса для плейсхолдеров карточек слов
function langAdj(name: string): string {
  const n = name.toLowerCase()
  if (n.includes('испан')) return 'испанском'
  if (n.includes('англи')) return 'английском'
  if (n.includes('япон')) return 'японском'
  if (n.includes('немец')) return 'немецком'
  if (n.includes('франц')) return 'французском'
  return 'изучаемом'
}

// Тот же язык в именительном падеже: «Целевое слово (английский)»,
// «Категория юнита (английский язык)» — раньше стояло «английском язык»
function langAdjNom(name: string): string {
  const n = name.toLowerCase()
  if (n.includes('испан')) return 'испанский'
  if (n.includes('англи')) return 'английский'
  if (n.includes('япон')) return 'японский'
  if (n.includes('немец')) return 'немецкий'
  if (n.includes('франц')) return 'французский'
  return 'изучаемый'
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`
}

// ── Общий конвейер «Из словаря»: поиск → автосборка → словарь → топик юнита ────
// Учитель пишет слово в блоке (сборка слова, вопрос теста) и жмёт «Из словаря»:
//   • слово есть в Глобальном словаре — карточка подтягивается целиком;
//   • слова нет — карточка собирается автоматически (перевод, транскрипция, MP3,
//     картинка), сохраняется в словарь и ПРИВЯЗЫВАЕТСЯ к юниту (строка Word):
//     в пикере «Выбрать из словаря» и в колодах ГалИНКИ слово появляется в топике
//     этого юнита («Юнит 0. …») — как будто учитель добавил его вручную.

export interface DictSyncOutcome {
  entry: VocabularyEntryDto
  /** Слово создано сейчас (в словаре его не было) */
  created: boolean
  /** Слово привязано к юниту (или уже лежало в нём) */
  linkedToUnit: boolean
  /** Предупреждения автосборки (перевод не нашёлся, картинки нет и т.п.) */
  warnings: string[]
}

/** Привязка слова к юниту (топик «Юнит N» в пикерах/колодах): строка Word в юните.
 *  Уже привязанное слово не дублируется; сбой привязки не роняет синхронизацию. */
async function linkWordToUnitIfNeeded(entry: VocabularyEntryDto, unitId: string, unitTerms: string[]): Promise<boolean> {
  const key = entry.word.trim().toLowerCase()
  if (!key) return false
  if (unitTerms.includes(key)) return true
  try {
    await api.addWords(unitId, [
      {
        term: entry.word,
        // В строке юнита перевод обязателен — без него слово не попадёт в тест слов;
        // если автосборка перевода не дала, ставим заглушку (учитель поправит)
        translation: entry.translation.trim() || '—',
        transcription: entry.transcription,
        ...(entry.audioUrl.trim() ? { audioUrl: entry.audioUrl } : {}),
      },
    ])
    return true
  } catch {
    return false
  }
}

/** Найти слово в Глобальном словаре; нет — собрать и сохранить; в обоих случаях
 *  слово оказывается привязано к топику юнита. Если слово уже лежит в словаре,
 *  но у него пусты картинка/MP3/перевод/транскрипция — недостающее ДОЗАПОЛНЯЕТСЯ
 *  (автосборка с existingId трогает только пустые поля, ручное не затирает),
 *  и словарная запись обновляется. Бросает Error с русским текстом. */
async function ensureDictionaryWord(word: string, courseLang: string, unitId: string, unitTerms: string[]): Promise<DictSyncOutcome> {
  const key = word.trim().replace(/\s+/g, ' ').toLowerCase()
  if (!key) throw new Error('Введите слово — кнопке нечего искать в словаре')
  // 1. Точное совпадение в словаре (поиск сервера шире — по подстроке и переводу,
  //    поэтому сравниваем строго)
  const res = await api.getVocabulary(word)
  const found = res.words.find((e) => e.word.trim().toLowerCase() === key)
  if (found) {
    // Слово уже в словаре. Пустые картинка/MP3/перевод/транскрипция? — дозаполняем:
    // автосборка с existingId собирает ТОЛЬКО пустые поля (заполненные не трогает)
    const missingAudio = !found.audioUrl.trim()
    const missingImage = !found.imageUrl.trim()
    const missingTranslation = !found.translation.trim()
    const missingTranscription = !found.transcription.trim()
    if (missingAudio || missingImage || missingTranslation || missingTranscription) {
      try {
        const enriched = await api.autoEnrichWord(found.word, found.language || courseLang, 'ru', found.id)
        const merged = enriched.word
        const patch = {
          word: merged.word || found.word,
          translation: merged.translation || found.translation,
          transcription: merged.transcription || found.transcription,
          audioUrl: merged.audioUrl || found.audioUrl,
          imageUrl: merged.imageUrl || found.imageUrl,
          imageThumbUrl: merged.imageThumbUrl || found.imageThumbUrl || '',
          language: merged.language || found.language,
        }
        await api.updateVocabularyWord(found.id, patch)
        const entry: VocabularyEntryDto = { ...found, ...patch }
        const linked = await linkWordToUnitIfNeeded(entry, unitId, unitTerms)
        return { entry, created: false, linkedToUnit: linked, warnings: enriched.warnings ?? [] }
      } catch {
        // Дозаполнение не удалось — работаем с тем, что уже есть в словаре
      }
    }
    const linked = await linkWordToUnitIfNeeded(found, unitId, unitTerms)
    return { entry: found, created: false, linkedToUnit: linked, warnings: [] }
  }
  // 2. Автосборка карточки (долгий конвейер: LLM → Викисловарь → TTS → Pixabay)
  const draft = await api.autoEnrichWord(word, courseLang)
  // 3. Сохранение в Глобальный словарь (дубликат-чек на сервере)
  const saved = await api.createVocabularyWord({
    word: draft.word.word,
    translation: draft.word.translation,
    transcription: draft.word.transcription,
    audioUrl: draft.word.audioUrl,
    imageUrl: draft.word.imageUrl,
    imageThumbUrl: draft.word.imageThumbUrl,
    language: courseLang,
  })
  // 4. Топик юнита: строка Word в юните — слово появится в «Юнит N» пикера
  const linked = await linkWordToUnitIfNeeded(saved.word, unitId, unitTerms)
  return { entry: saved.word, created: true, linkedToUnit: linked, warnings: draft.warnings ?? [] }
}

/** Слово для словарной кнопки вопроса теста: первое «…» в кавычках-ёлочках
 *  текста вопроса («Как прочитается слово «amigo»?» → amigo); для ввода текста
 *  фолбэк — правильный ответ (если он не кириллица: кириллица — это перевод). */
export function extractDictWord(q: InlineQuizQuestion): string {
  const m = q.text.match(/[«"]([^»"]{1,80})[»"]/)
  const quoted = m?.[1]?.trim()
  if (quoted) return quoted
  const ans = q.correctAnswer.trim()
  if (ans && ans.length <= 80 && !/[а-яё]/i.test(ans)) return ans
  return ''
}

// ── Автозаполнение вопроса «Выбор варианта»: 4 варианта из слов юнита ──────────
// Правильный вариант — перевод слова из Глобального словаря; три неверных —
// переводы ДРУГИХ слов этого юнита. В юните слов мало/нет — берём слова соседних
// юнитов курса, затем Глобальный словарь языка курса. Дубликаты исключены:
// варианты сравниваются без учёта регистра, совпадающие не попадают в список.

function shuffleArr<T>(arr: T[]): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Собрать пул дистракторов: слова юнита → других юнитов курса → Глобальный словарь.
 *  field — что берём у слова: 'translation' (вопрос про термин) или 'word'
 *  (вопрос про перевод — тогда варианты на изучаемом языке). */
async function collectQuizDistractors(opts: {
  courseId: string
  unitId: string
  courseLang: string
  correct: string
  field: 'translation' | 'word'
}): Promise<string[]> {
  const norm = (s: string) => s.trim().toLowerCase()
  const correctKey = norm(opts.correct)
  const pool: string[] = []
  const pushPool = (values: string[]) => {
    for (const raw of values) {
      const v = raw.trim()
      if (!v || norm(v) === correctKey) continue
      if (pool.some((p) => norm(p) === norm(v))) continue
      pool.push(v)
    }
  }
  // 1. Слова курса, сгруппированные по юнитам: СНАЧАЛА слова этого юнита
  try {
    const cw = await api.getCourseWords(opts.courseId)
    const mine = cw.units.find((u) => u.id === opts.unitId)
    const others = cw.units.filter((u) => u.id !== opts.unitId)
    pushPool((mine?.words ?? []).map((w) => (opts.field === 'word' ? w.term : w.translation)))
    pushPool(others.flatMap((u) => u.words).map((w) => (opts.field === 'word' ? w.term : w.translation)))
  } catch {
    // Слова курса недоступны — ниже попробуем Глобальный словарь
  }
  // 2. Глобальный словарь языка курса (если юнит ещё пуст или слов не хватило)
  if (pool.length < 3) {
    try {
      const dict = await api.getVocabulary('', opts.courseLang)
      pushPool(dict.words.map((w) => (opts.field === 'word' ? w.word : w.translation)))
    } catch {
      // Словарь недоступен — вернём что набрали
    }
  }
  return shuffleArr(pool)
}

// ── Нумерация плашек шагов ───────────────────────────────────────────────────

// Дефолтное имя шага («Шаг 1», «Шаг 2», …) — его можно свободно перенумеровывать.
// Если учитель переименовал шаг («Знакомство», «Глагол to be»), своё название
// сохраняется при перетаскивании и удалении соседей.
const DEFAULT_STEP_LABEL_RE = /^Шаг\s*\d+$/i

function relabelSteps(steps: ContentStep[]): ContentStep[] {
  let n = 0
  return steps.map((s) => (DEFAULT_STEP_LABEL_RE.test(s.label.trim()) ? { ...s, label: `Шаг ${++n}` } : s))
}

// ── Инлайн rich-text мини-редактор (contentEditable + тулбар) ──────────────────

function RichTextField({ html, onChange, placeholder }: { html: string; onChange: (html: string) => void; placeholder?: string }) {
  const editorRef = useRef<HTMLDivElement>(null)
  // HTML, который мы сами отдали наверх (emit). Пока prop не изменился ИЗВНЕ —
  // содержимое DOM не перезаписываем НИКОГДА: перезапись innerHTML убивает
  // каретку и состав-ввод (IME/автокоррекцию мобильной клавиатуры) — пользователь
  // видел «текст тут же меняется обратно, дальше набрать нельзя». Поэтому здесь
  // НЕТ dangerouslySetInnerHTML: React не управляет содержимым этого div.
  const lastEmittedRef = useRef<string | null>(null)

  // Первый монтаж (наполнить пустой div) + внешние изменения (блок заменён
  // целиком) — синхронизируем DOM вручную, только когда значение чужое.
  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    if (lastEmittedRef.current === null || (html !== lastEmittedRef.current && el.innerHTML !== html)) {
      el.innerHTML = html
    }
    lastEmittedRef.current = html
  }, [html])

  // Отдаём наружу текущий HTML: на каждый ввод (onInput) и на blur как страховка.
  // Коммит на каждый keystroke: каретка жива, «есть несохранённое» честно,
  // Ctrl+S сохраняет АКТУАЛЬНЫЙ текст (раньше blur-only коммит терял хвост).
  const emit = useCallback(() => {
    const el = editorRef.current
    if (!el) return
    const next = el.innerHTML
    lastEmittedRef.current = next
    onChange(next)
  }, [onChange])

  const execCmd = (cmd: string, value?: string) => {
    document.execCommand(cmd, false, value)
    emit()
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[#EFECE6] bg-white transition-colors focus-within:border-[#00B49D]">
      <div className="flex items-center gap-1 border-b border-[#EFECE6] bg-[#FAF6EC]/70 px-2.5 py-1.5">
        <button type="button" onMouseDown={(e) => { e.preventDefault(); execCmd('bold') }} className="rounded-lg p-1.5 text-gray-700 transition hover:bg-white" title="Жирный">
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button type="button" onMouseDown={(e) => { e.preventDefault(); execCmd('italic') }} className="rounded-lg p-1.5 text-gray-700 transition hover:bg-white" title="Курсив">
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button type="button" onMouseDown={(e) => { e.preventDefault(); execCmd('hiliteColor', '#FEF08A') }} className="rounded-lg p-1.5 text-amber-600 transition hover:bg-white" title="Жёлтый маркер">
          <Highlighter className="h-3.5 w-3.5" />
        </button>
        <button type="button" onMouseDown={(e) => { e.preventDefault(); execCmd('foreColor', '#009682') }} className="rounded-lg px-2 py-1 text-xs font-bold text-teal-600 transition hover:bg-white" title="Бирюзовый акцент">
          A
        </button>
        <button type="button" onMouseDown={(e) => { e.preventDefault(); execCmd('removeFormat') }} className="ml-auto rounded px-2 py-0.5 text-[11px] text-gray-400 transition hover:text-gray-600">
          Очистить стиль
        </button>
      </div>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emit}
        onBlur={emit}
        data-placeholder={placeholder}
        className="min-h-[84px] p-3.5 text-[15px] leading-relaxed text-gray-800 outline-none [empty:before]:content-[attr(data-placeholder)] [empty:before]:text-gray-300"
      />
    </div>
  )
}

// ── Кнопка загрузки файла (картинка/аудио → Supabase Storage → publicUrl) ──────

interface UploadBtnProps {
  kind: MediaKind
  label: string
  doneLabel?: string
  uploading: boolean
  onFile: (file: File) => void
  icon?: ReactNode
  className?: string
}

function UploadBtn({ kind, label, doneLabel, uploading, onFile, icon, className }: UploadBtnProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <label
      className={`inline-flex cursor-pointer select-none items-center gap-1.5 rounded-xl border border-[#EFECE6] bg-white px-2.5 py-1.5 text-xs font-bold text-gray-600 transition hover:border-[#00B49D] hover:text-[#009682] ${className ?? ''}`}
      title={kind === 'image' ? 'Загрузить в Supabase Storage' : 'Загрузить MP3 в Supabase Storage'}
    >
      {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : (icon ?? (kind === 'image' ? <ImageIcon className="h-3.5 w-3.5" /> : <Music className="h-3.5 w-3.5" />))}
      <span>{uploading ? 'Загрузка…' : doneLabel ?? label}</span>
      <input
        ref={inputRef}
        type="file"
        accept={kind === 'image' ? 'image/*' : 'audio/*'}
        className="hidden"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0]
          if (file) onFile(file)
          e.target.value = '' // один и тот же файл можно выбрать повторно
        }}
      />
    </label>
  )
}

// ── Кнопка удаления загруженного аудио (треугольный крестик рядом с 🔊) ────────
// Показывается, когда у блока/слова/вопроса есть свой MP3: один клик убирает
// ссылку из блока (озвучка падает обратно на синтез речи).
function AudioRemoveBtn({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      title="Удалить аудиофайл (озвучка вернётся к синтезу речи)"
      aria-label="Удалить аудиофайл"
      className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-500 transition hover:bg-rose-100 hover:text-rose-600"
    >
      <Trash2 className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

// ── Меню выбора типа блока (инлайн, между блоками) ─────────────────────────────

function BlockPickerMenu({ onSelect, onClose }: { onSelect: (type: LessonBlockType, variant?: 'standard' | 'callout') => void; onClose: () => void }) {
  return (
    <div className="my-2 animate-in fade-in zoom-in-95 rounded-2xl border border-[#EFECE6] bg-white p-3 shadow-xl duration-150">
      <div className="mb-2 flex items-center justify-between border-b border-[#EFECE6] px-2 pb-2">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-400">Выберите тип контентного блока</span>
        <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600" aria-label="Закрыть">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {BLOCK_PALETTE.map((item) => (
          <button
            key={`${item.type}-${item.variant ?? 'def'}`}
            type="button"
            onClick={() => onSelect(item.type, item.variant)}
            className="group flex items-start gap-3 rounded-xl border border-transparent p-2.5 text-left transition-all hover:border-[#00B49D]/30 hover:bg-[#FAF6EC]/80"
          >
            <div className={`shrink-0 rounded-xl border p-2 transition-transform group-hover:scale-105 ${item.color}`}>{item.icon}</div>
            <div>
              <div className="text-sm font-bold text-gray-800 group-hover:text-[#009682]">{item.title}</div>
              <div className="mt-0.5 text-xs leading-snug text-gray-500">{item.desc}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Меню выбора ЗАДАНИЯ: тест / сборка слова / ввод слова ─────────────────────
// Одна кнопка «+ Задание» для обычных и «+ Штрафное задание» для штрафных:
// тот же набор, у штрафных блок ставится флаг penalty — ученик видит их
// отдельными страницами за ошибки.
function TaskPickerMenu({ penalty, onSelect, onClose }: { penalty: boolean; onSelect: (type: TaskBlockType) => void; onClose: () => void }) {
  return (
    <div className="my-2 animate-in fade-in zoom-in-95 rounded-2xl border border-[#EFECE6] bg-white p-3 shadow-xl duration-150">
      <div className="mb-2 flex items-center justify-between border-b border-[#EFECE6] px-2 pb-2">
        <span className={`text-xs font-bold uppercase tracking-wider ${penalty ? 'text-rose-500' : 'text-gray-400'}`}>
          {penalty ? '⚠️ Штрафное задание — за ошибку ученика' : 'Выберите тип задания'}
        </span>
        <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600" aria-label="Закрыть">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {TASK_TYPES.map((item) => (
          <button
            key={item.type}
            type="button"
            onClick={() => onSelect(item.type)}
            className={`group flex items-start gap-3 rounded-xl border p-3 text-left transition-all ${
              penalty
                ? 'border-rose-100 bg-rose-50/50 hover:border-rose-300 hover:bg-rose-100/60'
                : 'border-transparent hover:border-[#00B49D]/30 hover:bg-[#FAF6EC]/80'
            }`}
          >
            <span className={`shrink-0 rounded-xl border p-2 text-lg transition-transform group-hover:scale-105 ${penalty ? 'border-rose-200 bg-white' : 'border-[#EFECE6] bg-white'}`} aria-hidden>
              {item.icon}
            </span>
            <span className="min-w-0">
              <span className={`block text-sm font-bold ${penalty ? 'text-rose-800' : 'text-gray-800 group-hover:text-[#009682]'}`}>{item.title}</span>
              <span className="mt-0.5 block text-xs leading-snug text-gray-500">{item.desc}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Чип имени под-темы задания (в шапке карточки теста/сборки/ввода) ──────────
// Задания — под-темы шага-теории: имя видно в навигации слева и на странице
// ученика. Кликом по чипу (или карандашу) открывается инлайн-поле прямо в шапке;
// Enter/blur — сохранить, Esc — отменить.
function TaskTitleChip({ title, onRename }: { title: string; onRename: (t: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const inputRef = useRef<HTMLInputElement>(null)

  const startEdit = () => {
    setDraft(title)
    setEditing(true)
    requestAnimationFrame(() => inputRef.current?.select())
  }

  const commitEdit = () => {
    setEditing(false)
    const v = draft.trim().slice(0, 120)
    if (v !== title.trim()) onRename(v)
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitEdit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commitEdit()
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            setDraft(title)
            setEditing(false)
          }
        }}
        maxLength={120}
        aria-label="Название под-темы задания"
        title="Название под-темы: видно в навигации слева и ученику над заданием (Enter — сохранить, Esc — отменить)"
        placeholder="Название под-темы…"
        className="w-40 rounded-full border border-[#00B49D]/60 bg-white px-2.5 py-1 text-[11px] font-bold text-gray-800 outline-none sm:w-52"
      />
    )
  }

  return (
    <button
      type="button"
      onClick={startEdit}
      title="Переименовать под-тему задания (видно в навигации слева и ученику)"
      className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-[#00B49D]/35 bg-[#E6F7F4]/80 px-2.5 py-0.5 text-[11px] font-bold text-[#00775F] transition hover:border-[#00B49D] hover:bg-[#E6F7F4] sm:max-w-[280px]"
    >
      <span className="truncate">{title.trim() || 'Под-тема: без названия'}</span>
      <Pencil className="h-2.5 w-2.5 shrink-0 opacity-60" aria-hidden />
    </button>
  )
}

// ── Перетаскиваемая карточка блока (dnd-kit) ───────────────────────────────────

interface BlockCardProps {
  block: LessonBlock
  /** Объект или функциональный апдейтер (параллельные автозаполнения без гонок) */
  onUpdate: (block: LessonBlock | ((prev: LessonBlock) => LessonBlock)) => void
  onDelete: () => void
  onDuplicate: () => void
  speechLang: string
  courseName: string
  /** id курса: автозаполнение вопросов берёт слова-дистракторы из юнитов курса */
  courseId: string
  /** id юнита в базе: «Из словаря» привязывает автосозданные слова к топику этого юнита */
  unitId: string
  /** Термины слов юнита (нижний регистр) — чтобы не дублировать слово в юните */
  unitTerms: string[]
  uploadFile: (file: File, kind: MediaKind, done: (url: string) => void, uploadKey?: string) => void
  isUploading: (key: string) => boolean
  /** MP3 файла не заиграл (сеть/формат) — честное предупреждение учителю */
  onAudioError: () => void
  /** Мини-тост редактора (результаты «Из словаря», предупреждения автосборки) */
  showToast: (msg: string) => void
}

function SortableBlockCard(props: BlockCardProps & { children: ReactNode; focused?: boolean; onRenameTask?: (title: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.block.id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : undefined,
    zIndex: isDragging ? 20 : undefined,
  }
  // Штрафное задание — розовая рамка и плашка в шапке, чтобы учитель сразу видел
  const isPenalty = isPenaltyLessonBlock(props.block)
  const isTask = isTaskLessonBlock(props.block)
  const theme = BLOCK_THEME[props.block.type]
  return (
    <div
      id={`block-card-${props.block.id}`}
      ref={setNodeRef}
      style={style}
      className={`group relative rounded-[20px] border bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-all duration-200 ${
        isPenalty ? 'border-rose-200 hover:border-rose-400' : `${theme.border} ${theme.borderHover}`
      } ${props.focused ? 'ring-2 ring-[#00B49D] ring-offset-2 ring-offset-[#FAF6EC]' : ''} scroll-mt-28`}
    >
      {/* Шапка блока: цвет = ТИП блока (тест — фиолетовый, словарь — небесный,
          сборка — оранжевый…), штрафные — красные. Иконка + подпись типа */}
      <div className={`flex items-center justify-between rounded-t-[20px] border-b px-4 py-2.5 ${isPenalty ? 'border-rose-100 bg-rose-50/60' : theme.head}`}>
        <div className="flex items-center gap-2">
          <button
            type="button"
            {...attributes}
            {...listeners}
            title="Потяните, чтобы изменить порядок блока"
            aria-label="Перетащить блок"
            className="cursor-grab touch-none rounded-lg p-1 text-gray-400 transition hover:bg-white hover:text-gray-700 active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${isPenalty ? 'bg-rose-100 text-rose-600' : theme.icon}`} aria-hidden>
            {blockIcon(props.block.type)}
          </span>
          <span className={`text-xs font-bold uppercase tracking-wider ${isPenalty ? 'text-rose-600' : theme.label}`}>{BLOCK_TYPE_LABEL[props.block.type]}</span>
          {/* Под-тема задания: имя видно в навигации слева и на странице ученика */}
          {isTask && props.onRenameTask && <TaskTitleChip title={taskBlockTitle(props.block)} onRename={props.onRenameTask} />}
          {isPenalty && (
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-600">штрафное</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={props.onDuplicate}
            title="Дублировать блок"
            aria-label="Дублировать блок"
            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-[#E6F7F4] hover:text-[#009682]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={props.onDelete}
            title="Удалить блок"
            aria-label="Удалить блок"
            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="space-y-4 p-4 sm:p-5">{props.children}</div>
    </div>
  )
}

// ── Тела блоков по типам ───────────────────────────────────────────────────────

// Общие пропсы тел блоков (без обёртки-карточки: onUpdate + утилиты загрузки)
type BlockBodyProps = Pick<BlockCardProps, 'onUpdate' | 'speechLang' | 'courseName' | 'courseId' | 'unitId' | 'unitTerms' | 'uploadFile' | 'isUploading' | 'onAudioError' | 'showToast'>

function TextBlockBody({ block, onUpdate, uploadFile, isUploading, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'text' }> }) {
  const uploading = isUploading(`${block.id}:audio`)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-[#EFECE6] bg-[#FAF6EC] p-1">
          <button
            type="button"
            onClick={() => onUpdate({ ...block, variant: 'standard', calloutTitle: '' })}
            className={`rounded-lg px-3 py-1 text-xs font-bold transition ${block.variant === 'standard' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            Обычный текст
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ ...block, variant: 'callout' })}
            className={`rounded-lg px-3 py-1 text-xs font-bold transition ${block.variant === 'callout' ? 'bg-[#FFF5EE] text-[#F97316] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            Оранжевая врезка
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={block.audioText}
            onChange={(e) => onUpdate({ ...block, audioText: e.target.value })}
            placeholder="Текст для озвучки 🔊…"
            className="w-48 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/50 px-3 py-1.5 text-xs outline-none transition focus:border-[#00B49D] focus:bg-white sm:w-60"
          />
          {(block.audioText.trim() || block.audioUrl) && (
            <span className="flex items-center gap-1">
              <AudioChip audioUrl={block.audioUrl} text={block.audioText || 'audio'} lang="en-US" rate={0.9} onFileError={onAudioError} />
              {block.audioUrl && <AudioRemoveBtn onRemove={() => onUpdate({ ...block, audioUrl: '' })} />}
            </span>
          )}
          <UploadBtn
            kind="audio"
            label="MP3"
            doneLabel={block.audioUrl ? 'MP3 ✓' : 'MP3'}
            uploading={uploading}
            onFile={(f) => uploadFile(f, 'audio', (url) => onUpdate({ ...block, audioUrl: url }), `${block.id}:audio`)}
          />
        </div>
      </div>

      {block.variant === 'callout' && (
        <input
          type="text"
          value={block.calloutTitle}
          onChange={(e) => onUpdate({ ...block, calloutTitle: e.target.value })}
          placeholder="Заголовок врезки (например: Главное правило проверки:)"
          className="w-full rounded-xl border border-orange-200 bg-[#FFF8F3] px-3.5 py-2 text-sm font-bold text-[#EA580C] outline-none focus:border-[#F97316]"
        />
      )}

      <div className={block.variant === 'callout' ? 'border-l-4 border-[#F97316] pl-3' : ''}>
        <RichTextField html={block.html} onChange={(val) => onUpdate({ ...block, html: val })} placeholder="Введите текст теории…" />
      </div>
    </div>
  )
}

function BadgeRuleBlockBody({ block, onUpdate, speechLang, unitId, unitTerms, showToast, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'badge_rule' }> }) {
  // «Выбрать из словаря» для примеров: id примера, в который вставляем слово
  const [pickerExId, setPickerExId] = useState<string | null>(null)
  const courseLang = langFromSpeechLang(speechLang)
  // Подсказки полей на ИЗУЧАЕМОМ языке: в английском юните «am / is», в испанском «soy / eres»
  const samples = langSamples(courseLang)

  // Функциональный патч: строится из АКТУАЛЬНОГО блока в момент применения —
  // несколько параллельных автозаполнений не перетирают результаты друг друга
  const patchExample = (exId: string, patch: Partial<BadgeExample>) => {
    onUpdate((prevBlock) => {
      if (prevBlock.type !== 'badge_rule') return prevBlock
      return {
        ...prevBlock,
        items: prevBlock.items.map((item) => ({
          ...item,
          examples: item.examples.map((ex) => (ex.id === exId ? { ...ex, ...patch } : ex)),
        })),
      }
    })
  }

  // ── Автозаполнение примера «как в словаре» (заменила ручную загрузку MP3) ──
  // Фраза ищется в Глобальном словаре; нет — карточка собирается автоматически
  // (перевод, транскрипция, MP3, картинка), сохраняется в словарь и привязывается
  // к топику юнита. Заполненные учителем поля НЕ перетираются.
  // ЗАГРУЗКА ПАРАЛЛЕЛЬНАЯ: у каждой кнопки свой спиннер, нажать можно несколько
  // кнопок подряд — запросы идут одновременно, кнопки НЕ блокируют друг друга.
  const [autoExIds, setAutoExIds] = useState<Set<string>>(() => new Set())

  const autofillExample = async (exId: string) => {
    if (autoExIds.has(exId)) return // этот пример уже грузится — остальные свободны
    const ex = block.items.flatMap((i) => i.examples).find((e) => e.id === exId)
    if (!ex) return
    const phrase = ex.en.trim()
    if (!phrase) {
      showToast('Сначала введите фразу на изучаемом языке — автозаполнению нечего искать в словаре')
      return
    }
    setAutoExIds((prev) => new Set(prev).add(exId))
    try {
      const outcome = await ensureDictionaryWord(phrase, courseLang, unitId, unitTerms)
      const filled: string[] = []
      const patch: Partial<BadgeExample> = {}
      if (!ex.transcription.trim() && outcome.entry.transcription.trim()) {
        patch.transcription = outcome.entry.transcription
        filled.push('транскрипция')
      }
      if (!ex.ru.trim() && outcome.entry.translation.trim()) {
        patch.ru = outcome.entry.translation
        filled.push('перевод')
      }
      if (!ex.audioUrl.trim() && outcome.entry.audioUrl.trim()) {
        patch.audioUrl = outcome.entry.audioUrl
        filled.push('MP3')
      }
      if (!ex.imageUrl.trim() && outcome.entry.imageUrl.trim()) {
        patch.imageUrl = outcome.entry.imageUrl
        filled.push('картинка')
      }
      if (Object.keys(patch).length) patchExample(exId, patch)
      const warn = outcome.warnings.length ? ` Предупреждение: ${outcome.warnings[0]}` : ''
      const what = filled.length ? `Заполнено: ${filled.join(', ')}` : 'Все поля уже были заполнены — ничего не перетирали'
      showToast(
        outcome.created
          ? `«${outcome.entry.word}» собрано автоматически, сохранено в словаре${outcome.linkedToUnit ? ' и добавлено в топик юнита' : ''}. ${what}.${warn}`
          : `«${outcome.entry.word}» найдено в словаре. ${what}.${warn}`,
      )
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось автозаполнить пример из словаря')
    } finally {
      setAutoExIds((prev) => {
        const next = new Set(prev)
        next.delete(exId)
        return next
      })
    }
  }

  return (
    <div className="space-y-4">
      {block.items.map((item, bIdx) => (
        <div key={item.id} className="space-y-3 rounded-2xl border border-[#EFECE6] bg-[#FAF6EC]/70 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={item.badge}
              onChange={(e) => {
                const next = [...block.items]
                next[bIdx] = { ...item, badge: e.target.value }
                onUpdate({ ...block, items: next })
              }}
              placeholder={samples.badgePair}
              className="w-24 rounded-full bg-[#00B49D] px-3 py-1.5 text-center text-sm font-bold text-white shadow-sm outline-none placeholder-white/70"
            />
            <input
              type="text"
              value={item.description}
              onChange={(e) => {
                const next = [...block.items]
                next[bIdx] = { ...item, description: e.target.value }
                onUpdate({ ...block, items: next })
              }}
              placeholder="Пояснение к плашке…"
              className="min-w-[200px] flex-1 rounded-xl border border-[#EFECE6] bg-white px-3.5 py-1.5 text-sm text-gray-800 outline-none focus:border-[#00B49D]"
            />
            <button
              type="button"
              onClick={() => onUpdate({ ...block, items: block.items.filter((_, i) => i !== bIdx) })}
              className="p-1.5 text-gray-400 transition hover:text-rose-500"
              title="Удалить плашку"
              aria-label="Удалить плашку"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-2 pl-2 sm:pl-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Примеры с озвучкой и переводом (без спойлера — перевод виден сразу)</span>
              <button
                type="button"
                onClick={() => {
                  const next = [...block.items]
                  next[bIdx] = { ...item, examples: [...item.examples, { id: uid('ex'), en: '', transcription: '', ru: '', audioUrl: '', imageUrl: '' }] }
                  onUpdate({ ...block, items: next })
                }}
                className="rounded-full bg-[#E6F7F4] px-2.5 py-1 text-xs font-bold text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
              >
                + пример
              </button>
            </div>

            {item.examples.map((ex, exIdx) => {
              return (
                <div key={ex.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <input
                    type="text"
                    value={ex.en}
                    onChange={(e) => {
                      const next = [...block.items]
                      const nextEx = [...item.examples]
                      nextEx[exIdx] = { ...ex, en: e.target.value }
                      next[bIdx] = { ...item, examples: nextEx }
                      onUpdate({ ...block, items: next })
                    }}
                    placeholder="Фраза на изучаемом языке"
                    className="min-w-[140px] flex-1 rounded-xl border border-[#EFECE6] bg-white px-3 py-1.5 text-sm font-bold text-gray-900 outline-none focus:border-[#00B49D]"
                  />
                  <input
                    type="text"
                    value={ex.transcription}
                    onChange={(e) => {
                      const next = [...block.items]
                      const nextEx = [...item.examples]
                      nextEx[exIdx] = { ...ex, transcription: e.target.value }
                      next[bIdx] = { ...item, examples: nextEx }
                      onUpdate({ ...block, items: next })
                    }}
                    placeholder="[транскрипция]"
                    className="w-24 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 px-2.5 py-1.5 font-mono text-xs text-gray-500 outline-none focus:border-[#00B49D] focus:bg-white sm:w-28"
                    aria-label="Транскрипция примера"
                  />
                  <input
                    type="text"
                    value={ex.ru}
                    onChange={(e) => {
                      const next = [...block.items]
                      const nextEx = [...item.examples]
                      nextEx[exIdx] = { ...ex, ru: e.target.value }
                      next[bIdx] = { ...item, examples: nextEx }
                      onUpdate({ ...block, items: next })
                    }}
                    placeholder="Перевод (виден ученику сразу)"
                    className="min-w-[140px] flex-1 rounded-xl border border-[#EFECE6] bg-white px-3 py-1.5 text-sm text-gray-600 outline-none focus:border-[#00B49D]"
                  />
                  {/* Автозаполнение «как в словаре» — СНАЧАЛА в ряду кнопок (левее всех):
                      перевод, транскрипция, MP3 и картинка одним тапом, без модалок.
                      Кнопки не блокируют друг друга: у каждой свой спиннер */}
                  <button
                    type="button"
                    onClick={() => void autofillExample(ex.id)}
                    disabled={autoExIds.has(ex.id)}
                    title="Автозаполнить из словаря: перевод, транскрипция, MP3 и картинка (пустые поля)"
                    aria-label="Автозаполнить пример из словаря"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-600 transition hover:bg-violet-500 hover:text-white disabled:cursor-wait disabled:opacity-60"
                  >
                    {autoExIds.has(ex.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                  </button>
                  {(ex.en.trim() || ex.audioUrl) && (
                    <span className="flex items-center gap-1">
                      <AudioChip audioUrl={ex.audioUrl} text={ex.en || 'audio'} lang={speechLang} rate={0.9} onFileError={onAudioError} />
                      {ex.audioUrl && (
                        <AudioRemoveBtn
                          onRemove={() => {
                            const next = [...block.items]
                            const nextEx = [...item.examples]
                            nextEx[exIdx] = { ...ex, audioUrl: '' }
                            next[bIdx] = { ...item, examples: nextEx }
                            onUpdate({ ...block, items: next })
                          }}
                        />
                      )}
                    </span>
                  )}
                  {ex.imageUrl && (
                    <img src={ex.imageUrl} alt={ex.en || 'Картинка примера'} className="h-8 w-8 shrink-0 rounded-lg border border-[#EFECE6] object-cover" title="Картинка из словаря" />
                  )}
                  {/* Взять слово из Глобального словаря: заполняет фразу, перевод,
                      транскрипцию, MP3 и картинку одним тапом */}
                  <button
                    type="button"
                    onClick={() => setPickerExId(ex.id)}
                    title="Выбрать из словаря (слово + перевод + MP3 + картинка)"
                    aria-label="Выбрать из словаря"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#E6F7F4] text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...block.items]
                      next[bIdx] = { ...item, examples: item.examples.filter((_, i) => i !== exIdx) }
                      onUpdate({ ...block, items: next })
                    }}
                    className="p-1 text-gray-400 transition hover:text-rose-500"
                    aria-label="Удалить пример"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={() => onUpdate({ ...block, items: [...block.items, { id: uid('b'), badge: '', description: '', examples: [{ id: uid('ex'), en: '', transcription: '', ru: '', audioUrl: '', imageUrl: '' }] }] })}
        className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F7F4] px-3.5 py-2 text-xs font-bold text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" /> Добавить плашку с правилом
      </button>

      {/* Пикер Глобального словаря: вставляет слово в пример, на который нажали кнопку */}
      <VocabularyPickerDialog
        open={pickerExId !== null}
        onOpenChange={(open) => {
          if (!open) setPickerExId(null)
        }}
        language={courseLang}
        pickedWords={[]}
        onPick={(entry) => {
          if (!pickerExId) return
          patchExample(pickerExId, {
            en: entry.word,
            transcription: entry.transcription,
            ru: entry.translation,
            audioUrl: entry.audioUrl,
            imageUrl: entry.imageUrl,
          })
          setPickerExId(null)
        }}
      />
    </div>
  )
}

// ── Новая реализация VocabularyBlockBody (глобальный словарь) ──────────────────

function VocabularyBlockBody({ block, onUpdate, speechLang, courseName, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'vocabulary' }> }) {
  const adj = langAdj(courseName)
  // Язык курса для пикера: в модалке показываем только слова ЭТОГО языка
  const courseLang = langFromSpeechLang(speechLang)
  // ── Глобальный словарь: ручной ввод слова/перевода/транскрипции убран —
  // слова добавляются из таблицы vocabulary через модалку «Выбрать из словаря»,
  // MP3 и картинка едут из словаря (грузятся один раз, дублей в Storage нет).
  const [pickerOpen, setPickerOpen] = useState(false)
  const [dict, setDict] = useState<VocabularyEntryDto[] | null>(null)
  useEffect(() => {
    // Снимок ВСЕГО словаря (без фильтра языка): нужен для «обновить из словаря»
    // на карточках — слово может быть из любого курса
    api
      .getVocabulary()
      .then((res) => setDict(res.words))
      .catch(() => setDict([]))
  }, [])

  const findInDict = useCallback(
    (word: string) => {
      const key = word.trim().toLowerCase()
      if (!key) return undefined
      return dict?.find((e) => e.word.trim().toLowerCase() === key)
    },
    [dict],
  )

  // Слово из модалки → новая карточка блока: все поля и аудио приезжают из словаря
  const pickWord = (entry: VocabularyEntryDto) => {
    if (block.words.some((w) => w.word.trim().toLowerCase() === entry.word.trim().toLowerCase())) return
    onUpdate({
      ...block,
      words: [
        ...block.words,
        {
          id: uid('w'),
          word: entry.word,
          transcription: entry.transcription,
          translation: entry.translation,
          example: '',
          imageUrl: entry.imageUrl,
          audioUrl: entry.audioUrl,
        },
      ],
    })
  }

  /** Массовый выбор в пикере (топик юнита одним кликом): все выбранные слова
   *  блока append'ятся ОДНИМ обновлением — без устаревших замыканий по state */
  const pickManyWords = (entries: VocabularyEntryDto[]) => {
    const existing = new Set(block.words.map((w) => w.word.trim().toLowerCase()))
    const fresh = entries.filter(
      (e) => e.word.trim() && !existing.has(e.word.trim().toLowerCase()),
    )
    if (fresh.length === 0) return
    onUpdate({
      ...block,
      words: [
        ...block.words,
        ...fresh.map((entry) => ({
          id: uid('w'),
          word: entry.word,
          transcription: entry.transcription,
          translation: entry.translation,
          example: '',
          imageUrl: entry.imageUrl,
          audioUrl: entry.audioUrl,
        })),
      ],
    })
  }

  // Синхронизация карточки с глобальным словарём: учитель поправил слово на
  // странице «Словарь курса» — карточка перечитывает перевод/транскрипцию/медиа.
  // Данные берём СВЕЖИЕ с сервера (не из снапшота на монтировании), локальный
  // пример употребления остаётся (он принадлежит уроку, не словарю).
  const [syncingIdx, setSyncingIdx] = useState<number | null>(null)
  const syncFromDict = async (wIdx: number) => {
    const card = block.words[wIdx]
    const key = card.word.trim().toLowerCase()
    if (!key) return
    setSyncingIdx(wIdx)
    try {
      const res = await api.getVocabulary(card.word)
      const entry = res.words.find((e) => e.word.trim().toLowerCase() === key)
      if (!entry) return
      const next = [...block.words]
      next[wIdx] = { ...card, transcription: entry.transcription, translation: entry.translation, imageUrl: entry.imageUrl, audioUrl: entry.audioUrl }
      onUpdate({ ...block, words: next })
    } catch {
      // сеть моргнула — кнопку можно нажать ещё раз
    } finally {
      setSyncingIdx(null)
    }
  }

  return (
    <div className="space-y-4">
      <input
        type="text"
        value={block.title}
        onChange={(e) => onUpdate({ ...block, title: e.target.value })}
        placeholder="Заголовок блока словаря…"
        className="w-full rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 px-3.5 py-2 text-sm font-bold text-gray-800 outline-none focus:border-[#00B49D]"
      />

      {/* Два вида блока: спойлер (клик открывает перевод) или перевод виден сразу.
          Удобно, когда ученик должен быстро смотреть перевод, не кликая по карточкам */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Перевод карточек</span>
        <div className="inline-flex rounded-xl border border-[#EFECE6] bg-[#FAF6EC] p-1" role="group" aria-label="Показ перевода">
          <button
            type="button"
            onClick={() => onUpdate({ ...block, reveal: 'spoiler' })}
            aria-pressed={(block.reveal ?? 'spoiler') !== 'visible'}
            className={`rounded-lg px-3 py-1 text-xs font-bold transition ${(block.reveal ?? 'spoiler') !== 'visible' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            🙈 Под спойлером
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ ...block, reveal: 'visible' })}
            aria-pressed={block.reveal === 'visible'}
            className={`rounded-lg px-3 py-1 text-xs font-bold transition ${block.reveal === 'visible' ? 'bg-white text-sky-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            👀 Виден сразу
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50/60 px-3.5 py-2.5">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden />
        <p className="text-xs leading-relaxed text-sky-800">
          Слова берутся из <b>Глобального словаря</b> — MP3 грузится один раз и переиспользуется во всех уроках.
          Правки слов и загрузка аудио — на странице «Словарь курса» в Настройках.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {block.words.map((w, wIdx) => {
          const dictEntry = findInDict(w.word)
          const ghost = !w.word.trim() && !w.translation.trim() && !w.audioUrl && !w.imageUrl
          return (
            <div key={w.id} className="relative space-y-2.5 rounded-2xl border border-[#EFECE6] bg-[#FAF6EC]/40 p-3.5">
              {ghost ? (
                /* Пустая карточка от старых уроков: данные в ней не заполнить руками — предложить словарь */
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-xs italic leading-snug text-gray-400">
                    Пустая карточка — выберите слово из словаря или удалите её
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdate({ ...block, words: block.words.filter((_, i) => i !== wIdx) })}
                    className="p-1.5 text-gray-400 transition hover:text-rose-500"
                    aria-label="Удалить пустую карточку"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-black text-gray-900" title={w.word}>
                      {w.word || <span className="font-normal italic text-gray-300">без слова</span>}
                    </span>
                    {w.transcription && <span className="shrink-0 font-mono text-xs text-gray-400">[{w.transcription}]</span>}
                    <span className="flex shrink-0 items-center gap-1">
                      {(w.word.trim() || w.audioUrl) && (
                        <AudioChip audioUrl={w.audioUrl} text={w.word || 'audio'} lang={speechLang} rate={0.9} onFileError={onAudioError} />
                      )}
                      {dictEntry && (
                        <button
                          type="button"
                          onClick={() => void syncFromDict(wIdx)}
                          disabled={syncingIdx === wIdx}
                          title="Обновить из словаря (перевод/транскрипция/аудио/картинка)"
                          aria-label={`Обновить «${w.word}» из словаря`}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-50 text-sky-600 transition hover:bg-sky-500 hover:text-white disabled:opacity-60"
                        >
                          {syncingIdx === wIdx ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onUpdate({ ...block, words: block.words.filter((_, i) => i !== wIdx) })}
                        className="p-1.5 text-gray-400 transition hover:text-rose-500"
                        aria-label={`Удалить слово ${w.word}`}
                        title="Убрать слово из блока (в словаре оно останется)"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  </div>

                  <div className="rounded-xl border border-dashed border-[#EFECE6] bg-white px-3 py-2 text-sm text-gray-700">
                    {w.translation || <span className="italic text-gray-300">перевод не указан (заполните в словаре)</span>}
                  </div>

                  <input
                    type="text"
                    value={w.example}
                    onChange={(e) => {
                      const next = [...block.words]
                      next[wIdx] = { ...w, example: e.target.value }
                      onUpdate({ ...block, words: next })
                    }}
                    placeholder={`Пример употребления на ${adj} (необязательно, только для этого урока)`}
                    className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-1.5 text-sm italic text-gray-600 outline-none focus:border-[#00B49D]"
                  />

                  {w.imageUrl && (
                    <div className="flex items-center gap-2 pt-0.5">
                      <img src={w.imageUrl} alt={w.word || 'Фото слова'} className="h-12 w-12 rounded-xl border border-[#EFECE6] object-cover" />
                      <span className="text-[11px] text-gray-400">картинка из словаря</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#009682]"
        >
          <Plus className="h-3.5 w-3.5" /> Выбрать из словаря
        </button>
        <span className="text-xs text-gray-400">
          {block.words.length
            ? `${block.words.length} ${pluralRu(block.words.length, ['карточка', 'карточки', 'карточек'])} в блоке`
            : 'Карточек пока нет — добавьте из словаря'}
        </span>
      </div>

      <VocabularyPickerDialog
        open={pickerOpen}
        language={courseLang}
        onOpenChange={(open) => {
          setPickerOpen(open)
          if (!open) {
            // Словарь мог измениться (слово создали/поправили прямо в модалке) —
            // перечитываем, чтобы кнопки «обновить из словаря» на карточках были честными
            api
              .getVocabulary()
              .then((res) => setDict(res.words))
              .catch(() => undefined)
          }
        }}
        pickedWords={block.words.map((w) => w.word)}
        onPick={pickWord}
        // Топики юнитов: галочка топика кладёт все слова юнита в блок разом
        onPickMany={pickManyWords}
      />
    </div>
  )
}

// ── Конец VocabularyBlockBody ───────────────────────────────────────────────────

// ── Блок «Тест»: инлайн-редактор вопросов (без модалок и банка вопросов) ──────
// Вопросы хранятся прямо в JSONB блока (questions[]), каждый — карточка в стопке:
// тип «Выбор варианта» (радио-кружок у правильного) или «Ввод текста» (перевод).
// Отдельно редактируются штрафные вопросы (penaltyQuestions) — их ученик проходит при ошибке.

// ── Карточка редактора вопроса (используется и для обычных, и для штрафных) ────
interface QuestionEditorCardProps {
  question: InlineQuizQuestion
  index: number
  open: boolean
  onToggle: () => void
  onPatch: (patch: Partial<InlineQuizQuestion>) => void
  onRemove: () => void
  uploadFile: BlockCardProps['uploadFile']
  isUploading: BlockCardProps['isUploading']
  speechLang: string
  /** Автозаполнение «Выбор варианта»: дистракторы берутся из слов юнитов курса */
  courseId: string
  /** «Из словаря»: автосозданные слова привязываются к топику этого юнита */
  unitId: string
  unitTerms: string[]
  onAudioError: () => void
  showToast: (msg: string) => void
  penalty?: boolean
}

function QuestionEditorCard({ question: q, index, open, onToggle, onPatch, onRemove, uploadFile, isUploading, speechLang, courseId, unitId, unitTerms, onAudioError, showToast, penalty }: QuestionEditorCardProps) {
  const imgUp = isUploading(`${q.id}:img`)
  const audUp = isUploading(`${q.id}:aud`)
  const courseLang = langFromSpeechLang(speechLang)

  // ── Словарь: подтянуть слово из текста вопроса (в «кавычках») ──
  // Перевод попадает в подсказку-спойлер, картинка и MP3 — в вопрос. Заполненные
  // поля не перетираются: подсказка учителя и его озвучка ценнее автосборки.
  const [dictSyncing, setDictSyncing] = useState(false)
  const dictWord = useMemo(() => extractDictWord(q), [q.text, q.correctAnswer])

  const syncQuestionFromDict = async () => {
    if (!dictWord || dictSyncing) return
    setDictSyncing(true)
    try {
      const outcome = await ensureDictionaryWord(dictWord, courseLang, unitId, unitTerms)
      const patch: Partial<InlineQuizQuestion> = {}
      const filled: string[] = []
      if (!q.hint.trim() && outcome.entry.translation.trim()) {
        patch.hint = outcome.entry.translation
        filled.push('подсказка')
      }
      if (!q.imageUrl.trim() && outcome.entry.imageUrl.trim()) {
        patch.imageUrl = outcome.entry.imageUrl
        filled.push('картинка')
      }
      if (!q.audioUrl.trim() && outcome.entry.audioUrl.trim()) {
        patch.audioUrl = outcome.entry.audioUrl
        if (!q.audioText.trim()) patch.audioText = outcome.entry.word
        filled.push('MP3')
      }
      if (Object.keys(patch).length) onPatch(patch)
      const warn = outcome.warnings.length ? ` Предупреждение: ${outcome.warnings[0]}` : ''
      const what = filled.length ? `Заполнено: ${filled.join(', ')}` : 'Поля уже заполнены — ничего не перетирали'
      showToast(
        outcome.created
          ? `Слова «${outcome.entry.word}» не было в словаре — карточка собрана и сохранена${outcome.linkedToUnit ? ', добавлена в топик юнита' : ''}. ${what}.${warn}`
          : `Слово «${outcome.entry.word}» найдено в словаре. ${what}.${warn}`,
      )
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось подтянуть слово из словаря')
    } finally {
      setDictSyncing(false)
    }
  }

  // ── Автозаполнение «Выбор варианта»: поля вопроса + 4 варианта ответа ─────────
  // Слово берётся из «кавычек» вопроса (или правильного ответа), перевод — из
  // Глобального словаря (слова нет — карточка соберётся сама и встанет в топик
  // юнита). ПРАВИЛЬНЫЙ вариант = перевод слова, три НЕВЕРНЫХ — переводы других
  // слов этого юнита (в юните слов нет — соседних юнитов курса, и только потом
  // Глобального словаря). Дубликаты исключены (сравнение без учёта регистра).
  // Заполненные учителем поля (свой ответ, текст, подсказка, картинка, MP3)
  // не перетираются.
  const [autoFilling, setAutoFilling] = useState(false)

  const autoFillQuestion = async () => {
    if (autoFilling) return
    const word = dictWord
    if (!word) {
      showToast('Автозаполнению нужно слово: возьмите его в тексте вопроса в кавычки-ёлочки «…» или впишите правильный ответ')
      return
    }
    setAutoFilling(true)
    try {
      const outcome = await ensureDictionaryWord(word, courseLang, unitId, unitTerms)
      const entry = outcome.entry
      // Направление вопроса: слово в «кавычках» на изучаемом языке → правильный
      // ответ и варианты — переводы; кириллица → правильный ответ — термин
      // изучаемого языка, варианты — другие термины.
      const cyr = /[а-яё]/i.test(word)
      const field: 'translation' | 'word' = cyr ? 'word' : 'translation'
      const teacherAnswer = q.correctAnswer.trim()
      const answerFromDict = cyr ? entry.word : entry.translation.trim() || entry.word
      // Свой ответ учителя ценнее: оставляем, если он уже заполнен и не равен
      // самому слову вопроса (иначе это слово просто скопировали в ответ)
      const keepTeacher = Boolean(
        teacherAnswer && (cyr ? !/[а-яё]/i.test(teacherAnswer) : teacherAnswer.toLowerCase() !== word.toLowerCase()),
      )
      const correct = keepTeacher ? teacherAnswer : answerFromDict
      const patch: Partial<InlineQuizQuestion> = {}
      const filled: string[] = []
      if (!q.text.trim()) {
        patch.text = `Выберите перевод слова «${cyr ? word : entry.word || word}»`
        filled.push('текст вопроса')
      }
      if (!q.hint.trim() && entry.translation.trim()) {
        patch.hint = entry.translation
        filled.push('подсказка')
      }
      if (!q.imageUrl.trim() && entry.imageUrl.trim()) {
        patch.imageUrl = entry.imageUrl
        filled.push('картинка')
      }
      if (!q.audioUrl.trim() && entry.audioUrl.trim()) {
        patch.audioUrl = entry.audioUrl
        if (!q.audioText.trim()) patch.audioText = entry.word
        filled.push('MP3')
      }
      let noDistractors = false
      if (correct) {
        patch.correctAnswer = correct
        const distractors = await collectQuizDistractors({ courseId, unitId, courseLang, correct, field })
        if (distractors.length > 0) {
          patch.options = shuffleArr([correct, ...distractors.slice(0, 3)])
          filled.push(`варианты ответа (${patch.options.length} шт)`)
        } else {
          noDistractors = true
        }
      }
      if (Object.keys(patch).length) onPatch(patch)
      const warn = outcome.warnings.length ? ` Предупреждение: ${outcome.warnings[0]}` : ''
      const noDist = noDistractors ? ' Неверные варианты собрать не удалось — в юните и словаре не нашлось других слов.' : ''
      const what = filled.length ? `Заполнено: ${filled.join(', ')}` : 'Поля уже заполнены — ничего не перетирали'
      showToast(
        outcome.created
          ? `Слова «${outcome.entry.word}» не было в словаре — карточка собрана и сохранена${outcome.linkedToUnit ? ', добавлена в топик юнита' : ''}. ${what}.${noDist}${warn}`
          : `Слово «${outcome.entry.word}» найдено в словаре. ${what}.${noDist}${warn}`,
      )
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось автозаполнить вопрос')
    } finally {
      setAutoFilling(false)
    }
  }

  // Переименование варианта: если это был отмеченный правильный — правильный едет вместе с текстом
  const renameOption = (oIdx: number, text: string) => {
    const old = q.options[oIdx] ?? ''
    const options = q.options.map((o, i) => (i === oIdx ? text : o))
    const correctAnswer = q.correctAnswer.trim() === old.trim() ? text : q.correctAnswer
    onPatch({ options, correctAnswer })
  }

  return (
    <div className={`rounded-2xl border transition ${open ? 'border-violet-300/80 bg-white shadow-sm' : penalty ? 'border-rose-200/70 bg-rose-50/30' : 'border-[#EFECE6] bg-[#FAF6EC]/40'}`}>
      {/* Сложенная карточка: номер, тип, текст вопроса, развернуть / удалить */}
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${open ? 'bg-violet-500 text-white' : penalty ? 'bg-rose-100 text-rose-600' : 'bg-violet-100 text-violet-600'}`}>
          {index + 1}
        </span>
        {penalty && (
          <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-rose-600">⚠ Штрафной</span>
        )}
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${q.type === 'input' ? 'bg-sky-50 text-sky-600' : 'bg-amber-50 text-amber-600'}`}>
          {q.type === 'input' ? '⌨ Ввод' : '☑ Варианты'}
        </span>
        <button
          type="button"
          onClick={onToggle}
          className="min-w-0 flex-1 truncate text-left text-sm font-bold text-gray-700 transition hover:text-gray-900"
          aria-expanded={open}
        >
          {q.text.trim() || <span className="font-normal italic text-gray-400">Без текста вопроса…</span>}
        </button>
        <button
          type="button"
          onClick={onToggle}
          className="shrink-0 rounded-lg p-1.5 text-gray-400 transition hover:bg-white hover:text-violet-600"
          title={open ? 'Свернуть вопрос' : 'Редактировать вопрос'}
          aria-label={open ? 'Свернуть вопрос' : 'Редактировать вопрос'}
        >
          {open ? <ChevronUp className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 rounded-lg p-1.5 text-gray-400 transition hover:bg-white hover:text-rose-500"
          title="Удалить вопрос"
          aria-label={`Удалить вопрос ${index + 1}`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-[#EFECE6] p-3.5">
          {/* Тип вопроса: табы прямо в карточке */}
          <div className="inline-flex rounded-full bg-[#FAF6EC] p-1" role="tablist" aria-label="Тип вопроса">
            <button
              type="button"
              role="tab"
              aria-selected={q.type === 'multiple_choice'}
              onClick={() => {
                if (q.type === 'multiple_choice') return
                const options = q.options.length >= 2 ? q.options : [...q.options, '', ''].slice(0, 2)
                onPatch({ type: 'multiple_choice', options })
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${q.type === 'multiple_choice' ? 'bg-white text-violet-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
            >
              ☑ Выбор варианта
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={q.type === 'input'}
              onClick={() => onPatch({ type: 'input' })}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${q.type === 'input' ? 'bg-white text-violet-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
            >
              ⌨ Ввод текста
            </button>
          </div>

          {/* Текст вопроса */}
          <input
            type="text"
            value={q.text}
            onChange={(e) => onPatch({ text: e.target.value })}
            placeholder={q.type === 'input' ? 'Например: Переведи: Я дома' : 'Например: Выберите правильный вариант'}
            className="w-full rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/40 px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D] focus:bg-white"
            aria-label={`Текст вопроса ${index + 1}`}
          />

          {/* Словарь: слово из «кавычек» вопроса подтягивает перевод (в подсказку),
              картинку и MP3; слова нет в словаре — карточка соберётся автоматически
              и добавится в топик юнита (как «Выбрать из словаря» у сборки слова) */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200/70 bg-violet-50/60 px-3 py-2">
            {/* Автозаполнение «Выбор варианта» — ПЕРВАЯ кнопка в ряду: перевод из
                словаря + 4 варианта (1 верный, 3 неверных из слов юнита) */}
            {q.type === 'multiple_choice' && (
              <button
                type="button"
                onClick={() => void autoFillQuestion()}
                disabled={autoFilling}
                title="Автозаполнить: перевод из словаря (в ответ и подсказку), картинка, MP3 и 4 варианта ответа — 1 верный и 3 неверных из слов юнита"
                aria-label="Автозаполнить вопрос с вариантами"
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-violet-500 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-violet-600 disabled:cursor-wait disabled:opacity-60"
              >
                {autoFilling ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                Автозаполнить
              </button>
            )}
            <button
              type="button"
              onClick={() => void syncQuestionFromDict()}
              disabled={dictSyncing || !dictWord}
              title={dictWord ? `Найти «${dictWord}» в словаре (нет — собрать автоматически)` : 'Возьмите слово в тексте вопроса в кавычки-ёлочки «…»'}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-violet-300 bg-white px-3.5 py-2 text-xs font-bold text-violet-600 transition hover:bg-violet-500 hover:text-white disabled:cursor-default disabled:opacity-50"
            >
              {dictSyncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
              Из словаря
            </button>
            <span className="min-w-0 flex-1 text-[11px] leading-snug text-gray-500">
              {dictWord ? (
                <>
                  Слово <b className="text-gray-700">«{dictWord}»</b>: подтянутся перевод (в подсказку-спойлер), картинка и MP3 — заполненные поля не тронутся. Слова нет в словаре — соберётся само и встанет в топик юнита
                </>
              ) : (
                <>Возьмите слово в тексте вопроса в кавычки-ёлочки «…» (или заполните правильный ответ) — кнопка найдёт его в словаре, а если слова там нет — соберёт карточку сама и добавит в топик юнита</>
              )}
            </span>
          </div>

          {/* Варианты: радио-кружок правильного + крестик удаления */}
          {q.type === 'multiple_choice' && (
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-400">Варианты ответа (отметьте правильный кружком слева)</span>
              {q.options.map((opt, oIdx) => {
                const isCorrect = opt.trim() !== '' && q.correctAnswer.trim() === opt.trim()
                return (
                  <div key={oIdx} className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onPatch({ correctAnswer: opt })}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${isCorrect ? 'border-[#00B49D] bg-[#00B49D] text-white' : 'border-gray-300 bg-white hover:border-[#00B49D]'}`}
                      title="Отметить как правильный ответ"
                      aria-label={isCorrect ? 'Правильный ответ' : 'Отметить как правильный'}
                      aria-pressed={isCorrect}
                    >
                      {isCorrect && <Check className="h-3.5 w-3.5" />}
                    </button>
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => renameOption(oIdx, e.target.value)}
                      placeholder={`Вариант ${oIdx + 1}`}
                      className={`flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none transition ${isCorrect ? 'border-[#00B49D] bg-[#E6F7F4]/40 font-bold text-gray-900' : 'border-[#EFECE6] bg-white text-gray-700'}`}
                      aria-label={`Вариант ${oIdx + 1} вопроса ${index + 1}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (q.options.length <= 2) return
                        const removed = q.options[oIdx] ?? ''
                        const options = q.options.filter((_, i) => i !== oIdx)
                        const correctAnswer = q.correctAnswer.trim() === removed.trim() ? '' : q.correctAnswer
                        onPatch({ options, correctAnswer })
                      }}
                      className="p-1.5 text-gray-400 transition hover:text-rose-500 disabled:opacity-30"
                      disabled={q.options.length <= 2}
                      aria-label="Удалить вариант"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )
              })}
              <button
                type="button"
                onClick={() => onPatch({ options: [...q.options, ''] })}
                className="rounded-full border border-dashed border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-500 transition hover:border-violet-400 hover:text-violet-600"
              >
                + Добавить вариант
              </button>
            </div>
          )}

          {/* Правильный ответ для ввода текста: несколько вариантов через запятую или черту */}
          {q.type === 'input' && (
            <div className="space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Правильный ответ (несколько вариантов — через запятую или черту)
              </span>
              <input
                type="text"
                value={q.correctAnswer}
                onChange={(e) => onPatch({ correctAnswer: e.target.value })}
                placeholder={`Например: ${langSamples(courseLang).phrase}`}
                className="w-full rounded-xl border border-[#00B49D]/30 bg-[#E6F7F4]/30 px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D] focus:bg-white"
                aria-label={`Правильный ответ вопроса ${index + 1}`}
              />
              {quizAcceptedAnswers(q).length > 1 && (
                <p className="text-[11px] text-gray-400">
                  Засчитается любой из вариантов: {quizAcceptedAnswers(q).slice(0, 4).map((a) => `«${a}»`).join(', ')}{quizAcceptedAnswers(q).length > 4 ? '…' : ''}
                </p>
              )}
            </div>
          )}

          {/* Подсказка + объяснение (необязательные) */}
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-xl border border-amber-200/70 bg-amber-50/70 p-3">
              <label className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                <span aria-hidden>💡</span> Подсказка под спойлером
              </label>
              <input
                type="text"
                value={q.hint}
                onChange={(e) => onPatch({ hint: e.target.value })}
                placeholder="Если ученик забыл — увидит при клике…"
                className="w-full rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs text-gray-700 outline-none focus:border-amber-400"
                aria-label={`Подсказка вопроса ${index + 1}`}
              />
            </div>
            <div className="space-y-1.5 rounded-xl border border-violet-200/80 bg-violet-50/70 p-3">
              <label className="flex items-center gap-1.5 text-xs font-bold text-violet-700">
                <span aria-hidden>✅</span> Объяснение после ответа
              </label>
              <input
                type="text"
                value={q.explanation}
                onChange={(e) => onPatch({ explanation: e.target.value })}
                placeholder="Почему ответ правильный…"
                className="w-full rounded-lg border border-violet-200 bg-white px-3 py-1.5 text-xs text-gray-700 outline-none focus:border-violet-400"
                aria-label={`Объяснение вопроса ${index + 1}`}
              />
            </div>
          </div>

          {/* Картинка и озвучка вопроса (Supabase Storage → publicUrl) */}
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
            <UploadBtn
              kind="image"
              label="+ Картинка"
              doneLabel={q.imageUrl ? 'Сменить картинку' : '+ Картинка'}
              uploading={imgUp}
              onFile={(f) => uploadFile(f, 'image', (url) => onPatch({ imageUrl: url }), `${q.id}:img`)}
            />
            <UploadBtn
              kind="audio"
              label="+ MP3"
              doneLabel={q.audioUrl ? 'MP3 ✓' : '+ MP3'}
              uploading={audUp}
              onFile={(f) => uploadFile(f, 'audio', (url) => onPatch({ audioUrl: url }), `${q.id}:aud`)}
            />
            <input
              type="text"
              value={q.audioText}
              onChange={(e) => onPatch({ audioText: e.target.value })}
              placeholder="Текст для озвучки (если нет MP3)…"
              className="min-w-[180px] flex-1 rounded-xl border border-[#EFECE6] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#00B49D]"
              aria-label={`Озвучка вопроса ${index + 1}`}
            />
            {(q.audioText.trim() || q.audioUrl) && (
              <span className="flex items-center gap-1">
                <AudioChip audioUrl={q.audioUrl} text={q.audioText || 'audio'} lang={speechLang} rate={0.9} onFileError={onAudioError} />
                {q.audioUrl && <AudioRemoveBtn onRemove={() => onPatch({ audioUrl: '' })} />}
              </span>
            )}
            {q.imageUrl && (
              <div className="relative inline-block w-full max-w-xs">
                {/* Прямая ссылка Supabase Storage — NOT blob:, NOT base64 */}
                <img src={q.imageUrl} alt="Иллюстрация вопроса" className="h-24 w-auto rounded-xl border border-[#EFECE6] object-cover" />
                <button
                  type="button"
                  onClick={() => onPatch({ imageUrl: '' })}
                  className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white transition hover:bg-black"
                  aria-label="Убрать картинку"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function QuizBlockBody({ block, onUpdate, uploadFile, isUploading, speechLang, courseId, unitId, unitTerms, showToast, onAudioError }: BlockBodyProps & { block: QuizLessonBlock }) {
  // Развёрнутые карточки вопросов: новые добавляются сразу развёрнутыми
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(block.questions.map((q) => q.id)))

  const toggleExpand = (qId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(qId)) next.delete(qId)
      else next.add(qId)
      return next
    })
  }

  const addExpand = (qId: string) => setExpandedIds((prev) => new Set(prev).add(qId))

  const addQuestion = (type: QuizQuestionType) => {
    const q = newInlineQuizQuestion(type)
    onUpdate({ ...block, questions: [...block.questions, q] })
    addExpand(q.id)
  }

  const addPenalty = (type: QuizQuestionType) => {
    const q = newInlineQuizQuestion(type)
    onUpdate({ ...block, penaltyQuestions: [...block.penaltyQuestions, q] })
    addExpand(q.id)
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
          Вопросы теста — {block.questions.length} {pluralRu(block.questions.length, ['штука', 'штуки', 'штук'])} · ученик проходит их по одному, не стопкой
        </span>
      </div>

      {block.questions.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-[#EFECE6] bg-[#FAF6EC]/50 p-6 text-center">
          <p className="text-sm font-bold text-gray-500">В этом тесте пока нет вопросов</p>
          <p className="mt-1 text-xs text-gray-400">Добавьте первый вопрос — он сохранится прямо в шаге, без банка вопросов.</p>
        </div>
      )}

      {block.questions.map((q, qIdx) => (
        <QuestionEditorCard
          key={q.id}
          question={q}
          index={qIdx}
          open={expandedIds.has(q.id)}
          onToggle={() => toggleExpand(q.id)}
          // Функциональный патч: параллельные автозаполнения разных вопросов
          // строятся из актуального блока и не перетирают результаты друг друга
          onPatch={(patch) =>
            onUpdate((prevBlock) => {
              if (prevBlock.type !== 'quiz') return prevBlock
              return { ...prevBlock, questions: prevBlock.questions.map((x) => (x.id === q.id ? { ...x, ...patch } : x)) }
            })
          }
          onRemove={() => {
            onUpdate((prevBlock) => {
              if (prevBlock.type !== 'quiz') return prevBlock
              return { ...prevBlock, questions: prevBlock.questions.filter((x) => x.id !== q.id) }
            })
            toggleExpand(q.id)
          }}
          uploadFile={uploadFile}
          isUploading={isUploading}
          speechLang={speechLang}
          courseId={courseId}
          unitId={unitId}
          unitTerms={unitTerms}
          onAudioError={onAudioError}
          showToast={showToast}
        />
      ))}

      {/* Добавление вопроса — прямо внутри блока, никаких модалок */}
      <button
        type="button"
        onClick={() => addQuestion('multiple_choice')}
        className="inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-3.5 py-2 text-xs font-bold text-violet-700 transition hover:bg-violet-500 hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" /> Добавить вопрос
      </button>

      {/* ── Штрафные вопросы: показываются ученику после ошибки ── */}
      <div className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-extrabold text-rose-700">
              <span aria-hidden>⚠️</span> Штрафные вопросы ({block.penaltyQuestions.length})
            </div>
            <p className="mt-0.5 text-xs leading-snug text-gray-500">
              Если ученик ошибётся в вопросе теста, ему придётся пройти эти дополнительные вопросы, прежде чем тест продолжится. Каждый штрафной показывается один раз за попытку.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => addPenalty('multiple_choice')}
              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
            >
              <Plus className="h-3.5 w-3.5" /> Штрафной: выбор
            </button>
            <button
              type="button"
              onClick={() => addPenalty('input')}
              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
            >
              <Plus className="h-3.5 w-3.5" /> Штрафной: ввод
            </button>
          </div>
        </div>

        <div className="mt-3 space-y-3">
          {block.penaltyQuestions.length === 0 && (
            <p className="text-xs italic text-gray-400">Штрафных вопросов пока нет — при ошибке ученик просто попробует ещё раз.</p>
          )}
          {block.penaltyQuestions.map((q, qIdx) => (
            <QuestionEditorCard
              key={q.id}
              question={q}
              index={qIdx}
              open={expandedIds.has(q.id)}
              onToggle={() => toggleExpand(q.id)}
              onPatch={(patch) =>
                onUpdate((prevBlock) => {
                  if (prevBlock.type !== 'quiz') return prevBlock
                  return { ...prevBlock, penaltyQuestions: prevBlock.penaltyQuestions.map((x) => (x.id === q.id ? { ...x, ...patch } : x)) }
                })
              }
              onRemove={() => {
                onUpdate((prevBlock) => {
                  if (prevBlock.type !== 'quiz') return prevBlock
                  return { ...prevBlock, penaltyQuestions: prevBlock.penaltyQuestions.filter((x) => x.id !== q.id) }
                })
                toggleExpand(q.id)
              }}
              uploadFile={uploadFile}
              isUploading={isUploading}
              speechLang={speechLang}
              courseId={courseId}
              unitId={unitId}
              unitTerms={unitTerms}
              onAudioError={onAudioError}
              showToast={showToast}
              penalty
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function TableBlockBody({ block, onUpdate }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'table' }> }) {
  return (
    <div className="space-y-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-indigo-50/80">
            {block.headers.map((h, cIdx) => (
              <th key={cIdx} className="border border-[#EFECE6] p-2 text-left">
                <input
                  type="text"
                  value={h}
                  onChange={(e) => {
                    const nextH = [...block.headers]
                    nextH[cIdx] = e.target.value
                    onUpdate({ ...block, headers: nextH })
                  }}
                  placeholder={`Заголовок ${cIdx + 1}`}
                  className="w-full bg-transparent text-xs font-bold uppercase tracking-wider text-indigo-700 outline-none placeholder:text-indigo-300 placeholder:font-medium placeholder:normal-case placeholder:tracking-normal"
                  aria-label={`Заголовок колонки ${cIdx + 1}`}
                />
              </th>
            ))}
            <th className="w-8 border border-[#EFECE6]" />
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rIdx) => (
            <tr key={rIdx} className="bg-white">
              {row.map((cell, cIdx) => (
                <td key={cIdx} className="border border-[#EFECE6] p-2">
                  <input
                    type="text"
                    value={cell}
                    onChange={(e) => {
                      const nextRows = block.rows.map((r) => [...r])
                      nextRows[rIdx][cIdx] = e.target.value
                      onUpdate({ ...block, rows: nextRows })
                    }}
                    className="w-full bg-transparent text-sm text-gray-800 outline-none"
                    aria-label={`Ячейка ${rIdx + 1}-${cIdx + 1}`}
                  />
                </td>
              ))}
              <td className="border border-[#EFECE6] p-1 text-center">
                <button
                  type="button"
                  onClick={() => onUpdate({ ...block, rows: block.rows.filter((_, i) => i !== rIdx) })}
                  className="text-gray-400 transition hover:text-rose-500"
                  aria-label="Удалить строку"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onUpdate({ ...block, rows: [...block.rows, block.headers.map(() => '')] })}
          className="rounded-full bg-indigo-100 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-500 hover:text-white"
        >
          + Строка
        </button>
        <button
          type="button"
          onClick={() => onUpdate({ ...block, headers: [...block.headers, 'КОЛОНКА'], rows: block.rows.map((r) => [...r, '']) })}
          className="rounded-full border border-[#EFECE6] bg-[#FAF6EC] px-3 py-1.5 text-xs font-bold text-gray-600 transition hover:border-[#00B49D]"
        >
          + Столбец
        </button>
      </div>
    </div>
  )
}

function MediaBlockBody({ block, onUpdate, uploadFile, isUploading, speechLang, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'media' }> }) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imgUp = isUploading(`${block.id}:img`)
  const audUp = isUploading(`${block.id}:aud`)

  const startUpload = (file: File) => {
    if (!file.type.startsWith('image/')) return
    uploadFile(
      file,
      'image',
      (url) => onUpdate({ ...block, imageUrl: url, storagePath: url }),
      `${block.id}:img`,
    )
  }

  return (
    <div className="space-y-3">
      <div
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = e.dataTransfer.files?.[0]
          if (file) startUpload(file)
        }}
        className="cursor-pointer rounded-2xl border-2 border-dashed border-rose-300/60 bg-[#FAF6EC]/50 p-5 text-center transition hover:border-rose-400 hover:bg-rose-50/40"
        title="Файл уедет в Supabase Storage, в блок сохранится публичная ссылка"
      >
        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) startUpload(f); e.target.value = '' }} />
        {block.imageUrl ? (
          <div className="space-y-2">
            {/* Прямая ссылка Supabase Storage — NOT blob:, NOT base64 */}
            <img src={block.imageUrl} alt="Загруженное медиа" className="mx-auto max-h-56 rounded-xl object-cover shadow-sm" />
            <div className="inline-block max-w-full truncate rounded-full border border-[#EFECE6] bg-white px-3 py-1 font-mono text-[11px] text-rose-500" title={block.imageUrl}>
              Supabase Storage: {block.storagePath || block.imageUrl}
            </div>
          </div>
        ) : (
          <div className="space-y-1.5 py-4">
            {imgUp ? <Loader2 className="mx-auto h-8 w-8 animate-spin text-rose-400" /> : <UploadCloud className="mx-auto h-8 w-8 text-rose-400" />}
            <div className="text-sm font-bold text-gray-700">{imgUp ? 'Загружаем в Supabase Storage…' : 'Перетащите изображение сюда или нажмите для загрузки'}</div>
            <div className="text-xs text-gray-400">Автоматическая загрузка в Supabase Storage (PNG, JPG, WEBP)</div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <input
          type="text"
          value={block.caption}
          onChange={(e) => onUpdate({ ...block, caption: e.target.value })}
          placeholder="Подпись под картинкой…"
          className="rounded-xl border border-[#EFECE6] px-3.5 py-2 text-sm outline-none focus:border-[#00B49D]"
        />
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={block.audioText}
            onChange={(e) => onUpdate({ ...block, audioText: e.target.value })}
            placeholder="Текст аудиодорожки…"
            className="flex-1 rounded-xl border border-[#EFECE6] px-3.5 py-2 text-sm outline-none focus:border-[#00B49D]"
          />
          {(block.audioText.trim() || block.audioUrl) && (
            <span className="flex items-center gap-1">
              <AudioChip audioUrl={block.audioUrl} text={block.audioText || 'audio'} lang={speechLang} rate={0.9} onFileError={onAudioError} />
              {block.audioUrl && <AudioRemoveBtn onRemove={() => onUpdate({ ...block, audioUrl: '' })} />}
            </span>
          )}
          <UploadBtn
            kind="audio"
            label="MP3"
            doneLabel={block.audioUrl ? '✓' : ''}
            uploading={audUp}
            onFile={(f) => uploadFile(f, 'audio', (url) => onUpdate({ ...block, audioUrl: url }), `${block.id}:aud`)}
          />
        </div>
      </div>
    </div>
  )
}

// ── Блок «Сборка слова из букв» (редактор учителя) ────────────────────────────────
// Слово + подсказка/перевод + опциональная картинка + озвучка (AudioChip / MP3).
// Ученик увидит пул перемешанных букв и соберёт слово кликами (см. blocks-view.tsx).
// Слово можно не набирать руками: «Выбрать из словаря» подставляет термин,
// перевод, картинку и MP3 из глобального словаря (они уже собраны там один раз).
function WordAssemblyBlockBody({ block, onUpdate, uploadFile, isUploading, speechLang, courseName, unitId, unitTerms, showToast, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'word_assembly' }> }) {
  const imgUp = isUploading(`${block.id}:img`)
  const audUp = isUploading(`${block.id}:aud`)
  const letters = block.word.trim().length
  // ── Словарь: выбор слова модалкой + «обновить из словаря» для уже введённого
  const courseLang = langFromSpeechLang(speechLang)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)

  // Слово из словаря → целевое слово сборки: термин, перевод-подсказка,
  // картинка и MP3 приезжают из словарной карточки (ручные поля перетираются
  // только непустыми значениями)
  const applyDictEntry = (entry: VocabularyEntryDto) => {
    onUpdate({
      ...block,
      word: entry.word.trim() || block.word,
      hint: entry.translation.trim() ? entry.translation : block.hint,
      imageUrl: entry.imageUrl || block.imageUrl,
      audioUrl: entry.audioUrl || block.audioUrl,
    })
  }

  // Подтянуть слово из словаря по введённому слову. Слова нет в словаре —
  // карточка собирается автоматически (перевод/транскрипция/MP3/картинка),
  // сохраняется в Глобальный словарь и привязывается к топику этого юнита:
  // в пикере и колодах ГалИНКИ слово появится под «Юнит N».
  const syncFromDict = async () => {
    const word = block.word.trim()
    if (!word || syncing) return
    setSyncing(true)
    try {
      const outcome = await ensureDictionaryWord(word, courseLang, unitId, unitTerms)
      applyDictEntry(outcome.entry)
      const warn = outcome.warnings.length ? ` Предупреждение: ${outcome.warnings[0]}` : ''
      showToast(
        outcome.created
          ? `«${outcome.entry.word}» собрано автоматически и сохранено в словаре${outcome.linkedToUnit ? ' — добавлено в топик юнита' : ''}.${warn}`
          : `Данные «${outcome.entry.word}» подтянуты из словаря.${warn}`,
      )
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось подтянуть слово из словаря')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Целевое слово ({langAdjNom(courseName)})</label>
          <input
            type="text"
            value={block.word}
            onChange={(e) => onUpdate({ ...block, word: e.target.value })}
            placeholder={`Например: ${langSamples(courseLang).word}`}
            className="w-full rounded-xl border border-orange-200 bg-orange-50/40 px-3.5 py-2.5 text-sm font-black tracking-wide text-gray-900 outline-none transition focus:border-orange-400 focus:bg-white"
            aria-label="Целевое слово"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Подсказка / перевод</label>
          <input
            type="text"
            value={block.hint}
            onChange={(e) => onUpdate({ ...block, hint: e.target.value })}
            placeholder="Например: Спасибо"
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Подсказка или перевод"
          />
        </div>
      </div>

      {/* Словарь: подгрузить слово с готовой картинкой и MP3, не набирая руками */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#009682]"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden /> Выбрать из словаря
        </button>
        {block.word.trim() && (
          <button
            type="button"
            onClick={() => void syncFromDict()}
            disabled={syncing}
            title="Подтянуть перевод, картинку и MP3; слова нет в словаре — карточка соберётся сама и добавится в топик юнита"
            aria-label="Обновить из словаря"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50/70 px-3.5 py-2 text-xs font-bold text-orange-600 transition hover:bg-orange-500 hover:text-white disabled:opacity-60"
          >
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
            Из словаря
          </button>
        )}
        <span className="text-[11px] leading-snug text-gray-400">
          Слово из словаря привнесёт перевод, картинку и MP3. Слова нет в словаре — соберётся само (перевод, транскрипция, MP3, картинка) и добавится в топик этого юнита
        </span>
      </div>

      <p className="text-[11px] leading-snug text-gray-400">
        Ученик увидит подсказку{block.imageUrl ? ' и картинку' : ''}, а буквы слова ({letters} {pluralRu(letters, ['буква', 'буквы', 'букв'])}) перемешаются в пул — собирать будет кликами, без drag-and-drop.
      </p>

      {/* Картинка-подсказка + озвучка: та же схема, что у карточек слов */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        {block.imageUrl ? (
          <div className="relative inline-block">
            <img src={block.imageUrl} alt={block.word || 'Картинка-подсказка'} className="h-20 w-auto rounded-xl border border-[#EFECE6] object-cover" />
            <button
              type="button"
              onClick={() => onUpdate({ ...block, imageUrl: '' })}
              className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white transition hover:bg-black"
              aria-label="Убрать картинку"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
        <UploadBtn
          kind="image"
          label="+ Картинка"
          doneLabel={block.imageUrl ? 'Сменить картинку' : '+ Картинка'}
          uploading={imgUp}
          onFile={(f) => uploadFile(f, 'image', (url) => onUpdate({ ...block, imageUrl: url }), `${block.id}:img`)}
        />
        <UploadBtn
          kind="audio"
          label="+ MP3 слова"
          doneLabel={block.audioUrl ? 'MP3 ✓' : '+ MP3 слова'}
          uploading={audUp}
          onFile={(f) => uploadFile(f, 'audio', (url) => onUpdate({ ...block, audioUrl: url }), `${block.id}:aud`)}
        />
        {(block.word.trim() || block.audioUrl) && (
          <span className="flex items-center gap-1">
            <AudioChip audioUrl={block.audioUrl} text={block.word || 'audio'} lang={speechLang} rate={0.9} onFileError={onAudioError} />
            {block.audioUrl && <AudioRemoveBtn onRemove={() => onUpdate({ ...block, audioUrl: '' })} />}
          </span>
        )}
      </div>
      <p className="text-[11px] text-gray-400">Без MP3 слово озвучится синтезом речи при правильной сборке.</p>

      <VocabularyPickerDialog
        open={pickerOpen}
        language={courseLang}
        onOpenChange={setPickerOpen}
        pickedWords={block.word.trim() ? [block.word] : []}
        onPick={applyDictEntry}
      />
    </div>
  )
}

// ── Блок «Ввод слова вручную» (редактор учителя) ──────────────────────────────
// Эталонное слово/фраза + ПРИНЯТЫЕ ВАРИАНТЫ чипсами (Enter — добавить, × —
// убрать): «to run» и «run» оба верны — никакой жёсткой проверки и никаких
// вариантов через черточку. Слово можно подтянуть из Глобального словаря
// («Выбрать из словаря» / «Из словаря») — вместе с переводом, картинкой и MP3.
function TypingBlockBody({ block, onUpdate, uploadFile, isUploading, speechLang, courseName, unitId, unitTerms, showToast, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'typing' }> }) {
  const imgUp = isUploading(`${block.id}:img`)
  const audUp = isUploading(`${block.id}:aud`)
  const courseLang = langFromSpeechLang(speechLang)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [variantInput, setVariantInput] = useState('')

  const applyDictEntry = (entry: VocabularyEntryDto) => {
    onUpdate({
      ...block,
      word: entry.word.trim() || block.word,
      hint: entry.translation.trim() ? entry.translation : block.hint,
      imageUrl: entry.imageUrl || block.imageUrl,
      audioUrl: entry.audioUrl || block.audioUrl,
    })
  }

  const syncFromDict = async () => {
    const word = block.word.trim()
    if (!word || syncing) return
    setSyncing(true)
    try {
      const outcome = await ensureDictionaryWord(word, courseLang, unitId, unitTerms)
      applyDictEntry(outcome.entry)
      const warn = outcome.warnings.length ? ` Предупреждение: ${outcome.warnings[0]}` : ''
      showToast(
        outcome.created
          ? `«${outcome.entry.word}» собрано автоматически и сохранено в словаре${outcome.linkedToUnit ? ' — добавлено в топик юнита' : ''}.${warn}`
          : `Данные «${outcome.entry.word}» подтянуты из словаря.${warn}`,
      )
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось подтянуть слово из словаря')
    } finally {
      setSyncing(false)
    }
  }

  const addVariant = () => {
    const v = variantInput.trim()
    if (!v) return
    const dup =
      v.toLowerCase() === block.word.trim().toLowerCase() ||
      block.variants.some((x) => x.trim().toLowerCase() === v.toLowerCase())
    if (!dup) onUpdate({ ...block, variants: [...block.variants, v].slice(0, 12) })
    setVariantInput('')
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Слово или фраза — эталон ({langAdjNom(courseName)})</label>
          <input
            type="text"
            value={block.word}
            onChange={(e) => onUpdate({ ...block, word: e.target.value })}
            placeholder={`Например: ${langSamples(courseLang).word}`}
            className="w-full rounded-xl border border-lime-300 bg-lime-50/40 px-3.5 py-2.5 text-sm font-black tracking-wide text-gray-900 outline-none transition focus:border-lime-400 focus:bg-white"
            aria-label="Эталонное слово"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Подсказка / перевод</label>
          <input
            type="text"
            value={block.hint}
            onChange={(e) => onUpdate({ ...block, hint: e.target.value })}
            placeholder="Например: бегать"
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Подсказка или перевод"
          />
        </div>
      </div>

      {/* Принятые варианты чипсами: «run» при эталоне «to run» — оба верны */}
      <div className="space-y-2 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
          Принятые варианты ответа <span className="font-medium normal-case text-gray-400">(необязательно — Enter или «+»)</span>
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={variantInput}
            onChange={(e) => setVariantInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addVariant()
              }
            }}
            placeholder={block.word.trim() ? `Например: другой вариант «${block.word.trim()}»…` : 'Например: синоним или краткая форма…'}
            className="h-10 flex-1 rounded-xl border border-[#EFECE6] bg-white px-3.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Новый вариант ответа"
          />
          <button
            type="button"
            onClick={addVariant}
            disabled={!variantInput.trim()}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-lime-500 px-3.5 text-xs font-bold text-white transition hover:bg-lime-600 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Добавить
          </button>
        </div>
        {block.variants.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label="Принятые варианты">
            {block.variants.map((v, i) => (
              <span
                key={`${v}-${i}`}
                className="inline-flex items-center gap-1 rounded-full border border-lime-300 bg-white px-2.5 py-1 text-xs font-black text-gray-800"
              >
                {v}
                <button
                  type="button"
                  onClick={() => onUpdate({ ...block, variants: block.variants.filter((_, j) => j !== i) })}
                  className="rounded-full p-0.5 text-gray-400 transition hover:bg-rose-50 hover:text-rose-500"
                  aria-label={`Убрать вариант ${v}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <p className="text-[11px] leading-snug text-gray-400">
          Засчитывается эталон и любой из вариантов — без учёта регистра и пунктуации. Никаких «to run | run» через черточку.
        </p>
      </div>

      {/* Словарь: подгрузить слово с готовой картинкой и MP3, не набирая руками */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#009682]"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden /> Выбрать из словаря
        </button>
        {block.word.trim() && (
          <button
            type="button"
            onClick={() => void syncFromDict()}
            disabled={syncing}
            title="Подтянуть перевод, картинку и MP3; слова нет в словаре — карточка соберётся сама и добавится в топик юнита"
            aria-label="Обновить из словаря"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-lime-300 bg-lime-50/70 px-3.5 py-2 text-xs font-bold text-lime-700 transition hover:bg-lime-500 hover:text-white disabled:opacity-60"
          >
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
            Из словаря
          </button>
        )}
        <span className="text-[11px] leading-snug text-gray-400">
          Слово из словаря привнесёт перевод, картинку и MP3. Слова нет в словаре — соберётся само и добавится в топик этого юнита
        </span>
      </div>

      {/* Картинка-подсказка + озвучка */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        {block.imageUrl ? (
          <div className="relative inline-block">
            <img src={block.imageUrl} alt={block.word || 'Картинка-подсказка'} className="h-20 w-auto rounded-xl border border-[#EFECE6] object-cover" />
            <button
              type="button"
              onClick={() => onUpdate({ ...block, imageUrl: '' })}
              className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white transition hover:bg-black"
              aria-label="Убрать картинку"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
        <UploadBtn
          kind="image"
          label="+ Картинка"
          doneLabel={block.imageUrl ? 'Сменить картинку' : '+ Картинка'}
          uploading={imgUp}
          onFile={(f) => uploadFile(f, 'image', (url) => onUpdate({ ...block, imageUrl: url }), `${block.id}:img`)}
        />
        <UploadBtn
          kind="audio"
          label="+ MP3 слова"
          doneLabel={block.audioUrl ? 'MP3 ✓' : '+ MP3 слова'}
          uploading={audUp}
          onFile={(f) => uploadFile(f, 'audio', (url) => onUpdate({ ...block, audioUrl: url }), `${block.id}:aud`)}
        />
        {(block.word.trim() || block.audioUrl) && (
          <span className="flex items-center gap-1">
            <AudioChip audioUrl={block.audioUrl} text={block.word || 'audio'} lang={speechLang} rate={0.9} onFileError={onAudioError} />
            {block.audioUrl && <AudioRemoveBtn onRemove={() => onUpdate({ ...block, audioUrl: '' })} />}
          </span>
        )}
      </div>
      <p className="text-[11px] text-gray-400">
        Ученик увидит подсказку{block.imageUrl ? ' и картинку' : ''} и напечатает ответ целиком на клавиатуре. Без MP3 слово озвучится синтезом речи при верном вводе.
      </p>

      <VocabularyPickerDialog
        open={pickerOpen}
        language={courseLang}
        onOpenChange={setPickerOpen}
        pickedWords={block.word.trim() ? [block.word] : []}
        onPick={applyDictEntry}
      />
    </div>
  )
}

// ── Блок «Диктант» (редактор учителя) ─────────────────────────────────────────
// Эталонный текст (по нему звучит синтез речи без mp3) + mp3 диктовки + подсказка
// + картинка-контекст + язык озвучки. Проверка у ученика МЯГКАЯ: «i am» и «i'm»
// равны, одна опечатка в длинном слове прощается. Кнопка «Прослушать» сразу
// проверяет озвучку. Своих «Сохранить/Отменить» внутри блока НЕТ — общая кнопка.
function DictationBlockBody({ block, onUpdate, uploadFile, isUploading, speechLang, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'dictation' }> }) {
  const imgUp = isUploading(`${block.id}:img`)
  const audUp = isUploading(`${block.id}:aud`)
  const ttsLang = block.lang.trim() || langFromSpeechLang(speechLang)

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Эталонный текст под диктовку</label>
        <textarea
          value={block.text}
          onChange={(e) => onUpdate({ ...block, text: e.target.value })}
          placeholder="Например: I'm at home now — ученик услышит это и запишет (можно и «i am at home now» — засчитается)"
          rows={2}
          className="w-full resize-y rounded-xl border border-emerald-300 bg-emerald-50/40 px-3.5 py-2.5 text-sm font-bold text-gray-900 outline-none transition focus:border-emerald-400 focus:bg-white"
          aria-label="Эталонный текст диктанта"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Подсказка (перевод / ситуация)</label>
          <input
            type="text"
            value={block.hint}
            onChange={(e) => onUpdate({ ...block, hint: e.target.value })}
            placeholder="Например: диалог в кафе"
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Подсказка диктанта"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Язык озвучки (без mp3)</label>
          <select
            value={block.lang.trim()}
            onChange={(e) => onUpdate({ ...block, lang: e.target.value })}
            className="h-10 w-full rounded-xl border border-[#EFECE6] bg-white px-3 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Язык озвучки диктанта"
          >
            <option value="">Язык курса (авто)</option>
            <option value="en">English</option>
            <option value="es">Español</option>
            <option value="ja">日本語</option>
            <option value="de">Deutsch</option>
            <option value="fr">Français</option>
            <option value="ru">Русский</option>
          </select>
        </div>
      </div>

      {/* Картинка-контекст + mp3 диктовки + прослушать */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        {block.imageUrl ? (
          <div className="relative inline-block">
            <img src={block.imageUrl} alt={block.hint || 'Картинка-контекст'} className="h-20 w-auto rounded-xl border border-[#EFECE6] object-cover" />
            <button
              type="button"
              onClick={() => onUpdate({ ...block, imageUrl: '' })}
              className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white transition hover:bg-black"
              aria-label="Убрать картинку"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
        <UploadBtn
          kind="image"
          label="+ Картинка"
          doneLabel={block.imageUrl ? 'Сменить картинку' : '+ Картинка'}
          uploading={imgUp}
          onFile={(f) => uploadFile(f, 'image', (url) => onUpdate({ ...block, imageUrl: url }), `${block.id}:img`)}
        />
        <UploadBtn
          kind="audio"
          label="+ MP3 диктовки"
          doneLabel={block.audioUrl ? 'MP3 ✓' : '+ MP3 диктовки'}
          uploading={audUp}
          onFile={(f) => uploadFile(f, 'audio', (url) => onUpdate({ ...block, audioUrl: url }), `${block.id}:aud`)}
        />
        {block.text.trim() && (
          <span className="flex items-center gap-1">
            <AudioChip audioUrl={block.audioUrl} text={block.text} lang={ttsLang} rate={0.9} onFileError={onAudioError} />
            {block.audioUrl && <AudioRemoveBtn onRemove={() => onUpdate({ ...block, audioUrl: '' })} />}
          </span>
        )}
      </div>
      <p className="text-[11px] text-gray-400">
        Ученик слушает аудио (без MP3 — синтез речи по эталону) и записывает услышанное. Проверка мягкая: регистр и
        пунктуация не важны, «i’m» и «i am» равны, одна опечатка в длинном слове простится.
      </p>
    </div>
  )
}

// ── Блок «Сопоставление» (редактор учителя) ───────────────────────────────────
// Пары «левое ↔ правое»: слева в порядке учителя, справа ученику показываются
// ПЕРЕМЕШАННЫЕ. Минимум 2 пары. Подсказка — необязательная. Своих
// «Сохранить/Отменить» внутри блока НЕТ — общая кнопка сохранения.
function MatchingBlockBody({ block, onUpdate }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'matching' }> }) {
  const pairs = block.pairs
  const updatePair = (id: string, patch: { left?: string; right?: string }) =>
    onUpdate({ ...block, pairs: pairs.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
  const addPair = () => {
    if (pairs.length >= 8) return
    onUpdate({ ...block, pairs: [...pairs, { id: uid('mp'), left: '', right: '' }] })
  }
  const removePair = (id: string) => onUpdate({ ...block, pairs: pairs.filter((p) => p.id !== id) })

  const fullCount = pairs.filter((p) => p.left.trim() && p.right.trim()).length

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Подсказка (необязательно)</label>
        <input
          type="text"
          value={block.hint}
          onChange={(e) => onUpdate({ ...block, hint: e.target.value })}
          placeholder="Например: соедини слово с переводом"
          className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
          aria-label="Подсказка сопоставления"
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Пары <span className="font-medium normal-case text-gray-400">(левое ↔ правое; справа ученику перемешаются)</span>
          </label>
          <span className={`text-[11px] font-bold ${fullCount >= 2 ? 'text-teal-600' : 'text-rose-500'}`}>
            {fullCount}/2 минимум · всего {pairs.length}
          </span>
        </div>
        {pairs.map((p) => (
          <div key={p.id} className="flex items-center gap-2">
            <input
              type="text"
              value={p.left}
              onChange={(e) => updatePair(p.id, { left: e.target.value })}
              placeholder="Слева — например, слово"
              className="h-10 min-w-0 flex-1 rounded-xl border border-fuchsia-200 bg-fuchsia-50/30 px-3 text-sm font-bold text-gray-800 outline-none transition focus:border-fuchsia-400 focus:bg-white"
              aria-label="Левая часть пары"
            />
            <Link2 className="h-4 w-4 shrink-0 text-fuchsia-300" aria-hidden />
            <input
              type="text"
              value={p.right}
              onChange={(e) => updatePair(p.id, { right: e.target.value })}
              placeholder="Справа — например, перевод"
              className="h-10 min-w-0 flex-1 rounded-xl border border-[#EFECE6] bg-white px-3 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
              aria-label="Правая часть пары"
            />
            <button
              type="button"
              onClick={() => removePair(p.id)}
              disabled={pairs.length <= 2}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-300 transition hover:bg-rose-50 hover:text-rose-500 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-300"
              aria-label="Удалить пару"
              title={pairs.length <= 2 ? 'Минимум две пары' : 'Удалить пару'}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={addPair}
          disabled={pairs.length >= 8}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-fuchsia-100 px-3.5 py-2 text-xs font-bold text-fuchsia-700 transition hover:bg-fuchsia-500 hover:text-white disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" /> Добавить пару {pairs.length >= 8 ? '(максимум 8)' : ''}
        </button>
      </div>
      <p className="text-[11px] text-gray-400">
        Ученик тапает вариант слева, затем его пару справа: верная пара блокируется зелёным, неверная мигает красным.
        Правая колонка всегда показывается перемешанной.
      </p>
    </div>
  )
}

// ── Блок «Произношение» (редактор учителя) ────────────────────────────────────
// Эталон: слово/фраза + перевод + транскрипция + подсказка по артикуляции +
// язык (en-US / es-ES) + режим (слово/фраза). При желании — картинка и mp3
// эталона (без mp3 звучит синтез речи). Кнопка «Прослушать эталон» сразу
// проверяет озвучку. Своих «Сохранить/Отменить» внутри блока НЕТ — сохранение
// общей кнопкой «Сохранить» (как у всех блоков). Слово можно подтянуть из
// Глобального словаря: приедут перевод, транскрипция, MP3 и картинка.
function PronunciationBlockBody({ block, onUpdate, uploadFile, isUploading, speechLang, courseName, unitId, unitTerms, showToast, onAudioError }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'pronunciation' }> }) {
  const imgUp = isUploading(`${block.id}:img`)
  const audUp = isUploading(`${block.id}:aud`)
  const courseLang = langFromSpeechLang(speechLang)
  const [pickerOpen, setPickerOpen] = useState(false)

  const applyDictEntry = (entry: VocabularyEntryDto) => {
    onUpdate({
      ...block,
      targetText: entry.word.trim() || block.targetText,
      translation: entry.translation.trim() ? entry.translation : block.translation,
      ipa: entry.transcription.trim() ? entry.transcription : block.ipa,
      imageUrl: entry.imageUrl || block.imageUrl,
      audioUrl: entry.audioUrl || block.audioUrl,
    })
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Слово, звук или фраза ({langAdjNom(courseName)})</label>
          <input
            type="text"
            value={block.targetText}
            onChange={(e) => onUpdate({ ...block, targetText: e.target.value })}
            placeholder={block.mode === 'phrase' ? 'Например: ¿Cómo estás?' : `Например: ${langSamples(courseLang).word}`}
            className="w-full rounded-xl border border-cyan-200 bg-cyan-50/40 px-3.5 py-2.5 text-sm font-black tracking-wide text-gray-900 outline-none transition focus:border-cyan-400 focus:bg-white"
            aria-label="Эталон произношения"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Перевод (необязательный)</label>
          <input
            type="text"
            value={block.translation}
            onChange={(e) => onUpdate({ ...block, translation: e.target.value })}
            placeholder="Например: Привет"
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Перевод эталона"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Транскрипция (необязательная)</label>
          <input
            type="text"
            value={block.ipa}
            onChange={(e) => onUpdate({ ...block, ipa: e.target.value })}
            placeholder="Например: [oˈla] или «ой-ля»"
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Транскрипция"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Подсказка по артикуляции (необязательная)</label>
          <input
            type="text"
            value={block.hint}
            onChange={(e) => onUpdate({ ...block, hint: e.target.value })}
            placeholder="Например: h не произносится, j — как русский х"
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Подсказка по артикуляции"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Язык эталона</label>
          <select
            value={block.lang}
            onChange={(e) => onUpdate({ ...block, lang: e.target.value === 'es-ES' ? 'es-ES' : 'en-US' })}
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Язык эталона"
          >
            <option value="en-US">🇬🇧 English (en-US)</option>
            <option value="es-ES">🇪🇸 Español (es-ES)</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Режим</label>
          <select
            value={block.mode}
            onChange={(e) => onUpdate({ ...block, mode: e.target.value === 'phrase' ? 'phrase' : 'word' })}
            className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2.5 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D]"
            aria-label="Режим проверки"
          >
            <option value="word">Слово</option>
            <option value="phrase">Фраза</option>
          </select>
        </div>
      </div>

      {/* Словарь: подтянуть слово с готовым переводом, транскрипцией, MP3 и картинкой */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#009682]"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden /> Выбрать из словаря
        </button>
        <span className="text-[11px] leading-snug text-gray-400">
          Из словаря приедут перевод, транскрипция, MP3 и картинка. Без MP3 эталон озвучит синтез речи браузера.
        </span>
      </div>

      {/* Прослушать эталон + медиа: картинка и mp3 (та же схема, что у сборки) */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        {block.imageUrl ? (
          <div className="relative inline-block">
            <img src={block.imageUrl} alt={block.targetText || 'Картинка-подсказка'} className="h-20 w-auto rounded-xl border border-[#EFECE6] object-cover" />
            <button
              type="button"
              onClick={() => onUpdate({ ...block, imageUrl: '' })}
              className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white transition hover:bg-black"
              aria-label="Убрать картинку"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
        <UploadBtn
          kind="image"
          label="+ Картинка"
          doneLabel={block.imageUrl ? 'Сменить картинку' : '+ Картинка'}
          uploading={imgUp}
          onFile={(f) => uploadFile(f, 'image', (url) => onUpdate({ ...block, imageUrl: url }), `${block.id}:img`)}
        />
        <UploadBtn
          kind="audio"
          label="+ MP3 эталона"
          doneLabel={block.audioUrl ? 'MP3 ✓' : '+ MP3 эталона'}
          uploading={audUp}
          onFile={(f) => uploadFile(f, 'audio', (url) => onUpdate({ ...block, audioUrl: url }), `${block.id}:aud`)}
        />
        {block.targetText.trim() && (
          <span className="flex items-center gap-1">
            <AudioChip audioUrl={block.audioUrl} text={block.targetText} lang={block.lang} rate={0.85} onFileError={onAudioError} />
            {block.audioUrl && <AudioRemoveBtn onRemove={() => onUpdate({ ...block, audioUrl: '' })} />}
          </span>
        )}
      </div>
      <p className="text-[11px] text-gray-400">
        🔊 — «Прослушать эталон»: проверьте озвучку до сохранения. Ученик в уроке послушает эталон, запишет себя и получит мягкий вердикт (без штрафов за акцент).
      </p>

      <VocabularyPickerDialog
        open={pickerOpen}
        language={courseLang}
        onOpenChange={setPickerOpen}
        pickedWords={block.targetText.trim() ? [block.targetText] : []}
        onPick={applyDictEntry}
      />
    </div>
  )
}

// ── Блок «Бесконечный тренажер» (редактор учителя) ─────────────────────────────
// Список вопросов: предложение с пропуском «___», правильный ответ, варианты
// через запятую и тема. Вопросы хранятся в items[] JSONB блока.

// Ввод вариантов через запятую: держим черновик в локальном стейте, чтобы
// запятая не «съедалась» парсингом на каждый клавиш (в JSON — массив)
function DrillOptionsInput({ value, onCommit, placeholder }: { value: string[]; onCommit: (v: string[]) => void; placeholder?: string }) {
  const joined = value.join(', ')
  const [draft, setDraft] = useState(joined)
  const [synced, setSynced] = useState(joined)

  // Внешнее изменение блока (дублирование/загрузка) — синхронизируем черновик
  // прямо в рендере (паттерн React «регулировка состояния при смене пропсов»,
  // без setState в эффектах)
  if (joined !== synced) {
    setSynced(joined)
    setDraft(joined)
  }

  const handleChange = (text: string) => {
    setDraft(text)
    const parts = text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    onCommit(parts)
  }

  return (
    <input
      type="text"
      value={draft}
      onChange={(e) => handleChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-xl border border-[#EFECE6] bg-white px-3.5 py-2 text-sm text-gray-700 outline-none transition focus:border-[#00B49D]"
      aria-label="Варианты ответов через запятую"
    />
  )
}

// Карточка одного вопроса тренажёра (в стопке блока)
function DrillItemCard({
  item,
  index,
  onPatch,
  onRemove,
  samples,
}: {
  item: DrillItem
  index: number
  onPatch: (patch: Partial<DrillItem>) => void
  onRemove: () => void
  /** Подсказки полей на изучаемом языке (langSamples) */
  samples: ReturnType<typeof langSamples>
}) {
  const ok = drillItemAnswerable(item)
  const blankOk = /_{2,}|\.{3}|…/.test(item.sentence)
  return (
    <div className={`space-y-2.5 rounded-2xl border p-3.5 transition ${ok ? 'border-yellow-200/80 bg-yellow-50/40' : 'border-[#EFECE6] bg-[#FAF6EC]/40'}`}>
      <div className="flex items-center gap-2">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-yellow-100 text-xs font-black text-yellow-700">{index + 1}</span>
        <input
          type="text"
          value={item.topic}
          onChange={(e) => onPatch({ topic: e.target.value })}
          placeholder="Тема (например: Present Simple)"
          className="w-40 rounded-full border border-[#EFECE6] bg-white px-3 py-1.5 text-xs font-bold text-amber-700 outline-none transition focus:border-[#00B49D] sm:w-56"
          aria-label={`Тема вопроса ${index + 1}`}
        />
        <button
          type="button"
          onClick={onRemove}
          className="ml-auto rounded-lg p-1.5 text-gray-400 transition hover:text-rose-500"
          title="Удалить вопрос"
          aria-label={`Удалить вопрос ${index + 1}`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <input
        type="text"
        value={item.sentence}
        onChange={(e) => onPatch({ sentence: e.target.value })}
        placeholder={`Предложение с пропуском, например: ${samples.gapSentence}`}
        className={`w-full rounded-xl border bg-white px-3.5 py-2 text-sm font-bold text-gray-800 outline-none transition focus:border-[#00B49D] ${blankOk ? 'border-[#00B49D]/40' : 'border-amber-300'}`}
        aria-label={`Предложение вопроса ${index + 1}`}
      />
      {!blankOk && item.sentence.trim() && (
        <p className="text-[11px] font-semibold text-amber-600">Отметьте пропуск тремя подчёркиваниями «___» — там ученик будет вставлять ответ.</p>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Правильный ответ</label>
          <input
            type="text"
            value={item.correct}
            onChange={(e) => onPatch({ correct: e.target.value })}
            placeholder={`Например: ${samples.gapAnswer}`}
            className={`w-full rounded-xl border px-3.5 py-2 text-sm font-bold outline-none transition focus:border-[#00B49D] ${item.correct.trim() ? 'border-[#00B49D]/40 bg-[#E6F7F4]/30 text-gray-900' : 'border-[#EFECE6] bg-white text-gray-700'}`}
            aria-label={`Правильный ответ вопроса ${index + 1}`}
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Варианты (через запятую)</label>
          <DrillOptionsInput value={item.options} onCommit={(options) => onPatch({ options })} placeholder={samples.gapVariants} />
        </div>
      </div>

      {!ok && (
        <p className="text-[11px] font-semibold text-rose-500">
          Вопрос не покажется ученику: нужны пропуск, правильный ответ и минимум 2 варианта (правильный — среди них).
        </p>
      )}
    </div>
  )
}

function InfiniteDrillBlockBody({ block, onUpdate, speechLang }: BlockBodyProps & { block: Extract<LessonBlock, { type: 'infinite_drill' }> }) {
  const topics = drillTopics(block.items)
  const answerable = block.items.filter(drillItemAnswerable).length
  // Подсказки полей на ИЗУЧАЕМОМ языке: «I ___ happy» в английском, «Yo ___ feliz» в испанском
  const samples = langSamples(langFromSpeechLang(speechLang))
  return (
    <div className="space-y-3">
      <input
        type="text"
        value={block.title}
        onChange={(e) => onUpdate({ ...block, title: e.target.value })}
        placeholder="Заголовок тренажёра (например: Тренажер: Времена)"
        className="w-full rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/60 px-3.5 py-2 text-sm font-bold text-gray-800 outline-none focus:border-[#00B49D]"
        aria-label="Заголовок тренажёра"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
          Вопросы — {block.items.length} {pluralRu(block.items.length, ['штука', 'штуки', 'штук'])} · тем: {topics.length || 0} · готовых к показу: {answerable}
        </span>
      </div>

      <p className="text-[11px] leading-snug text-gray-400">
        Ученик сначала выберет темы (собираются из поля «Тема»), затем тренажёр пойдёт бесконечным циклом: клик по варианту — сразу проверка, через мгновение — следующий вопрос. Завершить можно кнопкой под статистикой.
      </p>

      {block.items.map((item, idx) => (
        <DrillItemCard
          key={item.id}
          item={item}
          index={idx}
          samples={samples}
          onPatch={(patch) => onUpdate({ ...block, items: block.items.map((x) => (x.id === item.id ? { ...x, ...patch } : x)) })}
          onRemove={() => onUpdate({ ...block, items: block.items.filter((x) => x.id !== item.id) })}
        />
      ))}

      <button
        type="button"
        onClick={() =>
          onUpdate({ ...block, items: [...block.items, { id: uid('d'), sentence: '', correct: '', options: ['', '', ''], topic: block.items.at(-1)?.topic.trim() || '' }] })
        }
        className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3.5 py-2 text-xs font-bold text-amber-700 transition hover:bg-amber-500 hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" /> Добавить вопрос
      </button>
    </div>
  )
}

// ── Тренажёр «ГалИНКИ» (блок юнита): снимок слов юнита ──────────────────────────
// При вставке блока редактор НАПОЛНЯЕТ его всеми словами юнита (kind=WORD);
// кнопка «Собрать слова юнита заново» обновляет снимок после правок списка слов.

function GalinkiBlockBody({
  block,
  onUpdate,
  speechLang,
  unitWords,
  showToast,
}: BlockBodyProps & { block: GalinkiBlock; unitWords: UnitDetail['words'] }) {
  // Язык курса для пикера: в модалке показываем только слова этого языка
  const courseLang = langFromSpeechLang(speechLang)
  const [pickerOpen, setPickerOpen] = useState(false)

  // Актуальные слова юнита (kind=WORD, без фраз-карточек)
  const collectWords = () =>
    unitWords
      .filter((w) => w.kind !== 'PHRASE' && w.term.trim() && w.translation.trim())
      .map((w) => ({ id: w.id, term: w.term, translation: w.translation, transcription: w.transcription, imageUrl: '', audioUrl: w.audioUrl }))

  const refresh = () => {
    const words = collectWords()
    onUpdate({ ...block, words })
    showToast(words.length > 0 ? `Слова юнита собраны: ${words.length}` : 'В юните пока нет слов-строк')
  }

  // Слово из модалки → карточка тренажёра: поля и медиа приезжают из словаря.
  // Функциональный апдейтер: быстрые клики подряд не затирают друг друга
  const pickWord = (entry: VocabularyEntryDto) => {
    onUpdate((prev) => {
      const gb = prev as GalinkiBlock
      if (gb.words.some((w) => w.term.trim().toLowerCase() === entry.word.trim().toLowerCase())) return prev
      return { ...gb, words: [...gb.words, { id: uid('g'), term: entry.word, translation: entry.translation, transcription: entry.transcription, imageUrl: entry.imageUrl, audioUrl: entry.audioUrl }] } as LessonBlock
    })
  }

  /** Массовый выбор в пикере (топик юнита одним кликом) */
  const pickManyWords = (entries: VocabularyEntryDto[]) => {
    onUpdate((prev) => {
      const gb = prev as GalinkiBlock
      const existing = new Set(gb.words.map((w) => w.term.trim().toLowerCase()))
      const fresh = entries.filter((e) => e.word.trim() && !existing.has(e.word.trim().toLowerCase()))
      if (fresh.length === 0) return prev
      return { ...gb, words: [...gb.words, ...fresh.map((entry) => ({ id: uid('g'), term: entry.word, translation: entry.translation, transcription: entry.transcription, imageUrl: entry.imageUrl, audioUrl: entry.audioUrl }))] } as LessonBlock
    })
  }

  const removeWord = (id: string) =>
    onUpdate((prev) => {
      const gb = prev as GalinkiBlock
      return { ...gb, words: gb.words.filter((w) => w.id !== id) } as LessonBlock
    })

  // Цель тренажёра: свободный / уровни / время / баллы (тренажёры с целью гейтят «Дальше»)
  const goal = block.goal ?? ''
  const setGoal = (g: '' | 'time' | 'points' | 'levels') =>
    onUpdate({ ...block, goal: g, goalMinutes: block.goalMinutes ?? 5, goalPoints: block.goalPoints ?? 30 })

  return (
    <div className="space-y-3">
      <div>
        <label className="mb-1 block text-xs font-bold text-gray-500">Название тренажёра (необязательно)</label>
        <input
          type="text"
          value={block.title}
          onChange={(e) => onUpdate({ ...block, title: e.target.value })}
          placeholder="Тренажёр «ГалИНКИ» — слова юнита"
          className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-teal-400"
          aria-label="Название тренажёра"
        />
      </div>

      {/* Цель тренажёра-задания: без цели — свободная тренировка; уровни/время/баллы —
          «Дальше» в уроке загорается, только когда цель достигнута. Ставьте один
          тренажёр в начало юнита и один в конец — они связаны: проблемные слова
          (ошибки/мало баллов) во втором показываются чаще. */}
      <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-3">
        <div className="mb-2 text-xs font-bold text-teal-800">Цель тренажёра (ученик идёт дальше, только достигнув её)</div>
        <div className="inline-flex flex-wrap rounded-xl border border-[#EFECE6] bg-[#FAF6EC] p-1" role="group" aria-label="Цель тренажёра">
          <button
            type="button"
            onClick={() => setGoal('')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${goal === '' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            Без цели
          </button>
          <button
            type="button"
            onClick={() => setGoal('levels')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${goal === 'levels' ? 'bg-white text-teal-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            🎯 2 раза без ошибок
          </button>
          <button
            type="button"
            onClick={() => setGoal('time')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${goal === 'time' ? 'bg-white text-teal-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            ⏱ На время
          </button>
          <button
            type="button"
            onClick={() => setGoal('points')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${goal === 'points' ? 'bg-white text-teal-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
          >
            ⚡ На баллы
          </button>
        </div>
        {goal === 'levels' && (
          <p className="mt-2.5 text-xs font-semibold leading-snug text-gray-500">
            Ученик отвечает на 10 РАЗНЫХ вопросов дважды без ошибок (ошибка сбрасывает счётчик вопроса); если в тренажёре
            меньше 10 вопросов — дважды без ошибок отвечает на ВСЕ. Вопросы идут по кругу сразу — ждать «отката по
            времени» не нужно. Достиг цели — может идти дальше или остаться тренироваться.
          </p>
        )}
        {goal === 'time' && (
          <div className="mt-2.5 flex items-center gap-2">
            <label className="text-xs font-bold text-gray-500" htmlFor={`galinki-min-${block.id}`}>
              Минут тренировки
            </label>
            <input
              id={`galinki-min-${block.id}`}
              type="number"
              min={1}
              max={60}
              value={block.goalMinutes ?? 5}
              onChange={(e) => {
                const n = Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 5)))
                onUpdate({ ...block, goalMinutes: n })
              }}
              className="w-20 rounded-xl border border-[#EFECE6] bg-white px-3 py-1.5 text-sm font-bold text-gray-800 outline-none focus:border-teal-400"
            />
            <span className="text-xs font-semibold text-gray-400">по умолчанию 5</span>
          </div>
        )}
        {goal === 'points' && (
          <div className="mt-2.5 flex items-center gap-2">
            <label className="text-xs font-bold text-gray-500" htmlFor={`galinki-pts-${block.id}`}>
              Баллов набрать
            </label>
            <input
              id={`galinki-pts-${block.id}`}
              type="number"
              min={5}
              max={500}
              step={5}
              value={block.goalPoints ?? 30}
              onChange={(e) => {
                const n = Math.max(5, Math.min(500, Math.round(Number(e.target.value) || 30)))
                onUpdate({ ...block, goalPoints: n })
              }}
              className="w-20 rounded-xl border border-[#EFECE6] bg-white px-3 py-1.5 text-sm font-bold text-gray-800 outline-none focus:border-teal-400"
            />
            <span className="text-xs font-semibold text-gray-400">быстрый ответ +3, обычный +2, медленный +1</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200 bg-teal-50/50 px-3.5 py-2.5">
        <div className="text-xs font-bold text-teal-800">
          🎴 Слова тренажёра: <b>{block.words.length}</b>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#00B49D] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#009682]"
          >
            <Plus className="h-3.5 w-3.5" /> Выбрать из словаря
          </button>
          <button
            type="button"
            onClick={refresh}
            title="Заново снять список слов юнита (после добавления/удаления слов)"
            className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-3 py-1.5 text-xs font-bold text-teal-700 transition hover:bg-teal-500 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Собрать слова юнита
          </button>
        </div>
      </div>

      {block.words.length === 0 ? (
        <p className="rounded-2xl border-2 border-dashed border-teal-200 bg-teal-50/30 p-4 text-center text-xs text-gray-500">
          Слова не выбраны: нажмите «Выбрать из словаря» или «Собрать слова юнита».
        </p>
      ) : (
        <div className="nice-scroll max-h-44 space-y-1 overflow-y-auto rounded-2xl bg-white p-2.5">
          {block.words.map((w) => (
            <div key={w.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm">
              <span className="min-w-0 truncate font-black text-gray-800">{w.term}</span>
              <span className="min-w-0 flex-1 truncate text-right text-xs font-semibold text-gray-400">{w.translation}</span>
              <button
                type="button"
                onClick={() => removeWord(w.id)}
                aria-label={`Убрать слово ${w.term}`}
                title="Убрать слово из тренажёра"
                className="shrink-0 rounded-full p-1 text-gray-300 transition hover:bg-rose-50 hover:text-rose-500"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <VocabularyPickerDialog
        open={pickerOpen}
        language={courseLang}
        onOpenChange={(open) => setPickerOpen(open)}
        pickedWords={block.words.map((w) => w.term)}
        onPick={pickWord}
        onPickMany={pickManyWords}
      />
    </div>
  )
}

// ── Домашнее задание (блок юнита): форма «сочинение / перевод текста» ────────────
// Учитель задаёт название и условия; ученик пишет работу в уроке и жмёт
// «Отправить на проверку» — работа уходит в папку «Домашка» (аккаунт Li).

function AssignmentBlockBody({ block, onUpdate }: BlockBodyProps & { block: AssignmentBlock }) {
  return (
    <div className="space-y-3">
      <div>
        <label className="mb-1 block text-xs font-bold text-gray-500">Тип задания</label>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => onUpdate({ ...block, kind: 'essay' })}
            aria-pressed={block.kind === 'essay'}
            className={`rounded-2xl px-3.5 py-2 text-xs font-black transition ${
              block.kind === 'essay' ? 'bg-fuchsia-600 text-white' : 'bg-fuchsia-50 text-fuchsia-600 hover:bg-fuchsia-100'
            }`}
          >
            Сочинение
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ ...block, kind: 'translation' })}
            aria-pressed={block.kind === 'translation'}
            className={`rounded-2xl px-3.5 py-2 text-xs font-black transition ${
              block.kind === 'translation' ? 'bg-fuchsia-600 text-white' : 'bg-fuchsia-50 text-fuchsia-600 hover:bg-fuchsia-100'
            }`}
          >
            Перевод текста
          </button>
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-bold text-gray-500">Название задания</label>
        <input
          type="text"
          value={block.title}
          onChange={(e) => onUpdate({ ...block, title: e.target.value })}
          placeholder="Например: Переведите текст на английский"
          className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-fuchsia-400"
          aria-label="Название задания"
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-bold text-gray-500">Условия задания</label>
        <textarea
          value={block.instructions}
          onChange={(e) => onUpdate({ ...block, instructions: e.target.value })}
          placeholder="Например: я делаю приложение для изучения языков — переведите это предложение и напишите пару предложений о себе"
          rows={5}
          className="w-full rounded-xl border border-[#EFECE6] bg-white px-3 py-2 text-sm leading-relaxed text-gray-800 outline-none focus:border-fuchsia-400"
          aria-label="Условия задания"
        />
        <p className="mt-1 text-[11px] text-gray-400">
          Ученик напишет работу в уроке и отправит её на проверку — она появится у вас в значке «Домашка». Там вы внесёте правки, оставите комментарий и оценку и отошлёте работу обратно.
        </p>
      </div>
    </div>
  )
}

// ── Перетаскиваемая плашка шага (dnd-kit) с переименованием ────────────────────

function SortableStepPill({
  step,
  active,
  isEditor,
  onActivate,
  onDelete,
  onRename,
  children,
}: {
  step: ContentStep
  active: boolean
  isEditor: boolean
  onActivate: () => void
  onDelete: () => void
  onRename?: (label: string) => void
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: step.id })
  // Переименование: карандаш → инлайн-поле прямо в плашке; Enter/blur — сохранить,
  // Esc — отменить. Пока редактируем, перетаскивание выключено (иначе буквы таскают
  // плашку), клик мимо поля — обычный blur-коммит.
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(step.label)
  const inputRef = useRef<HTMLInputElement>(null)

  const startEdit = () => {
    setDraft(step.label)
    setEditing(true)
    requestAnimationFrame(() => inputRef.current?.select())
  }

  const cancelEdit = () => {
    setDraft(step.label)
    setEditing(false)
  }

  const commitEdit = () => {
    setEditing(false)
    const v = draft.trim().slice(0, 40)
    if (v && v !== step.label) onRename?.(v)
  }

  if (editing) {
    return (
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={`inline-flex select-none items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-bold shadow-sm transition-all ${active ? 'border-[#F97316] bg-[#F97316] text-white' : 'border-[#00B49D] bg-white text-gray-800'}`}
      >
        <input
          ref={inputRef}
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commitEdit()
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              cancelEdit()
            }
          }}
          maxLength={40}
          aria-label="Название шага"
          title="Введите новое название шага (Enter — сохранить, Esc — отменить)"
          className={`w-28 bg-transparent text-xs font-bold outline-none sm:w-36 ${active ? 'text-white placeholder-white/70' : 'text-gray-900'}`}
          placeholder="Название шага"
        />
        <span className="text-[10px] font-bold opacity-60" aria-hidden>
          Enter
        </span>
      </div>
    )
  }

  let pillClass = 'bg-[#FAF8F3] text-gray-600 border-[#EFECE6] hover:border-[#00B49D]/50'
  if (active) pillClass = 'bg-[#F97316] text-white border-[#F97316] shadow-sm shadow-orange-200'
  else if (step.completed) pillClass = 'bg-[#E6F7F4] text-[#008C7A] border-[#00B49D]/30'

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onActivate}
      className={`inline-flex select-none items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-bold transition-all ${pillClass} ${isDragging ? 'opacity-50 shadow-lg' : ''} ${isEditor ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} touch-none`}
    >
      {children}
      {isEditor && onRename && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            startEdit()
          }}
          className={`rounded-full p-0.5 transition ${active ? 'text-white/80 hover:bg-black/15 hover:text-white' : 'text-gray-400 hover:bg-black/10 hover:text-[#009682]'}`}
          title="Переименовать шаг"
          aria-label={`Переименовать ${step.label}`}
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  )
}

// ── Боковое меню шагов: ПАПКИ с ветками заданий (навигация по юниту) ────────────
// Как в словаре «топик → слова»: шаг-теория = ПАПКА (топик), задания шага
// (тест / сборка / перевод) = СОДЕРЖИМОЕ ВЕТКИ. Ветки сворачиваются и
// разворачиваются ПО ОТДЕЛЬНОСТИ кликом по топику, а кнопкой в шапке — все
// сразу («Развернуть всё / Свернуть всё»). У папки и у каждого задания ветки —
// ✏️ переименовать и ✕ удалить (папка удаляется целиком, с подтверждением;
// отдельное задание — сразу, откат через Ctrl+Z). Внутри развёрнутой ветки —
// «+ Добавить тест» с быстрыми чипами: Перевод · Сборка · Тест.
// Рендерится в липкой панели слева (десктоп lg+) и в выезжающем списке по
// плавающей кнопке (мобильные).
function StepNavList({
  steps,
  activeIndex,
  activeBlockId,
  onSelect,
  onSelectTask,
  onAddTaskQuick,
  onAddStep,
  onRequestDeleteStep,
  onRenameStep,
  onDeleteTask,
  onRenameTask,
}: {
  steps: ContentStep[]
  activeIndex: number
  /** id активной под-темы (подсвеченного задания) — кликнули из списка */
  activeBlockId?: string | null
  onSelect: (idx: number) => void
  /** Клик по под-теме-заданию: открыть шаг и подсветить карточку задания */
  onSelectTask?: (idx: number, blockId: string) => void
  /** Быстрый чип «Добавить тест»: перевод · сборка · тест — сразу в эту ветку */
  onAddTaskQuick?: (stepIdx: number, kind: 'translate' | 'assembly' | 'test' | 'pronunciation') => void
  /** Создать шаг прямо из панели: плюсик внизу списка */
  onAddStep?: () => void
  /** Крест у папки: удалить ВЕСЬ шаг-ветку (в родителе открывается подтверждение) */
  onRequestDeleteStep?: (idx: number) => void
  /** Переименовать плашку шага инлайн (режим редактора) */
  onRenameStep?: (idx: number, label: string) => void
  /** Удалить задание-подтему крестом в ветке (режим редактора) */
  onDeleteTask?: (stepIdx: number, blockId: string) => void
  /** Переименовать под-тему инлайн (режим редактора) */
  onRenameTask?: (stepIdx: number, blockId: string, title: string) => void
}) {
  // Иконка под-темы по типу задания (цвет наследуется от активности):
  // сборка — пазл, ввод слова — клавиатура, тест — чек-лист, перевод — языки,
  // диктант — наушники, сопоставление — цепочка
  const taskIcon = (b: LessonBlock) => {
    if (b.type === 'word_assembly') return <Puzzle className="h-3 w-3" />
    if (b.type === 'typing') return <Keyboard className="h-3 w-3" />
    if (b.type === 'dictation') return <Headphones className="h-3 w-3" />
    if (b.type === 'matching') return <Link2 className="h-3 w-3" />
    if (b.type === 'quiz') {
      const inputOnly = b.questions.length > 0 && b.questions.every((q) => q.type === 'input')
      return inputOnly ? <Languages className="h-3 w-3" /> : <ListChecks className="h-3 w-3" />
    }
    return <ListChecks className="h-3 w-3" />
  }

  // ── Сворачивание/разворачивание веток (по id шага — переживает удаления) ──
  // Папочная модель: БЕЗ переопределения ветка открыта только у активного шага,
  // остальные свёрнуты. Клик по топику/шеврону записывает переопределение
  // ('open'/'closed') — никакого эффекта для синхронизации не нужно
  const [branchOverrides, setBranchOverrides] = useState<Record<string, 'open' | 'closed'>>({})
  const activeId = steps[Math.min(activeIndex, steps.length - 1)]?.id
  const branchIsOpen = (id: string) => (branchOverrides[id] ?? (id === activeId ? 'open' : 'closed')) === 'open'

  const toggleBranch = (id: string) =>
    setBranchOverrides((prev) => ({ ...prev, [id]: branchIsOpen(id) ? 'closed' : 'open' }))

  // Кнопка в шапке: разворачивает/сворачивает ВСЕ ветки сразу
  const allExpanded = steps.length > 0 && steps.every((s) => branchIsOpen(s.id))
  const toggleAll = () =>
    setBranchOverrides((prev) => {
      const next = { ...prev }
      const target = allExpanded ? 'closed' : 'open'
      for (const s of steps) next[s.id] = target
      return next
    })

  // Клик по топику: свёрнутая ветка — раскрывается (+ переход к шагу);
  // развёрнутая активная — сворачивается; развёрнутая чужая — просто переход
  const onFolderClick = (idx: number) => {
    const step = steps[idx]
    if (!step) return
    if (!branchIsOpen(step.id) || idx === activeIndex) toggleBranch(step.id)
    onSelect(idx)
  }

  // Инлайн-переименование: шаг (по индексу) или под-тема (по id блока)
  const [editingStep, setEditingStep] = useState<number | null>(null)
  const [stepDraft, setStepDraft] = useState('')
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)
  const [taskDraft, setTaskDraft] = useState('')

  const commitStep = () => {
    if (editingStep !== null && onRenameStep) {
      const v = stepDraft.trim().slice(0, 40)
      if (v && v !== steps[editingStep]?.label.trim()) onRenameStep(editingStep, v)
    }
    setEditingStep(null)
  }

  const commitTask = () => {
    if (editingTaskId && onRenameTask) {
      onRenameTask(steps.findIndex((s) => s.blocks.some((b) => b.id === editingTaskId)), editingTaskId, taskDraft.trim().slice(0, 120))
    }
    setEditingTaskId(null)
  }

  const rowKeyDown = (e: React.KeyboardEvent, activate: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      activate()
    }
  }

  // Быстрые чипы «Добавить тест»: главные виды заданий урока
  const QUICK_TASKS: { kind: 'translate' | 'assembly' | 'test' | 'pronunciation'; label: string; title: string }[] = [
    { kind: 'translate', label: 'Перевод', title: 'Ввод перевода — ученик печатает перевод' },
    { kind: 'assembly', label: 'Сборка', title: 'Сборка слова из перемешанных букв' },
    { kind: 'test', label: 'Тест', title: 'Тест с выбором варианта' },
    { kind: 'pronunciation', label: 'Произношение', title: 'Послушать эталон → повторить вслух → мягкая проверка' },
  ]

  // Дерево-коннектор ветки: у каждого узла «уголок» от вертикальной линии в строку
  const branchElbow = (active: boolean) => (
    <span
      aria-hidden
      className={`absolute -left-2.5 top-0 h-1/2 w-2.5 rounded-bl-lg border-b-2 border-l-2 ${active ? 'border-[#00B49D]/50' : 'border-[#EFECE6]'}`}
    />
  )

  return (
    <>
      <div className="flex items-center justify-between gap-1 px-2 pb-1.5 pt-1.5">
        <div className="text-[11px] font-black uppercase tracking-wider text-gray-400">Шаги юнита</div>
        <button
          type="button"
          onClick={toggleAll}
          title={allExpanded ? 'Свернуть все ветки' : 'Развернуть все ветки'}
          aria-label={allExpanded ? 'Свернуть все ветки' : 'Развернуть все ветки'}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#EFECE6] bg-white px-2 py-0.5 text-[10px] font-bold text-gray-500 transition hover:border-[#00B49D]/40 hover:bg-[#E6F7F4]/60 hover:text-[#009682]"
        >
          {allExpanded ? <ChevronsDownUp className="h-3 w-3" aria-hidden /> : <ChevronsUpDown className="h-3 w-3" aria-hidden />}
          {allExpanded ? 'Свернуть всё' : 'Развернуть всё'}
        </button>
      </div>

      {steps.map((step, idx) => {
        const active = idx === activeIndex
        const expanded = branchIsOpen(step.id)
        // Под-темы шага: обычные (не штрафные) задания — тест / сборка / ввод
        const tasks = step.blocks.filter((b) => isTaskLessonBlock(b) && !isPenaltyLessonBlock(b))
        const hasTheory = step.blocks.some((b) => !isTaskLessonBlock(b))
        const blocksText =
          step.blocks.length > 0 ? `${step.blocks.length} ${pluralRu(step.blocks.length, ['блок', 'блока', 'блоков'])}` : 'нет блоков'
        // Мета-строка папки: свёрнута — число блоков; развёрнута — «теория»
        const meta = expanded ? (hasTheory ? 'теория' : tasks.length > 0 ? `${tasks.length} ${pluralRu(tasks.length, ['задание', 'задания', 'заданий'])}` : blocksText) : blocksText
        const editingThisStep = editingStep === idx
        return (
          <div key={step.id}>
            <div
              role="button"
              tabIndex={editingThisStep ? -1 : 0}
              aria-current={active ? 'step' : undefined}
              aria-expanded={expanded}
              onClick={() => !editingThisStep && onFolderClick(idx)}
              onKeyDown={(e) => rowKeyDown(e, () => onFolderClick(idx))}
              className={`group/step flex w-full cursor-pointer items-start gap-2 rounded-2xl px-2.5 py-2 text-left transition ${
                active ? 'bg-[#00B49D] shadow-sm' : 'hover:bg-[#FAF6EC]'
              }`}
            >
              <span
                className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-black ${
                  active ? 'bg-white/25 text-white' : step.completed ? 'bg-[#E6F7F4] text-[#009682]' : 'bg-gray-100 text-gray-500'
                }`}
                aria-hidden
              >
                {step.completed && !active ? '✓' : idx + 1}
              </span>
              <span className="min-w-0 flex-1">
                {editingThisStep ? (
                  <input
                    value={stepDraft}
                    autoFocus
                    onChange={(e) => setStepDraft(e.target.value)}
                    onBlur={commitStep}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitStep()
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditingStep(null)
                      }
                    }}
                    maxLength={40}
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Название шага"
                    title="Название шага (Enter — сохранить, Esc — отменить)"
                    placeholder="Шаг 1"
                    className="w-full rounded-lg border border-[#00B49D]/60 bg-white px-2 py-0.5 text-xs font-black text-gray-800 outline-none"
                  />
                ) : (
                  <span className={`block truncate text-xs font-black ${active ? 'text-white' : 'text-gray-800'}`}>{step.label}</span>
                )}
                <span className={`block truncate text-[11px] leading-tight ${active ? 'text-white/85' : 'text-gray-400'}`}>
                  {step.title ? `${step.title} · ` : ''}
                  {meta}
                </span>
              </span>
              {/* Редактирование прямо в панели: ✏️ переименовать · ✕ удалить папку.
                  Кнопки ВСЕГДА на виду (не только на hover — иначе учитель их не находит) */}
              {!editingThisStep && (onRenameStep || onRequestDeleteStep) && (
                <span className="flex shrink-0 items-center gap-0.5">
                  {onRenameStep && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setStepDraft(step.label)
                        setEditingStep(idx)
                      }}
                      title={`Переименовать «${step.label}»`}
                      aria-label={`Переименовать шаг ${step.label}`}
                      className={`rounded-lg p-1 transition ${active ? 'text-white/80 hover:bg-white/20 hover:text-white' : 'text-gray-400 hover:bg-white hover:text-[#009682]'}`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                  {onRequestDeleteStep && steps.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onRequestDeleteStep(idx)
                      }}
                      title={`Удалить папку «${step.label}» целиком (теорию и все тесты ветки)`}
                      aria-label={`Удалить шаг ${step.label}`}
                      className={`rounded-lg p-1 transition ${active ? 'text-white/80 hover:bg-white/20 hover:text-white' : 'text-gray-400 hover:bg-rose-50 hover:text-rose-500'}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              )}
              {/* Шеврон папки: клик ТОЛЬКО сворачивает/разворачивает ветку (без перехода).
                  Свёрнутая ветка с заданиями показывает их количество бирюзовой плашкой */}
              <span className="flex shrink-0 items-center gap-0.5">
                {!expanded && tasks.length > 0 && (
                  <span
                    title={`${tasks.length} ${pluralRu(tasks.length, ['тест', 'теста', 'тестов'])} в ветке`}
                    className="rounded-full bg-[#E6F7F4] px-1.5 py-px text-[9px] font-black text-[#009682]"
                  >
                    {tasks.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleBranch(step.id)
                  }}
                  aria-label={expanded ? `Свернуть ветку «${step.label}»` : `Развернуть ветку «${step.label}»`}
                  className={`rounded-lg p-1 transition ${active ? 'text-white/85 hover:bg-white/20 hover:text-white' : 'text-gray-400 hover:bg-white hover:text-gray-600'}`}
                >
                  <ChevronRight className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-90' : ''}`} aria-hidden />
                </button>
              </span>
            </div>

            {/* ВЕТКА папки: задания с деревом-коннекторами + «Добавить тест» */}
            {expanded && (
              <div className={`ml-[18px] space-y-0.5 border-l-2 pb-1 pl-2.5 pt-0.5 ${active ? 'border-[#00B49D]/50' : 'border-[#EFECE6]'}`}>
                {tasks.map((b) => {
                  const taskActive = active && activeBlockId === b.id
                  const editingThisTask = editingTaskId === b.id
                  return (
                    <div
                      key={b.id}
                      role="button"
                      tabIndex={editingThisTask ? -1 : 0}
                      onClick={() => !editingThisTask && (onSelectTask ? onSelectTask(idx, b.id) : onSelect(idx))}
                      onKeyDown={(e) => rowKeyDown(e, () => (onSelectTask ? onSelectTask(idx, b.id) : onSelect(idx)))}
                      title={`Под-тема шага «${step.label}»: ${taskBlockTitle(b)}`}
                      className={`relative flex w-full cursor-pointer items-center gap-1.5 rounded-xl py-1.5 pl-1 pr-0.5 text-left transition ${
                        taskActive ? 'bg-[#E6F7F4] text-[#00775F] shadow-[inset_2px_0_0_#00B49D]' : 'text-gray-600 hover:bg-[#FAF6EC] hover:text-gray-800'
                      }`}
                    >
                      {branchElbow(active)}
                      <span
                        className={`relative grid h-4 w-4 shrink-0 place-items-center rounded-md ${taskActive ? 'bg-[#00B49D] text-white' : 'bg-gray-100 text-gray-500'}`}
                        aria-hidden
                      >
                        {taskIcon(b)}
                      </span>
                      {editingThisTask ? (
                        <input
                          value={taskDraft}
                          autoFocus
                          onChange={(e) => setTaskDraft(e.target.value)}
                          onBlur={commitTask}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commitTask()
                            }
                            if (e.key === 'Escape') {
                              e.preventDefault()
                              setEditingTaskId(null)
                            }
                          }}
                          maxLength={120}
                          onClick={(e) => e.stopPropagation()}
                          aria-label="Название под-темы"
                          title="Название под-темы (Enter — сохранить, Esc — отменить)"
                          placeholder="Название под-темы…"
                          className="min-w-0 flex-1 rounded-lg border border-[#00B49D]/60 bg-white px-1.5 py-0.5 text-[11px] font-bold text-gray-800 outline-none"
                        />
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-[11px] font-bold">{taskBlockTitle(b)}</span>
                      )}
                      {/* ✏️ переименовать · ✕ удалить под-тему — ВСЕГДА на виду */}
                      {!editingThisTask && (onRenameTask || onDeleteTask) && (
                        <span className="flex shrink-0 items-center gap-0.5">
                          {onRenameTask && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setTaskDraft(taskBlockTitle(b))
                                setEditingTaskId(b.id)
                              }}
                              title={`Переименовать под-тему «${taskBlockTitle(b)}»`}
                              aria-label={`Переименовать под-тему ${taskBlockTitle(b)}`}
                              className={`rounded-md p-0.5 transition ${taskActive ? 'text-[#00775F]/70 hover:bg-white hover:text-[#009682]' : 'text-gray-400 hover:bg-white hover:text-[#009682]'}`}
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                          )}
                          {onDeleteTask && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                onDeleteTask(idx, b.id)
                              }}
                              title={`Удалить задание «${taskBlockTitle(b)}» из ветки`}
                              aria-label={`Удалить под-тему ${taskBlockTitle(b)}`}
                              className={`rounded-md p-0.5 transition ${taskActive ? 'text-[#00775F]/70 hover:bg-white hover:text-rose-500' : 'text-gray-400 hover:bg-rose-50 hover:text-rose-500'}`}
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  )
                })}

                {/* «+ Добавить тест»: быстрые чипы Перевод · Сборка · Тест —
                    задание сразу попадает в конец ветки и подсвечивается на странице */}
                {onAddTaskQuick && (
                  <div className="relative">
                    {branchElbow(active)}
                    <div className="rounded-xl border border-dashed border-[#00B49D]/40 bg-[#E6F7F4]/30 px-2 py-1.5">
                      <div className="flex items-center gap-1 pb-1 text-[11px] font-bold text-[#009682]">
                        <Plus className="h-3 w-3 shrink-0" aria-hidden />
                        Добавить тест
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {QUICK_TASKS.map((t) => (
                          <button
                            key={t.kind}
                            type="button"
                            onClick={() => onAddTaskQuick(idx, t.kind)}
                            title={t.title}
                            className="cursor-pointer rounded-full border border-[#00B49D]/30 bg-white px-2 py-0.5 text-[10px] font-bold text-[#00775F] transition hover:border-[#00B49D] hover:bg-[#E6F7F4]"
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}

      {onAddStep && (
        <button
          type="button"
          onClick={onAddStep}
          title="Создать новый шаг (папку) в конце юнита"
          className="mt-1 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#00B49D]/40 bg-[#E6F7F4]/30 px-2.5 py-2 text-xs font-bold text-[#009682] transition hover:border-[#00B49D] hover:bg-[#E6F7F4] hover:text-[#00775F]"
        >
          <Plus className="h-3.5 w-3.5" /> Создать новый шаг
        </button>
      )}
    </>
  )
}

// ── Корневой компонент: единый экран редактора ─────────────────────────────────

interface UnitContentEditorProps {
  unitId: string
  onExit: () => void
}

export function UnitContentEditor({ unitId, onExit }: UnitContentEditorProps) {
  const [unit, setUnit] = useState<UnitDetail | null>(null)
  const [category, setCategory] = useState('') // = subtitle юнита («Грамматика • Базовый уровень»)
  const [content, setContent] = useState<UnitContent | null>(null)
  const [mode, setMode] = useState<'editor' | 'student'>('editor')
  const [activeStepIndex, setActiveStepIndex] = useState(0)
  const [openPickerAt, setOpenPickerAt] = useState<number | null>(null)
  // Открытое меню добавления ЗАДАНИЙ: 'task' — обычное, 'penalty' — штрафное
  const [openTaskPicker, setOpenTaskPicker] = useState<'task' | 'penalty' | null>(null)
  // Меню «+ Задание» ПОД конкретным заданием (под-темой): индекс блока, после
  // которого вставить новое задание — «теория + 2 задания» набирается на одной
  // странице без лишних шагов
  const [openTaskPickerAt, setOpenTaskPickerAt] = useState<number | null>(null)
  // Подсвеченная под-тема (карточка задания): клик по под-теме в навигации слева
  // скроллит к карточке и мигает рамкой; через пару секунд подсветка гаснет
  const [focusBlockId, setFocusBlockId] = useState<string | null>(null)
  const [showJson, setShowJson] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [dirty, setDirty] = useState(false)
  const [confirmExit, setConfirmExit] = useState(false)
  const [uploadKeys, setUploadKeys] = useState<Record<string, boolean>>({})
  const [toast, setToast] = useState<string | null>(null)
  // Боковое меню шагов на мобильных: плавающая кнопка открывает выезжающий список
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  // Подтверждение удаления ветки (шага) крестом в панели навигации: индекс шага
  const [confirmDeleteStepIdx, setConfirmDeleteStepIdx] = useState<number | null>(null)

  // ── Быстрая генерация заданий («написал теорию → вбил слова → получил задания») ──
  // Учитель вводит список слов (hello, man, …), отмечает галочками типы заданий
  // (Перевод / Сборка / Тест) — редактор сам подтягивает каждое слово из
  // Глобального словаря (нет в словаре — карточка собирается автоконвейером,
  // сохраняется и привязывается к юниту) и строит готовые блоки заданий:
  //   • Перевод  → один quiz-блок с input-вопросами («Напиши перевод слова «hello»»)
  //   • Тест     → один quiz-блок с выбором варианта (варианты — переводы других слов)
  //   • Сборка   → блок word_assembly на каждое слово (буквы из словарного MP3/слова)
  const [genOpen, setGenOpen] = useState(false)
  const [genWords, setGenWords] = useState('')
  const [genTranslate, setGenTranslate] = useState(true)
  const [genAssembly, setGenAssembly] = useState(false)
  const [genTest, setGenTest] = useState(false)
  const [genBusy, setGenBusy] = useState(false)
  const [genProgress, setGenProgress] = useState('')
  const [genSummary, setGenSummary] = useState<string[] | null>(null)

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])

  // ── Загрузка: юнит + блочный контент (JSONB) ──
  useEffect(() => {
    let alive = true
    setLoading(true)
    api
      .getUnit(unitId)
      .then((res) => {
        if (!alive) return
        const u = res.unit
        setUnit(u)
        setCategory(u.subtitle)
        // Если Unit.content уже сохранён — берём его; иначе конвертируем
        // legacy-шаги/грамматику/слова в блочный вид (первое открытие).
        const existing = normalizeUnitContent(u.content)
        const base = existing.steps.length > 0 ? existing : stepsToContent(u)
        // ЗАДАНИЯ-ШАГИ ПРИКРЕПЛЯЕМ К ПРЕДЫДУЩЕЙ ТЕОРИИ (топику): шаг из одних
        // тестов/сборок/вводов больше не отдельная страница — его блоки становятся
        // под-темами шага-теории. Правка сразу помечается несохранённой (учитель
        // жмёт «Сохранить»), а Ctrl+Z возвращает прежнюю структуру.
        const { content: mergedContent, merged: mergedSteps } = mergeTaskStepsIntoTheories(base)
        setContent(mergedContent)
        if (mergedSteps > 0) {
          pastRef.current = [{ snapshot: base, at: 0 }]
          futureRef.current = []
          setDirty(true)
          showToast(`Задания-шаги прикреплены к теориям: ${mergedSteps}. Проверьте и сохраните`)
        } else {
          setDirty(false)
          pastRef.current = []
          futureRef.current = []
        }
        setHistVersion((v) => v + 1)
      })
      .catch(() => showToast('Не удалось загрузить юнит'))
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [unitId, showToast])

  // ── История правок (undo/redo) ──
  // Каждая мутация контента сначала кладёт снимок «до» в past; Ctrl+Z возвращает
  // снимок (текущее состояние уезжает в future), Ctrl+Shift+Z / Ctrl+Y возвращает
  // вперёд. Быстрая серия правок (например набор текста) склеивается в ОДИН шаг
  // истории (окно 700 мс) — иначе Ctrl+Z отматывал бы по одной букве. В полях
  // ввода работает нативный undo браузера — глобальный слушатель их игнорирует.
  // Ограничение — HISTORY_LIMIT шагов.
  const pastRef = useRef<{ snapshot: UnitContent; at: number }[]>([])
  const futureRef = useRef<UnitContent[]>([])
  const contentRef = useRef<UnitContent | null>(null)
  const [histVersion, setHistVersion] = useState(0) // перерисовка доступности кнопок

  useEffect(() => {
    contentRef.current = content
  }, [content])

  const undo = useCallback(() => {
    const cur = contentRef.current
    const entry = pastRef.current[pastRef.current.length - 1]
    if (!cur || !entry) return
    pastRef.current = pastRef.current.slice(0, -1)
    futureRef.current = [...futureRef.current, cur]
    contentRef.current = entry.snapshot
    setContent(entry.snapshot)
    setDirty(true)
    setHistVersion((v) => v + 1)
    showToast('Действие отменено')
  }, [showToast])

  const redo = useCallback(() => {
    const cur = contentRef.current
    const next = futureRef.current[futureRef.current.length - 1]
    if (!cur || !next) return
    futureRef.current = futureRef.current.slice(0, -1)
    // at: 0 — запись redo никогда не склеивается с последующими правками
    pastRef.current = [...pastRef.current, { snapshot: cur, at: 0 }].slice(-HISTORY_LIMIT)
    contentRef.current = next
    setContent(next)
    setDirty(true)
    setHistVersion((v) => v + 1)
    showToast('Действие возвращено')
  }, [showToast])

  // ── Мутации шагов/блоков ──
  const mutate = useCallback((fn: (c: UnitContent) => UnitContent) => {
    const snapshot = contentRef.current
    if (snapshot) {
      const now = Date.now()
      const last = pastRef.current[pastRef.current.length - 1]
      if (last && now - last.at < HISTORY_COALESCE_MS) {
        // Серия быстрых правок (набор текста): снимок ПЕРВОГО действия уже в past —
        // только продлеваем окно склейки, чтобы Ctrl+Z не отматывал по одной букве
        pastRef.current = [...pastRef.current.slice(0, -1), { snapshot: last.snapshot, at: now }]
      } else {
        pastRef.current = [...pastRef.current, { snapshot, at: now }].slice(-HISTORY_LIMIT)
        futureRef.current = [] // новая ветка правок — redo больше недоступен
      }
      setHistVersion((v) => v + 1)
    }
    setContent((prev) => (prev ? fn(prev) : prev))
    setDirty(true)
  }, [])

  const updateStep = useCallback(
    (idx: number, patch: Partial<ContentStep>) => {
      mutate((c) => ({ ...c, steps: c.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s)) }))
    },
    [mutate],
  )

  const currentStep = content?.steps[Math.min(activeStepIndex, (content?.steps.length ?? 1) - 1)]

  // ── Быстрая генерация заданий: конвейер «слова → словарь → готовые блоки» ──
  // 1. Список слов из textarea (запятые/переводы строк/точки с запятой — любые
  //    разделители, дубликаты без учёта регистра схлопываются).
  // 2. Каждое слово проходит ensureDictionaryWord: есть в Глобальном словаре —
  //    подтягивается целиком (перевод/транскрипция/MP3/картинка); нет — карточка
  //    собирается автоконвейером (LLM → Викисловарь → TTS → Pixabay), сохраняется
  //    в словарь и привязывается к топику юнита. Прогресс показывается прямо в
  //    диалоге: автосборка нового слова занимает несколько секунд.
  // 3. По отмеченным галочкам строятся блоки и вставляются в ТЕКУЩИЙ шаг (перед
  //    секцией штрафных, как «+ Задание»): Перевод — quiz с input-вопросами,
  //    Тест — quiz с выбором варианта (дистракторы — переводы других слов юнита/
  //    курса/словаря), Сборка — word_assembly на каждое слово.
  const runTaskGeneration = async () => {
    if (!unit || !content || genBusy) return
    const rawWords = genWords
      .split(/[\n,;]+/)
      .map((w) => w.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
    // Дедуп без учёта регистра («hello» и «Hello» — одно слово)
    const words = Array.from(new Map(rawWords.map((w) => [w.toLowerCase(), w])).values()).slice(0, 30)
    if (words.length === 0) {
      showToast('Введите хотя бы одно слово')
      return
    }
    if (!genTranslate && !genAssembly && !genTest) {
      showToast('Отметьте хотя бы один тип заданий')
      return
    }
    setGenBusy(true)
    setGenSummary(null)
    try {
      const courseLang = langFromSpeechLang(unit.course.speechLang)
      const unitTerms = unit.words.map((w) => w.term.trim().toLowerCase())
      // 1. Словарь: подтянуть/собрать каждое слово (с живым прогрессом)
      const entries: VocabularyEntryDto[] = []
      const dictWarnings: string[] = []
      const failed: string[] = []
      for (let i = 0; i < words.length; i++) {
        setGenProgress(`Словарь: ${i + 1} из ${words.length} — «${words[i]}»`)
        try {
          const outcome = await ensureDictionaryWord(words[i], courseLang, unit.id, unitTerms)
          entries.push(outcome.entry)
          if (outcome.created) dictWarnings.push(`«${outcome.entry.word}» собрано автоматически и добавлено в словарь`)
        } catch (e) {
          failed.push(words[i])
          if (e instanceof Error && e.message) dictWarnings.push(`«${words[i]}»: ${e.message}`)
        }
      }
      // Слова с переводом годятся в задания; без перевода — только «Сборка» была бы бессмысленна
      const usable = entries.filter((e) => e.translation.trim().length > 0)
      const noTranslation = entries.length - usable.length
      // 2. Блоки заданий по отмеченным типам
      const newBlocks: LessonBlock[] = []
      if (genTranslate && usable.length > 0) {
        const quiz = createLessonBlock('quiz') as QuizLessonBlock
        quiz.taskTitle = 'Перевод'
        quiz.questions = usable.map((entry) => ({
          ...newInlineQuizQuestion('input'),
          text: `Напиши перевод слова «${entry.word}»`,
          correctAnswer: entry.translation,
          ...(entry.audioUrl.trim() ? { audioUrl: entry.audioUrl, audioText: entry.word } : {}),
        }))
        newBlocks.push(quiz)
      }
      if (genTest && usable.length > 0) {
        const quiz = createLessonBlock('quiz') as QuizLessonBlock
        quiz.taskTitle = 'Тест'
        quiz.questions = []
        for (const entry of usable) {
          // Дистракторы — переводы других слов (юнит → курс → словарь), как в «Автозаполнить»
          let options: string[] = [entry.translation]
          try {
            setGenProgress(`Тест: подбираем варианты для «${entry.word}»`)
            const distractors = await collectQuizDistractors({
              courseId: unit.course.id,
              unitId: unit.id,
              courseLang,
              correct: entry.translation,
              field: 'translation',
            })
            options = shuffleArr([entry.translation, ...distractors.slice(0, 3)])
          } catch {
            // Дистракторы не собрались — вопрос останется с одним вариантом
            // (inlineQuestionAnswerable его пропустит, учитель поправит руками)
          }
          quiz.questions.push({
            ...newInlineQuizQuestion('multiple_choice'),
            text: `Выберите перевод слова «${entry.word}»`,
            options,
            correctAnswer: entry.translation,
            ...(entry.audioUrl.trim() ? { audioUrl: entry.audioUrl, audioText: entry.word } : {}),
          })
        }
        newBlocks.push(quiz)
      }
      if (genAssembly && usable.length > 0) {
        for (const entry of usable) {
          const assembly = createLessonBlock('word_assembly') as WordAssemblyBlock
          assembly.word = entry.word
          assembly.hint = entry.translation
          assembly.imageUrl = entry.imageUrl
          assembly.audioUrl = entry.audioUrl
          newBlocks.push(assembly)
        }
      }
      if (newBlocks.length === 0) {
        showToast('Задания построить не удалось: у слов нет перевода в словаре')
        setGenSummary(['Слова подтянулись, но без перевода — задания не построены. Проверьте словарь.'])
        return
      }
      // 3. Вставка в текущий шаг: обычные задания — перед секцией штрафных
      mutate((c) => ({
        ...c,
        steps: c.steps.map((s, i) => {
          if (i !== activeStepIndex) return s
          const blocks = [...s.blocks]
          let at = blocks.length
          while (at > 0 && isPenaltyLessonBlock(blocks[at - 1])) at -= 1
          blocks.splice(at, 0, ...newBlocks)
          return { ...s, blocks }
        }),
      }))
      const parts: string[] = []
      if (genTranslate) parts.push(`Перевод: ${usable.length} ${pluralRu(usable.length, ['вопрос', 'вопроса', 'вопросов'])}`)
      if (genTest) parts.push(`Тест: ${usable.length} ${pluralRu(usable.length, ['вопрос', 'вопроса', 'вопросов'])}`)
      if (genAssembly) parts.push(`Сборка: ${usable.length} ${pluralRu(usable.length, ['блок', 'блока', 'блоков'])}`)
      const summary = [`Готово: ${parts.join(' · ')} — вставлено в «${content.steps[Math.min(activeStepIndex, content.steps.length - 1)]?.label ?? 'шаг'}».`]
      const created = dictWarnings.filter((w) => w.includes('собрано автоматически'))
      if (created.length > 0) summary.push(`Новые слова словаря: ${created.length} — ${created.map((w) => w.slice(1, w.indexOf('»'))).join(', ')}.`)
      if (noTranslation > 0) summary.push(`Без перевода (пропущены): ${noTranslation}.`)
      if (failed.length > 0) summary.push(`Не удалось подтянуть: ${failed.join(', ')}.`)
      summary.push('Проверьте задания и нажмите «Сохранить».')
      setGenSummary(summary)
      showToast(`Сгенерировано блоков: ${newBlocks.length}`)
    } finally {
      setGenBusy(false)
      setGenProgress('')
    }
  }

  const handleAddStep = () => {
    if (!content) return
    mutate((c) => {
      const num = c.steps.length + 1
      const step: ContentStep = {
        id: uid('step'),
        label: `Шаг ${num}`,
        // Название/подзаголовок пустые: в полях видны СЕРЫЕ ПЛЕЙСХОЛДЕРЫ
        // («Название шага…») — ничего стирать не нужно; в уроке ученика пустое
        // название показывается плашкой «Шаг N» (contentToStepItems)
        title: '',
        subtitle: '',
        completed: false,
        blocks: [createLessonBlock('text')],
      }
      const steps = [...c.steps, step]
      return { ...c, steps }
    })
    const nextIdx = (content?.steps.length ?? 0)
    setActiveStepIndex(nextIdx)
    showToast(`Создан Шаг ${nextIdx + 1}`)
  }

  const handleDeleteStep = (idx: number) => {
    if (!content) return
    if (content.steps.length <= 1) {
      showToast('В юните должен остаться хотя бы один шаг')
      return
    }
    mutate((c) => ({
      ...c,
      // Нумерация обновляется только у дефолтных плашек («Шаг N»): своё название
      // шага учитель не теряет при удалении соседа
      steps: relabelSteps(c.steps.filter((_, i) => i !== idx)),
    }))
    setActiveStepIndex((prev) => Math.max(0, Math.min(prev, content.steps.length - 2)))
    showToast('Шаг удалён')
  }

  // Переход к шагу из бокового меню (или мобильного списка): активируем шаг,
  // закрываем пикер блоков и поднимаемся наверх, чтобы видеть шапку шага
  const jumpToStep = (idx: number) => {
    setActiveStepIndex(idx)
    setOpenPickerAt(null)
    setFocusBlockId(null)
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Клик по ПОД-ТЕМЕ (заданию) в навигации слева: открыть шаг, подсветить
  // карточку задания и проскроллить к ней
  const jumpToTask = (idx: number, blockId: string) => {
    setActiveStepIndex(idx)
    setOpenPickerAt(null)
    setOpenTaskPickerAt(null)
    setOpenTaskPicker(null)
    setMobileNavOpen(false)
    setFocusBlockId(blockId)
  }

  // Подсветка под-темы: скролл к карточке задания + рамка на пару секунд
  useEffect(() => {
    if (!focusBlockId) return
    const scrollTimer = window.setTimeout(() => {
      document.getElementById(`block-card-${focusBlockId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 120)
    const clearTimer = window.setTimeout(() => setFocusBlockId(null), 2600)
    return () => {
      window.clearTimeout(scrollTimer)
      window.clearTimeout(clearTimer)
    }
  }, [focusBlockId])

  // Быстрый чип «Добавить тест» в ВЕТКЕ активного шага (панель слева): перевод ·
  // сборка · тест. Задание сразу встаёт в конец ветки (перед штрафными), шаг
  // открывается, карточка подсвечивается — заполнить можно не отходя от панели
  const handleNavAddTaskQuick = (idx: number, kind: 'translate' | 'assembly' | 'test' | 'pronunciation') => {
    const step = content?.steps[idx]
    if (!step || !unit) return
    let block: LessonBlock
    if (kind === 'assembly') {
      block = createLessonBlock('word_assembly')
    } else if (kind === 'pronunciation') {
      // Дефолтный язык эталона — язык курса (en-US / es-ES)
      const created = createLessonBlock('pronunciation')
      block = (langFromSpeechLang(unit.course.speechLang) === 'es' ? { ...created, lang: 'es-ES' } : created) as LessonBlock
    } else {
      const quiz = createLessonBlock('quiz') as QuizLessonBlock
      // «Перевод» — тест с вводом ответа (input-вопрос); «Тест» — выбор варианта
      if (kind === 'translate') quiz.questions = [newInlineQuizQuestion('input')]
      block = quiz
    }
    mutate((c) => ({
      ...c,
      steps: c.steps.map((s, i) => {
        if (i !== idx) return s
        // Обычное задание — в конец цепочки обычных (перед секцией штрафных)
        const blocks = [...s.blocks]
        let at = blocks.length
        while (at > 0 && isPenaltyLessonBlock(blocks[at - 1])) at -= 1
        blocks.splice(at, 0, block)
        return { ...s, blocks }
      }),
    }))
    setActiveStepIndex(idx)
    setOpenPickerAt(null)
    setOpenTaskPicker(null)
    setOpenTaskPickerAt(null)
    setMobileNavOpen(false)
    setFocusBlockId(block.id)
    showToast('Задание добавлено — заполните его')
  }

  // Крест у папки в панели: НЕ удаляем сразу — сначала подтверждение
  // (удаляется вся ветка: теория + все задания)
  const handleRequestDeleteStep = (idx: number) => setConfirmDeleteStepIdx(idx)

  // ── Редактирование прямо в панели навигации (режим редактора) ──
  // Удалить задание-подтему из ЛЮБОГО шага (не только активного)
  const handleNavDeleteTask = (stepIdx: number, blockId: string) => {
    const step = content?.steps[stepIdx]
    const blockIdx = step?.blocks.findIndex((b) => b.id === blockId) ?? -1
    if (!step || blockIdx < 0) return
    const name = taskBlockTitle(step.blocks[blockIdx])
    mutate((c) => ({
      ...c,
      steps: c.steps.map((s, i) => (i === stepIdx ? { ...s, blocks: s.blocks.filter((b) => b.id !== blockId) } : s)),
    }))
    if (focusBlockId === blockId) setFocusBlockId(null)
    showToast(`Задание «${name}» удалено`)
  }

  // Переименовать под-тему из панели (инлайн-поле в навигации)
  const handleNavRenameTask = (stepIdx: number, blockId: string, title: string) => {
    mutate((c) => ({
      ...c,
      steps: c.steps.map((s, i) =>
        i === stepIdx
          ? { ...s, blocks: s.blocks.map((b) => (b.id === blockId && isTaskLessonBlock(b) ? ({ ...b, taskTitle: title } as LessonBlock) : b)) }
          : s,
      ),
    }))
  }

  // Переименовать плашку шага из панели (инлайн-поле в навигации): дефолтные
  // «Шаг N» при этом перестают быть дефолтными — своё название сохраняется
  const handleNavRenameStep = (idx: number, label: string) => {
    updateStep(idx, { label })
    showToast('Название шага обновлено')
  }

  // ── dnd-kit сенсоры: клик по полям ввода не должен стартовать перетаскивание ──
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleStepDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id || !content) return
    const from = content.steps.findIndex((s) => s.id === active.id)
    const to = content.steps.findIndex((s) => s.id === over.id)
    if (from < 0 || to < 0) return
    mutate((c) => ({
      ...c,
      // Дефолтные «Шаг N» перенумеровываются по новому порядку, переименованные
      // шаги сохраняют своё название
      steps: relabelSteps(arrayMove(c.steps, from, to)),
    }))
    setActiveStepIndex(to)
    showToast('Порядок шагов обновлён')
  }

  const handleBlockDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id || !currentStep) return
    const from = currentStep.blocks.findIndex((b) => b.id === active.id)
    const to = currentStep.blocks.findIndex((b) => b.id === over.id)
    if (from < 0 || to < 0) return
    const nextBlocks = arrayMove(currentStep.blocks, from, to)
    updateStep(activeStepIndex, { blocks: nextBlocks })
  }

  // ── CRUD блоков ──
  const handleInsertBlock = (insertIndex: number, type: LessonBlockType, variant?: 'standard' | 'callout') => {
    if (!currentStep || !unit) return
    const newBlock = createLessonBlock(type, variant)
    // Тренажёр «ГалИНКИ»: сразу снимаем ВСЕ слова юнита (kind=WORD) — в блоке
    // юнита, куда его добавили, появляется список слов ЭТОГО юнита
    let finalBlock = newBlock
    if (type === 'galinki') {
      const words = unit.words
        .filter((w) => w.kind !== 'PHRASE' && w.term.trim() && w.translation.trim())
        .map((w) => ({ id: w.id, term: w.term, translation: w.translation, transcription: w.transcription, imageUrl: '', audioUrl: w.audioUrl }))
      finalBlock = { ...newBlock, words } as LessonBlock
      showToast(words.length > 0 ? `Блок добавлен: слова юнита (${words.length})` : 'Блок добавлен — в юните пока нет слов')
    } else if (type === 'pronunciation') {
      // Дефолтный язык эталона — язык курса (en-US / es-ES); учитель сменит в блоке
      const courseLangCode = langFromSpeechLang(unit.course.speechLang)
      if (courseLangCode === 'es') finalBlock = { ...newBlock, lang: 'es-ES' } as LessonBlock
    } else if (type === 'dictation') {
      // Дефолтный язык озвучки диктанта — язык курса (en/es/…); пусто = язык курса из плеера
      const courseLangCode = langFromSpeechLang(unit.course.speechLang)
      if (courseLangCode) finalBlock = { ...newBlock, lang: courseLangCode } as LessonBlock
    }
    const nextBlocks = [...currentStep.blocks]
    nextBlocks.splice(insertIndex, 0, finalBlock)
    updateStep(activeStepIndex, { blocks: nextBlocks })
    setOpenPickerAt(null)
    if (type !== 'galinki') showToast('Блок добавлен')
  }

  // ── Добавление ЗАДАНИЯ: обычного (в конец обычных) или штрафного (в конец, в секцию штрафных) ──
  // Обычные задания встают после последнего обычного блока — выше секции штрафных;
  // штрафные — в самый конец шага. Учитель набирает на одной странице, например,
  // 5 сборок слов, а ниже вторым блоком — штрафные тесты.
  const handleInsertTask = (type: TaskBlockType, penalty: boolean) => {
    if (!currentStep) return
    const base = createLessonBlock(type)
    // Произношение никогда не штрафное: проверка мягкая, штрафовать за акцент нельзя.
    // Оно всегда встаёт в цепочку обычных заданий — и из «+ Задание», и из «+ Штрафное».
    const isPenaltyBlock = penalty && type !== 'pronunciation'
    const newBlock = (isPenaltyBlock ? { ...base, penalty: true } : base) as LessonBlock
    const nextBlocks = [...currentStep.blocks]
    if (isPenaltyBlock) {
      nextBlocks.push(newBlock)
    } else {
      let lastRegularIdx = -1
      for (let i = nextBlocks.length - 1; i >= 0; i--) {
        if (!isPenaltyLessonBlock(nextBlocks[i])) {
          lastRegularIdx = i
          break
        }
      }
      nextBlocks.splice(lastRegularIdx + 1, 0, newBlock)
    }
    updateStep(activeStepIndex, { blocks: nextBlocks })
    setOpenTaskPicker(null)
    showToast(penalty ? 'Штрафное задание добавлено' : 'Задание добавлено')
  }

  // «+ Задание» ПОД заданием-подтемой: новое задание сразу за ним (теория +
  // цепочка заданий на одной странице). Штрафные ниже не трогаются — вставка
  // перед секцией штрафных.
  const handleInsertTaskAfter = (afterIdx: number, type: TaskBlockType) => {
    if (!currentStep) return
    const newBlock = createLessonBlock(type) as LessonBlock
    const nextBlocks = [...currentStep.blocks]
    nextBlocks.splice(afterIdx + 1, 0, newBlock)
    updateStep(activeStepIndex, { blocks: nextBlocks })
    setOpenTaskPickerAt(null)
    setFocusBlockId(newBlock.id)
    showToast('Задание добавлено — заполните под-тему')
  }

  // Переименование под-темы задания (чип в шапке карточки): имя видно в навигации
  // слева и на странице ученика
  const handleRenameTask = (blockIdx: number, title: string) => {
    if (!currentStep) return
    const target = currentStep.blocks[blockIdx]
    if (!target || !isTaskLessonBlock(target)) return
    const nextBlocks = currentStep.blocks.map((b, i) => (i === blockIdx ? ({ ...b, taskTitle: title.slice(0, 120) } as LessonBlock) : b))
    updateStep(activeStepIndex, { blocks: nextBlocks })
  }

  const handleUpdateBlock = (blockIdx: number, updated: LessonBlock | ((prev: LessonBlock) => LessonBlock)) => {
    if (!currentStep) return
    if (typeof updated === 'function') {
      // Функциональный апдейтер: патч строится из АКТУАЛЬНОГО блока в момент
      // применения (mutate получает prev-контент) — параллельные автозаполнения
      // («несколько кнопок подряд») не перетирают результаты друг друга
      mutate((c) => ({
        ...c,
        steps: c.steps.map((s, i) =>
          i === activeStepIndex
            ? { ...s, blocks: s.blocks.map((b, bi) => (bi === blockIdx ? updated(b) : b)) }
            : s,
        ),
      }))
      return
    }
    const nextBlocks = currentStep.blocks.map((b, i) => (i === blockIdx ? updated : b))
    updateStep(activeStepIndex, { blocks: nextBlocks })
  }

  const handleDeleteBlock = (blockIdx: number) => {
    if (!currentStep) return
    updateStep(activeStepIndex, { blocks: currentStep.blocks.filter((_, i) => i !== blockIdx) })
    showToast('Блок удалён')
  }

  const handleDuplicateBlock = (blockIdx: number) => {
    if (!currentStep) return
    const original = currentStep.blocks[blockIdx]
    const copy = { ...JSON.parse(JSON.stringify(original)) as LessonBlock, id: uid('blk-copy') }
    const nextBlocks = [...currentStep.blocks]
    nextBlocks.splice(blockIdx + 1, 0, copy)
    updateStep(activeStepIndex, { blocks: nextBlocks })
    showToast('Блок продублирован')
  }

  // ── Загрузка медиа: файл → Supabase Storage → publicUrl в стейт блока ──
  // uploadKey — ключ из isUploading() на месте вызова: пока файл едет, кнопка
  // загрузки показывает спиннер (раньше ключи не совпадали и спиннер не был виден,
  // из-за чего клик по динамику до конца загрузки слышал старый звук/синтез).
  // permanent=false — файл в рантайм-хранилище сервера: честно предупреждаем,
  // что без ключей Supabase в Render файлы пропадут при следующем деплое.
  const uploadFile = useCallback(
    (file: File, kind: MediaKind, done: (url: string) => void, uploadKey?: string) => {
      const key = uploadKey || `${file.name}:${file.size}:${Date.now()}`
      setUploadKeys((prev) => ({ ...prev, [key]: true }))
      uploadLessonMedia(file, kind)
        .then(({ url, where, permanent }) => {
          done(url)
          showToast(
            where === 'supabase'
              ? 'Файл загружен в Supabase Storage'
              : where === 'db'
                ? 'Файл загружен в постоянное хранилище (БД) — переживёт редеплой'
                : permanent
                  ? 'Файл загружен (серверное хранилище)'
                  : 'Файл загружен (временное хранилище сервера — добавьте ключи Supabase в Render)',
          )
        })
        .catch((e: unknown) => showToast(e instanceof Error ? e.message : 'Не удалось загрузить файл'))
        .finally(() => {
          setUploadKeys((prev) => {
            const { [key]: _omit, ...rest } = prev
            return rest
          })
        })
    },
    [showToast],
  )

  const isUploading = (key: string) => Boolean(uploadKeys[key])

  // ── Сохранение: ВЕСЬ юнит (шаги + блоки) в Unit.content (JSONB) ──
  // Возвращает успех — «Сохранить и выйти» знает, можно ли закрывать редактор.
  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!content || !unit) return false
    setSaving(true)
    try {
      await api.saveUnitContent(unitId, content)
      // Заголовок/категория юнита правятся тут же и уезжают тем же «Сохранить»
      const title = unit.title.trim() || 'Юнит'
      const subtitle = category.trim()
      if (title !== unit.title || subtitle !== unit.subtitle) {
        await api.updateUnitMeta(unitId, { title, subtitle })
      }
      setDirty(false)
      showToast('Юнит сохранён в базу данных!')
      return true
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось сохранить юнит')
      return false
    } finally {
      setSaving(false)
    }
  }, [content, unit, unitId, category, showToast])

  // Ctrl+S / Cmd+S → «Сохранить»
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void handleSave()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleSave])

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y → undo/redo истории правок. В полях ввода
  // (input/textarea/contentEditable) работает нативный undo браузера — туда
  // глобальный слушатель не вмешивается; клики по кнопкам, удаления блоков и
  // шагов откатываются историей редактора.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      const isUndo = key === 'z' && !e.shiftKey
      const isRedo = (key === 'z' && e.shiftKey) || key === 'y'
      if (!isUndo && !isRedo) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
      e.preventDefault()
      if (isUndo) undo()
      else redo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  // ⚠️ Защита от молчаливой потери правок: пока есть несохранённые изменения,
  // закрытие/обновление вкладки (F5, свайп «вниз» на мобильном) просит
  // подтверждение. Раньше refresh «сразу скидывал весь прогресс» без вопроса.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = '' // без returnValue Chrome не показывает диалог
      return ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const tryExit = () => {
    if (dirty) setConfirmExit(true)
    else onExit()
  }

  // «Сохранить и выйти»: сначала пишем юнит в базу, при успехе закрываем редактор
  const saveAndExit = async () => {
    setConfirmExit(false)
    const ok = await handleSave()
    if (ok) onExit()
  }

  const completedCount = content?.steps.filter((s) => s.completed).length ?? 0
  const progressPercent = content?.steps.length ? Math.round((completedCount / content.steps.length) * 100) : 0

  const speechLang = unit?.course.speechLang ?? 'en-US'
  const adj = useMemo(() => langAdj(unit?.course.name ?? ''), [unit?.course.name])

  // История undo/redo: refs читаем при рендере, histVersion дёргает перерисовку
  const canUndo = mode === 'editor' && pastRef.current.length > 0
  const canRedo = mode === 'editor' && futureRef.current.length > 0

  if (loading || !content || !unit) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#FAF6EC] text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  // Активный шаг: после guard'ов content гарантированно есть; сужаем тип
  const activeStep = currentStep ?? content.steps[0]
  if (!activeStep) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#FAF6EC] text-teal-500">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  const blockCardProps = {
    speechLang,
    courseName: unit.course.name,
    courseId: unit.course.id,
    unitId,
    unitTerms: unit.words.map((w) => w.term.trim().toLowerCase()),
    uploadFile,
    isUploading,
    onAudioError: () => showToast('MP3 не заиграл: файл не скачался или не поддерживается браузером — загрузите его заново'),
    showToast,
  }

  return (
    <div className="min-h-screen bg-[#FAF6EC] pb-24 font-sans text-gray-800">
      {/* ── Шапка: бренд + режимы + схема/вопросы + «Сохранить» ── */}
      <header className="sticky top-0 z-30 border-b border-[#EFECE6] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button type="button" onClick={tryExit} className="flex min-w-0 items-center gap-2.5 text-left" title="Вернуться к юниту">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#00B49D] to-emerald-600 text-lg font-extrabold text-white shadow-sm">
              🐔
            </div>
            <div className="min-w-0">
              <div className="max-w-[46vw] truncate text-sm font-extrabold leading-tight text-gray-900 sm:max-w-none">{unit.title}</div>
              <div className="hidden text-[11px] font-medium text-gray-400 sm:block">Конструктор юнитов • Notion-style • {dirty ? 'есть несохранённое' : 'сохранено'}</div>
            </div>
          </button>

          <div className="inline-flex max-w-full rounded-full border border-[#EFECE6] bg-[#FAF6EC] p-1">
            <button
              type="button"
              onClick={() => setMode('editor')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-bold transition-all sm:px-4 sm:text-xs ${mode === 'editor' ? 'bg-[#00B49D] text-white shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
            >
              ✏️ <span className="hidden xs:inline sm:inline">Редактор юнита</span>
              <span className="xs:hidden sm:hidden">Редактор</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('student')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-bold transition-all sm:px-4 sm:text-xs ${mode === 'student' ? 'bg-[#F97316] text-white shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
            >
              ▶ <span className="hidden xs:inline sm:inline">Режим ученика (Preview)</span>
              <span className="xs:hidden sm:hidden">Ученик</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={tryExit}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F97316] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#ea6c0d]"
              title="Выйти из редактора и вернуться к обучению"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Вернуться к обучению</span>
              <span className="sm:hidden">К обучению</span>
            </button>
            <button
              type="button"
              onClick={() => setShowJson(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#EFECE6] bg-[#FAF6EC] px-3 py-1.5 text-xs font-bold text-gray-700 transition hover:bg-[#E6F7F4] hover:text-[#009682]"
            >
              <FileCode2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">JSON схема</span>
            </button>
            {mode === 'editor' && (
              <div className="inline-flex items-center gap-0.5 rounded-full border border-[#EFECE6] bg-[#FAF6EC] p-1" role="group" aria-label="История изменений">
                <button
                  type="button"
                  onClick={undo}
                  disabled={!canUndo}
                  title="Отменить последнее действие (Ctrl+Z)"
                  aria-label="Отменить последнее действие"
                  className="grid h-7 w-7 place-items-center rounded-full text-gray-600 transition hover:bg-white hover:text-[#009682] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-gray-600"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={redo}
                  disabled={!canRedo}
                  title="Вернуть отменённое (Ctrl+Shift+Z)"
                  aria-label="Вернуть отменённое"
                  className="grid h-7 w-7 place-items-center rounded-full text-gray-600 transition hover:bg-white hover:text-[#009682] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-gray-600"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {mode === 'editor' && (
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#009b87] disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Сохранить
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Тело редактора: слева липкое меню шагов (lg+), справа — контент.
          Раньше шаги жили только в прокручиваемых плашках сверху и при прокрутке
          вниз пропадали — переключаться между шагами было неудобно */}
      <main className="mx-auto flex max-w-6xl items-start gap-5 px-4 pt-5">
        {/* ── Боковое меню шагов: всегда на виду при прокрутке (lg+) ── */}
        <aside className="sticky top-[74px] hidden w-64 shrink-0 self-start lg:block">
          <nav
            aria-label="Навигация по шагам юнита"
            className="max-h-[calc(100vh-96px)] overflow-y-auto rounded-[20px] border border-[#EFECE6] bg-white p-2 shadow-[0_2px_12px_rgba(0,0,0,0.03)]"
          >
            <StepNavList
              steps={content.steps}
              activeIndex={activeStepIndex}
              activeBlockId={focusBlockId}
              onSelect={jumpToStep}
              onSelectTask={mode === 'editor' ? jumpToTask : undefined}
              onAddTaskQuick={mode === 'editor' ? handleNavAddTaskQuick : undefined}
              onAddStep={mode === 'editor' ? handleAddStep : undefined}
              onRequestDeleteStep={mode === 'editor' ? handleRequestDeleteStep : undefined}
              onRenameStep={mode === 'editor' ? handleNavRenameStep : undefined}
              onDeleteTask={mode === 'editor' ? handleNavDeleteTask : undefined}
              onRenameTask={mode === 'editor' ? handleNavRenameTask : undefined}
            />
          </nav>
        </aside>

        <div className="min-w-0 flex-1 space-y-5">
        {/* ── Навигация шагов: прогресс + перетаскиваемые плашки ── */}
        <section className="space-y-3 rounded-[20px] border border-[#EFECE6] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#FAF6EC]">
            <div className="h-full rounded-full bg-[#00B49D] transition-all duration-500" style={{ width: `${Math.min(100, Math.max(12, progressPercent))}%` }} />
          </div>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleStepDragEnd}>
            <SortableContext items={content.steps.map((s) => s.id)} strategy={horizontalListSortingStrategy}>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {content.steps.map((step, idx) => (
                  <SortableStepPill
                    key={step.id}
                    step={step}
                    active={idx === activeStepIndex}
                    isEditor={mode === 'editor'}
                    onActivate={() => {
                      setActiveStepIndex(idx)
                      setOpenPickerAt(null)
                    }}
                    onDelete={() => handleDeleteStep(idx)}
                    onRename={mode === 'editor' ? (label) => updateStep(idx, { label }) : undefined}
                  >
                    {mode === 'editor' && <GripVertical className="h-3.5 w-3.5 opacity-60" />}
                    {step.completed && idx !== activeStepIndex && <span className="text-[#00B49D]" aria-hidden>✓</span>}
                    <span>{step.label}</span>
                    {mode === 'editor' && content.steps.length > 1 && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDeleteStep(idx)
                        }}
                        className={`ml-1 rounded-full p-0.5 transition ${idx === activeStepIndex ? 'text-white/80 hover:bg-black/15' : 'text-gray-400 hover:bg-black/10'}`}
                        title="Удалить шаг"
                        aria-label={`Удалить ${step.label}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </SortableStepPill>
                ))}

                {mode === 'editor' && (
                  <button
                    type="button"
                    onClick={handleAddStep}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#E6F7F4] px-3.5 py-2 text-xs font-bold text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Шаг
                  </button>
                )}
              </div>
            </SortableContext>
          </DndContext>

          {mode === 'editor' && (
            <div className="text-[11px] text-gray-400">
              💡 Совет: перетаскивайте плашки шагов мышью, чтобы менять порядок прохождения урока. Карандаш на плашке — переименовать шаг (Enter — сохранить, Esc — отменить).
            </div>
          )}
        </section>

        {/* ── Шапка шага: категория юнита + название и подзаголовок шага ── */}
        <section className="flex items-start gap-3.5 px-1">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#00B49D] text-xl text-white shadow-sm">
            {unit.course.emoji}
          </div>

          {mode === 'editor' ? (
            <div className="flex-1 space-y-2.5 rounded-[20px] border border-[#EFECE6] bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)]">
              <input
                type="text"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value)
                  setDirty(true)
                }}
                className="rounded-full bg-[#E6F7F4]/60 px-3 py-1 text-xs font-bold text-[#009682] outline-none focus:ring-2 focus:ring-[#00B49D]/30"
                placeholder={`Категория юнита (${langAdjNom(unit.course.name)} язык)`}
                aria-label="Категория юнита"
              />
              <input
                type="text"
                value={activeStep.title}
                onChange={(e) => updateStep(activeStepIndex, { title: e.target.value })}
                className="w-full rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/50 px-3.5 py-2 text-lg font-extrabold text-gray-900 outline-none transition focus:border-[#00B49D] focus:bg-white sm:text-xl"
                placeholder="Название шага…"
                aria-label="Название шага"
              />
              <input
                type="text"
                value={activeStep.subtitle}
                onChange={(e) => updateStep(activeStepIndex, { subtitle: e.target.value })}
                className="w-full rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/50 px-3.5 py-1.5 text-sm text-gray-500 outline-none transition focus:border-[#00B49D] focus:bg-white"
                placeholder="Краткий подзаголовок шага…"
                aria-label="Подзаголовок шага"
              />
            </div>
          ) : (
            <div className="pt-0.5">
              {/* Пустое название — плашка шага («Шаг N»), как в уроке ученика (contentToStepItems) */}
              <h1 className="text-lg font-extrabold leading-snug text-gray-900 sm:text-xl">{activeStep.title.trim() || activeStep.label}</h1>
              {activeStep.subtitle.trim() && <p className="mt-0.5 text-xs text-gray-500 sm:text-sm">{activeStep.subtitle}</p>}
            </div>
          )}
        </section>

        {/* ── Контент шага: редактор или превью ученика ── */}
        {mode === 'editor' ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleBlockDragEnd}>
            <SortableContext items={activeStep.blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <section className="space-y-3">
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setOpenPickerAt(openPickerAt === -1 ? null : -1)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#EFECE6] bg-white px-3.5 py-1.5 text-xs font-bold text-gray-500 shadow-sm transition hover:bg-[#E6F7F4] hover:text-[#009682]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Вставить блок в начало
                  </button>
                </div>

                {openPickerAt === -1 && (
                  <BlockPickerMenu onSelect={(t, v) => handleInsertBlock(0, t, v)} onClose={() => setOpenPickerAt(null)} />
                )}

                {activeStep.blocks.filter((b) => !isPenaltyLessonBlock(b)).map((block) => {
                  const bIdx = activeStep.blocks.findIndex((b) => b.id === block.id)
                  const isTaskBlock = isTaskLessonBlock(block)
                  return (
                  <div key={block.id}>
                    <SortableBlockCard
                      block={block}
                      focused={focusBlockId === block.id}
                      onRenameTask={isTaskBlock ? (title) => handleRenameTask(bIdx, title) : undefined}
                      onUpdate={(updated) => handleUpdateBlock(bIdx, updated)}
                      onDelete={() => handleDeleteBlock(bIdx)}
                      onDuplicate={() => handleDuplicateBlock(bIdx)}
                      {...blockCardProps}
                    >
                      {block.type === 'text' && <TextBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'badge_rule' && <BadgeRuleBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'vocabulary' && <VocabularyBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'quiz' && <QuizBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'table' && <TableBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'media' && <MediaBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'word_assembly' && <WordAssemblyBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'typing' && <TypingBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'dictation' && <DictationBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'matching' && <MatchingBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'pronunciation' && <PronunciationBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'infinite_drill' && <InfiniteDrillBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'galinki' && <GalinkiBlockBody block={block} unitWords={unit.words} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                      {block.type === 'assignment' && <AssignmentBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                    </SortableBlockCard>

                    {/* Под заданием-подтемой — плюсик «Задание»: ещё одно задание
                        сразу за ним (топик + цепочка под-тем на одной странице);
                        под контентными блоками — прежнее меню «Добавить блок» */}
                    {isTaskBlock ? (
                      <>
                        <div className="flex justify-center py-0.5">
                          <button
                            type="button"
                            onClick={() => setOpenTaskPickerAt(openTaskPickerAt === bIdx ? null : bIdx)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#00B49D] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#009682]"
                            title="Добавить ещё одно задание (тест · сборка · ввод) сразу после этого — под-темой шага"
                          >
                            <Plus className="h-3.5 w-3.5" /> Задание
                          </button>
                        </div>
                        {openTaskPickerAt === bIdx && (
                          <TaskPickerMenu penalty={false} onSelect={(t) => handleInsertTaskAfter(bIdx, t)} onClose={() => setOpenTaskPickerAt(null)} />
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex justify-center py-0.5">
                          <button
                            type="button"
                            onClick={() => setOpenPickerAt(openPickerAt === bIdx ? null : bIdx)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F7F4]/80 px-3.5 py-1.5 text-xs font-bold text-[#009682] transition hover:bg-[#00B49D] hover:text-white"
                          >
                            <Plus className="h-3.5 w-3.5" /> Добавить блок
                          </button>
                        </div>
                        {openPickerAt === bIdx && (
                          <BlockPickerMenu onSelect={(t, v) => handleInsertBlock(bIdx + 1, t, v)} onClose={() => setOpenPickerAt(null)} />
                        )}
                      </>
                    )}
                  </div>
                  )
                })}

                {/* ── Панель заданий: обычные и штрафные — два отдельных меню ── */}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setOpenTaskPicker(openTaskPicker === 'task' ? null : 'task')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#009682]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Задание (тест · сборка · ввод)
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenTaskPicker(openTaskPicker === 'penalty' ? null : 'penalty')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-500 hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Штрафное задание
                  </button>
                  {/* Быстрая генерация: список слов + галочки типов → готовые задания.
                      Слова подтягиваются из Глобального словаря (нет — соберутся сами) */}
                  <button
                    type="button"
                    onClick={() => {
                      setGenSummary(null)
                      setGenOpen(true)
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#A7E8DC] bg-[#E6F7F4] px-4 py-2 text-xs font-bold text-[#009682] shadow-sm transition hover:bg-[#00B49D] hover:text-white"
                    title="Слова → готовые задания: перевод, сборка, тест (со словарём)"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Генерация заданий
                  </button>
                </div>
                {openTaskPicker === 'task' && (
                  <TaskPickerMenu penalty={false} onSelect={(t) => handleInsertTask(t, false)} onClose={() => setOpenTaskPicker(null)} />
                )}
                {openTaskPicker === 'penalty' && (
                  <TaskPickerMenu penalty onSelect={(t) => handleInsertTask(t, true)} onClose={() => setOpenTaskPicker(null)} />
                )}

                {/* ── Секция штрафных заданий: ниже обычных, отдельным блоком ── */}
                {activeStep.blocks.some((b) => isPenaltyLessonBlock(b)) && (
                  <div className="space-y-3 rounded-[20px] border border-rose-200 bg-rose-50/50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-sm font-extrabold text-rose-700">
                          <span aria-hidden>⚠️</span> Штрафные задания ({activeStep.blocks.filter((b) => isPenaltyLessonBlock(b)).length})
                        </div>
                        <p className="mt-0.5 text-xs leading-snug text-gray-500">
                          Ошибка в обычном задании → штрафная страница сразу на экран, затем возврат к ошибочному заданию. Если ошибок не было — штрафные НЕ показываются (шаг завершается после обычных заданий, невостребованные штрафные ждут следующей ошибки).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenTaskPicker(openTaskPicker === 'penalty' ? null : 'penalty')}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
                      >
                        <Plus className="h-3.5 w-3.5" /> Штрафное
                      </button>
                    </div>

                    {activeStep.blocks.map((block, bIdx) => {
                      if (!isPenaltyLessonBlock(block)) return null
                      return (
                        <div key={block.id}>
                          <SortableBlockCard
                            block={block}
                            onUpdate={(updated) => handleUpdateBlock(bIdx, updated)}
                            onDelete={() => handleDeleteBlock(bIdx)}
                            onDuplicate={() => handleDuplicateBlock(bIdx)}
                            {...blockCardProps}
                          >
                            {block.type === 'quiz' && <QuizBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                            {block.type === 'word_assembly' && <WordAssemblyBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                            {block.type === 'typing' && <TypingBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                            {block.type === 'dictation' && <DictationBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                            {block.type === 'matching' && <MatchingBlockBody block={block} onUpdate={(u) => handleUpdateBlock(bIdx, u)} {...blockCardProps} />}
                          </SortableBlockCard>
                        </div>
                      )
                    })}
                  </div>
                )}

                {activeStep.blocks.length === 0 && (
                  <div className="space-y-3 rounded-[20px] border-2 border-dashed border-[#EFECE6] bg-white p-10 text-center">
                    <p className="text-sm text-gray-500">В этом шаге пока нет ни одного блока. Добавьте теорию, слова или задания!</p>
                    <button
                      type="button"
                      onClick={() => setOpenPickerAt(-1)}
                      className="inline-flex items-center gap-2 rounded-full bg-[#00B49D] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#009b87]"
                    >
                      <Plus className="h-4 w-4" /> Добавить первый блок
                    </button>
                  </div>
                )}

                <div className="pt-1 text-center text-[11px] text-gray-400">
                  Состав шага: {lessonBlocksSummary(activeStep.blocks)} · перетаскивайте блоки за ручку ⋮⋮
                </div>
              </section>
            </SortableContext>
          </DndContext>
        ) : (
          /* ── Режим ученика (превью на том же экране) ── */
          <StudentPreview
            content={content}
            activeStepIndex={activeStepIndex}
            speechLang={speechLang}
            onActivateStep={setActiveStepIndex}
            onToggleCompleted={(idx, completed) => updateStep(idx, { completed })}
            showToast={showToast}
          />
        )}
        </div>
      </main>

      {/* ── Мобильное меню шагов: плавающая кнопка (над глобальной нижней
          навигацией) + выезжающий список ── */}
      <button
        type="button"
        onClick={() => setMobileNavOpen((v) => !v)}
        aria-expanded={mobileNavOpen}
        aria-label="Меню шагов юнита"
        className="fixed bottom-20 right-4 z-50 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#00B49D] px-4 py-3 text-xs font-black text-white shadow-lg transition hover:bg-[#009b87] lg:hidden"
      >
        <List className="h-4 w-4" aria-hidden />
        {content.steps[Math.min(activeStepIndex, content.steps.length - 1)]?.label ?? 'Шаги'}
      </button>
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-label="Шаги юнита"
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-[88px] right-4 max-h-[55vh] w-72 overflow-y-auto rounded-[20px] border border-[#EFECE6] bg-white p-2 shadow-2xl"
          >
            <StepNavList
              steps={content.steps}
              activeIndex={activeStepIndex}
              activeBlockId={focusBlockId}
              onSelect={jumpToStep}
              onSelectTask={mode === 'editor' ? jumpToTask : undefined}
              onAddTaskQuick={mode === 'editor' ? handleNavAddTaskQuick : undefined}
              onAddStep={mode === 'editor' ? handleAddStep : undefined}
              onRequestDeleteStep={mode === 'editor' ? handleRequestDeleteStep : undefined}
              onRenameStep={mode === 'editor' ? handleNavRenameStep : undefined}
              onDeleteTask={mode === 'editor' ? handleNavDeleteTask : undefined}
              onRenameTask={mode === 'editor' ? handleNavRenameTask : undefined}
            />
          </div>
        </div>
      )}

      {/* ── Диалог быстрой генерации заданий ── */}
      <Dialog open={genOpen} onOpenChange={(v) => { if (!genBusy) setGenOpen(v) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#00B49D]" /> Быстрая генерация заданий
            </DialogTitle>
            <DialogDescription>
              Впишите слова — каждое подтянется из Глобального словаря (перевод, транскрипция, MP3, картинка). Чего нет в словаре — соберётся автоматически, сохранится и добавится в топик юнита.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="gen-words" className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Слова или фразы ({langAdjNom(unit?.course.name ?? '')} язык)
              </label>
              <Textarea
                id="gen-words"
                value={genWords}
                onChange={(e) => setGenWords(e.target.value)}
                placeholder={`Например:\nhello\nman\ngoodbye`}
                rows={5}
                className="resize-none text-sm"
                disabled={genBusy}
              />
              <p className="text-[11px] text-gray-400">Через запятую или с новой строки — до 30 слов. Дубликаты схлопнутся.</p>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Какие задания построить</span>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/40 p-3 transition hover:bg-[#E6F7F4]/40">
                <Checkbox checked={genTranslate} onCheckedChange={(v) => setGenTranslate(v === true)} disabled={genBusy} className="mt-0.5" />
                <span>
                  <span className="block text-sm font-bold text-gray-800">Перевод</span>
                  <span className="block text-xs text-gray-500">Один блок «Перевод»: вопрос на каждое слово — «Напиши перевод слова «hello»», с озвучкой из словаря</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/40 p-3 transition hover:bg-[#E6F7F4]/40">
                <Checkbox checked={genAssembly} onCheckedChange={(v) => setGenAssembly(v === true)} disabled={genBusy} className="mt-0.5" />
                <span>
                  <span className="block text-sm font-bold text-gray-800">Сборка слова</span>
                  <span className="block text-xs text-gray-500">Блок сборки на каждое слово: ученик собирает слово из перемешанных букв, подсказка — перевод и картинка из словаря</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#EFECE6] bg-[#FAF6EC]/40 p-3 transition hover:bg-[#E6F7F4]/40">
                <Checkbox checked={genTest} onCheckedChange={(v) => setGenTest(v === true)} disabled={genBusy} className="mt-0.5" />
                <span>
                  <span className="block text-sm font-bold text-gray-800">Тест</span>
                  <span className="block text-xs text-gray-500">Один блок «Тест»: выбор варианта на каждое слово — верный перевод + 3 неверных из других слов курса</span>
                </span>
              </label>
            </div>

            {/* Прогресс: автосборка нового слова занимает секунды — показываем честный ход */}
            {genBusy && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[#A7E8DC] bg-[#E6F7F4]/60 px-3.5 py-2.5" role="status">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#009682]" />
                <span className="text-sm font-bold text-[#00775F]">{genProgress || 'Работаем…'}</span>
              </div>
            )}

            {/* Итог после генерации */}
            {genSummary && (
              <div className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5" role="status">
                {genSummary.map((line, i) => (
                  <p key={i} className="text-sm font-bold text-emerald-800 first:text-emerald-900">{line}</p>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => setGenOpen(false)}
              disabled={genBusy}
              className="inline-flex items-center justify-center rounded-full border border-[#EFECE6] bg-white px-4 py-2 text-sm font-bold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
            >
              {genSummary ? 'Закрыть' : 'Отмена'}
            </button>
            <button
              type="button"
              onClick={() => void runTaskGeneration()}
              disabled={genBusy || !genWords.trim() || (!genTranslate && !genAssembly && !genTest)}
              className="inline-flex items-center gap-2 rounded-full bg-[#00B49D] px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-[#009682] disabled:opacity-50"
            >
              {genBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {genBusy ? 'Генерируем…' : 'Сгенерировать задания'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Модалка JSON-схемы (реальное состояние юнита для JSONB) ── */}
      {showJson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#EFECE6] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#EFECE6] bg-[#FAF6EC] px-6 py-4">
              <div>
                <h3 className="font-extrabold text-gray-900">JSON-структура блочного юнита (Supabase JSONB)</h3>
                <p className="text-xs text-gray-500">Актуальное состояние юнита в реальном времени — готово для сохранения в БД</p>
              </div>
              <button type="button" onClick={() => setShowJson(false)} className="rounded-full p-2 text-gray-500 transition hover:bg-white" aria-label="Закрыть">
                <X className="h-5 w-5" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto bg-gray-900 p-5 font-mono text-xs leading-relaxed text-emerald-300">{JSON.stringify(content, null, 2)}</pre>
          </div>
        </div>
      )}

      {/* ── Выход с несохранёнными правками ── */}
      <AlertDialog open={confirmExit} onOpenChange={setConfirmExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Есть несохранённые правки</AlertDialogTitle>
            <AlertDialogDescription>Сохранить юнит в базу и вернуться к обучению, или выйти без сохранения?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap gap-2 sm:gap-2">
            <AlertDialogCancel>Остаться</AlertDialogCancel>
            <button
              type="button"
              onClick={() => void saveAndExit()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-teal-500 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-600"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Сохранить и выйти
            </button>
            <AlertDialogAction
              className="border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-800"
              onClick={() => {
                setConfirmExit(false)
                onExit()
              }}
            >
              Выйти без сохранения
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Подтверждение удаления ветки (крест у папки в панели) ── */}
      <AlertDialog
        open={confirmDeleteStepIdx !== null}
        onOpenChange={(v) => {
          if (!v) setConfirmDeleteStepIdx(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Удалить ветку «{confirmDeleteStepIdx !== null ? (content?.steps[confirmDeleteStepIdx]?.label ?? '') : ''}»?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Будет удалена папка целиком: теория и все задания ветки ({confirmDeleteStepIdx !== null ? (content?.steps[confirmDeleteStepIdx]?.blocks.length ?? 0) : 0}{' '}
              {confirmDeleteStepIdx !== null ? pluralRu(content?.steps[confirmDeleteStepIdx]?.blocks.length ?? 0, ['блока', 'блока', 'блоков']) : ''}).
              До сохранения юнита правку можно отменить через Ctrl+Z.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-500 text-white hover:bg-rose-600"
              onClick={() => {
                if (confirmDeleteStepIdx !== null) handleDeleteStep(confirmDeleteStepIdx)
                setConfirmDeleteStepIdx(null)
              }}
            >
              Удалить ветку
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Мини-тост (как в эталоне Gemini) ── */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-gray-900 px-4 py-3 text-xs font-bold text-white shadow-lg animate-in fade-in slide-in-from-bottom-3">
          <Check className="h-4 w-4 text-[#00B49D]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}

// ── Превью «режим ученика»: тот же экран, чистый вид с интерактивом ────────────

function StudentPreview({
  content,
  activeStepIndex,
  speechLang,
  onActivateStep,
  onToggleCompleted,
  showToast,
}: {
  content: UnitContent
  activeStepIndex: number
  speechLang: string
  onActivateStep: (idx: number) => void
  onToggleCompleted: (idx: number, completed: boolean) => void
  showToast: (msg: string) => void
}) {
  // Лениво подтягиваем рендер «эталона Gemini» из blocks-view (спойлеры,
  // тест-блоки, картинки) — ровно то, что увидит ученик в уроке.
  const step = content.steps[Math.min(activeStepIndex, content.steps.length - 1)]
  if (!step) return null

  return (
    <section className="space-y-4">
      {/* key = id шага: при переключении шага пагинация блоков и решённые тесты
          сбрасываются — превью каждого шага начинается с первой страницы */}
      <LessonContentView key={step.id} blocks={step.blocks} speechLang={speechLang} speechRate={0.9} />

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
        <button
          type="button"
          disabled={activeStepIndex === 0}
          onClick={() => {
            onActivateStep(Math.max(0, activeStepIndex - 1))
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#EFECE6] bg-white px-4 py-2.5 text-sm font-bold text-gray-600 transition hover:border-[#00B49D] disabled:opacity-40"
        >
          ← Назад
        </button>

        <button
          type="button"
          onClick={() => {
            onToggleCompleted(activeStepIndex, true)
            if (activeStepIndex < content.steps.length - 1) {
              onActivateStep(activeStepIndex + 1)
              window.scrollTo({ top: 0, behavior: 'smooth' })
            } else {
              showToast('🎉 Поздравляем! Весь юнит пройден! (превью)')
            }
          }}
          className="inline-flex items-center gap-2 rounded-full bg-[#00B49D] px-6 py-3 text-sm font-extrabold text-white shadow-md shadow-teal-200/60 transition hover:bg-[#009b87]"
        >
          {activeStepIndex < content.steps.length - 1 ? 'Завершить шаг и продолжить →' : '🏆 Завершить урок'}
        </button>
      </div>
    </section>
  )
}
