// Source card displaying captured/recognized text, optional redaction canvas,
// inline editing, clickable URLs, copy, and TTS playback.
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Icon, IconButton } from '../../components'
import { langName, openURL, toggleSpeech, usePlayingKey, type Response } from '../../services/api'
import { t } from '../../services/i18n'
import { linkSpans } from '../../lib/links'
import { speechKey } from '../../lib/speech'
import { CopyAction, type Notice } from './helpers'
import { MaskableShot } from './MaskableShot'

function withLinks(text: string): ReactNode[] {
  const spans = linkSpans(text)
  if (spans.length === 0) return [text]
  const parts: ReactNode[] = []
  let last = 0
  for (const s of spans) {
    if (s.start > last) parts.push(text.slice(last, s.start))
    parts.push(
      <a
        key={`${s.start}-${s.url}`}
        className="td-result-link"
        href={s.url}
        onClick={(e) => {
          e.preventDefault()
          openURL(s.url)
        }}
      >
        {s.shown}
      </a>,
    )
    last = s.end
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

export interface SourceCardProps {
  res: Response
  onEdit?: (text: string) => void
  notice?: Notice
  langNames?: Record<string, string>
}

export function SourceCard({ res, onEdit, notice, langNames = {} }: SourceCardProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [masking, setMasking] = useState(false)
  const text = res.sourceText ?? ''
  const ocr = (res.ocr ?? []).filter((o) => !o.error)
  const lang = langName(res.detected, langNames)
  const playing = usePlayingKey()
  const speakKey = speechKey(text, res.detected || 'auto', false)
  const isSpeaking = playing === speakKey

  useEffect(() => {
    setMasking(false)
    setDraft(null)
  }, [res.id])

  if (!text && !res.cropDataURL) return null

  return (
    <section className="td-result-card td-result-card--source">
      <header className="td-result-card__header td-result-card__header--static">
        <span className="td-result-card__name">
          {t('原文')}
          {lang ? ` · ${lang}` : ''}
        </span>
        {ocr.length > 0 && (
          <span className="td-result-card__meta">{ocr.map((o) => o.label).join(' / ')}</span>
        )}
        <span className="td-spacer" />
        <div className="td-source-actions">
          {res.cropDataURL && draft === null && (
            <Button
              size="sm"
              variant={masking ? 'primary' : 'ghost'}
              disabled={masking || res.partial}
              onClick={() => setMasking((v) => !v)}
            >
              {t('遮挡')}
            </Button>
          )}
          {text && draft === null && (
            <>
              <CopyAction text={text} notice={notice} iconOnly />
              <IconButton
                size="sm"
                active={isSpeaking}
                label={isSpeaking ? t('停止播放音频') : t('播放音频')}
                onClick={() => void toggleSpeech(text, res.detected || 'auto', false, notice)}
              >
                <Icon name={isSpeaking ? 'stop' : 'speaker'} size={14} />
              </IconButton>
              {onEdit && (
                <Button size="sm" variant="ghost" onClick={() => setDraft(text)}>
                  {t('编辑')}
                </Button>
              )}
            </>
          )}
        </div>
      </header>

      {res.cropDataURL && (
        <MaskableShot
          src={res.cropDataURL}
          masking={masking}
          onDone={() => setMasking(false)}
          notice={notice}
        />
      )}

      {draft === null ? (
        res.partial && !text ? null : (
          (text || !res.error) && (
            <div className={`td-result-card__body td-result-body${text ? '' : ' is-muted'}`}>
              {text ? withLinks(text) : t('未识别到文字')}
            </div>
          )
        )
      ) : (
        <div className="td-result-card__body td-source-edit">
          <textarea
            className="td-textarea td-source-edit__box"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            autoFocus
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
          />
          <div className="td-source-edit__actions">
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
              {t('取消')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                const next = draft.trim()
                setDraft(null)
                if (next && next !== text) onEdit?.(next)
              }}
            >
              {t('用这段文字重新查询')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
