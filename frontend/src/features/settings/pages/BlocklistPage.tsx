import { useEffect, useState } from 'react'
import { Button, Icon, IconButton } from '../../../components'
import {
  Service,
  SettingsService,
  isMac,
  isWindows,
  safeCall,
  type Config,
} from '../../../services/api'
import { t } from '../../../services/i18n'
import type { RunAction, SetStatus } from '../types'

export function BlocklistPage({
  cfg,
  run,
  setStatus,
}: {
  cfg: Config
  run: RunAction
  setStatus: SetStatus
}) {
  const [selected, setSelected] = useState('')
  const [icons, setIcons] = useState<Record<string, string>>({})
  const list = cfg.blocklist ?? []

  useEffect(() => {
    let live = true
    for (const app of list) {
      if (icons[app.bundleID] !== undefined) continue
      void safeCall(Service.AppIcon(app.bundleID)).then((url) => {
        if (live) setIcons((prev) => ({ ...prev, [app.bundleID]: url ?? '' }))
      })
    }
    return () => {
      live = false
    }
  }, [list, icons])

  const patch = (change: Partial<Config>) =>
    run(t('保存…'), async () => {
      const fresh = await SettingsService.Get()
      await SettingsService.Save({ ...fresh, ...change } as Config)
    })

  if (!isMac && !isWindows) {
    return (
      <div className="td-settings-stack" data-section-id="blocklist-apps">
        <section className="td-settings-card">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('禁止名单')}</h2>
          </div>
          <div className="td-settings-card__body">
            <p className="td-settings-note">
              {t('禁止名单只影响鼠标划词，当前平台没有自动划词。')}
            </p>
          </div>
        </section>
      </div>
    )
  }

  const add = () => {
    void safeCall(Service.PickBlockedApp(), (err) => setStatus(err, 'error')).then((app) => {
      if (!app?.bundleID) return
      if (list.some((a) => a.bundleID === app.bundleID)) return
      patch({ blocklist: [...list, app] })
    })
  }

  const remove = (bundleID: string) => {
    if (!bundleID) return
    if (selected === bundleID) setSelected('')
    patch({ blocklist: list.filter((a) => a.bundleID !== bundleID) })
  }

  return (
    <div className="td-settings-stack" data-section-id="blocklist-apps">
      <section className="td-settings-card">
        <div className="td-settings-card__header td-fav-card__header">
          <h2 className="td-settings-card__title">{t('禁止名单')}</h2>
          <div className="td-fav-card__actions">
            <Button size="sm" onClick={add}>
              <Icon name="plus" size={13} />
              {t('添加')}
            </Button>
            <IconButton
              size="sm"
              danger
              label={t('移除')}
              disabled={!selected}
              onClick={() => remove(selected)}
            >
              <Icon name="trash" size={14} />
            </IconButton>
          </div>
        </div>

        <div className="td-blocklist" role="listbox" aria-label={t('禁止名单')}>
          {list.length === 0 ? (
            <div className="td-empty">
              <span className="td-empty__icon">
                <Icon name="ban" size={18} />
              </span>
              <p className="td-empty__desc">
                {t('名单为空：所有应用都会触发自动划词。')}
              </p>
            </div>
          ) : (
            list.map((app) => {
              const name = app.name || app.bundleID
              const isSelected = selected === app.bundleID
              return (
                <div
                  key={app.bundleID}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={0}
                  className={`td-blocklist__row${isSelected ? ' is-selected' : ''}`}
                  onClick={(e) => {
                    e.currentTarget.focus()
                    setSelected(app.bundleID)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelected(app.bundleID)
                    }
                  }}
                >
                  {icons[app.bundleID] ? (
                    <img className="td-blocklist__appicon" src={icons[app.bundleID]} alt="" />
                  ) : (
                    <span className="td-blocklist__monogram" aria-hidden="true">
                      {(name.trim()[0] ?? '?').toUpperCase()}
                    </span>
                  )}
                  <div className="td-blocklist__info">
                    <span className="td-blocklist__name">{name}</span>
                    {app.name && app.bundleID && app.name !== app.bundleID && (
                      <span className="td-blocklist__id">{app.bundleID}</span>
                    )}
                  </div>
                  <IconButton
                    size="sm"
                    danger
                    label={t('移除')}
                    onClick={(e) => {
                      e.stopPropagation()
                      remove(app.bundleID)
                    }}
                  >
                    <Icon name="trash" size={13} />
                  </IconButton>
                </div>
              )
            })
          )}
        </div>
      </section>
    </div>
  )
}
