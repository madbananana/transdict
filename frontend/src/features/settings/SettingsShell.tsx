import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon, IconButton, Toast, WindowControls, type IconName, type ToastTone } from '../../components'
import {
  Service,
  SettingsService,
  applyTheme,
  errMsg,
  onCommand,
  onUpdateChanged,
  rememberView,
  restoreView,
  safeCall,
  type Config,
  type Label,
} from '../../services/api'
import { setLocale, t, useLocale } from '../../services/i18n'
import { AboutPage } from './pages/AboutPage'
import { AdvancedPage } from './pages/AdvancedPage'
import { AnkiPage } from './pages/AnkiPage'
import { BlocklistPage } from './pages/BlocklistPage'
import { FavoritesPage } from './pages/FavoritesPage'
import { GeneralPage } from './pages/GeneralPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { ServicesPage } from './pages/ServicesPage'
import { ShortcutsPage } from './pages/ShortcutsPage'
import {
  matchSearchSections,
  type RunAction,
  type SetStatus,
  type SettingsPageId,
  type StatusMessage,
} from './types'

const PAGE_KEY = 'transdict.settingsPage'

const NAV_ITEMS: { id: SettingsPageId; labelKey: string; icon: IconName }[] = [
  { id: 'general', labelKey: '通用', icon: 'settings' },
  { id: 'services', labelKey: '服务', icon: 'layers' },
  { id: 'shortcuts', labelKey: '快捷键', icon: 'keyboard' },
  { id: 'favorites', labelKey: '收藏', icon: 'star' },
  { id: 'disabled', labelKey: '禁止名单', icon: 'ban' },
  { id: 'advanced', labelKey: '高级', icon: 'sliders' },
  { id: 'privacy', labelKey: '隐私', icon: 'shield' },
  { id: 'about', labelKey: '关于', icon: 'info' },
]

const VALID_PAGES = NAV_ITEMS.map((item) => item.id)

