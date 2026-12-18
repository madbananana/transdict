import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Button, Icon, Toast, WindowControls } from '../../components'
import { renderMarkdown } from '../../lib/markdown'
import {
  Service,
  isMac,
  onUpdateChanged,
  openURL,
  safeCall,
  type UpdateInfo,
} from '../../services/api'
import { t, useLocale } from '../../services/i18n'
import { sanitizeHtml } from '../../services/sanitize'

const formatBytes = (n: number) =>
  n >= 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(0, Math.round(n / 1024))} KB`

export default function UpdateWindow() {
  useLocale()

  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [error, setError] = useState('')
  const [speed, setSpeed] = useState(0)
  const last = useRef({ at: 0, received: 0, speed: 0 })

  useEffect(() => {
    let live = true
    void safeCall(Service.UpdateInfo(), (msg) => {
      if (live) setError(msg)
    }).then((i) => {
      if (live && i) setInfo(i)
    })

    const off = onUpdateChanged((i) => {
      setInfo(i)
      const l = last.current
      const now = Date.now()
      if (i.state !== 'downloading') {
        l.at = 0
        l.received = 0
        l.speed = 0
        setSpeed(0)
        return
      }
      if (l.at > 0 && now > l.at && i.received >= l.received) {
        const instant = ((i.received - l.received) * 1000) / (now - l.at)
        l.speed = l.speed > 0 ? l.speed * 0.7 + instant * 0.3 : instant
        setSpeed(l.speed)
      }
      // Fixed P0-4: assign both timestamp and byte count properly (replacing comma operator bug).
      l.at = now
      l.received = i.received
    })

    return () => {
      live = false
      off()
    }
  }, [])

  const notesHtml = useMemo(
    () =>
      sanitizeHtml(
        renderMarkdown((info?.notes ?? '').trim() || t('本次发布没有写明更新内容。')),
      ),
    [info?.notes],
  )

  const start = () => {
    setError('')
    void safeCall(Service.StartUpdate(), (msg) => setError(msg))
  }
  const cancel = () => void safeCall(Service.CancelUpdate(), (msg) => setError(msg))
  const hide = () => void safeCall(Service.HideUpdate())
  const skip = () => void safeCall(Service.SkipUpdate())
  const openPage = () => {
    setError('')
    void safeCall(Service.OpenUpdatePage(), (msg) => setError(msg))
  }

  const followLinks = (e: ReactMouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement).closest('a')
    if (!anchor) return
    e.preventDefault()
    openURL(anchor.getAttribute('href') ?? '')
  }

  const state = info?.state ?? 'idle'
  const downloading = state === 'downloading'
  const installing = state === 'installing'
  const failed = error || (state === 'error' ? info?.message ?? '' : '')
  const total = info?.total ?? 0
  const percent = Math.max(0, Math.min(100, info?.percent ?? 0))

  return (
    <div className="td-win-shell td-update-shell">
      <header className="td-win-dragbar">
        <div className="td-win-dragbar__drag">
          <span className="td-win-dragbar__title">{t('软件更新')}</span>
        </div>
        <WindowControls onClose={hide} />
      </header>

      <main className="td-update-body">
        <div className="td-update-hero">
          <img
            className="td-update-hero__icon"
            src="/appicon.png"
            alt="Transdict"
            width={48}
            height={48}
          />
          <div className="td-update-hero__text">
            <span className="td-update-hero__kicker">Transdict</span>
            <h1 className="td-update-hero__version">
              {info?.version ? t('新版本 {v}', { v: info.version }) : t('软件更新')}
            </h1>
            <span className="td-update-hero__current">
              {t('当前版本 {v}', { v: info?.current ?? '' })}
            </span>
          </div>
        </div>

        <div className="td-update-notes-head">
          <span className="td-update-notes-head__label">{t('更新内容')}</span>
          <Button size="sm" variant="ghost" onClick={openPage}>
            <Icon name="externalLink" size={13} />
            {t('打开发布页')}
          </Button>
        </div>

        <div
          className="td-update-notes td-prose"
          onClick={followLinks}
          dangerouslySetInnerHTML={{ __html: notesHtml }}
        />
      </main>

      <footer className="td-update-foot">
        {(downloading || installing) && (
          <div className="td-update-progress-wrap">
            <div
              className={`td-update-bar${!installing && total <= 0 ? ' is-indeterminate' : ''}`}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={total > 0 ? percent : undefined}
            >
              <span
                className="td-update-bar__fill"
                style={{
                  width: installing ? '100%' : total > 0 ? `${percent}%` : undefined,
                }}
              />
            </div>

            <div className="td-update-meta">
              <span>
                {installing
                  ? t('正在安装新版本…')
                  : total > 0
                    ? t('正在下载更新… {n}%', { n: percent })
                    : t('正在下载更新…')}
              </span>
              {downloading && (
                <span className="td-update-meta__stats">
                  {total > 0
                    ? `${formatBytes(info?.received ?? 0)} / ${formatBytes(total)}`
                    : formatBytes(info?.received ?? 0)}
                  {speed > 0 ? ` · ${formatBytes(speed)}/s` : ''}
                </span>
              )}
            </div>

            {downloading && (
              <div className="td-update-actions">
                <Button size="sm" onClick={cancel}>
                  {t('取消下载')}
                </Button>
              </div>
            )}
          </div>
        )}

        {!downloading && !installing && (
          <>
            {failed && <Toast tone="error" message={failed} />}
            {!failed && state === 'idle' && info?.message && (
              <Toast tone="info" message={info.message} />
            )}

            <div className="td-update-actions">
              {state === 'error' ? (
                <>
                  <Button variant="ghost" onClick={hide}>
                    {t('稍后')}
                  </Button>
                  <Button variant="primary" onClick={start}>
                    {t('重试')}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" onClick={hide}>
                    {t('稍后')}
                  </Button>
                  <Button variant="ghost" onClick={skip}>
                    {t('忽略此版本')}
                  </Button>
                  <Button variant="primary" onClick={start}>
                    {t('立即更新')}
                  </Button>
                </>
              )}
            </div>
          </>
        )}

        {installing && (
          <p className="td-update-footnote">
            {t('安装完成后会自动重新打开 Transdict。')}
          </p>
        )}
        {isMac && !downloading && !installing && (
          <p className="td-update-footnote">
            {t('自动更新会替换当前应用；未签名版本可能需要重新授予录屏与辅助功能权限。')}
          </p>
        )}
      </footer>
    </div>
  )
}
