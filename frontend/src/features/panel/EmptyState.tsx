// Welcoming EmptyState replacing the legacy blank div:
// - When 0 services are enabled: clear zero-config onboarding card with CTA.
// - Otherwise: crisp quick-start shortcut hints + clickable recent/favorite pills.
import { useEffect, useState } from 'react'
import { Button, Icon } from '../../components'
import { Service, accelLabel, safeCall, type Config, type HistoryEntry } from '../../services/api'
import { t } from '../../services/i18n'

export interface EmptyStateProps {
  cfg: Config | null
  onPickQuery: (text: string) => void
  onOpenSettings: () => void
}

function dedupeRecent(entries: HistoryEntry[] | null | undefined): HistoryEntry[] {
  if (!entries || entries.length === 0) return []
  const seen = new Set<string>()
  const out: HistoryEntry[] = []
  for (const item of entries) {
    const key = (item.source ?? '').trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= 6) break
  }
  return out
}

export function EmptyState({ cfg, onPickQuery, onOpenSettings }: EmptyStateProps) {
  const [recent, setRecent] = useState<HistoryEntry[]>([])

  const enabledServices =
    (cfg?.translate ?? []).filter((p) => p.enabled).length +
    (cfg?.dict ?? []).filter((p) => p.enabled).length
  const needsSetup = cfg !== null && enabledServices === 0

  useEffect(() => {
    if (needsSetup) return
    let alive = true
    void safeCall(Service.History('', false, '', 6)).then((rows) => {
      if (alive) setRecent(dedupeRecent(rows))
    })
    return () => {
      alive = false
    }
  }, [needsSetup])

  if (needsSetup) {
    return (
      <div className="td-panel-empty">
        <div className="td-empty-card td-empty-card--setup">
          <div className="td-empty__icon" aria-hidden="true">
            <Icon name="sliders" size={20} />
          </div>
          <h2 className="td-empty__title">{t('尚未启用翻译服务')}</h2>
          <p className="td-empty__desc">
            {t('前往设置启用内置、免费或 AI 翻译服务即可开始使用。')}
          </p>
          <Button variant="primary" onClick={onOpenSettings}>
            <Icon name="settings" size={14} />
            <span>{t('去配置服务')}</span>
          </Button>
        </div>
      </div>
    )
  }

  const hints = [
    { key: accelLabel(cfg, 'focus'), label: t('聚焦输入') },
    { key: accelLabel(cfg, 'toggle'), label: t('交换语言') },
    { key: accelLabel(cfg, 'pin'), label: t('钉住窗口') },
  ].filter((h) => Boolean(h.key))

  return (
    <div className="td-panel-empty">
      <div className="td-empty-card">
        <div className="td-empty-card__hero">
          <span className="td-empty-card__mark" aria-hidden="true">
            <Icon name="translate" size={18} />
          </span>
          <div className="td-empty-card__copy">
            <h2 className="td-empty-card__title">{t('输入文字开始查词或翻译')}</h2>
            <p className="td-empty-card__subtitle">
              {t('按 Enter 翻译，或使用截图、划词、剪贴板快捷入口')}
            </p>
          </div>
        </div>

        {hints.length > 0 && (
          <div className="td-empty-hints" aria-label={t('快捷键')}>
            {hints.map((h) => (
              <span className="td-empty-hint" key={h.label}>
                <kbd className="td-kbd">{h.key}</kbd>
                <span>{h.label}</span>
              </span>
            ))}
          </div>
        )}

        {recent.length > 0 && (
          <div className="td-empty-recent">
            <div className="td-empty-recent__label">{t('最近查询')}</div>
            <div className="td-empty-recent__pills">
              {recent.map((item) => (
                <button
                  key={item.id || item.source}
                  type="button"
                  className="td-chip td-recent-pill"
                  title={item.source}
                  onClick={() => onPickQuery(item.source)}
                >
                  {item.favorite && (
                    <Icon name="starFilled" size={11} className="td-recent-pill__star" />
                  )}
                  <span className="td-recent-pill__text">{item.source}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
