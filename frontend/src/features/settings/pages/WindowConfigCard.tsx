import { useEffect, useState } from 'react'
import { Button, ServiceBadge } from '../../../components'
import { SettingsService, safeCall, type Config, type Label, type Provider } from '../../../services/api'
import { t } from '../../../services/i18n'
import { SettingsGlyph } from '../components/SettingsGlyph'
import { listOf, orderProviders, type RunAction, type SetStatus } from '../types'

export function WindowConfigCard({
  cfg,
  context,
  name,
  run,
  setStatus,
}: {
  cfg: Config
  context: string
  name: string
  run: RunAction
  setStatus: SetStatus
}) {
  const [stages, setStages] = useState<Label[] | null>(null)

  useEffect(() => {
    let live = true
    setStages(null)
    void safeCall(SettingsService.CategoriesFor(context)).then((ts) => {
      if (live) setStages(ts ?? [])
    })
    return () => {
      live = false
    }
  }, [context])

  const selected = cfg.selections?.[context] ?? []
  const role = context === 'main' ? 'main' : ''
  const winOpts = (role && cfg.windowConfig?.[role]) || { input: true, langBar: true }

  const explicit = selected.length > 0
  const stageList = stages ?? []
  const enabledIds = (key: string) =>
    listOf(cfg, key)
      .filter((p) => p.enabled)
      .map((p) => p.id)
  const contextIds = stageList.flatMap((s) => enabledIds(s.key))

  const running = stageList.reduce((n, s) => {
    const ids = enabledIds(s.key)
    const picked = selected.filter((id) => ids.includes(id))
    return n + (explicit && picked.length > 0 ? picked.length : ids.length)
  }, 0)

  const toggle = (stageKey: string, p: Provider) => {
    if (!p.enabled) {
      setStatus(t('{name} 已停用，请先在「服务」页启用。', { name: p.label }), 'warning')
      return
    }
    const stageIds = enabledIds(stageKey)
    const stagePicked = selected.filter((id) => stageIds.includes(id))
    let next: string[]
    if (!explicit) {
      next = contextIds.filter((id) => id !== p.id)
    } else if (stagePicked.length === 0) {
      next = [...selected, ...stageIds.filter((id) => id !== p.id)]
      if (next.length === selected.length) {
        setStatus(t('每个阶段至少保留一个服务；要完全停用请到「服务」页。'), 'warning')
        return
      }
    } else if (selected.includes(p.id)) {
      if (stagePicked.length === 1) {
        setStatus(t('每个阶段至少保留一个服务；要完全停用请到「服务」页。'), 'warning')
        return
      }
      next = selected.filter((id) => id !== p.id)
    } else {
      next = [...selected, p.id]
    }
    run(t('保存…'), () => SettingsService.SetSelection(context, next))
  }

  return (
    <div className="td-svc-detail-card">
      <div className="td-svc-detail-card__head">
        <div className="td-svc-detail-card__titles">
          <h3 className="td-svc-detail-card__name">{t('窗口配置')}</h3>
          <span className="td-svc-detail-card__sub">{name}</span>
        </div>
        {explicit && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run(t('恢复…'), () => SettingsService.SetSelection(context, []))}
          >
            {t('改为全部启用')}
          </Button>
        )}
      </div>

      <div className="td-svc-detail-card__body">
        <p className="td-settings-note">
          {explicit
            ? t('本窗口运行 {n} 个服务，按勾选顺序显示。', { n: running })
            : t('本窗口运行全部 {n} 个已启用服务；点掉一项即可排除它。', { n: running })}
          {context === 'silentOcr' && t(' 静默截图 OCR 只复制文字，不显示结果。')}
        </p>

        {role && (
          <div className="td-wincfg-switches">
            <label className="td-toggle-row">
              <span className="td-toggle-row__lead">
                <SettingsGlyph name="input" />
                <span className="td-toggle-row__text">
                  <strong>{t('显示文本输入框')}</strong>
                  <span>{t('窗口上方显示可编辑的原文，Enter 重新查询')}</span>
                </span>
              </span>
              <input
                type="checkbox"
                className="td-switch"
                checked={winOpts.input}
                aria-label={t('显示文本输入框')}
                onChange={(e) =>
                  run(t('保存…'), () =>
                    SettingsService.SetWindowOption(role, 'input', e.target.checked),
                  )
                }
              />
            </label>

            <label className="td-toggle-row">
              <span className="td-toggle-row__lead">
                <SettingsGlyph name="globe" />
                <span className="td-toggle-row__text">
                  <strong>{t('显示语言选择栏')}</strong>
                  <span>{t('标题栏显示译文语言，可直接切换')}</span>
                </span>
              </span>
              <input
                type="checkbox"
                className="td-switch"
                checked={winOpts.langBar}
                aria-label={t('显示语言选择栏')}
                onChange={(e) =>
                  run(t('保存…'), () =>
                    SettingsService.SetWindowOption(role, 'langBar', e.target.checked),
                  )
                }
              />
            </label>
          </div>
        )}

        {stages === null && <p className="td-settings-note">{t('载入该窗口的服务清单…')}</p>}

        {stageList.map((stage) => {
          const stageIds = enabledIds(stage.key)
          const stagePicked = selected.filter((id) => stageIds.includes(id))
          const autoStage = explicit && stagePicked.length === 0
          const providers = orderProviders(listOf(cfg, stage.key), selected)

          return (
            <div className="td-wincfg-stage" key={stage.key}>
              <div className="td-wincfg-stage__head">
                <h4>{stage.name}</h4>
                {autoStage && <span className="td-badge td-badge--accent">{t('全部')}</span>}
              </div>
              <div className="td-wincfg-chips">
                {providers.map((p) => {
                  const on = p.enabled && (!explicit || autoStage || selected.includes(p.id))
                  return (
                    <button
                      type="button"
                      key={p.id}
                      className={`td-chip${on ? ' is-active' : ''}${p.enabled ? '' : ' is-disabled'}`}
                      onClick={() => toggle(stage.key, p)}
                      title={p.enabled ? p.label : t('{name}（已停用）', { name: p.label })}
                    >
                      <ServiceBadge kind={p.kind} label={p.label} size="sm" />
                      <span>{p.label}</span>
                    </button>
                  )
                })}
                {providers.length === 0 && (
                  <span className="td-settings-note">
                    {t('还没有 {stage} 服务', { stage: stage.name })}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
