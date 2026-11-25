'use client'

// ─── Редактор позиционирования аватарки в кружке ─────────────────────────────
// После выбора картинки открывается кружок-превью: картинку можно двигать
// пальцем/мышью и масштабировать слайдером (или колесом), чтобы она красиво
// влезла в круглый аватар — без обрезанных голов и спрятанных лиц.
// «Готово» рисует итоговый квадрат 512×512 на canvas и отдаёт Blob — на сервер
// уходит уже готовая картинка, поэтому аватар везде выглядит ровно так, как
// был выставлен в редакторе.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Slider } from '@/components/ui/slider'
import { Crop, Loader2, Move, ZoomIn } from 'lucide-react'

const PREVIEW = 240 // размер кружка-превью в px
const OUTPUT = 512 // размер итогового квадратного файла

export interface AvatarCropResult {
  blob: Blob
  width: number
  height: number
}

// Загруженная для редактора картинка: object URL + размеры + исходный файл,
// чтобы при смене файла не показывать прошлое превью до завершения загрузки
interface LoadedImage {
  src: File
  url: string
  w: number
  h: number
}

export function AvatarCropDialog({
  file,
  onOpenChange,
  onConfirm,
}: {
  file: File | null
  onOpenChange: (open: boolean) => void
  onConfirm: (result: AvatarCropResult) => void
}) {
  const open = !!file
  const [loaded, setLoaded] = useState<LoadedImage | null>(null)
  const [zoom, setZoom] = useState(1) // множитель поверх «cover»-вписывания (1..3)
  const [offset, setOffset] = useState({ x: 0, y: 0 }) // позиция левого-верхнего угла картинки в кружке
  const [exporting, setExporting] = useState(false)
  const [dragging, setDragging] = useState(false)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null)

  // Активна только загрузка именно текущего файла (прошлая — игнорируется)
  const active = loaded && loaded.src === file ? loaded : null

  // Читаем выбранный файл: object URL + размеры (всё в асинхронном onload)
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      imgRef.current = image
      setLoaded({ src: file, url, w: image.naturalWidth, h: image.naturalHeight })
      setZoom(1)
      setOffset({ x: 0, y: 0 })
    }
    image.onerror = () => URL.revokeObjectURL(url)
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  // Размеры картинки на превью при текущем зуме (cover + zoom)
  const disp = (() => {
    if (!active) return { w: PREVIEW, h: PREVIEW }
    const base = Math.max(PREVIEW / active.w, PREVIEW / active.h)
    return { w: active.w * base * zoom, h: active.h * base * zoom }
  })()

  // Клампим смещение: картинка обязана накрывать кружок целиком (без дырок)
  const clampOffset = useCallback(
    (raw: { x: number; y: number }, dispW: number, dispH: number) => ({
      x: Math.min(0, Math.max(PREVIEW - dispW, raw.x)),
      y: Math.min(0, Math.max(PREVIEW - dispH, raw.y)),
    }),
    [],
  )

  // Зум: точка картинки под центром кружка остаётся на месте
  const applyZoom = (nextRaw: number) => {
    const next = Math.min(3, Math.max(1, nextRaw))
    if (!active) return
    const base = Math.max(PREVIEW / active.w, PREVIEW / active.h)
    const k = next / zoom
    const nextDisp = { w: active.w * base * next, h: active.h * base * next }
    // точка картинки, лежащая в центре кружка сейчас
    const cx = PREVIEW / 2 - offset.x
    const cy = PREVIEW / 2 - offset.y
    const scaled = { x: cx * k, y: cy * k }
    setZoom(next)
    setOffset(clampOffset({ x: PREVIEW / 2 - scaled.x, y: PREVIEW / 2 - scaled.y }, nextDisp.w, nextDisp.h))
  }

  // Перетаскивание: pointer events (мышь и палец)
  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y }
    setDragging(true)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    setOffset(clampOffset({ x: d.ox + (e.clientX - d.px), y: d.oy + (e.clientY - d.py) }, disp.w, disp.h))
  }
  const onPointerUp = () => {
    dragRef.current = null
    setDragging(false)
  }

  // Колесо мыши — зум (desktop-удобство)
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    applyZoom(zoom + (e.deltaY < 0 ? 0.1 : -0.1))
  }

  // «Готово»: рисуем 512×512 на canvas по текущему положению и отдаём PNG
  const confirm = () => {
    const image = imgRef.current
    if (!image || !active) return
    setExporting(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = OUTPUT
      canvas.height = OUTPUT
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const s = OUTPUT / PREVIEW
        const base = Math.max(PREVIEW / active.w, PREVIEW / active.h)
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(
          image,
          offset.x * s,
          offset.y * s,
          active.w * base * zoom * s,
          active.h * base * zoom * s,
        )
      }
      canvas.toBlob(
        (blob) => {
          setExporting(false)
          if (blob) onConfirm({ blob, width: OUTPUT, height: OUTPUT })
        },
        'image/png',
      )
    } catch {
      setExporting(false)
    }
  }

  const reset = () => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !exporting && onOpenChange(v)}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-black text-gray-900">
            <Crop className="h-5 w-5 text-purple-600" aria-hidden /> Впиши аватарку в кружок
          </DialogTitle>
          <DialogDescription className="text-xs font-semibold text-gray-500">
            Двигай картинку пальцем или мышью, слайдер — приближение. Всё, что попадёт в кружок, станет аватаром
            {active ? ` (${active.w}×${active.h} px)` : ''}.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center">
          <div
            className="relative touch-none select-none overflow-hidden rounded-full border-4 border-purple-200 bg-orange-50"
            style={{ width: PREVIEW, height: PREVIEW, cursor: dragging ? 'grabbing' : 'grab' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
            role="application"
            aria-label="Область позиционирования аватарки: двигай и масштабируй картинку"
          >
            {active && (
              <img
                src={active.url}
                alt="Выбранная картинка"
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{ left: offset.x, top: offset.y, width: disp.w, height: disp.h }}
              />
            )}
          </div>

          <div className="mt-4 flex w-full items-center gap-3">
            <ZoomIn className="h-4 w-4 shrink-0 text-purple-600" aria-hidden />
            <Slider
              value={[zoom]}
              min={1}
              max={3}
              step={0.05}
              onValueChange={([v]) => applyZoom(v)}
              disabled={!active}
              aria-label="Приближение картинки"
              className="[&_[role=slider]]:bg-purple-600"
            />
            <span className="w-12 shrink-0 text-right text-xs font-black text-purple-700">{Math.round(zoom * 100)}%</span>
          </div>

          <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-gray-400">
            <Move className="h-3 w-3" aria-hidden /> тяни картинку, чтобы спрятанное влезло
          </div>

          <div className="mt-4 flex w-full gap-2">
            <Button variant="outline" onClick={reset} className="h-11 flex-1 rounded-2xl font-black">
              В центр
            </Button>
            <Button
              onClick={confirm}
              disabled={!active || exporting}
              className="h-11 flex-1 rounded-2xl bg-purple-600 font-black text-white hover:bg-purple-700"
            >
              {exporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Готово
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
