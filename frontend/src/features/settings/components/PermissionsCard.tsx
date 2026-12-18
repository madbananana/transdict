import { useEffect, useState } from 'react'
import { Button } from '../../../components'
import { Service, safeCall, type PermissionState } from '../../../services/api'
import { t } from '../../../services/i18n'
import { SettingsGlyph, type GlyphName } from './SettingsGlyph'

export function PermissionsCard() {
  const [state, setState] = useState<PermissionState | null>(null)

  useEffect(() => {
    let live = true
    const load = () => {
      void safeCall(Service.Permissions()).then((next) => {
        if (live && next) setState(next)
      })
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      live = false
      window.removeEventListener('focus', load)
    }
  }, [])

  const request = (kind: 'screen' | 'access') => {
    void safeCall(Service.RequestPermission(kind)).then((next) => {
      if (next) setState(next)
    })
  }

  const row = (
    name: string,
    ok: boolean | undefined,
    pane: string,
    icon: GlyphName,
    kind: 'screen' | 'access',
  ) => (
    <div className="td-settings-row td-perm-row" key={pane}>
      <div className="td-settings-row__info">
        <SettingsGlyph name={icon} />
        <span className="td-settings-row__label">{name}</span>
        <span
          className={`td-badge ${
            ok === true ? 'td-badge--success' : ok === false ? 'td-badge--danger' : ''
          }`}
        >
          {ok ? t('已授权') : t('未授权')}
        </span>
      </div>
      <div className="td-settings-row__controls">
        {ok === false && (
          <Button size="sm" onClick={() => request(kind)}>
            {t('请求权限')}
          </Button>
        )}
        <Button size="sm" onClick={() => void safeCall(Service.OpenPermission(pane))}>
          {t('打开系统设置')}
        </Button>
      </div>
    </div>
  )

  return (
    <section className="td-settings-card" data-section-id="privacy-permissions">
      <div className="td-settings-card__header">
        <h2 className="td-settings-card__title">{t('权限')}</h2>
      </div>
      <div className="td-settings-card__body">
        {row(t('屏幕录制'), state?.screenRecording, 'screen', 'window', 'screen')}
        {row(t('辅助功能'), state?.accessibility, 'access', 'select', 'access')}
        <div className="td-settings-card__foot">
          <p className="td-settings-note">
            {t(
              '先点「请求权限」让系统登记 Transdict；如果列表里仍然没有，点「打开系统设置」，用 + 添加 /Applications/Transdict.app。改完需要重启 Transdict 才生效。',
            )}
          </p>
          {state && (!state.screenRecording || !state.accessibility) && (
            <Button size="sm" variant="primary" onClick={() => void safeCall(Service.Restart())}>
              {t('重启 Transdict')}
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
