// Failed OCR provider status list with per-provider retry actions.
import { Button, Icon } from '../../components'
import { Service, safeCall, type OCROutcome } from '../../services/api'
import { t } from '../../services/i18n'

export interface OCRListProps {
  items: OCROutcome[]
  disabled: boolean
  notice?: (msg: string) => void
}

export function OCRList({ items, disabled, notice }: OCRListProps) {
  // Only report OCR rows when at least one provider failed.
  if (!items.some((o) => !!o.error)) return null
  return (
    <section className="td-result-card td-result-card--ocr">
      <header className="td-result-card__header td-result-card__header--static">
        <span className="td-status-icon td-status-icon--danger">
          <Icon name="alertCircle" size={14} />
        </span>
        <span className="td-result-card__name">{t('识别服务')}</span>
      </header>
      <div className="td-result-card__body td-ocr-list">
        {items.map((o) => (
          <div className="td-ocr-row" key={o.provider}>
            <span className={`td-ocr-row__dot${o.error ? ' is-error' : ''}`} aria-hidden="true" />
            <span className="td-ocr-row__label">{o.label}</span>
            <time className="td-result-card__time">{o.elapsedMs}ms</time>
            <span className="td-spacer" />
            {o.error && <span className="td-ocr-row__error">{o.error}</span>}
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => void safeCall(Service.RetryOCR(o.provider), (msg) => notice?.(msg))}
            >
              {t('重试')}
            </Button>
          </div>
        ))}
      </div>
    </section>
  )
}
