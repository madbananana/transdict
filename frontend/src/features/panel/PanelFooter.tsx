// Compact bottom status bar for the main query panel.
import { LoadingDots } from '../../components'
import { accelLabel, type Config, type Response } from '../../services/api'
import { t } from '../../services/i18n'

export interface PanelFooterProps {
  cfg: Config | null
  res: Response | null
  busy: string
  okCount: number
  trCount: number
  ocrCount: number
  dictHits: number
  answeredIn: string
}

export function PanelFooter({
  cfg,
  res,
  busy,
  okCount,
  trCount,
  ocrCount,
  dictHits,
  answeredIn,
}: PanelFooterProps) {
  const enabledCount = (cfg?.translate ?? []).filter((p) => p.enabled).length

  const summary = res
    ? [
        trCount > 0 ? t('{ok}/{all} 译文', { ok: okCount, all: trCount }) : '',
        ocrCount > 0 ? t('{n} 识别', { n: ocrCount }) : '',
        dictHits > 0 ? t('{n} 词典', { n: dictHits }) : '',
        answeredIn && okCount > 0 ? t('已译为{lang}', { lang: answeredIn }) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : enabledCount > 0
      ? t('已启用 {n} 个翻译服务', { n: enabledCount })
      : t('尚未启用翻译服务')

  const focusHint = [accelLabel(cfg, 'focus'), t('聚焦输入')].filter(Boolean).join(' ')
  const elapsed =
    res && !res.partial && res.elapsedMs > 0
      ? res.elapsedMs < 1000
        ? `${res.elapsedMs}ms`
        : `${(res.elapsedMs / 1000).toFixed(1)}s`
      : ''

  return (
    <footer className="td-panel-footer" data-fit-chrome="true">
      <span className="td-panel-footer__summary">{summary}</span>
      <span className="td-spacer" />
      <span className="td-panel-footer__right">
        {busy ? (
          <span className="td-panel-footer__busy">
            <LoadingDots size="sm" label={busy} />
            <span>{busy}</span>
          </span>
        ) : res ? (
          elapsed ? <time className="td-panel-footer__time">{elapsed}</time> : null
        ) : (
          focusHint && <span className="td-panel-footer__hint">{focusHint}</span>
        )}
      </span>
    </footer>
  )
}
