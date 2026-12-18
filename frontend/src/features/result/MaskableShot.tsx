// Interactive screenshot preview with drag-to-redact boxes before re-running OCR.
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Button } from '../../components'
import { Service, safeCall, type MaskRect } from '../../services/api'
import { t } from '../../services/i18n'

type Box = { x: number; y: number; w: number; h: number }

export interface MaskableShotProps {
  src: string
  masking: boolean
  onDone: () => void
  notice?: (msg: string) => void
}

export function MaskableShot({ src, masking, onDone, notice }: MaskableShotProps) {
  const [boxes, setBoxes] = useState<Box[]>([])
  const [draft, setDraft] = useState<Box | null>(null)
  const [busy, setBusy] = useState(false)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!masking) {
      setBoxes([])
      setDraft(null)
      origin.current = null
    }
  }, [masking])

  const paint = (e: MouseEvent<HTMLDivElement>) => {
    if (!origin.current) return
    const { clientWidth: cw, clientHeight: ch } = e.currentTarget
    const clamp = (v: number, hi: number) => Math.max(0, Math.min(v, hi))
    const x0 = clamp(Math.min(origin.current.x, e.nativeEvent.offsetX), cw)
    const y0 = clamp(Math.min(origin.current.y, e.nativeEvent.offsetY), ch)
    const x1 = clamp(Math.max(origin.current.x, e.nativeEvent.offsetX), cw)
    const y1 = clamp(Math.max(origin.current.y, e.nativeEvent.offsetY), ch)
    setDraft({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
  }

  const release = () => {
    if (draft && draft.w > 2 && draft.h > 2) {
      setBoxes((prev) => [...prev, draft])
    }
    origin.current = null
    setDraft(null)
  }

  const apply = () => {
    const el = imgRef.current
    if (!el || !el.naturalWidth || !el.clientWidth) {
      onDone()
      return
    }
    const scale = el.naturalWidth / el.clientWidth
    const rects = boxes
      .filter((b) => b.w > 2 && b.h > 2)
      .map((b): MaskRect => ({
        x: Math.round(b.x * scale),
        y: Math.round(b.y * scale),
        w: Math.round(b.w * scale),
        h: Math.round(b.h * scale),
      }))
    if (rects.length === 0) {
      onDone()
      return
    }
    setBusy(true)
    void safeCall(Service.MaskAndRecognize(rects), (msg) => notice?.(msg)).then((res) => {
      setBusy(false)
      if (res !== undefined) onDone()
    })
  }

  const boxStyle = (b: Box) => ({ left: b.x, top: b.y, width: b.w, height: b.h })

  return (
    <div className="td-shot-wrap">
      <div className="td-shot">
        <div className="td-shot__canvas">
          <img ref={imgRef} src={src} alt={t('选区截图')} draggable={false} className="td-shot__img" />
          {masking && (
            <div
              className="td-shot__masklayer"
              onMouseDown={(e) => {
                if (e.button !== 0) return
                origin.current = { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY }
                setDraft(null)
              }}
              onMouseMove={paint}
              onMouseUp={release}
              onMouseLeave={release}
            >
              {boxes.map((b, i) => (
                <div key={i} className="td-shot__maskbox" style={boxStyle(b)} />
              ))}
              {draft && <div className="td-shot__maskbox is-drawing" style={boxStyle(draft)} />}
            </div>
          )}
        </div>
      </div>
      {masking && (
        <div className="td-shot__toolbar">
          <span className="td-shot__hint">{t('拖出方块遮挡要隐去的内容')}</span>
          <div className="td-shot__actions">
            <Button variant="ghost" size="sm" disabled={busy || boxes.length === 0} onClick={() => setBoxes([])}>
              {t('清除遮挡')}
            </Button>
            <Button size="sm" disabled={busy} onClick={onDone}>
              {t('取消')}
            </Button>
            <Button variant="primary" size="sm" disabled={busy || boxes.length === 0} onClick={apply}>
              {t('重新识别')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