export function SettingsShell({ onSaved }: { onSaved?: (cfg: Config) => void }) {
  // Subscribe to reactive locale updates so tab labels, headings, and controls
  // switch immediately without reloading the window.
  useLocale()

  const [cfg, setCfg] = useState<Config | null>(null)
  const [cats, setCats] = useState<Label[]>([])
  const [slots, setSlots] = useState<Label[]>([])
  const [contexts, setContexts] = useState<Label[]>([])
  const [page, setPage] = useState<SettingsPageId>(
    () => restoreView(PAGE_KEY, VALID_PAGES, 'general') as SettingsPageId,
  )
  const [search, setSearch] = useState('')
  const [status, setStatusState] = useState<StatusMessage | null>(null)
  const statusTimer = useRef<number | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)

  const setStatus: SetStatus = useCallback((msg, tone = 'info') => {
    if (statusTimer.current !== null) {
      window.clearTimeout(statusTimer.current)
      statusTimer.current = null
    }
    if (!msg) {
      setStatusState(null)
      return
    }
    const next: StatusMessage = typeof msg === 'string' ? { tone, text: msg } : msg
    setStatusState(next)
    if (next.tone === 'success') {
      statusTimer.current = window.setTimeout(() => {
        setStatusState((cur) => (cur === next ? null : cur))
        statusTimer.current = null
      }, 3200)
    }
  }, [])

  useEffect(
    () => () => {
      if (statusTimer.current !== null) window.clearTimeout(statusTimer.current)
    },
    [],
  )

  useEffect(
    () =>
      onUpdateChanged((i) => {
        if (i.state === 'downloading') {
          setStatus(
            i.percent > 0
              ? t('正在下载更新… {n}%', { n: i.percent })
              : t('正在下载更新…'),
            'info',
          )
        } else if (i.state === 'installing') {
          setStatus(t('正在安装新版本…'), 'info')
        } else if (i.state === 'error' && i.message) {
          setStatus(i.message, 'error')
        }
      }),
    [setStatus],
  )

  useEffect(() => rememberView(PAGE_KEY, page), [page])

  useEffect(() => {
    void safeCall(Service.SetSettingsPage(page))
  }, [page])

  useEffect(() => {
    const show = (id: string) => {
      if (id && VALID_PAGES.includes(id as SettingsPageId)) {
        setPage(id as SettingsPageId)
        setSearch('')
      }
    }
    void safeCall(Service.TakeSettingsPage()).then((id) => {
      if (id) show(id)
    })
    return onCommand((name) => {
      const m = /^settings-page:(.+)$/.exec(name)
      if (m) show(m[1])
    })
  }, [])

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0
  }, [page])

  const keep = useCallback(
    (next: Config) => {
      setCfg(next)
      applyTheme(next.theme)
      setLocale(next.uiLang)
      onSaved?.(next)
    },
    [onSaved],
  )

  // Fetch initial backend settings once on mount (never re-fetch on tab switches).
  useEffect(() => {
    let live = true
    void safeCall(
      Promise.all([
        SettingsService.Get(),
        SettingsService.Categories(),
        SettingsService.Slots(),
        SettingsService.Contexts(),
      ]),
      (err) => {
        if (live) setStatus(err, 'error')
      },
    ).then((res) => {
      if (!live || !res) return
      const [c, cs, ss, xs] = res
      setCfg(c)
      applyTheme(c.theme)
      setLocale(c.uiLang)
      setCats(cs ?? [])
      setSlots(ss ?? [])
      setContexts(xs ?? [])
    })
    return () => {
      live = false
    }
  }, [setStatus])

  const run: RunAction = useCallback(
    (label, call, after) => {
      setStatus(label, 'info')
      void call()
        .then(async (result) => {
          const custom = after?.(result)
          let reloadFailed = false
          const fresh = await safeCall(SettingsService.Get(), (err) => {
            reloadFailed = true
            setStatus(err, 'error')
          })
          if (reloadFailed) return
          if (fresh) keep(fresh)
          if (custom === null) {
            setStatus(null)
          } else if (typeof custom === 'string') {
            setStatus(custom ? { tone: 'success', text: custom } : { tone: 'success', text: t('已保存') })
          } else if (custom) {
            setStatus(custom)
          } else {
            setStatus(t('已保存'), 'success')
          }
        })
        .catch((e) => {
          setStatus(errMsg(e), 'error')
        })
    },
    [keep, setStatus],
  )

  const trimmedSearch = search.trim()
  const searchMatches = useMemo(() => matchSearchSections(trimmedSearch), [trimmedSearch])

  const matchCountsByPage = useMemo(() => {
    const map = new Map<SettingsPageId, number>()
    for (const item of searchMatches) {
      map.set(item.page, (map.get(item.page) ?? 0) + 1)
    }
    return map
  }, [searchMatches])

  const currentPageMatches = useMemo(
    () => searchMatches.filter((m) => m.page === page),
    [searchMatches, page],
  )
  const otherPageMatches = useMemo(
    () => searchMatches.filter((m) => m.page !== page),
    [searchMatches, page],
  )
  const visibleSectionIds = useMemo(() => {
    if (!trimmedSearch) return null
    return new Set(currentPageMatches.map((m) => m.id))
  }, [trimmedSearch, currentPageMatches])

  const jumpToSection = (targetPage: SettingsPageId, sectionId?: string) => {
    setPage(targetPage)
    if (sectionId) {
      window.requestAnimationFrame(() => {
        const el = contentRef.current?.querySelector<HTMLElement>(
          `[data-section-id="${CSS.escape(sectionId)}"]`,
        )
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === page) ?? NAV_ITEMS[0]

  const renderPage = () => {
    if (!cfg) {
      return (
        <div className="td-empty">
          <p className="td-empty__desc">{t('读取配置…')}</p>
        </div>
      )
    }

    if (trimmedSearch && searchMatches.length === 0) {
      return (
        <div className="td-empty">
          <span className="td-empty__icon">
            <Icon name="search" size={20} />
          </span>
          <p className="td-empty__title">{t('没有匹配的设置项')}</p>
        </div>
      )
    }

    if (trimmedSearch && currentPageMatches.length === 0) {
      return (
        <div className="td-search-results">
          {otherPageMatches.map((m) => {
            const navItem = NAV_ITEMS.find((n) => n.id === m.page)
            return (
              <button
                type="button"
                key={m.id}
                className="td-search-result-card"
                onClick={() => jumpToSection(m.page, m.id)}
              >
                <span className="td-search-result-card__icon">
                  <Icon name={navItem?.icon ?? 'settings'} size={15} />
                </span>
                <span className="td-search-result-card__body">
                  <strong>{t(m.titleKey)}</strong>
                  <span>{navItem ? t(navItem.labelKey) : m.page}</span>
                </span>
                <Icon name="chevronRight" size={14} className="td-search-result-card__chev" />
              </button>
            )
          })}
        </div>
      )
    }

    const pageBody = (() => {
      switch (page) {
        case 'general':
          return (
            <GeneralPage
              cfg={cfg}
              run={run}
              visibleSections={visibleSectionIds}
            />
          )
        case 'services':
          return (
            <ServicesPage
              cfg={cfg}
              cats={cats}
              contexts={contexts}
              run={run}
              setStatus={setStatus}
            />
          )
        case 'shortcuts':
          return (
            <ShortcutsPage
              cfg={cfg}
              slots={slots}
              run={run}
              setStatus={setStatus}
              visibleSections={visibleSectionIds}
            />
          )
        case 'favorites':
          return <FavoritesPage setStatus={setStatus} />
        case 'disabled':
          return <BlocklistPage cfg={cfg} run={run} setStatus={setStatus} />
        case 'advanced': {
          const showAnki = !visibleSectionIds || visibleSectionIds.has('advanced-anki')
          const showAdvanced =
            !visibleSectionIds ||
            Array.from(visibleSectionIds).some((id) => id !== 'advanced-anki')
          return (
            <div className="td-settings-stack">
              {showAdvanced && (
                <AdvancedPage
                  cfg={cfg}
                  run={run}
                  setStatus={setStatus}
                  visibleSections={visibleSectionIds}
                />
              )}
              {showAnki && <AnkiPage cfg={cfg} run={run} setStatus={setStatus} />}
            </div>
          )
        }
        case 'privacy':
          return <PrivacyPage />
        case 'about':
          return <AboutPage cfg={cfg} run={run} setStatus={setStatus} />
      }
    })()

    return (
      <>
        {pageBody}
        {trimmedSearch && otherPageMatches.length > 0 && (
          <div className="td-search-also">
            {otherPageMatches.map((m) => {
              const navItem = NAV_ITEMS.find((n) => n.id === m.page)
              return (
                <button
                  type="button"
                  key={m.id}
                  className="td-chip"
                  onClick={() => jumpToSection(m.page, m.id)}
                >
                  <Icon name={navItem?.icon ?? 'settings'} size={12} />
                  <span>
                    {navItem ? t(navItem.labelKey) : m.page} · {t(m.titleKey)}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </>
    )
  }

  return (
    <div className="td-settings-shell">
      <aside className="td-settings-sidebar">
        <div className="td-settings-sidebar__drag" aria-hidden="true" />
        <div className="td-settings-sidebar__search">
          <div className="td-search-box">
            <Icon name="search" size={14} className="td-search-box__icon" />
            <input
              type="search"
              className="td-input td-search-box__input"
              value={search}
              placeholder={t('搜索设置…')}
              aria-label={t('搜索设置…')}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <IconButton
                size="sm"
                label={t('清空')}
                className="td-search-box__clear"
                onClick={() => setSearch('')}
              >
                <Icon name="close" size={12} />
              </IconButton>
            )}
          </div>
        </div>

        <nav className="td-settings-nav" role="tablist" aria-orientation="vertical" aria-label={t('设置')}>
          {NAV_ITEMS.map((item) => {
            const active = page === item.id
            const matchCount = matchCountsByPage.get(item.id) ?? 0
            const dimmed = Boolean(trimmedSearch) && matchCount === 0
            return (
              <button
                type="button"
                key={item.id}
                role="tab"
                aria-selected={active}
                className={[
                  'td-settings-nav__item',
                  active ? 'is-active' : '',
                  dimmed ? 'is-dimmed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => setPage(item.id)}
              >
                <Icon name={item.icon} size={15} className="td-settings-nav__icon" />
                <span className="td-settings-nav__label">{t(item.labelKey)}</span>
                {trimmedSearch && matchCount > 0 && (
                  <span className="td-badge td-badge--accent">{matchCount}</span>
                )}
              </button>
            )
          })}
        </nav>
      </aside>

      <main className="td-settings-main">
        <header className="td-settings-header">
          <div className="td-settings-header__drag">
            <h1 className="td-settings-header__title">{t(activeNav.labelKey)}</h1>
          </div>
          <WindowControls
            maximizable={false}
            onClose={() => void safeCall(Service.CloseSettings())}
          />
        </header>

        {status && (
          <div className="td-settings-toast-bar">
            <Toast
              tone={status.tone as ToastTone}
              message={status.text}
              onDismiss={() => setStatus(null)}
            />
          </div>
        )}

        <div
          className={`td-settings-body${page === 'services' ? ' td-settings-body--wide' : ''}`}
          ref={contentRef}
        >
          {renderPage()}
        </div>
      </main>
    </div>
  )
}
