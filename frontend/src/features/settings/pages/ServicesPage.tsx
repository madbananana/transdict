import { useEffect, useRef, useState } from 'react'
import { Button, Icon, IconButton, ServiceBadge } from '../../../components'
import {
  SettingsService,
  isMac,
  openSystemSettings,
  openURL,
  safeCall,
  type Config,
  type Label,
  type ServiceType,
} from '../../../services/api'
import { requirementLabel, t } from '../../../services/i18n'
import { DictFiles } from '../components/DictFiles'
import { ProviderField, ProviderFields, ProviderProbe } from '../components/ProviderForm'
import { SettingsGlyph, type GlyphName } from '../components/SettingsGlyph'
import { AddServiceModal } from '../modals/AddServiceModal'
import {
  fieldOf,
  listOf,
  requirementOf,
  saveList,
  usable,
  type Requirement,
  type RunAction,
  type SetStatus,
} from '../types'
import { WindowConfigCard } from './WindowConfigCard'

const WINDOW_CONFIG = '__window_config__'

const windowGlyph: Record<string, GlyphName> = {
  main: 'window',
  screenshot: 'ocr',
  clipboard: 'clipboard',
  silentOcr: 'bolt',
  replace: 'replace',
  odict: 'cursor',
  translation: 'font',
}

function requirementTone(req: Requirement): string {
  switch (req) {
    case 'built-in':
      return 'td-badge--info'
    case 'no-key':
      return 'td-badge--success'
    case 'cli':
      return 'td-badge--accent'
    case 'key':
      return 'td-badge--warning'
  }
}

