// Dictionary result card using Wave 2A ServiceBadge, semantic error display,
// unified audio playback, and AnkiConnect export (including etymology).
import { useEffect, useRef, useState } from 'react'
import { Icon, IconButton, LoadingDots, ServiceBadge } from '../../components'
import {
  Service, openQuickLink, safeCall, stopSpeech, toggleSpeech, usePlayingKey,
  type DictResult,
} from '../../services/api'
import { t } from '../../services/i18n'
import { ankiNote, plainEntry } from '../../lib/copy'
import { speechKey } from '../../lib/speech'
import { EntryView } from './EntryView'
import { CopyAction, formatLatency, topBarClick, type Notice } from './helpers'

export interface DictCardProps {
  item: DictResult
  notice?: Notice
  resetKey?: string
  lang?: string
  onEdit?: (text: string) => void
  anki?: boolean
  translation?: string
  replace?: (text: string) => void
  replaced?: boolean
}

export function DictCard({
  item,
  notice,
  resetKey,
  lang,
  onEdit,
  anki,
  translation,
  replace,
  replaced,
}: DictCardProps) {
  const entries = item.entries ?? []
  const unsupported = !!item.unsupported
  const warning = !!item.warning || (!item.error && entries.length === 0)
  const failed = !!item.error && !warning && !unsupported
  const [open, setOpen] = useState(!warning)
  const manualShow = useRef(false)

  useEffect(() => {
    manualShow.current = false
  }, [resetKey, item.provider])

  useEffect(() => {
    setOpen(!warning || manualShow.current)
  }, [resetKey, item.provider, warning, item.elapsedMs])

  const [retrying, setRetrying] = useState(false)
  useEffect(() => {
    setRetrying(false)
  }, [resetKey, item.provider, item.elapsedMs])

  const retry = () => {
    stopSpeech()
    setOpen(true)
    setRetrying(true)
    void safeCall(Service.Retry(item.provider), (msg) => {
      setRetrying(false)
      notice?.(msg)
    })
  }

  const toggle = () => {
    const next = !open
    setOpen(next)
    manualShow.current = next
    if (next && warning) retry()
  }

  const [ankiState, setAnkiState] = useState<'idle' | 'busy' | 'added'>('idle')
  useEffect(() => {
    setAnkiState('idle')
  }, [resetKey, item.provider])

  const copyText = entries.map(plainEntry).filter(Boolean).join('\n\n')
  const headwords = entries.map((e) => e.word).filter(Boolean).join('，')
  const note = ankiNote(entries, translation ?? '')
  const playing = usePlayingKey()
  const wordsKey = speechKey(headwords, lang || 'auto', false)
  const isSpeaking = playing === wordsKey
  const latency = formatLatency(item.elapsedMs)

  const addToAnki = () => {
    setAnkiState('busy')
    void safeCall(Service.AddToAnki(note), (msg) => {
      setAnkiState('idle')
      void safeCall(Service.Toast(msg))
      notice?.(msg)
    }).then((res) => {
      if (res !== undefined) {
        setAnkiState('added')
        void safeCall(Service.Toast(t('已添加到 Anki')))
      }
    })
  }

  return (
    <section className={`td-result-card td-result-card--dict${failed ? ' is-failed' : ''}${open ? '' : ' is-folded'}`}>
      <header className="td-result-card__header" onClick={topBarClick(toggle)}>
        <ServiceBadge provider={item.provider} label={item.label} size="sm" />
        <span className="td-result-card__name" title={item.label}>
          {item.label}
        </span>
        {retrying && <LoadingDots size="sm" label={t('翻译中…')} />}
        {(warning || unsupported) && !retrying && (
          <span className="td-status-icon td-status-icon--warning" title={item.error || t('无结果')}>
            <Icon name="ban" size={13} />
          </span>
        )}
        {failed && !retrying && (
          <span className="td-status-icon td-status-icon--danger" title={item.error}>
            <Icon name="alertCircle" size={14} />
          </span>
        )}
        <span className="td-spacer" />
        {!retrying && latency && <time className="td-result-card__time">{latency}</time>}
        {!!item.error && !warning && !retrying && (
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

      {open && !retrying && (
        <div className="td-result-card__body">
          {failed ? (
            <div className="td-result-error" role="alert">
              <span className="td-result-error__icon" aria-hidden="true">
                <Icon name="alertCircle" size={15} />
              </span>
              <div className="td-result-error__body">
                <span className="td-result-error__title">{t('失败')}</span>
                <span className="td-result-error__msg">{item.error}</span>
              </div>
            </div>
          ) : item.error ? (
            <div className="td-result-miss">{item.error}</div>
          ) : entries.length === 0 ? (
            <div className="td-result-miss">{t('未查询到结果')}</div>
          ) : (
            <div className="td-entries">
              {entries.map((entry, i) => (
                <EntryView key={`${entry.word}-${i}`} entry={entry} notice={notice} onEdit={onEdit} />
              ))}
            </div>
          )}
        </div>
      )}

      {open && !item.error && !warning && !retrying && (
        <footer className="td-result-actions">
          {headwords && (
            <IconButton
              size="sm"
              active={isSpeaking}
              label={isSpeaking ? t('停止播放音频') : t('播放音频')}
              onClick={() => void toggleSpeech(headwords, lang || 'auto', false, notice)}
            >
              <Icon name={isSpeaking ? 'stop' : 'speaker'} size={14} />
            </IconButton>
          )}
          {copyText && <CopyAction text={copyText} notice={notice} iconOnly />}
          {(item.openUrl || item.site) && (
            <IconButton
              size="sm"
              label={item.openUrl ? t('在苹果词典中打开') : t('在网页中打开')}
              onClick={() => void openQuickLink(item.openUrl || item.site!)}
            >
              <Icon name="externalLink" size={14} />
            </IconButton>
          )}
          {replace && copyText && (
            <IconButton
              size="sm"
              label={t('使用译文替换')}
              disabled={replaced}
              onClick={() => replace(copyText)}
            >
              <Icon name="replace" size={14} />
            </IconButton>
          )}
          {anki && headwords && (
            <IconButton
              size="sm"
              active={ankiState === 'added'}
              label={ankiState === 'added' ? t('已添加到 Anki') : t('添加到 Anki')}
              disabled={ankiState !== 'idle'}
              onClick={addToAnki}
            >
              <Icon name={ankiState === 'added' ? 'check' : 'anki'} size={14} />
            </IconButton>
          )}
        </footer>
      )}
    </section>
  )
}
