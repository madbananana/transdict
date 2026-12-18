import { useEffect, useState } from 'react'
import { Button, Icon, Modal } from '../../../components'
import {
  Service,
  SettingsService,
  isMac,
  isWindows,
  safeCall,
  type Config,
  type UpdateReport,
} from '../../../services/api'
import { t } from '../../../services/i18n'
import { ProviderField } from '../components/ProviderForm'
import { SettingsGlyph } from '../components/SettingsGlyph'
import type { RunAction, SetStatus } from '../types'

export function AboutPage({
  cfg,
  run,
  setStatus,
}: {
  cfg: Config
  run: RunAction
  setStatus: SetStatus
}) {
  const [version, setVersion] = useState('')
  const [ackOpen, setAckOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [update, setUpdate] = useState<UpdateReport | null>(null)
  const [checkNote, setCheckNote] = useState('')

  useEffect(() => {
    let live = true
    void safeCall(SettingsService.Version()).then((v) => {
      if (live) setVersion(v ?? '')
    })
    return () => {
      live = false
    }
  }, [])

  const patch = (change: Partial<Config>) =>
    run(t('保存…'), async () => {
      const fresh = await SettingsService.Get()
      await SettingsService.Save({ ...fresh, ...change } as Config)
    })

  const checkUpdates = () => {
    setChecking(true)
    setCheckNote(t('检查更新…'))
    setStatus(t('检查更新…'), 'info')
    void safeCall(Service.CheckUpdate(), (err) => {
      setCheckNote(err)
      setStatus(err, 'error')
    })
      .then((r) => {
        if (!r) return
        setUpdate(r.version ? r : null)
        const msg = r.version
          ? t('发现新版本 {v}（当前 {c}）', { v: r.version, c: r.current })
          : t('已是最新版本 {v}', { v: r.current ?? '' })
        setCheckNote(msg)
        setStatus(msg, r.version ? 'info' : 'success')
        if (r.version) void safeCall(Service.OpenUpdateWindow())
      })
      .finally(() => setChecking(false))
  }

  const ignoreUpdate = () => {
    if (!update) return
    const v = update.version
    setUpdate(null)
    run(
      t('保存…'),
      async () => {
        const fresh = await SettingsService.Get()
        await SettingsService.Save({ ...fresh, skippedUpdate: v } as Config)
      },
      () => ({ tone: 'info', text: t('已忽略 {v} 的自动提示', { v }) }),
    )
  }

  const platform = isMac ? 'macOS' : isWindows ? 'Windows' : 'Linux'

  return (
    <div className="td-settings-stack" data-section-id="about-app">
      <section className="td-settings-card td-about-hero-card">
        <div className="td-about-hero">
          <img
            className="td-about-hero__icon"
            src="/appicon.png"
            alt="Transdict"
            width={72}
            height={72}
          />
          <div className="td-about-hero__info">
            <h2 className="td-about-hero__name">Transdict</h2>
            <p className="td-about-hero__tagline">
              {t('划词翻译、词典与截图 OCR，常驻菜单栏')}
            </p>
            <div className="td-about-hero__meta">
              {version && (
                <span className="td-badge td-badge--accent">
                  {t('版本 {v}', { v: version })}
                </span>
              )}
              <span className="td-badge">{platform}</span>
            </div>
          </div>
          <div className="td-about-hero__cta">
            <Button variant="primary" disabled={checking} onClick={checkUpdates}>
              <Icon name="refresh" size={14} />
              {checking ? t('检查更新…') : t('检查更新')}
            </Button>
          </div>
        </div>
        {checkNote && <p className="td-about-hero__status">{checkNote}</p>}
      </section>

      <section className="td-settings-card">
        <div className="td-settings-card__header">
          <h2 className="td-settings-card__title">{t('更新')}</h2>
        </div>
        <div className="td-settings-card__body">
          <label className="td-toggle-row">
            <span className="td-toggle-row__lead">
              <SettingsGlyph name="refresh" />
              <span className="td-toggle-row__text">
                <strong>{t('自动检查应用更新')}</strong>
                <span>
                  {t('启动时和运行期间定时检查；发现新版本时询问是否安装，也可忽略该版本。')}
                </span>
              </span>
            </span>
            <input
              type="checkbox"
              className="td-switch"
              checked={!!cfg.autoUpdate}
              aria-label={t('自动检查应用更新')}
              onChange={(e) => patch({ autoUpdate: e.target.checked })}
            />
          </label>

          <label className="td-toggle-row">
            <span className="td-toggle-row__lead">
              <SettingsGlyph name="refresh" />
              <span className="td-toggle-row__text">
                <strong>{t('包括 Beta 版本')}</strong>
                <span>{t('抢先体验新功能，但可能不稳定')}</span>
              </span>
            </span>
            <input
              type="checkbox"
              className="td-switch"
              checked={!!cfg.includeBeta}
              aria-label={t('包括 Beta 版本')}
              onChange={(e) => patch({ includeBeta: e.target.checked })}
            />
          </label>

          <ProviderField
            field={{
              key: 'updateURL',
              label: t('更新源地址'),
              secret: false,
              required: false,
              placeholder: 'https://api.github.com/repos/madbananana/transdict/releases',
            }}
            value={cfg.updateURL ?? ''}
            run={run}
            setStatus={setStatus}
            icon="refresh"
            onSave={(v) => patch({ updateURL: v })}
          />
          <p className="td-settings-note">
            {t('一个 JSON 文档，写明最新版本号与下载地址；GitHub 的 Releases API 直接可用。')}
          </p>

          {update && (
            <div className="td-action-bar">
              <Button
                size="sm"
                variant="primary"
                onClick={() => void safeCall(Service.OpenUpdateWindow())}
              >
                {t('查看更新')}
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  void safeCall(Service.OpenUpdatePage(), (err) => setStatus(err, 'error'))
                }
              >
                {t('打开发布页')}
              </Button>
              <Button size="sm" variant="ghost" onClick={ignoreUpdate}>
                {t('忽略此版本')}
              </Button>
            </div>
          )}

          {cfg.skippedUpdate && (
            <div className="td-callout td-callout--info">
              <span>{t('已忽略 {v} 的自动更新提示', { v: cfg.skippedUpdate })}</span>
              <Button size="sm" variant="ghost" onClick={() => patch({ skippedUpdate: '' })}>
                {t('取消忽略')}
              </Button>
            </div>
          )}

          {isMac && (
            <p className="td-settings-note">
              {t('自动更新会替换当前应用；未签名版本可能需要重新授予录屏与辅助功能权限。')}
            </p>
          )}
        </div>
      </section>

      <section className="td-settings-card">
        <div className="td-about-links">
          <button
            type="button"
            className="td-about-link"
            onClick={() =>
              void safeCall(Service.OpenProjectPage(), (err) => setStatus(err, 'error'))
            }
          >
            <span className="td-about-link__icon">
              <Icon name="star" size={15} />
            </span>
            <span className="td-about-link__text">
              <strong>{t('GitHub 项目主页')}</strong>
              <span>{t('源码、问题反馈与版本发布')}</span>
            </span>
            <Icon name="externalLink" size={14} className="td-about-link__chev" />
          </button>

          <button
            type="button"
            className="td-about-link"
            onClick={() =>
              void safeCall(Service.OpenContributorsPage(), (err) => setStatus(err, 'error'))
            }
          >
            <span className="td-about-link__icon">
              <Icon name="sparkles" size={15} />
            </span>
            <span className="td-about-link__text">
              <strong>{t('贡献者')}</strong>
              <span>{t('参与改进 Transdict 的人')}</span>
            </span>
            <Icon name="externalLink" size={14} className="td-about-link__chev" />
          </button>

          <button type="button" className="td-about-link" onClick={() => setAckOpen(true)}>
            <span className="td-about-link__icon">
              <Icon name="checkCircle" size={15} />
            </span>
            <span className="td-about-link__text">
              <strong>{t('开源致谢')}</strong>
              <span>{t('使用的开源项目与系统框架')}</span>
            </span>
            <Icon name="chevronRight" size={14} className="td-about-link__chev" />
          </button>
        </div>
      </section>

      <p className="td-about-copyright">Copyright © 2026 Transdict. All rights reserved.</p>

      <Modal
        open={ackOpen}
        onClose={() => setAckOpen(false)}
        title={t('开源致谢')}
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setAckOpen(false)}>
            {t('好')}
          </Button>
        }
      >
        <div className="td-ack-body">
          <p className="td-settings-note">{t('Transdict 建立在下面这些项目与框架之上：')}</p>
          <ul className="td-ack-list">
            <li>
              <strong>Wails</strong>
              <span>{t('桌面外壳与窗口管理')}</span>
            </li>
            <li>
              <strong>React</strong>
              <span>{t('界面')}</span>
            </li>
            <li>
              <strong>Apple Vision / NaturalLanguage</strong>
              <span>{t('macOS 上的 OCR 与语言识别')}</span>
            </li>
            <li>
              <strong>Google、有道、百度、腾讯、必应、OpenAI 等</strong>
              <span>{t('翻译、词典与朗读服务')}</span>
            </li>
          </ul>
          <p className="td-settings-note">{t('翻译、词典与朗读的结果由你启用的服务提供。')}</p>
        </div>
      </Modal>
    </div>
  )
}
