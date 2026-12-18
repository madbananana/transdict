// Translation service result card with guaranteed-opaque ModelMenu, memoized
// sanitized Markdown, live streaming indicator + latency, and semantic errors.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon, IconButton, LoadingDots, ServiceBadge } from '../../components'
import {
  Service, SettingsService, openURL, safeCall, stopSpeech, toggleSpeech, usePlayingKey,
  type TranslateResult,
} from '../../services/api'
import { t } from '../../services/i18n'
import { sanitizeHtml } from '../../services/sanitize'
import { renderMarkdown } from '../../lib/markdown'
import { speechKey } from '../../lib/speech'
import { CopyAction, followLinks, formatLatency, topBarClick, type Notice } from './helpers'
import { ModelMenu } from './ModelMenu'

export interface TranslateCardProps {
  item: TranslateResult
  compact?: boolean
  notice?: Notice
  resetKey?: string
  lang?: string
  markdown?: boolean
  replace?: (text: string) => void
  replaced?: boolean
  partial?: boolean
  context?: string
}

export function TranslateCard({
  item,
  compact,
  notice,
  resetKey,
  lang,
  markdown = true,
  replace,
  replaced,
  partial,
  context,
}: TranslateCardProps) {
  const pending = !!item.pending
  const warning = !pending && !!item.warning
  const failed = !!item.error && !warning
  const [open, setOpen] = useState(!warning)
  const [menuOpen, setMenuOpen] = useState(false)
  const manualShow = useRef(false)
  const userFolded = useRef(false)

  useEffect(() => {
    manualShow.current = false
    userFolded.current = false
  }, [resetKey, item.provider])

  useEffect(() => {
    if (partial && !pending) return
    if (userFolded.current) return
    setOpen(!item.warning || manualShow.current)
  }, [resetKey, item.provider, item.warning, item.elapsedMs, partial, pending])

  const [retrying, setRetrying] = useState(false)
  useEffect(() => {
    setRetrying(false)
  }, [resetKey, item.provider, item.elapsedMs])

  const retry = () => {
    stopSpeech()
    userFolded.current = false
    setOpen(true)
    setRetrying(true)
    void safeCall(Service.Retry(item.provider), (msg) => {
      setRetrying(false)
      notice?.(msg)
    })
  }

  const [stopped, setStopped] = useState(false)
  useEffect(() => {
    setStopped(false)
  }, [resetKey, item.provider])

  const stop = () => {
    setStopped(true)
    void safeCall(Service.StopTranslate(context ?? '', item.provider), (msg) => notice?.(msg))
  }

  const [model, setModel] = useState(item.model ?? '')
  useEffect(() => {
    setModel(item.model ?? '')
  }, [resetKey, item.provider, item.model])

  const chooseModel = useCallback(
    (nextModel: string) => {
      setModel(nextModel)
      void safeCall(SettingsService.SelectModel(item.provider, nextModel), (msg) => notice?.(msg))
    },
    [item.provider, notice],
  )

  const toggle = () => {
    const next = !open
    setOpen(next)
    manualShow.current = next
    userFolded.current = !next
    if (next && warning) retry()
  }

  const [plain, setPlain] = useState(false)
  useEffect(() => {
    setPlain(false)
  }, [resetKey, item.provider])

  const useMarkdown = !failed && !warning && !!item.text && !!item.markdown && markdown && !plain
  const renderedHtml = useMemo(() => {
    if (!useMarkdown || !item.text) return ''
    return sanitizeHtml(renderMarkdown(item.text))
  }, [useMarkdown, item.text])

  const playing = usePlayingKey()
  const normalKey = speechKey(item.text ?? '', lang || 'auto', false)
  const slowKey = speechKey(item.text ?? '', lang || 'auto', true)
  const isStreaming = !!item.streaming && !stopped
  const latency = formatLatency(item.elapsedMs)

  return (
    <section
      className={[
        'td-result-card',
        'td-result-card--tr',
        failed ? 'is-failed' : '',
        pending ? 'is-pending' : '',
        open ? '' : 'is-folded',
        menuOpen ? 'has-open-menu' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <header className="td-result-card__header" onClick={topBarClick(toggle)}>
        <ServiceBadge provider={item.provider} label={item.label} size="sm" />
        <span className="td-result-card__name" title={item.label}>
          {item.label}
        </span>
        {model && (
          <ModelMenu
            model={model}
            models={item.models}
            onSelect={chooseModel}
            onOpenChange={setMenuOpen}
          />
        )}
        {(pending || retrying) && <LoadingDots size="sm" label={t('翻译中…')} />}
        {isStreaming && !pending && !retrying && (
          <span className="td-stream-badge" role="status" aria-live="polite">
            <span className="td-stream-badge__dot" aria-hidden="true" />
            <span>{t('生成中…')}</span>
          </span>
        )}
        {failed && !retrying && (
          <span className="td-status-icon td-status-icon--danger" title={item.error}>
            <Icon name="alertCircle" size={14} />
          </span>
        )}
        {warning && !retrying && (
          <span className="td-status-icon td-status-icon--warning" title={item.error || t('无结果')}>
            <Icon name="ban" size={13} />
          </span>
        )}
        <span className="td-spacer" />
        {!pending && !retrying && latency && <time className="td-result-card__time">{latency}</time>}
        {isStreaming && (
          <IconButton size="sm" danger label={t('停止生成')} onClick={stop}>
            <Icon name="halt" size={14} />
          </IconButton>
        )}
        {failed && !pending && !retrying && !item.streaming && (
          <IconButton size="sm" label={t('重试')} onClick={retry}>
            <Icon name="refresh" size={13} />
          </IconButton>
        )}
        <IconButton
          size="sm"
          label={open ? t('隐藏') : t('显示')}
          aria-expanded={open}
          onClick={toggle}
        >
          <Icon name="chevronRight" size={13} className={`td-fold-chev${open ? ' is-open' : ''}`} />
        </IconButton>
      </header>

      {open && !pending && !retrying && (
        <div className="td-result-card__body">
          {warning ? (
            <div className="td-result-miss" title={item.error || undefined}>
              {item.error || t('无结果')}
            </div>
          ) : failed ? (
            <div className="td-result-error" role="alert">
              <span className="td-result-error__icon" aria-hidden="true">
                <Icon name="alertCircle" size={15} />
              </span>
              <div className="td-result-error__body">
                <span className="td-result-error__title">{t('失败')}</span>
                <span className="td-result-error__msg">{item.error}</span>
                {item.promptUrl && (
                  <div className="td-result-error__prompt">
                    <span>{t('参见 👉')}</span>
                    <a
                      className="td-result-link"
                      href={item.promptUrl}
                      title={item.promptUrl}
                      onClick={(e) => {
                        e.preventDefault()
                        openURL(item.promptUrl!)
                      }}
                    >
                      {item.promptTitle || item.promptUrl}
                    </a>
                  </div>
                )}
              </div>
            </div>
          ) : useMarkdown ? (
            <div
              className={`td-prose td-result-body${compact ? ' is-compact' : ''}`}
              onClick={followLinks}
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          ) : (
            <div className={`td-result-body td-result-body--plain${compact ? ' is-compact' : ''}`}>
              {item.text || t('无结果')}
            </div>
          )}
        </div>
      )}

      {open && !pending && !retrying && !failed && !warning && !!item.text && (
        <footer className="td-result-actions">
          <IconButton
            size="sm"
            active={playing === normalKey}
            label={playing === normalKey ? t('停止播放音频') : t('播放音频')}
            onClick={() => void toggleSpeech(item.text, lang || 'auto', false, notice)}
          >
            <Icon name={playing === normalKey ? 'stop' : 'speaker'} size={14} />
          </IconButton>
          <button
            type="button"
            className={`td-action-pill${playing === slowKey ? ' is-active' : ''}`}
            title={t('放慢速度再读一遍')}
            onClick={() => void toggleSpeech(item.text, lang || 'auto', true, notice)}
          >
            {playing === slowKey ? t('停止') : t('慢速')}
          </button>
          <CopyAction text={item.text} notice={notice} iconOnly />
          {!isStreaming && (
            <IconButton size="sm" label={t('重试')} onClick={retry}>
              <Icon name="refresh" size={13} />
            </IconButton>
          )}
          {item.site && (
            <IconButton
              size="sm"
              label={t('在网页中打开')}
              onClick={() => openURL(item.site!)}
            >
              <Icon name="externalLink" size={14} />
            </IconButton>
          )}
          {replace && (
            <IconButton
              size="sm"
              label={t('使用译文替换')}
              disabled={replaced}
              onClick={() => replace(item.text ?? '')}
            >
              <Icon name="replace" size={14} />
            </IconButton>
          )}
          {item.markdown && (
            <button
              type="button"
              className={`td-action-pill td-action-pill--mono${!plain ? ' is-active' : ''}`}
              title={plain ? t('切换到 Markdown 渲染') : t('切换到纯文本')}
              aria-label={plain ? t('切换到 Markdown 渲染') : t('切换到纯文本')}
              aria-pressed={!plain}
              onClick={() => setPlain((v) => !v)}
            >
              M
            </button>
          )}
        </footer>
      )}
    </section>
  )
}
