import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Icon, IconButton, Toast, WindowControls } from '../../components'
import {
  Service,
  isMac,
  onCommand,
  safeCall,
  type OCRBlock,
  type OCRPreview,
} from '../../services/api'
import { t, useLocale } from '../../services/i18n'

function keyOf(provider: string, index: number): string {
  return `${provider}\u0000${index}`
}

export default function OcrWindow() {
  useLocale()

  const [preview, setPreview] = useState<OCRPreview | null>(null)
  const [picked, setPicked] = useState('')
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [natural, setNatural] = useState({ w: 0, h: 0 })
  const listRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const copyTimer = useRef<number | null>(null)

  useEffect(() => {
    if (!isMac) return
    document.documentElement.classList.add('ocr-window')
    return () => document.documentElement.classList.remove('ocr-window')
  }, [])

  useEffect(() => {
    if (!isMac) return
    let live = true
    void safeCall(Service.OCRWindowPinned()).then((v) => {
      if (live && v !== undefined) setPinned(!!v)
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    },
    [],
  )

  const load = useCallback(() => {
    void safeCall(Service.OCRPreview(), (err) => setNotice({ tone: 'error', text: err })).then(
      (p) => {
        if (p !== undefined) setPreview(p)
      },
    )
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(
    () =>
      onCommand((name) => {
        if (name !== 'ocr-preview') return
        setPicked('')
        setNotice(null)
        setNatural({ w: 0, h: 0 })
        load()
      }),
    [load],
  )

  const outcomes = preview?.outcomes ?? []
  const lines = outcomes.flatMap((o) =>
    (o.blocks ?? []).map((b, i) => ({
      key: keyOf(o.provider, i),
      provider: o.provider,
      block: b,
    })),
  )

  const boxed = (b: OCRBlock) =>
    natural.w > 0 && natural.h > 0 && b.width > 0 && b.height > 0

  const pick = (key: string) => {
    setPicked((cur) => (cur === key ? '' : key))
    window.requestAnimationFrame(() => {
      listRef.current
        ?.querySelector(`[data-key="${CSS.escape(key)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    })
  }

  const activeTextForTranslate = (): string => {
    const ta = textareaRef.current
    if (ta && ta.selectionStart !== ta.selectionEnd) {
      const selected = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim()
      if (selected) return selected
    }
    return (preview?.text ?? '').trim()
  }

  const copyMerged = () => {
    const value = (preview?.text ?? '').trim()
    if (!value) return
    void safeCall(Service.CopyText(value), (err) =>
      setNotice({ tone: 'error', text: err }),
    ).then((ok) => {
      if (ok === undefined) return
      setCopied(true)
      setNotice({ tone: 'success', text: t('已复制') })
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => {
        setCopied(false)
        setNotice((cur) => (cur?.tone === 'success' ? null : cur))
        copyTimer.current = null
      }, 1800)
    })
  }

  const translateText = (raw?: string) => {
    const text = (raw ?? activeTextForTranslate()).trim()
    if (!text) return
    void safeCall(Service.QueryText(text, 'main'), (err) =>
      setNotice({ tone: 'error', text: err }),
    )
  }

  const flipPin = () => {
    void safeCall(Service.SetOCRWindowPinned(!pinned), (err) =>
      setNotice({ tone: 'error', text: err }),
    ).then((v) => {
      if (v !== undefined) setPinned(!!v)
    })
  }

  return (
    <div className={`td-win-shell td-ocr-shell${isMac ? ' is-mac-sheet' : ''}`}>
      {isMac ? (
        <header className="td-ocr-bar">
          <IconButton
            size="sm"
            active={pinned}
            label={pinned ? t('取消钉住') : t('钉住窗口')}
            aria-pressed={pinned}
            onClick={flipPin}
          >
            <Icon name={pinned ? 'pinFilled' : 'pin'} size={14} />
          </IconButton>
          <div className="td-ocr-bar__drag">
            <span className="td-ocr-bar__title">{t('OCR 预览')}</span>
          </div>
          <span className="td-ocr-bar__spacer" aria-hidden="true" />
        </header>
      ) : (
        <header className="td-win-dragbar">
          <div className="td-win-dragbar__drag">
            <span className="td-win-dragbar__title">{t('OCR 预览')}</span>
          </div>
          <WindowControls onClose={() => void safeCall(Service.CloseOCR())} />
        </header>
      )}

      {notice && (
        <div className="td-ocr-toast">
          <Toast
            tone={notice.tone}
            message={notice.text}
            onDismiss={() => setNotice(null)}
          />
        </div>
      )}

      {!preview?.image ? (
        <div className="td-ocr-empty td-empty">
          <span className="td-empty__icon">
            <Icon name="camera" size={22} />
          </span>
          <p className="td-empty__title">{t('还没有识别结果')}</p>
          <p className="td-empty__desc">
            {t('用「截图 OCR」或「剪贴板 OCR」识别一张图片。')}
          </p>
          {preview?.error && <Toast tone="error" message={preview.error} />}
        </div>
      ) : (
        <div className="td-ocr-grid">
          <section className="td-ocr-pane">
            <div className="td-ocr-pane__head">
              <h3>{t('识别图片')}</h3>
            </div>
            <div className="td-ocr-imgbox">
              <div className="td-ocr-shot">
                <img
                  src={preview.image}
                  alt={t('识别图片')}
                  onLoad={(e) => {
                    const el = e.currentTarget
                    setNatural({ w: el.naturalWidth, h: el.naturalHeight })
                  }}
                />
                {lines.map(({ key, block }) =>
                  boxed(block) ? (
                    <button
                      type="button"
                      key={key}
                      className={`td-ocr-box${picked === key ? ' is-picked' : ''}`}
                      style={{
                        left: `${(block.x / natural.w) * 100}%`,
                        top: `${(block.y / natural.h) * 100}%`,
                        width: `${(block.width / natural.w) * 100}%`,
                        height: `${(block.height / natural.h) * 100}%`,
                      }}
                      title={block.text}
                      aria-label={block.text}
                      onClick={() => pick(key)}
                    />
                  ) : null,
                )}
              </div>
            </div>
          </section>

          <section className="td-ocr-pane">
            <div className="td-ocr-pane__head">
              <h3>{t('识别结果')}</h3>
            </div>
            <div className="td-ocr-list" ref={listRef}>
              {outcomes.map((o) => (
                <div key={o.provider} className="td-ocr-group">
                  <div className="td-ocr-group__head">
                    <strong>{o.label || o.provider}</strong>
                    <span className="td-badge">
                      {t('{n} 行', { n: (o.blocks ?? []).length })}
                    </span>
                  </div>
                  {o.error && <div className="td-ocr-error">{o.error}</div>}
                  {(o.blocks ?? []).map((b, i) => {
                    const key = keyOf(o.provider, i)
                    const active = picked === key
                    return (
                      <div
                        key={key}
                        data-key={key}
                        className={`td-ocr-line${active ? ' is-picked' : ''}`}
                      >
                        <button
                          type="button"
                          className="td-ocr-line__btn"
                          onClick={() => pick(key)}
                        >
                          <span className="td-ocr-line__idx">{i + 1}</span>
                          <span className="td-ocr-line__txt">{b.text}</span>
                        </button>
                        <IconButton
                          size="sm"
                          label={t('翻译')}
                          className="td-ocr-line__action"
                          onClick={() => translateText(b.text)}
                        >
                          <Icon name="translate" size={13} />
                        </IconButton>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </section>

          <section className="td-ocr-pane">
            <div className="td-ocr-pane__head">
              <h3>{t('合并文本')}</h3>
              <div className="td-ocr-pane__actions">
                <Button size="sm" onClick={copyMerged} disabled={!preview.text}>
                  <Icon name={copied ? 'check' : 'copy'} size={13} />
                  <span>{copied ? t('已复制') : t('拷贝文本')}</span>
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => translateText()}
                  disabled={!preview.text}
                >
                  <Icon name="translate" size={13} />
                  <span>{t('翻译识别文本')}</span>
                </Button>
              </div>
            </div>
            <textarea
              ref={textareaRef}
              className="td-ocr-textarea"
              readOnly
              spellCheck={false}
              value={preview.text}
              aria-label={t('合并文本')}
            />
            {preview.error && <div className="td-ocr-error td-ocr-foot">{preview.error}</div>}
          </section>
        </div>
      )}
    </div>
  )
}
