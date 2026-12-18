import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Icon, IconButton, WindowControls } from '../../components'
import { Service, SettingsService, safeCall } from '../../services/api'
import { revealInFileManagerLabel, t, useLocale } from '../../services/i18n'

export default function LogsWindow() {
  useLocale()

  const [text, setText] = useState('')
  const [path, setPath] = useState('')
  const [filter, setFilter] = useState('')
  const [paused, setPaused] = useState(false)
  const [copied, setCopied] = useState(false)
  const preRef = useRef<HTMLPreElement>(null)
  const stickRef = useRef(true)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    let live = true
    void safeCall(Service.LogFile()).then((p) => {
      if (live && p) setPath(p)
    })

    const load = () => {
      void safeCall(Service.LogTail(600)).then((s) => {
        if (live && s !== undefined) setText(s ?? '')
      })
    }
    load()
    const id = window.setInterval(load, 1000)
    return () => {
      live = false
      window.clearInterval(id)
    }
  }, [])

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    },
    [],
  )

  const lines = useMemo(() => {
    if (!text) return []
    return text.replace(/\r\n?/g, '\n').split('\n').filter((line, idx, arr) => {
      // Drop trailing empty line from final newline.
      return !(idx === arr.length - 1 && line === '')
    })
  }, [text])

  const filteredLines = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return lines
    return lines.filter((line) => line.toLowerCase().includes(q))
  }, [lines, filter])

  const displayedText = filteredLines.join('\n')

  useEffect(() => {
    const el = preRef.current
    if (el && !paused && stickRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [displayedText, paused])

  const togglePause = () => {
    setPaused((prev) => {
      const next = !prev
      if (!next) {
        stickRef.current = true
        window.requestAnimationFrame(() => {
          const el = preRef.current
          if (el) el.scrollTop = el.scrollHeight
        })
      }
      return next
    })
  }

  const copyAll = () => {
    if (!displayedText) return
    void safeCall(Service.CopyText(displayedText)).then((ok) => {
      if (ok === false) return
      setCopied(true)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false)
        copyTimerRef.current = null
      }, 1800)
    })
  }

  const revealFolder = () => {
    void safeCall(SettingsService.RevealLogs())
  }

  return (
    <div className="td-win-shell td-logs-shell">
      <header className="td-win-dragbar">
        <div className="td-win-dragbar__drag">
          <span className="td-win-dragbar__title">{t('调试日志')}</span>
          <span className="td-badge">
            {t('{n} 行', { n: filteredLines.length })}
          </span>
        </div>
        <WindowControls onClose={() => void safeCall(Service.CloseLogs())} />
      </header>

      <div className="td-logs-toolbar">
        <div className="td-search-box td-logs-toolbar__search">
          <Icon name="search" size={14} className="td-search-box__icon" />
          <input
            type="search"
            className="td-input td-search-box__input"
            value={filter}
            placeholder={t('筛选日志…')}
            aria-label={t('筛选日志…')}
            onChange={(e) => setFilter(e.target.value)}
          />
          {filter && (
            <IconButton
              size="sm"
              label={t('清空')}
              className="td-search-box__clear"
              onClick={() => setFilter('')}
            >
              <Icon name="close" size={12} />
            </IconButton>
          )}
        </div>

        <div className="td-logs-toolbar__actions">
          <Button
            size="sm"
            variant={paused ? 'primary' : 'default'}
            aria-pressed={paused}
            onClick={togglePause}
          >
            <Icon name={paused ? 'play' : 'pause'} size={13} />
            <span>{paused ? t('恢复滚动') : t('暂停滚动')}</span>
          </Button>

          <Button size="sm" disabled={!displayedText} onClick={copyAll}>
            <Icon name={copied ? 'check' : 'copy'} size={13} />
            <span>{copied ? t('已复制') : t('复制日志')}</span>
          </Button>

          <Button
            size="sm"
            title={revealInFileManagerLabel()}
            onClick={revealFolder}
          >
            <Icon name="folder" size={13} />
            <span>{t('打开日志目录')}</span>
          </Button>
        </div>
      </div>

      <pre
        className="td-logs-view"
        ref={preRef}
        onScroll={() => {
          const el = preRef.current
          if (el) {
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
          }
        }}
      >
        {displayedText || (filter.trim() ? t('没有匹配的记录') : t('还没有日志'))}
      </pre>

      <footer className="td-logs-foot" title={path}>
        <Icon name="folder" size={12} />
        <span className="td-logs-foot__path">{path || t('日志目录不可用')}</span>
      </footer>
    </div>
  )
}
