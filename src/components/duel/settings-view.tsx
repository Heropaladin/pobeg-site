'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/api'
import { speak } from '@/lib/speech'
import { usePlayer } from '@/lib/player'
import { useToast } from '@/hooks/use-toast'
import { Download, Loader2, Upload, Volume2 } from 'lucide-react'

export function SettingsView() {
  const settings = usePlayer((s) => s.settings)
  const updateSettings = usePlayer((s) => s.updateSettings)
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)

  const exportData = async () => {
    try {
      const data = await api.exportData()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `idioma-duels-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast({ title: 'Файл выгружен' })
    } catch {
      toast({ title: 'Не удалось выгрузить данные', variant: 'destructive' })
    }
  }

  const importData = async (file: File) => {
    setImporting(true)
    try {
      const text = await file.text()
      const payload = JSON.parse(text)
      const res = await api.importData(payload)
      toast({
        title: 'Импорт завершён',
        description: `Курсов: +${res.stats.courses}, юнитов: +${res.stats.units}, слов: +${res.stats.words}, вопросов: +${res.stats.questions}`,
      })
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : 'Не удалось импортировать файл',
        variant: 'destructive',
      })
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <div className="mb-4 text-center">
        <h1 className="text-2xl font-black text-gray-900">⚙️ Настройки</h1>
      </div>

      <div className="space-y-4">
        {/* Звук */}
        <div className="flex items-center justify-between rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div>
            <div className="font-black text-gray-900">Звуковые эффекты</div>
            <div className="text-xs text-gray-400">Сигналы «верно/неверно» и фанфары</div>
          </div>
          <Switch checked={settings.sound} onCheckedChange={(v) => updateSettings({ sound: v })} />
        </div>

        {/* Озвучка */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-black text-gray-900">Скорость озвучки</div>
              <div className="text-xs text-gray-400">Синтез речи браузера для аудирования</div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => speak('¡Hola! ¿Cómo estás? Bien, gracias.', 'es-ES', settings.speechRate)}
              className="rounded-full font-bold"
            >
              <Volume2 className="mr-1 h-4 w-4" /> Проверить
            </Button>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Slider
              value={[settings.speechRate]}
              min={0.5}
              max={1.2}
              step={0.05}
              onValueChange={([v]) => updateSettings({ speechRate: v })}
              className="flex-1"
            />
            <span className="w-12 text-center text-sm font-black text-teal-600">{settings.speechRate.toFixed(2)}x</span>
          </div>
        </div>

        {/* Значения по умолчанию */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="font-black text-gray-900">Значения по умолчанию для дуэлей</div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-gray-500">Вопросов в дуэли</Label>
              <Select value={String(settings.duelQuestions)} onValueChange={(v) => updateSettings({ duelQuestions: Number(v) })}>
                <SelectTrigger className="h-11 rounded-2xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[5, 10, 15, 20, 30].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-gray-500">Время на вопрос</Label>
              <Select value={String(settings.duelTime)} onValueChange={(v) => updateSettings({ duelTime: Number(v) })}>
                <SelectTrigger className="h-11 rounded-2xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 15, 20, 30].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} секунд
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Данные */}
        <div className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm">
          <div className="font-black text-gray-900">Данные курсов</div>
          <div className="mt-1 text-xs text-gray-400">
            Добавляйте юниты из учебника во вкладке «Обучение → Редактор». Здесь можно перенести весь контент на другое
            устройство или поделиться им с другом.
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button onClick={() => void exportData()} variant="outline" className="h-11 flex-1 rounded-2xl font-bold">
              <Download className="mr-1 h-4 w-4" /> Экспорт (JSON)
            </Button>
            <Button
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              variant="outline"
              className="h-11 flex-1 rounded-2xl font-bold"
            >
              {importing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />} Импорт
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importData(f)
              }}
            />
          </div>
        </div>

        {/* О приложении */}
        <div className="rounded-3xl bg-teal-50/60 p-4 text-xs font-semibold text-teal-800">
          <div className="mb-1 font-black">Битва за булочки Галлины · v1.1</div>
          Языковая дуэль в булочной Галлины: изучайте урок (слова + грамматика), затем практикуйтесь соло или сражайтесь
          с другом за булочки — с одинаковыми вопросами в реальном времени. Аудирование — через синтез речи браузера
          или свои аудиофайлы, дуэли — в реальном времени. Комнаты дуэлей живут в памяти сервера.
        </div>
      </div>
    </div>
  )
}
