import { useEffect, useState } from 'react'
import { Button } from '../../../components'
import {
  SettingsService,
  isMac,
  isWindows,
  langOption,
  pickableLangs,
  safeCall,
  type Config,
  type Lang,
} from '../../../services/api'
import { t } from '../../../services/i18n'
import { applyFontSize } from '../../../services/theme'
import { SettingsGlyph, type GlyphName } from '../components/SettingsGlyph'
import type { RunAction } from '../types'

export function GeneralPage({
  cfg,
  run,
  visibleSections,
}: {
  cfg: Config
  run: RunAction
  visibleSections?: Set<string> | null
}) {
  const [langs, setLangs] = useState<Lang[]>([])
  const [hideWarn, setHideWarn] = useState(false)
  const [hideRefuse, setHideRefuse] = useState(false)

  useEffect(() => {
    let live = true
    void safeCall(SettingsService.Languages()).then((ls) => {
      if (live) setLangs(ls ?? [])
    })
    return () => {
      live = false
    }
  }, [])

  const show = (id: string) => !visibleSections || visibleSections.has(id)

  const patch = (change: Partial<Config>) => {
    if (change.resultFont) applyFontSize(change.resultFont)
    run(t('保存…'), async () => {
      const fresh = await SettingsService.Get()
      await SettingsService.Save({ ...fresh, ...change } as Config)
    })
  }

  const pickable = pickableLangs(langs)
  const langNameOf = (code: string) => pickable.find((l) => l.code === code)?.name ?? code

  const pickPair = (which: 'firstLang' | 'secondLang', next: string) => {
    const first = cfg.firstLang || 'en'
    const second = cfg.secondLang || 'zh-CN'
    const mine = which === 'firstLang' ? first : second
    const other = which === 'firstLang' ? 'secondLang' : 'firstLang'
    const otherNow = which === 'firstLang' ? second : first
    if (next === otherNow) {
      const msg = t('第一语言不能与第二语言相同（{lang}）。{field}已被替换为{kept}。', {
        lang: langNameOf(next),
        field: which === 'firstLang' ? t('第二语言') : t('第一语言'),
        kept: langNameOf(mine),
      })
      run(
        t('保存…'),
        async () => {
          const fresh = await SettingsService.Get()
          await SettingsService.Save({ ...fresh, [which]: next, [other]: mine } as Config)
        },
        () => ({ tone: 'info', text: msg }),
      )
      return
    }
    patch({ [which]: next } as Partial<Config>)
  }

  const toggle = (key: keyof Config, name: string, note: string, icon?: GlyphName) => (
    <label className="td-toggle-row" key={String(key)}>
      <span className="td-toggle-row__lead">
        {icon && <SettingsGlyph name={icon} />}
        <span className="td-toggle-row__text">
          <strong>{name}</strong>
          <span>{note}</span>
        </span>
      </span>
      <input
        type="checkbox"
        className="td-switch"
        checked={!!cfg[key]}
        aria-label={name}
        onChange={(e) => patch({ [key]: e.target.checked } as Partial<Config>)}
      />
    </label>
  )

  const themes = [
    { key: 'auto', name: t('跟随系统') },
    { key: 'light', name: t('浅色模式') },
    { key: 'dark', name: t('深色模式') },
  ]
  const readAloud = [
    { key: 'off', name: t('不自动朗读') },
    { key: 'source', name: t('自动朗读原文') },
    { key: 'target', name: t('自动朗读译文') },
  ]
  const englishVoices = [
    { key: 'us', name: t('美式发音') },
    { key: 'uk', name: t('英式发音') },
  ]
  const uiLangs = [
    { key: 'zh-CN', name: t('简体中文') },
    { key: 'en', name: 'English' },
  ]
  const fontLabels: Record<string, string> = {
    '1': t('小'),
    '2': t('较小'),
    '3': t('中'),
    '4': t('较大'),
    '5': t('大'),
  }

  return (
    <div className="td-settings-stack">
      {show('general-languages') && (
        <section className="td-settings-card" data-section-id="general-languages">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('查询语言')}</h2>
          </div>
          <div className="td-settings-card__body">
            <div className="td-field-grid td-field-grid--2">
              <label className="td-field">
                <span className="td-field__label">{t('原文语言')}</span>
                <select
                  className="td-select"
                  value={cfg.sourceLang ?? 'auto'}
                  onChange={(e) => patch({ sourceLang: e.target.value })}
                >
                  <option value="auto">{t('自动检测')}</option>
                  {pickable.map((l) => (
                    <option key={l.code} value={l.code}>
                      {langOption(l.code, l.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="td-field">
                <span className="td-field__label">{t('译文语言')}</span>
                <select
                  className="td-select"
                  value={cfg.targetLang ?? 'auto'}
                  onChange={(e) => patch({ targetLang: e.target.value })}
                >
                  <option value="auto">{t('自动选择')}</option>
                  {pickable.map((l) => (
                    <option key={l.code} value={l.code}>
                      {langOption(l.code, l.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="td-field">
                <span className="td-field__label">{t('第一语言')}</span>
                <select
                  className="td-select"
                  value={cfg.firstLang ?? ''}
                  onChange={(e) => pickPair('firstLang', e.target.value)}
                >
                  {pickable.map((l) => (
                    <option key={l.code} value={l.code}>
                      {langOption(l.code, l.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="td-field">
                <span className="td-field__label">{t('第二语言')}</span>
                <select
                  className="td-select"
                  value={cfg.secondLang ?? ''}
                  onChange={(e) => pickPair('secondLang', e.target.value)}
                >
                  {pickable.map((l) => (
                    <option key={l.code} value={l.code}>
                      {langOption(l.code, l.name)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="td-field">
              <span className="td-field__label">{t('语种识别')}</span>
              <select
                className="td-select"
                value={cfg.detectOptimize ?? 'none'}
                onChange={(e) => patch({ detectOptimize: e.target.value })}
              >
                <option value="none">{t('仅使用系统语种识别')}</option>
                <option value="google">{t('使用 Google 语种识别进行优化')}</option>
                <option value="baidu">{t('使用百度语种识别进行优化')}</option>
              </select>
            </label>

            <p className="td-settings-note">
              {t('短语难以判断语种时，优先认作这两种语言；「自动选择」译文也在这两者之间换算。')}
            </p>
            <p className="td-settings-note">
              {t('选择 Google 或百度后，识别会先请该服务读一小段文字；服务不可用时仍回到系统识别。')}
            </p>
          </div>
        </section>
      )}

      {show('general-input') && (
        <section className="td-settings-card" data-section-id="general-input">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('输入框')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'clearInputOnQuery',
              t('输入翻译时，清空查询内容'),
              t('按快捷键打开输入窗口时，从空白输入框开始'),
              'input',
            )}
            {toggle(
              'keepLastOnNoSelection',
              t('划词翻译未选中文本时，保留上次结果'),
              t('没有选中文字时不显示错误，窗口保持上一次的结果'),
              'input',
            )}
            {toggle(
              'selectTextOnOpen',
              t('打开窗口时自动选中查询文本'),
              t('窗口打开时选中输入框里的文字，直接输入即可替换'),
              'select',
            )}
          </div>
        </section>
      )}

      {show('general-auto-query') && (
        <section className="td-settings-card" data-section-id="general-auto-query">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('自动查询')}</h2>
          </div>
          <div className="td-settings-card__body">
            {(isMac || isWindows) &&
              toggle(
                'mouseSelect',
                t('划词后自动查询'),
                t('选中文字即翻译，无需按快捷键'),
                'cursor',
              )}
            {toggle(
              'autoQueryOCR',
              t('图片 OCR 后自动查询'),
              t('关闭后截图只显示识别出的文字，再由「全部重新查询」翻译'),
              'bolt',
            )}
            {toggle(
              'autoQueryPaste',
              t('粘贴后自动查询'),
              t('粘贴完成后立即翻译，不必按 Enter'),
              'bolt',
            )}
            {toggle(
              'autoQueryTyping',
              t('输入时自动查询'),
              t('停止输入片刻后自动翻译'),
              'bolt',
            )}
            {toggle(
              'autoPronounceWord',
              t('查询英语单词后自动播放发音'),
              t('查询单个英语单词时自动朗读原文，不必点喇叭'),
              'speaker',
            )}
            <div className="td-field-grid td-field-grid--2 td-field-grid--spaced">
              <label className="td-field">
                <span className="td-field__label">{t('英语发音')}</span>
                <select
                  className="td-select"
                  value={cfg.pronunciation ?? 'us'}
                  onChange={(e) => patch({ pronunciation: e.target.value })}
                >
                  {englishVoices.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="td-field">
                <span className="td-field__label">{t('自动朗读')}</span>
                <select
                  className="td-select"
                  value={cfg.ttsAuto ?? 'off'}
                  onChange={(e) => patch({ ttsAuto: e.target.value })}
                >
                  {readAloud.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </section>
      )}

      {show('general-auto-copy') && (
        <section className="td-settings-card" data-section-id="general-auto-copy">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('自动复制')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'autoCopySelect',
              t('自动复制划词文本'),
              t('划词查询时把选中的文字写入剪贴板'),
              'copy',
            )}
            {toggle(
              'autoCopyOCR',
              t('自动复制截图 OCR 结果'),
              t('截图翻译时把识别出的文字写入剪贴板'),
              'copy',
            )}
            {toggle(
              'autoCopy',
              t('自动复制第一个翻译结果'),
              t('结果一出现就把第一条译文写入剪贴板；静默截图 OCR 与翻译替换按各自的方式处理。'),
              'copy',
            )}
          </div>
        </section>
      )}

      {show('general-quick-actions') && (
        <section className="td-settings-card" data-section-id="general-quick-actions">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('快捷功能')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'showGoogleLink',
              t('显示 Google 快捷图标'),
              t('标题栏一键用 Google 搜索当前文本'),
              'link',
            )}
            {isMac &&
              toggle(
                'showAppleDictLink',
                t('显示苹果词典快捷图标'),
                t('标题栏一键在系统词典中查当前文本'),
                'link',
              )}
            {toggle(
              'showEudicLink',
              t('显示欧路词典快捷图标'),
              t('标题栏一键在欧路词典中查当前文本'),
              'link',
            )}
            {toggle(
              'showQuickActionButton',
              t('显示快捷设置图标'),
              t('标题栏显示快捷动作按钮：添加到收藏、文本改写与打开设置'),
              'link',
            )}
          </div>
        </section>
      )}

      {show('general-display') && (
        <section className="td-settings-card" data-section-id="general-display">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('显示')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'markdownRender',
              t('启用 Markdown 渲染'),
              t('AI 翻译结果将以 Markdown 格式呈现标题、列表与强调。点击单个结果旁的图标可临时切换。'),
              'font',
            )}
            {toggle(
              'hideSameLang',
              t('隐藏与原文相同的译文'),
              t('源语言与目标语言相同时不再重复显示'),
              'eye',
            )}
            <label className="td-slider-row">
              <span className="td-slider-row__lead">
                <SettingsGlyph name="font" />
                <span className="td-slider-row__label">{t('字体大小')}</span>
              </span>
              <input
                type="range"
                className="td-range"
                min={1}
                max={5}
                step={1}
                value={Number(cfg.resultFont || '1')}
                onChange={(e) => patch({ resultFont: e.target.value })}
              />
              <span className="td-slider-row__val">
                {fontLabels[cfg.resultFont || '1'] ?? t('中')}
              </span>
            </label>
            <p className="td-settings-note">
              {t('支持在翻译窗口通过快捷键 {mod} +/- 修改字体大小', {
                mod: isMac ? '⌘' : 'Ctrl',
              })}
            </p>
          </div>
        </section>
      )}

      {show('general-app') && (
        <section className="td-settings-card" data-section-id="general-app">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('应用设置')}</h2>
          </div>
          <div className="td-settings-card__body">
            <div className="td-field-grid td-field-grid--2">
              <label className="td-field">
                <span className="td-field__label">{t('显示语言')}</span>
                <select
                  className="td-select"
                  value={cfg.uiLang || 'zh-CN'}
                  onChange={(e) => patch({ uiLang: e.target.value })}
                >
                  {uiLangs.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="td-field">
                <span className="td-field__label">{t('主题')}</span>
                <select
                  className="td-select"
                  value={cfg.theme || 'auto'}
                  onChange={(e) => patch({ theme: e.target.value })}
                >
                  {themes.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {toggle(
              'loginItem',
              t('开机自启动'),
              isMac
                ? t('需要 macOS 13 以上，且应用已签名安装到 /Applications')
                : t('写入当前用户的启动项'),
              'power',
            )}

            <label className="td-toggle-row">
              <span className="td-toggle-row__lead">
                <SettingsGlyph name="power" />
                <span className="td-toggle-row__text">
                  <strong>{isMac ? t('隐藏菜单栏图标') : t('隐藏系统托盘图标')}</strong>
                  <span>
                    {isMac
                      ? t('菜单栏不再出现图标，只留快捷键与程序坞入口')
                      : t('托盘不再出现图标，只留快捷键与任务栏入口')}
                  </span>
                </span>
              </span>
              <input
                type="checkbox"
                className="td-switch"
                checked={!!cfg.hideMenuBarIcon}
                aria-label={isMac ? t('隐藏菜单栏图标') : t('隐藏系统托盘图标')}
                onChange={(e) => {
                  if (!e.target.checked) {
                    setHideRefuse(false)
                    setHideWarn(false)
                    patch({ hideMenuBarIcon: false })
                    return
                  }
                  const input = cfg.shortcuts?.input ?? []
                  const selection = cfg.shortcuts?.selection ?? []
                  if (input.length === 0 && selection.length === 0) {
                    setHideWarn(false)
                    setHideRefuse(true)
                    return
                  }
                  setHideWarn(true)
                }}
              />
            </label>

            {hideRefuse && (
              <div className="td-callout td-callout--warning">
                <span>
                  {t(
                    '检测到当前未设置输入翻译快捷键或划词翻译快捷键！请先设置快捷键再隐藏菜单栏图标。',
                  )}
                </span>
                <Button size="sm" variant="ghost" onClick={() => setHideRefuse(false)}>
                  {t('确定')}
                </Button>
              </div>
            )}

            {hideWarn && !cfg.hideMenuBarIcon && (
              <div className="td-callout td-callout--info">
                <span>
                  {t(
                    '如需恢复，请在查词窗口使用快捷键 {key} 打开设置页，然后取消【隐藏菜单栏图标】选项。',
                    { key: isMac ? '⌘,' : 'Ctrl+,' },
                  )}
                </span>
                <div className="td-callout__actions">
                  <Button size="sm" variant="ghost" onClick={() => setHideWarn(false)}>
                    {t('取消')}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setHideWarn(false)
                      patch({ hideMenuBarIcon: true })
                    }}
                  >
                    {t('确定')}
                  </Button>
                </div>
              </div>
            )}

            {toggle(
              'showInDock',
              isMac ? t('在程序坞中显示图标') : t('在任务栏中显示图标'),
              isMac
                ? t('关闭后只保留菜单栏入口，主窗口仍由快捷键唤起')
                : t('任务栏按钮属于窗口，改动在下次打开主窗口时生效'),
              'window',
            )}

            {toggle(
              'hideMainWindow',
              t('启动后隐藏主窗口'),
              t('只在菜单栏运行，用快捷键或菜单打开主窗口，下次启动生效'),
              'window',
            )}
          </div>
        </section>
      )}
    </div>
  )
}
