import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../../components'
import {
  Service,
  SettingsService,
  safeCall,
  type CaptureArea,
} from '../../services/api'
import { t, useLocale } from '../../services/i18n'

type Rect = { x: number; y: number; w: number; h: number }
type Edge = { l: boolean; t: boolean; r: boolean; b: boolean }
type Drag =
  | { kind: 'new'; from: { x: number; y: number } }
  | { kind: 'move'; start: Rect; from: { x: number; y: number } }
  | { kind: 'resize'; edge: Edge; start: Rect; from: { x: number; y: number } }

const MIN_SIZE = 6

const HANDLES: { edge: Edge; cursor: string; x: number; y: number }[] = [
  { edge: { l: true, t: true, r: false, b: false }, cursor: 'nwse-resize', x: 0, y: 0 },
  { edge: { l: false, t: true, r: false, b: false }, cursor: 'ns-resize', x: 0.5, y: 0 },
  { edge: { l: false, t: true, r: true, b: false }, cursor: 'nesw-resize', x: 1, y: 0 },
  { edge: { l: false, t: false, r: true, b: false }, cursor: 'ew-resize', x: 1, y: 0.5 },
  { edge: { l: false, t: false, r: true, b: true }, cursor: 'nwse-resize', x: 1, y: 1 },
  { edge: { l: false, t: false, r: false, b: true }, cursor: 'ns-resize', x: 0.5, y: 1 },
  { edge: { l: true, t: false, r: false, b: true }, cursor: 'nesw-resize', x: 0, y: 1 },
  { edge: { l: true, t: false, r: false, b: false }, cursor: 'ew-resize', x: 0, y: 0.5 },
]

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo
  return Math.min(Math.max(v, lo), hi)
}

