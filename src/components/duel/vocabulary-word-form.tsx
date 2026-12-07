'use client'

// ─── Форма слова Глобального словаря (добавление/правка) ───────────────────────
// Общая для страницы «Словарь курса» и модалки «Выбрать из словаря» в редакторе
// урока. Текстовые поля + MP3 + опциональная картинка; файлы уезжают в Supabase
// Storage по пути из слова (audio/vocabulary/hola.mp3) — uploadVocabularyMedia.
// В модалке редактора (enableSmartEnrich) есть кнопка «Заполнить автоматически»:
// тот же конвейер /api/vocabulary/auto-enrich, что у «Умного добавления» на
// странице словаря — по введённому слову сервер собирает перевод, транскрипцию,
// MP3 и картинку и заливает их в поля формы; дальше можно править вручную.

import { useEffect, useState, type ChangeEvent } from 'react'
import { api, type VocabularyEntryDto } from '@/lib/api'
import { COURSE_LANGS, speechLangFor } from '@/lib/langs'
import { uploadVocabularyMedia } from '@/lib/media'
import { AudioChip } from './blocks-view'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Check, Image as ImageIcon, Loader2, Music, Sparkles, X } from 'lucide-react'

// Кнопка загрузки файла в форме слова (картинка/MP3 → Supabase Storage)
function VocabUploadBtn({
  kind,
  label,
  done,
  uploading,
  onFile,
}: {
  kind: 'image' | 'audio'
  label: string
  done: boolean
  uploading: boolean
  onFile: (file: File) => void
}) {
  return (
    <label
      className={`inline-flex cursor-pointer select-none items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
        done
          ? 'border-[#A7E8DC] bg-[#E6F7F4] text-[#009682]'
          : 'border-[#EFECE6] bg-white text-gray-600 hover:border-[#00B49D] hover:text-[#009682]'
      }`}
      title={kind === 'audio' ? 'MP3 уедет в Supabase Storage: audio/vocabulary/<слово>.mp3' : 'Картинка-подсказка (необязательно)'}
    >
      {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : kind === 'audio' ? <Music className="h-3.5 w-3.5" /> : <ImageIcon className="h-3.5 w-3.5" />}
      <span>{uploading ? 'Загрузка…' : done ? 'Готово ✓' : label}</span>
      <input
        type="file"
        accept={kind === 'audio' ? 'audio/*' : 'image/*'}
        className="hidden"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0]
          if (file) onFile(file)
          e.target.value = ''
        }}
      />
    </label>
  )
}

