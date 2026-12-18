import { useEffect, useMemo, useState } from 'react'
import { Button, Icon, IconButton } from '../../../components'
import { ankiNote } from '../../../lib/copy'
import {
  Service,
  SettingsService,
  safeCall,
  type AnkiMapping,
  type Config,
} from '../../../services/api'
import { t } from '../../../services/i18n'
import { SettingsGlyph } from '../components/SettingsGlyph'
import type { RunAction, SetStatus } from '../types'

const ankiNames: Record<string, string> = {
  word: 'Word',
  translation: 'Translation',
  definition: 'Definition',
  phonetic: 'Phonetic',
  exchange: 'Exchange',
  related: 'Related',
  fullResult: 'FullResult',
  dictionaryText: 'DictionaryText',
  dictionaryHTML: 'DictionaryHTML',
  etymology: 'Etymology',
}

function defaultTemplate(i: number): string {
  return i === 0 ? '{Word}' : '{FullResult}'
}

function sameMappings(a: AnkiMapping[], b: AnkiMapping[]): boolean {
  if (a.length !== b.length) return false
  return a.every((m, i) => (m.field ?? '') === (b[i]?.field ?? '') && (m.template ?? '') === (b[i]?.template ?? ''))
}

export function AnkiPage({
  cfg,
  run,
  setStatus,
}: {
  cfg: Config
  run: RunAction
  setStatus: SetStatus
}) {
  // Local draft state for Anki inputs commits on onBlur or explicit Save,
  // eliminating per-keystroke SettingsService.Get/Save IPC storms (P0-5).
  const [endpoint, setEndpoint] = useState(cfg.ankiEndpoint ?? '')
  const [deck, setDeck] = useState(cfg.ankiDeck ?? '')
  const [model, setModel] = useState(cfg.ankiModel ?? '')
  const [mappings, setMappingsDraft] = useState<AnkiMapping[]>(() =>
    (cfg.ankiMappings ?? []).map((m) => ({ field: m.field ?? '', template: m.template ?? '' })),
  )

  useEffect(() => {
    setEndpoint(cfg.ankiEndpoint ?? '')
  }, [cfg.ankiEndpoint])

  useEffect(() => {
    setDeck(cfg.ankiDeck ?? '')
  }, [cfg.ankiDeck])

  useEffect(() => {
    setModel(cfg.ankiModel ?? '')
  }, [cfg.ankiModel])

  useEffect(() => {
    setMappingsDraft(
      (cfg.ankiMappings ?? []).map((m) => ({ field: m.field ?? '', template: m.template ?? '' })),
    )
  }, [cfg.ankiMappings])

  const [testing, setTesting] = useState(false)
  const [fields, setFields] = useState<string[]>([])
  const [reading, setReading] = useState(false)

  const dicts = (cfg.dict ?? []).filter((p) => p.enabled)
  const [previewSvc, setPreviewSvc] = useState('')
  const [previewWord, setPreviewWord] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const [previewNote, setPreviewNote] = useState<Record<string, string> | null>(null)
  const [previewErr, setPreviewErr] = useState('')
  const svcID = dicts.some((d) => d.id === previewSvc) ? previewSvc : dicts[0]?.id ?? ''

  const savedMappings = useMemo(() => cfg.ankiMappings ?? [], [cfg.ankiMappings])
  const isDirty =
    endpoint !== (cfg.ankiEndpoint ?? '') ||
    deck !== (cfg.ankiDeck ?? '') ||
    model !== (cfg.ankiModel ?? '') ||
    !sameMappings(mappings, savedMappings)

  const patch = (change: Partial<Config>) =>
    run(t('保存…'), async () => {
      const fresh = await SettingsService.Get()
      await SettingsService.Save({ ...fresh, ...change } as Config)
    })

  const commitField = (key: 'ankiEndpoint' | 'ankiDeck' | 'ankiModel', value: string) => {
    const current = (cfg[key] ?? '') as string
    if (value !== current) patch({ [key]: value })
  }

  const commitMappings = (next: AnkiMapping[] = mappings) => {
    if (!sameMappings(next, savedMappings)) {
      patch({ ankiMappings: next })
    }
  }

  const saveAllDrafts = () => {
    patch({
      ankiEndpoint: endpoint,
      ankiDeck: deck,
      ankiModel: model,
      ankiMappings: mappings,
    })
  }

  const updateMappingDraft = (index: number, change: Partial<AnkiMapping>, immediate = false) => {
    const next = mappings.map((m, j) => (j === index ? { ...m, ...change } : m))
    setMappingsDraft(next)
    if (immediate) patch({ ankiMappings: next })
  }

  const dupField = useMemo(() => {
    const seen = new Set<string>()
    return mappings.some((m) => {
      const name = (m.field ?? '').trim()
      if (!name) return false
      if (seen.has(name)) return true
      seen.add(name)
      return false
    })
  }, [mappings])

  const test = () => {
    setTesting(true)
    setStatus(t('连接中…'), 'info')
    const ensureSaved = isDirty
      ? SettingsService.Get().then((fresh) =>
          SettingsService.Save({
            ...fresh,
            ankiEndpoint: endpoint,
            ankiDeck: deck,
            ankiModel: model,
            ankiMappings: mappings,
          } as Config),
        )
      : Promise.resolve()

    void safeCall(
      ensureSaved.then(() => Service.AnkiTest()),
      (err) => setStatus(err, 'error'),
    )
      .then((v) => {
        if (v !== undefined) {
          setStatus(t('已连接 AnkiConnect {v}', { v: String(v) }), 'success')
        }
      })
      .finally(() => setTesting(false))
  }

  const readFields = () => {
    setReading(true)
    setStatus(t('读取字段…'), 'info')
    void safeCall(Service.AnkiFields(), (err) => setStatus(err, 'error'))
      .then((names) => {
        if (names === undefined) return
        const list = names ?? []
        setFields(list)
        setStatus(
          list.length === 0
            ? t('笔记类型没有可用字段')
            : t('读取到 {n} 个字段', { n: String(list.length) }),
          list.length === 0 ? 'warning' : 'success',
        )
      })
      .finally(() => setReading(false))
  }

  const fillNote = (note: Record<string, string>, tpl: string | undefined) =>
    Object.entries(note).reduce(
      (text, [key, value]) => text.split(`{${ankiNames[key] ?? key}}`).join(value),
      tpl ?? '',
    )

  const runPreview = () => {
    if (!previewWord.trim()) {
      setPreviewErr(t('请输入要预览的单词'))
      setPreviewNote(null)
      return
    }
    if (!svcID) {
      setPreviewErr(t('请选择一个词典服务'))
      setPreviewNote(null)
      return
    }
    setPreviewing(true)
    setPreviewErr('')
    void safeCall(Service.AnkiPreview(svcID, previewWord.trim()), (err) => {
      setPreviewErr(err)
      setPreviewNote(null)
    })
      .then((entries) => {
        if (entries !== undefined) setPreviewNote(ankiNote(entries ?? [], ''))
      })
      .finally(() => setPreviewing(false))
  }

  const ankiVars: [string, string][] = [
    ['Word', t('单词')],
    ['Translation', t('翻译')],
    ['Definition', t('释义')],
    ['Phonetic', t('音标')],
    ['Exchange', t('词形变化')],
    ['Related', t('相关词')],
    ['FullResult', t('完整结果')],
    ['DictionaryText', t('词典文本')],
    ['DictionaryHTML', t('词典 HTML')],
    ['Etymology', t('词源')],
  ]

  return (
    <div className="td-settings-stack" data-section-id="advanced-anki">
      <section className="td-settings-card">
        <div className="td-settings-card__header td-fav-card__header">
          <h2 className="td-settings-card__title">{t('Anki Connect')}</h2>
          {isDirty && (
            <Button size="sm" variant="primary" onClick={saveAllDrafts}>
              {t('保存')}
            </Button>
          )}
        </div>
        <div className="td-settings-card__body">
          <label className="td-toggle-row">
            <span className="td-toggle-row__lead">
              <SettingsGlyph name="cards" />
              <span className="td-toggle-row__text">
                <strong>{t('启用 Anki Connect')}</strong>
                <span>{t('词典卡片出现「添加到 Anki」，把词条存进下面的牌组')}</span>
              </span>
            </span>
            <input
              type="checkbox"
              className="td-switch"
              checked={!!cfg.ankiEnabled}
              aria-label={t('启用 Anki Connect')}
              onChange={(e) => patch({ ankiEnabled: e.target.checked })}
            />
          </label>

          <div className="td-field-grid td-field-grid--3">
            <label className="td-field">
              <span className="td-field__label">
                <SettingsGlyph name="server" />
                <span>{t('端点')}</span>
              </span>
              <input
                className="td-input"
                value={endpoint}
                placeholder="http://127.0.0.1:8765"
                spellCheck={false}
                onChange={(e) => setEndpoint(e.target.value)}
                onBlur={() => commitField('ankiEndpoint', endpoint)}
              />
            </label>

            <label className="td-field">
              <span className="td-field__label">
                <SettingsGlyph name="cards" />
                <span>{t('牌组')}</span>
              </span>
              <input
                className="td-input"
                value={deck}
                placeholder="Default"
                spellCheck={false}
                onChange={(e) => setDeck(e.target.value)}
                onBlur={() => commitField('ankiDeck', deck)}
              />
            </label>

            <label className="td-field">
              <span className="td-field__label">
                <SettingsGlyph name="document" />
                <span>{t('笔记类型')}</span>
              </span>
              <input
                className="td-input"
                value={model}
                placeholder="Basic"
                spellCheck={false}
                onChange={(e) => setModel(e.target.value)}
                onBlur={() => commitField('ankiModel', model)}
              />
            </label>
          </div>

          <p className="td-settings-note">
            {t('默认 Anki Connect 地址为 http://127.0.0.1:8765')}
          </p>

          <div className="td-action-bar">
            <Button size="sm" disabled={testing} onClick={test}>
              <Icon name="checkCircle" size={13} />
              {testing ? t('连接中…') : t('测试连接')}
            </Button>
          </div>

          {!cfg.ankiEnabled && (
            <p className="td-settings-note">
              {t('Anki Connect 未启用：卡片上不会出现添加按钮。')}
            </p>
          )}
        </div>
      </section>

      <section className="td-settings-card">
        <div className="td-settings-card__header">
          <h2 className="td-settings-card__title">{t('Anki 字段')}</h2>
        </div>
        <div className="td-settings-card__body">
          <p className="td-settings-note">
            {t(
              '每行把一个字段名和内容模板配在一起；模板可用 {Word}、{Translation}、{Definition}、{Phonetic}、{Exchange}、{Related}、{FullResult}、{DictionaryText}、{DictionaryHTML}、{Etymology}，字段名要和笔记类型里的完全一致。',
            )}
          </p>

          <div className="td-anki-mappings">
            {mappings.map((m, i) => (
              <div className="td-anki-map-row" key={i}>
                {fields.length > 0 ? (
                  <select
                    className="td-select"
                    value={fields.includes(m.field) ? m.field : ''}
                    aria-label={t('字段名')}
                    onChange={(e) => updateMappingDraft(i, { field: e.target.value }, true)}
                  >
                    <option value="">{t('选择字段…')}</option>
                    {fields.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="td-input"
                    value={m.field ?? ''}
                    placeholder={i === 0 ? 'Front' : 'Back'}
                    aria-label={t('字段名')}
                    spellCheck={false}
                    onChange={(e) => updateMappingDraft(i, { field: e.target.value })}
                    onBlur={() => commitMappings()}
                  />
                )}

                <input
                  className="td-input"
                  value={m.template ?? ''}
                  placeholder={defaultTemplate(i)}
                  aria-label={t('内容模板')}
                  spellCheck={false}
                  onChange={(e) => updateMappingDraft(i, { template: e.target.value })}
                  onBlur={() => commitMappings()}
                />

                <select
                  className="td-select td-anki-var-select"
                  value=""
                  aria-label={t('插入变量')}
                  onChange={(e) => {
                    if (!e.target.value) return
                    updateMappingDraft(
                      i,
                      { template: `${m.template ?? ''}{${e.target.value}}` },
                      true,
                    )
                  }}
                >
                  <option value="">{t('插入变量…')}</option>
                  {ankiVars.map(([token, label]) => (
                    <option key={token} value={token}>
                      {`${label} {${token}}`}
                    </option>
                  ))}
                </select>

                <IconButton
                  size="sm"
                  danger
                  label={t('删除映射')}
                  disabled={mappings.length <= 1}
                  onClick={() => {
                    const next = mappings.filter((_, j) => j !== i)
                    setMappingsDraft(next)
                    patch({ ankiMappings: next })
                  }}
                >
                  <Icon name="close" size={13} />
                </IconButton>
              </div>
            ))}
          </div>

          {dupField && (
            <div className="td-callout td-callout--danger">
              {t('映射的 Anki 字段不能重复')}
            </div>
          )}

          <div className="td-action-bar">
            <Button
              size="sm"
              onClick={() => {
                const next = [...mappings, { field: '', template: '' }]
                setMappingsDraft(next)
                patch({ ankiMappings: next })
              }}
            >
              <Icon name="plus" size={13} />
              {t('添加映射')}
            </Button>
            <Button size="sm" disabled={reading} onClick={readFields}>
              <Icon name="refresh" size={13} />
              {reading ? t('读取字段…') : t('从 Anki 读取字段')}
            </Button>
          </div>

          <div className="td-anki-preview">
            <span className="td-anki-preview__label">{t('预览')}</span>
            <div className="td-anki-preview__bar">
              <select
                className="td-select"
                value={svcID}
                aria-label={t('词典服务')}
                onChange={(e) => {
                  setPreviewSvc(e.target.value)
                  setPreviewNote(null)
                  setPreviewErr('')
                }}
              >
                {dicts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label || d.kind}
                  </option>
                ))}
              </select>
              <input
                className="td-input"
                value={previewWord}
                placeholder={t('单词')}
                aria-label={t('单词')}
                spellCheck={false}
                onChange={(e) => {
                  setPreviewWord(e.target.value)
                  setPreviewNote(null)
                  setPreviewErr('')
                }}
              />
              <Button size="sm" disabled={previewing} onClick={runPreview}>
                {t('预览')}
              </Button>
            </div>
            {previewErr && <div className="td-field-error">{previewErr}</div>}
            {previewNote && (
              <div className="td-anki-preview__result">
                {mappings.map((m, i) => (
                  <div className="td-anki-preview__item" key={i}>
                    <strong>{m.field || (i === 0 ? 'Front' : 'Back')}</strong>
                    <p>{fillNote(previewNote, m.template || defaultTemplate(i))}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