export function ServicesPage({
  cfg,
  cats,
  contexts,
  run,
  setStatus,
}: {
  cfg: Config
  cats: Label[]
  contexts: Label[]
  run: RunAction
  setStatus: SetStatus
}) {
  // Default to the first service category so a configured provider is immediately
  // selected instead of landing on an empty detail pane.
  const [nav, setNav] = useState<string>(() => cats[0]?.key ?? WINDOW_CONFIG)
  const [types, setTypes] = useState<Record<string, ServiceType[]>>({})
  const [selected, setSelected] = useState('')
  const [win, setWin] = useState(() => contexts[0]?.key ?? 'main')
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const dragFrom = useRef(-1)
  const [dropTarget, setDropTarget] = useState<{ index: number; pos: 'before' | 'after' } | null>(
    null,
  )

  const showWindow = nav === WINDOW_CONFIG
  const category =
    !showWindow && cats.some((c) => c.key === nav) ? nav : cats[0]?.key ?? 'translate'

  // If categories arrive asynchronously after mount, select the first category once.
  useEffect(() => {
    if (cats.length > 0 && nav === WINDOW_CONFIG && contexts.length === 0) {
      setNav(cats[0].key)
    }
  }, [cats, contexts.length, nav])

  useEffect(() => {
    if (showWindow || types[category]) return
    let live = true
    void safeCall(SettingsService.ServiceTypes(category)).then((ts) => {
      if (live && ts !== undefined) {
        setTypes((prev) => ({ ...prev, [category]: ts ?? [] }))
      }
    })
    return () => {
      live = false
    }
  }, [category, showWindow, types])

  const of = (kind: string) => types[category]?.find((s) => s.kind === kind)
  const list = showWindow ? [] : listOf(cfg, category)

  // Always auto-select the first provider in the active category whenever
  // providers exist so the detail pane is never stranded empty.
  const sel = showWindow ? null : list.find((p) => p.id === selected) ?? list[0] ?? null

  useEffect(() => {
    if (showWindow) return
    if (list.length === 0) {
      if (selected !== '') setSelected('')
      return
    }
    if (!list.some((p) => p.id === selected)) {
      setSelected(list[0].id)
    }
  }, [category, list, selected, showWindow])

  const selMeta = sel ? of(sel.kind) : undefined
  const selFields = selMeta?.fields ?? []
  const selBasic = selFields.filter((f) => !f.advanced)
  const selAdvanced = selFields.filter((f) => f.advanced)
  const selAdvancedSet = sel
    ? selAdvanced.filter((f) => fieldOf(sel, f.key) !== '').length
    : 0
  const activeWin = contexts.some((c) => c.key === win) ? win : contexts[0]?.key ?? 'main'
  const winName = contexts.find((c) => c.key === activeWin)?.name ?? ''

  const [help, setHelp] = useState<{ title: string; url: string } | null>(null)
  useEffect(() => {
    setHelp(null)
    if (!sel) return
    let live = true
    void safeCall(SettingsService.ServiceHelp(sel.kind, sel.baseUrl ?? '')).then((h) => {
      if (live) setHelp(h && h.url ? h : null)
    })
    return () => {
      live = false
    }
  }, [sel?.kind, sel?.baseUrl, category])

  const addable = (types[category] ?? []).filter(
    (s) => s.multi || !list.some((p) => p.kind === s.kind),
  )

  const reorder = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return
    const next = [...list]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    run(t('排序…'), () => saveList(category, next))
  }

  const addPicked = () => {
    const kinds = [...picked]
    setPicked([])
    setAdding(false)
    run(t('添加…'), async () => {
      let lastAddedId = ''
      for (const kind of kinds) {
        const added = await SettingsService.AddProvider(category, kind)
        if (added?.id) lastAddedId = added.id
      }
      if (lastAddedId) setSelected(lastAddedId)
    })
  }

  const switchCategory = (nextNav: string) => {
    setNav(nextNav)
    if (nextNav !== WINDOW_CONFIG) {
      const nextList = listOf(cfg, nextNav)
      setSelected(nextList[0]?.id ?? '')
    }
  }

  return (
    <div className="td-svc-layout" data-section-id="services-providers">
      <div className="td-svc-sidebar">
        <div className="td-segbar" role="tablist" aria-label={t('服务与窗口')}>
          {cats.map((c) => (
            <button
              type="button"
              key={c.key}
              role="tab"
              aria-selected={!showWindow && category === c.key}
              className={`td-segbar__btn${!showWindow && category === c.key ? ' is-active' : ''}`}
              onClick={() => switchCategory(c.key)}
            >
              {c.name}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={showWindow}
            className={`td-segbar__btn${showWindow ? ' is-active' : ''}`}
            onClick={() => switchCategory(WINDOW_CONFIG)}
          >
            {t('窗口配置')}
          </button>
        </div>

        <div
          className="td-svc-list"
          role="listbox"
          aria-label={showWindow ? t('窗口') : t('服务列表')}
        >
          {showWindow &&
            contexts.map((c) => (
              <div
                key={c.key}
                role="option"
                aria-selected={activeWin === c.key}
                tabIndex={0}
                className={`td-svc-row${activeWin === c.key ? ' is-selected' : ''}`}
                onClick={(e) => {
                  e.currentTarget.focus()
                  setWin(c.key)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setWin(c.key)
                  }
                }}
              >
                <SettingsGlyph name={windowGlyph[c.key] ?? 'window'} />
                <span className="td-svc-row__name">{c.name}</span>
              </div>
            ))}

          {!showWindow && list.length === 0 && (
            <div className="td-svc-empty">
              <p>{t('此分类还没有服务，从下方添加。')}</p>
            </div>
          )}

          {!showWindow &&
            list.map((p, i) => {
              const meta = of(p.kind)
              const req = requirementOf(p.kind, meta)
              const isDropBefore = dropTarget?.index === i && dropTarget.pos === 'before'
              const isDropAfter = dropTarget?.index === i && dropTarget.pos === 'after'

              return (
                <div
                  key={p.id}
                  role="option"
                  aria-selected={sel?.id === p.id}
                  tabIndex={0}
                  className={[
                    'td-svc-row',
                    sel?.id === p.id ? 'is-selected' : '',
                    isDropBefore ? 'is-drop-before' : '',
                    isDropAfter ? 'is-drop-after' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  draggable
                  onDragStart={() => {
                    dragFrom.current = i
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    const rect = e.currentTarget.getBoundingClientRect()
                    const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
                    setDropTarget((prev) =>
                      prev?.index === i && prev.pos === pos ? prev : { index: i, pos },
                    )
                  }}
                  onDragLeave={() => {
                    setDropTarget((prev) => (prev?.index === i ? null : prev))
                  }}
                  onDragEnd={() => {
                    dragFrom.current = -1
                    setDropTarget(null)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    const from = dragFrom.current
                    const pos = dropTarget?.pos ?? 'before'
                    dragFrom.current = -1
                    setDropTarget(null)
                    if (from < 0 || from === i) return
                    let target = pos === 'after' ? i + 1 : i
                    if (from < target) target -= 1
                    reorder(from, Math.max(0, Math.min(list.length - 1, target)))
                  }}
                  onClick={(e) => {
                    e.currentTarget.focus()
                    setSelected(p.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelected(p.id)
                    }
                    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                      e.preventDefault()
                      reorder(i, i + (e.key === 'ArrowUp' ? -1 : 1))
                    }
                  }}
                >
                  <span className="td-svc-row__grip" aria-hidden="true">
                    <Icon name="grip" size={12} />
                  </span>
                  <ServiceBadge kind={p.kind} label={p.label} size="sm" />
                  <span className="td-svc-row__meta">
                    <span className="td-svc-row__name" title={p.label}>
                      {p.label}
                    </span>
                    <span className={`td-badge ${requirementTone(req)}`}>
                      {requirementLabel(req)}
                    </span>
                  </span>
                  <span className="td-svc-row__reorder" onClick={(e) => e.stopPropagation()}>
                    <IconButton
                      size="sm"
                      label={t('上移')}
                      disabled={i === 0}
                      onClick={() => reorder(i, i - 1)}
                    >
                      <Icon name="arrowUp" size={12} />
                    </IconButton>
                    <IconButton
                      size="sm"
                      label={t('下移')}
                      disabled={i === list.length - 1}
                      onClick={() => reorder(i, i + 1)}
                    >
                      <Icon name="arrowDown" size={12} />
                    </IconButton>
                  </span>
                  <input
                    type="checkbox"
                    className="td-switch"
                    checked={p.enabled}
                    aria-label={t('启用 {name}', { name: p.label })}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      run(t('保存…'), () =>
                        SettingsService.UpdateProvider({ ...p, enabled: e.target.checked }),
                      )
                    }
                  />
                </div>
              )
            })}
        </div>

        {!showWindow && (
          <div className="td-svc-footer">
            <Button
              size="sm"
              onClick={() => {
                setPicked([])
                setAdding(true)
              }}
            >
              <Icon name="plus" size={13} />
              {t('添加服务')}
            </Button>
            <IconButton
              size="sm"
              danger
              label={t('移除服务')}
              disabled={!sel}
              onClick={() => {
                if (!sel) return
                const removedId = sel.id
                const nextFallback = list.find((item) => item.id !== removedId)?.id ?? ''
                setSelected(nextFallback)
                run(t('移除…'), () => SettingsService.RemoveProvider(removedId))
              }}
            >
              <Icon name="trash" size={14} />
            </IconButton>
          </div>
        )}
      </div>

      <div className="td-svc-detail">
        {showWindow && (
          <WindowConfigCard
            cfg={cfg}
            context={activeWin}
            name={winName}
            run={run}
            setStatus={setStatus}
          />
        )}

        {!showWindow && !sel && (
          <div className="td-svc-detail-card td-empty">
            <span className="td-empty__icon">
              <Icon name="layers" size={18} />
            </span>
            <p className="td-empty__desc">{t('此分类还没有服务，从下方添加。')}</p>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setPicked([])
                setAdding(true)
              }}
            >
              <Icon name="plus" size={13} />
              {t('添加服务')}
            </Button>
          </div>
        )}

        {sel && (
          <div className="td-svc-detail-card">
            <div className="td-svc-detail-card__head">
              <ServiceBadge kind={sel.kind} label={sel.label} size="lg" />
              <div className="td-svc-detail-card__titles">
                <h3 className="td-svc-detail-card__name">{sel.label}</h3>
                {selMeta && selMeta.name !== sel.label && (
                  <span className="td-svc-detail-card__sub">{selMeta.name}</span>
                )}
              </div>
              <div className="td-svc-detail-card__badges">
                <span className={`td-badge ${requirementTone(requirementOf(sel.kind, selMeta))}`}>
                  {requirementLabel(requirementOf(sel.kind, selMeta))}
                </span>
                {!usable(sel, selMeta) && (
                  <span className="td-badge td-badge--warning">{t('缺配置')}</span>
                )}
              </div>
            </div>

            <div className="td-svc-detail-card__body">
              {selMeta?.note && <p className="td-settings-note">{selMeta.note}</p>}

              <ProviderField
                field={{ key: 'label', label: t('显示名称'), secret: false, required: true }}
                value={sel.label}
                run={run}
                setStatus={setStatus}
                onSave={(v) =>
                  run(t('保存…'), () => SettingsService.UpdateProvider({ ...sel, label: v }))
                }
              />

              <ProviderFields
                p={sel}
                fields={selBasic}
                meta={selMeta}
                run={run}
                setStatus={setStatus}
              />

              {selAdvanced.length > 0 && (
                <details className="td-svc-advanced">
                  <summary className="td-svc-advanced__summary">
                    <span>{t('高级设置')}</span>
                    {selAdvancedSet > 0 && (
                      <span className="td-badge td-badge--accent">{selAdvancedSet}</span>
                    )}
                  </summary>
                  <div className="td-svc-advanced__body">
                    <ProviderFields
                      p={sel}
                      fields={selAdvanced}
                      meta={selMeta}
                      run={run}
                      setStatus={setStatus}
                    />
                  </div>
                </details>
              )}

              {!usable(sel, selMeta) && requirementOf(sel.kind, selMeta) === 'key' && (
                <div className="td-callout td-callout--warning">
                  <span>
                    {t('缺少密钥')}：{t('请前往服务官网注册申请个人的 API key。')}
                    {help && (
                      <>
                        {' '}
                        <a
                          href={help.url}
                          onClick={(e) => {
                            e.preventDefault()
                            openURL(help.url)
                          }}
                        >
                          {t('参见 👉')} {help.title}
                        </a>
                      </>
                    )}
                  </span>
                </div>
              )}

              {!selMeta && (
                <p className="td-settings-note">
                  {t('该类型未在本平台注册，保留配置但不会被调用。')}
                </p>
              )}

              {sel.kind === 'apple' && sel.category === 'translate' && isMac && (
                <p className="td-settings-note">
                  {t('苹果离线翻译需要先在系统设置中下载语言：')}
                  <a
                    href="x-apple.systempreferences:com.apple.Localization-Settings.extension?translation"
                    onClick={(e) => {
                      e.preventDefault()
                      openSystemSettings(
                        'x-apple.systempreferences:com.apple.Localization-Settings.extension?translation',
                      )
                    }}
                  >
                    {t('管理下载语言')}
                  </a>
                </p>
              )}

              {sel.kind === 'mdict' && <DictFiles p={sel} run={run} setStatus={setStatus} />}

              <ProviderProbe id={sel.id} />
            </div>
          </div>
        )}
      </div>

      <AddServiceModal
        open={adding}
        types={addable}
        picked={picked}
        onToggle={(kind) =>
          setPicked((prev) =>
            prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind],
          )
        }
        onCancel={() => {
          setAdding(false)
          setPicked([])
        }}
        onAdd={addPicked}
      />
    </div>
  )
}