export default function CaptureOverlay({
  frame,
  live = false,
}: {
  frame: number
  live?: boolean
}) {
  useLocale()

  const [frameURL, setFrameURL] = useState('')
  const [loaded, setLoaded] = useState(live)
  const [failed, setFailed] = useState(false)
  const [rect, setRect] = useState<Rect | null>(null)
  const [dragging, setDragging] = useState(false)
  const [working, setWorking] = useState('')
  const [hideTip, setHideTip] = useState(false)
  const [lastArea, setLastArea] = useState<CaptureArea | null>(null)
  const [armed, setArmed] = useState(false)

  const drag = useRef<Drag | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const abandoned = useRef(false)
  const rectRef = useRef<Rect | null>(null)
  const armTimer = useRef<number | null>(null)

  const place = useCallback((r: Rect | null) => {
    rectRef.current = r
    setRect(r)
  }, [])

  const disarm = useCallback(() => {
    if (armTimer.current !== null) {
      window.clearTimeout(armTimer.current)
      armTimer.current = null
    }
    setArmed(false)
  }, [])

  useEffect(
    () => () => {
      if (armTimer.current !== null) window.clearTimeout(armTimer.current)
    },
    [],
  )

  const cancel = useCallback(() => {
    abandoned.current = true
    disarm()
    void safeCall(Service.Cancel())
  }, [disarm])

  const commit = useCallback(
    (r: Rect) => {
      disarm()
      if (r.w < MIN_SIZE || r.h < MIN_SIZE) {
        cancel()
        return
      }
      let k = 1
      if (!live) {
        const el = imgRef.current
        if (!el || !el.naturalWidth || !el.clientWidth) {
          cancel()
          return
        }
        k = el.naturalWidth / el.clientWidth
      }
      setWorking(t('识别中…'))
      void safeCall(
        Service.Commit(
          frame,
          Math.round(r.x * k),
          Math.round(r.y * k),
          Math.round(r.w * k),
          Math.round(r.h * k),
        ),
        () => cancel(),
      )
    },
    [frame, live, cancel, disarm],
  )

  // Wrap all startup RPCs in safeCall so rejections never cause unhandled promise rejections (#8 P0).
  useEffect(() => {
    let active = true
    if (!live) {
      void safeCall(Service.FrameDataURL(frame), () => {
        if (active) setFailed(true)
      }).then((url) => {
        if (!active) return
        if (url) {
          setFrameURL(url)
        } else if (url !== undefined) {
          setFailed(true)
        }
      })
    }
    void safeCall(Service.LastCaptureArea(frame)).then((a) => {
      if (active) setLastArea(a ?? null)
    })
    void safeCall(SettingsService.Get()).then((cfg) => {
      if (active && cfg) setHideTip(!!cfg.hideScreenshotTip)
    })
    return () => {
      active = false
    }
  }, [frame, live])

  useEffect(() => {
    if (!live && (loaded || failed)) {
      void safeCall(Service.CaptureReady(frame))
    }
  }, [loaded, failed, frame, live])

  const reuseLast = useCallback(() => {
    if (!lastArea) return
    let k = 1
    if (!live) {
      const el = imgRef.current
      if (!el || !el.naturalWidth || !el.clientWidth) return
      k = el.naturalWidth / el.clientWidth
    }
    const r = {
      x: lastArea.x / k,
      y: lastArea.y / k,
      w: lastArea.w / k,
      h: lastArea.h / k,
    }
    place(r)
    setArmed(true)
    armTimer.current = window.setTimeout(() => {
      armTimer.current = null
      setArmed(false)
      if (!abandoned.current) commit(r)
    }, 1000)
  }, [lastArea, live, commit, place])

  // Include `loaded` and `working` in dependencies so keyboard handlers never read stale state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        cancel()
      } else if (e.key === 'Enter' && rect && !working) {
        e.preventDefault()
        commit(rect)
      } else if (
        (e.key === 'd' || e.key === 'D') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        lastArea &&
        loaded &&
        !working
      ) {
        e.preventDefault()
        reuseLast()
      }
    }

    const onUp = () => {
      const d = drag.current
      drag.current = null
      setDragging(false)
      const cur = rectRef.current
      if (!d || d.kind !== 'new' || !cur) return
      if (cur.w < MIN_SIZE || cur.h < MIN_SIZE) {
        place(null)
        return
      }
      commit(cur)
    }

    const onContext = (e: MouseEvent) => {
      e.preventDefault()
      cancel()
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('contextmenu', onContext)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('contextmenu', onContext)
    }
  }, [rect, cancel, commit, lastArea, reuseLast, loaded, working, place])

  const move = (e: React.MouseEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.from.x
    const dy = e.clientY - d.from.y
    if (d.kind === 'new') {
      const x0 = clamp(Math.min(d.from.x, e.clientX), 0, window.innerWidth)
      const y0 = clamp(Math.min(d.from.y, e.clientY), 0, window.innerHeight)
      const x1 = clamp(Math.max(d.from.x, e.clientX), 0, window.innerWidth)
      const y1 = clamp(Math.max(d.from.y, e.clientY), 0, window.innerHeight)
      place({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
      return
    }
    if (d.kind === 'move') {
      place({
        x: clamp(d.start.x + dx, 0, window.innerWidth - d.start.w),
        y: clamp(d.start.y + dy, 0, window.innerHeight - d.start.h),
        w: d.start.w,
        h: d.start.h,
      })
      return
    }
    let l = d.start.x
    let tp = d.start.y
    let r = l + d.start.w
    let b = tp + d.start.h
    if (d.edge.l) l = clamp(l + dx, 0, r)
    if (d.edge.r) r = clamp(r + dx, l, window.innerWidth)
    if (d.edge.t) tp = clamp(tp + dy, 0, b)
    if (d.edge.b) b = clamp(b + dy, tp, window.innerHeight)
    place({ x: l, y: tp, w: r - l, h: b - tp })
  }

  // Show action bar only when a stationary selection exists (e.g. after reusing/adjusting
  // last area with D), never as unreachable controls mid-drag.
  const showActionBar = Boolean(rect && rect.w >= MIN_SIZE && !working && !dragging)
  const barY = rect
    ? rect.y + rect.h + 52 < window.innerHeight
      ? rect.y + rect.h + 8
      : Math.max(8, rect.y - 44)
    : 0

  return (
    <div
      className={[
        'td-capture',
        live ? 'is-live' : '',
        armed ? 'is-armed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onMouseDown={(e) => {
        if (e.button !== 0 || !loaded || working) return
        disarm()
        setDragging(true)
        drag.current = { kind: 'new', from: { x: e.clientX, y: e.clientY } }
        place(null)
      }}
      onMouseMove={move}
    >
      {frameURL && (
        <img
          ref={imgRef}
          className="td-capture__img"
          src={frameURL}
          alt=""
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}

      {rect && rect.w > 0 && (
        <div
          className="td-capture__marquee"
          style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          onMouseDown={(e) => {
            if (e.button !== 0 || working) return
            e.stopPropagation()
            disarm()
            setDragging(true)
            drag.current = {
              kind: 'move',
              start: rect,
              from: { x: e.clientX, y: e.clientY },
            }
          }}
        >
          <div className="td-capture__size">
            {Math.round(rect.w)} × {Math.round(rect.h)}
          </div>
          {HANDLES.map((h, i) => (
            <span
              key={i}
              className="td-capture__grip"
              style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, cursor: h.cursor }}
              onMouseDown={(e) => {
                if (e.button !== 0 || working) return
                e.stopPropagation()
                disarm()
                setDragging(true)
                drag.current = {
                  kind: 'resize',
                  edge: h.edge,
                  start: rect,
                  from: { x: e.clientX, y: e.clientY },
                }
              }}
            />
          ))}
        </div>
      )}

      {showActionBar && rect && (
        <div
          className="td-capture__bar"
          style={{ left: Math.max(8, rect.x + rect.w - 136), top: barY }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <Button size="sm" variant="primary" onClick={() => commit(rect)}>
            {t('翻译')}
          </Button>
          <Button size="sm" onClick={cancel}>
            {t('取消')}
          </Button>
        </div>
      )}

      {failed && (
        <div className="td-capture__busy">
          {t('无法读取截图，请在系统设置中授予屏幕录制权限后重试。')}
        </div>
      )}

      {!live && !loaded && !failed && (
        <div className="td-capture__busy">{t('正在准备截图…')}</div>
      )}

      {!failed && working && <div className="td-capture__busy">{working}</div>}

      {loaded && !working && !hideTip && (
        <div className="td-capture__hint" onMouseDown={(e) => e.stopPropagation()}>
          <span>{t('拖拽框选文字区域，松开即翻译')}</span>
          <span>
            <kbd className="td-kbd">Esc</kbd> {t('或右键取消')}
          </span>
          {lastArea && <span>{t('单击 D 键选择上一次截图区域')}</span>}
          {!showActionBar && (
            <button type="button" className="td-capture__quit" onClick={cancel}>
              {t('取消')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