// Кнопка очистки загруженного файла из формы (ссылка просто убирается)
function VocabClearBtn({ onClear, title }: { onClear: () => void; title: string }) {
  return (
    <button
      type="button"
      onClick={onClear}
      title={title}
      aria-label={title}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-500 transition hover:bg-rose-100 hover:text-rose-600"
    >
      <X className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

export interface WordFormValue {
  word: string
  translation: string
  transcription: string
  audioUrl: string
  imageUrl: string
  /** сверхлёгкая миниатюра (≤6 КБ) для списков — идёт в паре с imageUrl */
  imageThumbUrl: string
  language: string // код языка курса (es|en|…|ru, '' — не указан: видно во всех курсах)
  /** Название папки для СВОИХ слов (только для игроков; god сохраняет в основную папку) */
  folderName: string
}

export function WordForm({
  mode,
  initial,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
  fixedLanguage,
  /** Кнопка «Заполнить автоматически» (Smart Enrich из /api/vocabulary/auto-enrich).
   *  Работает и при СОЗДАНИИ слова, и при ПРАВКЕ: в правке сервер собирает только
   *  пустые поля (перевод/транскрипция/MP3/картинка), заполненные не трогает */
  enableSmartEnrich = false,
  /** id существующей записи словаря: в режиме правки передаётся в auto-enrich,
   *  чтобы сервер разрешил дозаполнение слова, которое уже лежит в словаре */
  existingId,
  /** Поле «Папка для ваших слов» — только в режиме игрока (см. showFolderField) */
  showFolderField = false,
}: {
  mode: 'create' | 'edit'
  initial?: VocabularyEntryDto | null
  busy: boolean
  submitLabel?: string
  onSubmit: (data: WordFormValue) => void
  onCancel: () => void
  /** Язык фиксирован контекстом (модалка в редакторе курса): селектор скрыт, слово сохранится с этим языком */
  fixedLanguage?: string
  enableSmartEnrich?: boolean
  /** id существующей записи словаря (режим правки): сервер дозаполняет только пустые поля */
  existingId?: string
  /** Показать поле «Папка для ваших слов» (режим игрока): слово уедет в папку с подписью автора */
  showFolderField?: boolean
}) {
  const [word, setWord] = useState(initial?.word ?? '')
  const [translation, setTranslation] = useState(initial?.translation ?? '')
  const [transcription, setTranscription] = useState(initial?.transcription ?? '')
  const [audioUrl, setAudioUrl] = useState(initial?.audioUrl ?? '')
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? '')
  const [imageThumbUrl, setImageThumbUrl] = useState(initial?.imageThumbUrl ?? '')
  const [language, setLanguage] = useState(initial?.language ?? fixedLanguage ?? '')
  // Название папки для СВОИХ слов (режим игрока): сервер подпишет её логином автора
  const [folderName, setFolderName] = useState('Мои слова')
  // Язык транскрипции автозаполнения: 'ru' — практическая («о́-ла»), 'en' — IPA
  const [transcriptionLang, setTranscriptionLang] = useState<'ru' | 'en'>('ru')
  const [audioBusy, setAudioBusy] = useState(false)
  const [imageBusy, setImageBusy] = useState(false)
  // «Заполнить автоматически»: конвейер сбора слова на сервере (перевод, MP3, картинка)
  const [enriching, setEnriching] = useState(false)
  const { toast } = useToast()

  // Правку начали с другим словом — перечитываем форму
  useEffect(() => {
    setWord(initial?.word ?? '')
    setTranslation(initial?.translation ?? '')
    setTranscription(initial?.transcription ?? '')
    setAudioUrl(initial?.audioUrl ?? '')
    setImageUrl(initial?.imageUrl ?? '')
    setImageThumbUrl(initial?.imageThumbUrl ?? '')
    setLanguage(initial?.language ?? fixedLanguage ?? '')
  }, [initial, fixedLanguage])

  const upload = async (file: File, kind: 'audio' | 'image') => {
    // Путь объекта строится из слова: пока слово пустое — просим заполнить его первым
    if (!word.trim()) {
      toast({ title: 'Сначала введите слово', description: 'MP3 сохраняется как audio/vocabulary/<слово>.mp3 — нужно имя.' })
      return
    }
    const setter = kind === 'audio' ? setAudioBusy : setImageBusy
    setter(true)
    try {
      const res = await uploadVocabularyMedia(file, word.trim(), kind)
      if (kind === 'audio') {
        setAudioUrl(res.url)
      } else {
        setImageUrl(res.url)
        setImageThumbUrl(res.thumbUrl ?? '')
      }
      toast({ title: kind === 'audio' ? 'MP3 загружен в Supabase Storage' : 'Картинка загружена (сжата до ~15 КБ)' })
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось загрузить файл', variant: 'destructive' })
    } finally {
      setter(false)
    }
  }

  const canSave = word.trim().length > 0 && (!showFolderField || folderName.trim().length > 0) && !busy && !audioBusy && !imageBusy && !enriching

  // Smart Enrich: по введённому слову сервер сам находит перевод, транскрипцию,
  // озвучку и картинку (Free Dictionary → Wikipedia/Викисловарь → Edge TTS →
  // z-ai, картинка из Pixabay) и заливает их в поля формы. В правке (existingId)
  // сервер сливает результат с существующей карточкой: заполненные поля целы.
  const runSmartEnrich = async () => {
    const w = word.trim()
    if (!w) {
      toast({ title: 'Сначала введите слово', description: 'Впишите слово в первое поле — остальное соберётся само.' })
      return
    }
    const lang = language || fixedLanguage || ''
    if (!lang) {
      toast({ title: 'Выберите язык слова', description: 'Автозаполнению нужен язык курса — выберите его в списке ниже.' })
      return
    }
    setEnriching(true)
    try {
      const res = await api.autoEnrichWord(w, lang, transcriptionLang, existingId)
      // Пустые значения из ответа поля не затирают: то, что сервер не нашёл,
      // не должно стереть то, что уже вписано в форму вручную
      if (res.word.translation) setTranslation(res.word.translation)
      if (res.word.transcription) setTranscription(res.word.transcription)
      if (res.word.audioUrl) setAudioUrl(res.word.audioUrl)
      if (res.word.imageUrl) {
        setImageUrl(res.word.imageUrl)
        setImageThumbUrl(res.word.imageThumbUrl ?? '')
      }
      if (res.word.language) setLanguage(res.word.language)
      toast(
        res.warnings.length
          ? { title: 'Слово собрано, есть оговорки', description: res.warnings.join(' ') }
          : { title: existingId ? 'Недостающие поля заполнены' : 'Слово собрано', description: existingId ? 'Заполненные поля не тронуты — проверьте и сохраните.' : 'Проверьте поля и сохраните слово в словарь.' },
      )
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Не удалось собрать слово', variant: 'destructive' })
    } finally {
      setEnriching(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!canSave) return
        // Кириллица в поле «Слово» → это русское слово, даже если модалка курса
        // фиксировала другой язык: сохраняем с языком ru, чтобы слово не попало
        // в пул дистракторов чужого языка (сервер обогащения детектит так же)
        const isRussianWord = /[а-яё]/i.test(word) && ['es', 'en', 'ja', 'de', 'fr'].includes(language)
        onSubmit({
          word: word.trim(),
          translation: translation.trim(),
          transcription: transcription.trim(),
          audioUrl,
          imageUrl,
          imageThumbUrl,
          language: isRussianWord ? 'ru' : language,
          folderName: showFolderField ? folderName.trim() : '',
        })
      }}
      className="space-y-3"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Слово (на изучаемом языке)</label>
          <Input
            value={word}
            onChange={(e) => setWord(e.target.value)}
            placeholder="напр. hola"
            autoFocus
            className="h-10 rounded-xl font-bold"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Транскрипция</label>
          <Input
            value={transcription}
            onChange={(e) => setTranscription(e.target.value)}
            placeholder="[ó-la]"
            className="h-10 w-full rounded-xl font-mono text-sm sm:w-36"
          />
        </div>
      </div>

      {/* Smart Enrich: авто-сбор перевода/транскрипции/MP3/картинки — работает
          и при правке: сервер дозаполняет только пустые поля */}
      {enableSmartEnrich && (
        <div className="space-y-2">
          {/* Выбор языка транскрипции: практическая русская или международная IPA */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#EFECE6] bg-white/70 px-3 py-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              {existingId ? 'Дозаполнить пустые поля' : 'Язык транскрипции'}
            </span>
            <div className="ml-auto flex gap-1.5">
              <button
                type="button"
                onClick={() => setTranscriptionLang('ru')}
                aria-pressed={transcriptionLang === 'ru'}
                title="Русская практическая: о́-ла, соль, буэнос"
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  transcriptionLang === 'ru'
                    ? 'bg-[#00B49D] text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                Русская «о́-ла»
              </button>
              <button
                type="button"
                onClick={() => setTranscriptionLang('en')}
                aria-pressed={transcriptionLang === 'en'}
                title="Международная фонетическая: [ˈo.la], [ˈkɒpi]"
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  transcriptionLang === 'en'
                    ? 'bg-[#00B49D] text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                IPA [ˈo.la]
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void runSmartEnrich()}
            disabled={enriching || busy || audioBusy || imageBusy}
            title={existingId ? 'Найти и добавить недостающее: перевод, транскрипцию, MP3 и картинку' : 'Найти перевод, транскрипцию, MP3 и картинку автоматически'}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#A7E8DC] bg-[#E6F7F4]/70 px-3 py-2.5 text-sm font-bold text-[#009682] transition hover:bg-[#D9F2EC] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {enriching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
            {enriching ? 'Собираем перевод, озвучку и картинку…' : existingId ? 'Дозаполнить автоматически' : 'Заполнить автоматически'}
          </button>
        </div>
      )}

      <div className="space-y-1">
        <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Перевод</label>
        <Input
          value={translation}
          onChange={(e) => setTranslation(e.target.value)}
          placeholder="напр. привет"
          className="h-10 rounded-xl"
        />
      </div>

      {/* Папка игрока: слово уезжает в отдельную группу с подписью автора —
          основная папка словаря остаётся у владельца (god сохраняет без папки) */}
      {showFolderField && (
        <div className="space-y-1 rounded-2xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Папка для ваших слов</label>
          <Input
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="напр. Мои слова"
            maxLength={60}
            className="h-10 rounded-xl font-bold"
          />
          <p className="text-[11px] text-gray-400">
            В словаре папка подпишется вашим именем: «{folderName.trim() || '…'} (вы)». Слова с одинаковым названием
            папки собираются вместе.
          </p>
        </div>
      )}

      {/* Язык курса: в модалке редактора курса фиксируется (селектор скрыт),
          на странице словаря выбирается вручную. '' — видно во всех курсах. */}
      {fixedLanguage ? (
        <input type="hidden" name="language" value={fixedLanguage} />
      ) : (
        <div className="space-y-1">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-400">Язык курса</label>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-10 w-full rounded-xl border border-[#EFECE6] bg-white px-3 text-sm font-semibold text-gray-700 outline-none focus:border-[#00B49D]"
          >
            <option value="">Не указан — видно во всех курсах</option>
            {COURSE_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label} ({l.code})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="space-y-1.5 rounded-2xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-400">MP3 (хранится один раз, путь из слова)</span>
          {audioUrl && (
            <span className="flex items-center gap-1.5">
              <AudioChip audioUrl={audioUrl} text={word || 'audio'} lang={speechLangFor(language)} />
              <VocabClearBtn onClear={() => setAudioUrl('')} title="Убрать аудио" />
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <VocabUploadBtn kind="audio" label={audioUrl ? 'Заменить MP3' : '+ Загрузить MP3'} done={Boolean(audioUrl)} uploading={audioBusy} onFile={(f) => void upload(f, 'audio')} />
          {audioUrl && <span className="truncate text-[11px] text-gray-400">{audioUrl.split('/').pop()}</span>}
        </div>
      </div>

      <div className="space-y-1.5 rounded-2xl border border-[#EFECE6] bg-[#FAF6EC]/60 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-400">Картинка-подсказка (необязательно)</span>
          {imageUrl && (
            <VocabClearBtn
              onClear={() => {
                setImageUrl('')
                setImageThumbUrl('')
              }}
              title="Убрать картинку"
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {imageUrl ? (
            <img
              src={imageThumbUrl || imageUrl}
              alt={word || 'Картинка слова'}
              className="h-10 w-10 rounded-xl border border-[#EFECE6] object-cover"
            />
          ) : null}
          <VocabUploadBtn kind="image" label={imageUrl ? 'Заменить фото' : '+ Фото'} done={Boolean(imageUrl)} uploading={imageBusy} onFile={(f) => void upload(f, 'image')} />
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={onCancel} className="rounded-full">
          Отмена
        </Button>
        <Button type="submit" disabled={!canSave} className="rounded-full bg-[#00B49D] text-white hover:bg-[#009682]">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {submitLabel ?? (mode === 'create' ? 'Сохранить в словарь' : 'Сохранить')}
        </Button>
      </div>
    </form>
  )
}
