import { useEffect, useState } from 'react'
import { Button, ConfirmButton, Icon } from '../../../components'
import {
  Service,
  SettingsService,
  isMac,
  isWindows,
  pickableLangs,
  safeCall,
  type Config,
  type Lang,
} from '../../../services/api'
import { revealInFileManagerLabel, t } from '../../../services/i18n'
import { ProviderField } from '../components/ProviderForm'
import { SettingsGlyph, type GlyphName } from '../components/SettingsGlyph'
import type { RunAction, SetStatus } from '../types'

const defaultTimeouts = [0, 30, 60, 120, 300]

function timeoutChoices(current: number): number[] {
  return defaultTimeouts.includes(current)
    ? defaultTimeouts
    : [...defaultTimeouts, current].sort((a, b) => a - b)
}

export function AdvancedPage({
  cfg,
  run,
  setStatus,
  visibleSections,
}: {
  cfg: Config
  run: RunAction
  setStatus: SetStatus
  visibleSections?: Set<string> | null
}) {
  const [langs, setLangs] = useState<Lang[]>([])
  const [logDir, setLogDir] = useState('')
  const [dirBad, setDirBad] = useState(false)

  useEffect(() => {
    let live = true
    void safeCall(SettingsService.Languages()).then((ls) => {
      if (live) setLangs(ls ?? [])
    })
    void safeCall(SettingsService.LogFolder()).then((d) => {
      if (live) setLogDir(d ?? '')
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    const dir = (cfg.vocabularyDir ?? '').trim()
    if (!cfg.vocabularyNotebook || !dir) {
      setDirBad(false)
      return
    }
    let live = true
    void safeCall(SettingsService.VocabularyDirWritable(dir)).then((ok) => {
      if (live) setDirBad(ok === false)
    })
    return () => {
      live = false
    }
  }, [cfg.vocabularyNotebook, cfg.vocabularyDir])

  const show = (id: string) => !visibleSections || visibleSections.has(id)

  const patch = (change: Partial<Config>) =>
    run(t('保存…'), async () => {
      const fresh = await SettingsService.Get()
      await SettingsService.Save({ ...fresh, ...change } as Config)
    })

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

  const enabledTTS = (cfg.tts ?? []).filter((p) => p.enabled)
  const pickable = pickableLangs(langs)

  return (
    <div className="td-settings-stack">
      {show('advanced-general') && (
        <section className="td-settings-card" data-section-id="advanced-general">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('常规设置')}</h2>
          </div>
          <div className="td-settings-card__body">
            {enabledTTS.length > 0 && (
              <label className="td-field">
                <span className="td-field__label">
                  <SettingsGlyph name="speaker" />
                  <span>{t('默认 TTS 服务')}</span>
                </span>
                <select
                  className="td-select"
                  value={cfg.defaultTTS ?? ''}
                  onChange={(e) => patch({ defaultTTS: e.target.value })}
                >
                  {enabledTTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label || p.kind}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {toggle(
              'preferYoudaoWord',
              t('英语单词优先使用有道发音'),
              t('关闭后，英语单词发音将使用默认 TTS 服务'),
              'speaker',
            )}

            <label className="td-slider-row">
              <span className="td-slider-row__lead">
                <SettingsGlyph name="document" />
                <span className="td-slider-row__label">{t('检测古文的最小文本长度')}</span>
              </span>
              <input
                type="range"
                className="td-range"
                min={0}
                max={100}
                step={10}
                value={cfg.classicalMinLength ?? 20}
                onChange={(e) => patch({ classicalMinLength: Number(e.target.value) })}
              />
              <span className="td-slider-row__val">
                {(cfg.classicalMinLength ?? 20) === 0
                  ? t('关闭检测')
                  : t('{n} 字', { n: cfg.classicalMinLength ?? 20 })}
              </span>
            </label>
            <p className="td-settings-note">
              {t('文本达到该长度才判定是否为古文；设为 0 关闭古文检测。')}
            </p>
          </div>
        </section>
      )}

      {(isMac || isWindows) && show('advanced-mouse') && (
        <section className="td-settings-card" data-section-id="advanced-mouse">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('鼠标划词查询')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'autoShowQueryIcon',
              t('划词后自动显示查询图标'),
              t('在选区旁显示查询按钮，点击即可翻译'),
              'cursor',
            )}
            {cfg.autoShowQueryIcon && (
              <>
                <label className="td-field">
                  <span className="td-field__label">{t('仅当选中文本语言不是')}</span>
                  <select
                    className="td-select"
                    value={cfg.queryIconExcludeLang ?? ''}
                    onChange={(e) => patch({ queryIconExcludeLang: e.target.value })}
                  >
                    {pickable.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="td-slider-row">
                  <span className="td-slider-row__lead">
                    <SettingsGlyph name="cursor" />
                    <span className="td-slider-row__label">{t('最小字符长度')}</span>
                  </span>
                  <input
                    type="range"
                    className="td-range"
                    min={0}
                    max={50}
                    step={10}
                    value={cfg.queryIconMinLength ?? 0}
                    onChange={(e) => patch({ queryIconMinLength: Number(e.target.value) })}
                  />
                  <span className="td-slider-row__val">{cfg.queryIconMinLength ?? 0}</span>
                </label>
                <p className="td-settings-note">
                  {t('仅当选中文本语言≠指定语言 且 字符数≥该值时显示查询图标。')}
                </p>
              </>
            )}
            {toggle(
              'queryIconClickOnly',
              t('点击划词查询图标时才查询（需隐藏主窗口）'),
              t('划词后不再自动查询，只在点击图标时发问'),
              'cursor',
            )}
          </div>
        </section>
      )}

      {show('advanced-capture') && (
        <section className="td-settings-card" data-section-id="advanced-capture">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('取词与文本替换')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle('forceCopy', t('启用强制取词'), t('注意，这可能会影响剪贴板内容'), 'clipboard')}
            {cfg.forceCopy && (
              <label className="td-field">
                <span className="td-field__label">{t('强制取词类型')}</span>
                <select
                  className="td-select"
                  value={cfg.forceCopyKind ?? 'menu'}
                  onChange={(e) => patch({ forceCopyKind: e.target.value })}
                >
                  <option value="menu">{t('优先菜单栏动作复制取词')}</option>
                  <option value="shortcut">{t('优先模拟快捷键复制取词')}</option>
                </select>
              </label>
            )}
            {isMac &&
              toggle(
                'preferAppleScriptAPI',
                t('优先使用 AppleScript API'),
                t(
                  '在浏览器中，优先使用 AppleScript API 进行取词和文本替换。开启该选项，可提升取词的准确性和成功率。',
                ),
                'code',
              )}
            {toggle(
              'replaceCompatible',
              t('兼容模式替换'),
              t('启用后，文本替换将使用兼容模式，在部分应用中更可靠。'),
              'replace',
            )}
            {toggle(
              'autoSelectAllText',
              t('自动选中所有文本'),
              t('如果当前输入框中未选中文本，在翻译并替换操作时，允许自动全选文本内容'),
              'select',
            )}
            {toggle(
              'removeBooksExcerpt',
              t('取词时，移除 Books 摘录中的版权信息'),
              t('从 Apple Books 划词时只查询引号内的正文，不翻译版权声明'),
              'book',
            )}
          </div>
        </section>
      )}

      {show('advanced-text-process') && (
        <section className="td-settings-card" data-section-id="advanced-text-process">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('查询文本处理')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'replaceNewlineSpace',
              t('查询时，自动将文本中的「换行符」替换为「空格」'),
              t('多行文本合并成一行再翻译'),
              'return',
            )}
            {toggle(
              'autoRemoveComments',
              t('查询时，自动移除文本中的代码注释符号「/*#」'),
              t('划词或粘贴代码时去掉 //、# 与 /* */ 再翻译'),
              'code',
            )}
            {toggle(
              'autoWordSegment',
              t('查询时，自动将单个单词文本分词为 key_value —> key value'),
              t('单个代码标识符按 _ 与驼峰拆词后再查询'),
              'scissors',
            )}
            <p className="td-settings-note">
              {t('注意，这不会修改原文，仅对查询内容进行处理')}
            </p>
          </div>
        </section>
      )}

      {show('advanced-ocr') && (
        <section className="td-settings-card" data-section-id="advanced-ocr">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('OCR 设置')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'enableYoudaoOCR',
              t('有道 OCR 识别'),
              t('当默认OCR识别失败时，自动使用有道OCR'),
              'ocr',
            )}
            {toggle(
              'ocrTextNormalize',
              t('启用 OCR 文本格式优化'),
              t('OCR 原始识别文本格式可能有误，开启该选项后，将会对文本进行格式优化处理。'),
              'ocr',
            )}
            {isMac &&
              toggle(
                'showOCRMenu',
                t('显示 OCR 菜单项'),
                t('在菜单栏中显示 OCR 相关的菜单项（截图 OCR、剪贴板 OCR、OCR 窗口）。'),
                'ocr',
              )}
            {toggle('hideScreenshotTip', t('隐藏截图提示'), t('开始截图时隐藏提示视图。'), 'eye')}
          </div>
        </section>
      )}

      {show('advanced-window') && (
        <section className="td-settings-card" data-section-id="advanced-window">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('窗口管理')}</h2>
          </div>
          <div className="td-settings-card__body">
            <label className="td-field">
              <span className="td-field__label">
                <SettingsGlyph name="window" />
                <span>{t('窗口最大高度百分比')}</span>
              </span>
              <select
                className="td-select"
                value={cfg.maxHeightPct || 100}
                onChange={(e) => patch({ maxHeightPct: Number(e.target.value) })}
              >
                {[20, 30, 40, 50, 60, 70, 80, 90, 100].map((n) => (
                  <option key={n} value={n}>
                    {t('{n}%', { n })}
                  </option>
                ))}
              </select>
            </label>
            {toggle(
              'autoPin',
              t('当窗口显示时自动钉住'),
              t('主窗口每次出现时都置顶，方便对照原文'),
              'pin',
            )}
          </div>
        </section>
      )}

      {show('advanced-network') && (
        <section className="td-settings-card" data-section-id="advanced-network">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('网络')}</h2>
          </div>
          <div className="td-settings-card__body">
            <ProviderField
              field={{
                key: 'proxy',
                label: t('网络代理'),
                secret: false,
                required: false,
                placeholder: 'http://127.0.0.1:7890',
              }}
              value={cfg.proxy ?? ''}
              run={run}
              setStatus={setStatus}
              icon="network"
              onSave={(v) => patch({ proxy: v })}
            />
            <p className="td-settings-note">
              {t('留空即跟随系统代理；只影响在线服务，苹果 OCR 与苹果词典不走这条链路。')}
            </p>

            <label className="td-field">
              <span className="td-field__label">
                <SettingsGlyph name="network" />
                <span>{t('服务超时')}</span>
              </span>
              <select
                className="td-select"
                value={String(cfg.timeout ?? 0)}
                onChange={(e) => patch({ timeout: Number(e.target.value) })}
              >
                {timeoutChoices(cfg.timeout ?? 0).map((s) => (
                  <option key={s} value={String(s)}>
                    {s === 0 ? t('内置默认') : t('{n} 秒', { n: s })}
                  </option>
                ))}
              </select>
            </label>
            <p className="td-settings-note">
              {t('一个服务等待结果的最长时间。默认识别两分钟、文本三分钟；接入 AI 服务时可以调高。')}
            </p>
          </div>
        </section>
      )}

      {show('advanced-http') && (
        <section className="td-settings-card" data-section-id="advanced-http">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('HTTP 服务器')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'enableHTTPServer',
              t('开启 HTTP 服务器'),
              t('只监听本机 127.0.0.1，供其他应用调用翻译、OCR 与取词，修改后立即生效'),
              'server',
            )}
            <ProviderField
              field={{
                key: 'httpPort',
                label: t('HTTP 端口'),
                secret: false,
                required: false,
                placeholder: '8080',
              }}
              value={cfg.httpPort ?? '8080'}
              run={run}
              setStatus={setStatus}
              icon="server"
              onSave={(v) => patch({ httpPort: v })}
            />
            <p className="td-settings-note">{t('修改端口后需要重新开启服务器')}</p>
            <p className="td-settings-note">
              {t('POST /translate、POST /ocr、POST /detect、GET /selectedText。')}
            </p>
          </div>
        </section>
      )}

      {show('advanced-logs') && (
        <section className="td-settings-card" data-section-id="advanced-logs">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('日志')}</h2>
          </div>
          <div className="td-settings-card__body">
            <div className="td-settings-row">
              <div className="td-settings-row__info">
                <SettingsGlyph name="folder" />
                <span className="td-settings-row__label">{t('日志目录')}</span>
              </div>
              <span className="td-path-val" title={logDir}>
                {logDir || t('日志目录不可用')}
              </span>
            </div>
            <div className="td-action-bar">
              <Button
                size="sm"
                onClick={() => void safeCall(Service.OpenLogs(), (err) => setStatus(err, 'error'))}
              >
                {t('显示调试日志窗口')}
              </Button>
              <Button
                size="sm"
                disabled={!logDir}
                onClick={() =>
                  run(
                    t('导出日志…'),
                    () => Service.SaveLogFile(),
                    (path) => {
                      const p = typeof path === 'string' ? path : ''
                      return p
                        ? { tone: 'success', text: t('已导出到 {path}', { path: p }) }
                        : { tone: 'info', text: t('已取消导出') }
                    },
                  )
                }
              >
                <Icon name="export" size={13} />
                {t('导出日志')}
              </Button>
              <Button
                size="sm"
                disabled={!logDir}
                onClick={() => run(t('打开日志目录…'), () => SettingsService.RevealLogs())}
              >
                <Icon name="folder" size={13} />
                {revealInFileManagerLabel()}
              </Button>
            </div>
          </div>
        </section>
      )}

      {show('advanced-data') && (
        <section className="td-settings-card" data-section-id="advanced-data">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('数据')}</h2>
          </div>
          <div className="td-settings-card__body">
            {toggle(
              'saveHistory',
              t('记录查询历史'),
              t('关闭后新的查询不再写入历史；已有记录保留，可随时清理。'),
              'history',
            )}
            {toggle(
              'vocabularyNotebook',
              t('生词本'),
              t('将每次查询追加保存到本地 JSONL 文件，供外部回顾程序读取。'),
              'notebook',
            )}
            {cfg.vocabularyNotebook && (
              <ProviderField
                field={{
                  key: 'vocabularyDir',
                  label: t('存储目录'),
                  secret: false,
                  required: false,
                  folder: true,
                  placeholder: t('未选择'),
                }}
                value={cfg.vocabularyDir ?? ''}
                run={run}
                setStatus={setStatus}
                icon="folder"
                onSave={(v) => patch({ vocabularyDir: v })}
              />
            )}
            {cfg.vocabularyNotebook && dirBad && (
              <div className="td-callout td-callout--danger">{t('所选目录不可写。')}</div>
            )}

            <div className="td-settings-card__foot">
              <span className="td-settings-note">
                {t('配置保存于用户目录，删除后不可恢复。')}
              </span>
              <div className="td-action-bar">
                <Button
                  size="sm"
                  onClick={() =>
                    run(
                      t('导出设置…'),
                      () => Service.ExportConfigFile(),
                      (path) => {
                        const p = typeof path === 'string' ? path : ''
                        return p
                          ? { tone: 'success', text: t('已导出设置到 {path}', { path: p }) }
                          : { tone: 'info', text: t('已取消') }
                      },
                    )
                  }
                >
                  {t('导出设置')}
                </Button>
                <ConfirmButton
                  className="td-btn td-btn--sm"
                  label={t('导入设置')}
                  question={t('确认导入？')}
                  title={t('导入会覆盖当前全部设置，继续吗？')}
                  onConfirm={() =>
                    run(
                      t('导入设置…'),
                      () => Service.ImportConfigFile(),
                      (path) => {
                        const p = typeof path === 'string' ? path : ''
                        return p
                          ? { tone: 'success', text: t('已导入 {path}', { path: p }) }
                          : { tone: 'info', text: t('已取消') }
                      },
                    )
                  }
                />
                <ConfirmButton
                  label={t('恢复默认设置')}
                  question={t('确认恢复？')}
                  title={t('恢复默认设置会清空所有服务与快捷键，继续吗？')}
                  onConfirm={() => run(t('恢复默认…'), () => SettingsService.Reset())}
                />
              </div>
            </div>
            <p className="td-settings-note">
              {t('导出的文件包含各服务的密钥，请自行保管。')}
            </p>
          </div>
        </section>
      )}
    </div>
  )
}
