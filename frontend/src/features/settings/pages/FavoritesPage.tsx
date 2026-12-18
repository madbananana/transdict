import { useCallback, useEffect, useState } from 'react'
import {
  Button,
  ConfirmButton,
  Icon,
  IconButton,
  Popover,
  PopoverItem,
} from '../../../components'
import {
  Service,
  onCommand,
  safeCall,
  type HistoryEntry,
  type ServiceCount,
} from '../../../services/api'
import { t, uiLocale } from '../../../services/i18n'
import type { SetStatus } from '../types'

function formatStamp(sec: number): string {
  const locale = uiLocale() === 'en' ? 'en-US' : undefined
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(sec * 1000))
}

export function FavoritesPage({ setStatus }: { setStatus: SetStatus }) {
  const [tab, setTab] = useState<'favorites' | 'history'>('favorites')
  const [needle, setNeedle] = useState('')
  const [service, setService] = useState('')
  const [services, setServices] = useState<ServiceCount[]>([])
  const [rows, setRows] = useState<HistoryEntry[] | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const fav = tab === 'favorites'

  const loadServices = useCallback(() => {
    void safeCall(Service.HistoryServices()).then((list) => {
      if (list !== undefined) setServices(list ?? [])
    })
  }, [])

  const load = useCallback(
    (q = needle, onlyFav = fav, svc = service) => {
      void safeCall(Service.History(q.trim(), onlyFav, svc, 2000), (err) => {
        setStatus(err, 'error')
        setRows([])
      }).then((list) => {
        if (list !== undefined) setRows(list ?? [])
      })
    },
    [needle, fav, service, setStatus],
  )

  useEffect(() => {
    loadServices()
  }, [loadServices])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      load(needle, fav, service)
    }, needle ? 120 : 0)
    return () => window.clearTimeout(timer)
  }, [needle, fav, service, load])

  useEffect(
    () =>
      onCommand((name) => {
        if (name === 'history-changed' || name === 'history-shown') {
          loadServices()
          load()
        }
      }),
    [load, loadServices],
  )

  useEffect(() => {
    setMenuOpen(false)
  }, [tab])

  const clear = () => {
    const call = fav ? Service.ClearFavorites() : Service.ClearHistory(0)
    void safeCall(call, (err) => setStatus(err, 'error')).then((n) => {
      if (n === undefined) return
      setStatus(
        fav ? t('已清空 {n} 条收藏', { n }) : t('已清理 {n} 条', { n }),
        'success',
      )
      loadServices()
      load()
    })
  }

  const exportRecords = (wantFavorites: boolean) => {
    setMenuOpen(false)
    void safeCall(
      Service.SaveHistoryFile(needle.trim(), wantFavorites, service, 'csv'),
      (err) => setStatus(err, 'error'),
    ).then((path) => {
      if (path === undefined) return
      setStatus(
        path ? t('已导出到 {path}', { path }) : t('已取消导出'),
        path ? 'success' : 'info',
      )
    })
  }

  const toggleStar = (entry: HistoryEntry) => {
    void safeCall(Service.StarHistory(entry.id), (err) => setStatus(err, 'error')).then(
      (starred) => {
        if (starred === undefined) return
        setStatus(starred ? t('已加入收藏') : t('已取消收藏'), 'success')
        setRows((prev) => {
          if (!prev) return prev
          if (fav && !starred) return prev.filter((item) => item.id !== entry.id)
          return prev.map((item) =>
            item.id === entry.id ? { ...item, favorite: starred } : item,
          )
        })
      },
    )
  }

  const remove = (id: string) => {
    void safeCall(Service.DeleteHistory(id), (err) => setStatus(err, 'error')).then((res) => {
      if (res === undefined) return
      setStatus(t('已删除'), 'success')
      setRows((prev) => (prev ? prev.filter((item) => item.id !== id) : prev))
      loadServices()
    })
  }

  const replay = (text: string) => {
    void safeCall(Service.QueryText(text, 'main'), (err) => setStatus(err, 'error'))
  }

  const empty = rows !== null && rows.length === 0
  const hasFilter = needle.trim() !== '' || service !== ''

  return (
    <div className="td-fav-page" data-section-id="favorites-history">
      <div className="td-fav-toolbar">
        <div className="td-segbar" role="tablist" aria-label={t('收藏')}>
          <button
            type="button"
            role="tab"
            aria-selected={!fav}
            className={`td-segbar__btn${!fav ? ' is-active' : ''}`}
            onClick={() => setTab('history')}
          >
            {t('历史')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={fav}
            className={`td-segbar__btn${fav ? ' is-active' : ''}`}
            onClick={() => setTab('favorites')}
          >
            {t('收藏')}
          </button>
        </div>

        <div className="td-search-box td-fav-toolbar__search">
          <Icon name="search" size={14} className="td-search-box__icon" />
          <input
            type="search"
            className="td-input td-search-box__input"
            value={needle}
            placeholder={t('搜索历史或收藏…')}
            aria-label={t('搜索历史或收藏…')}
            onChange={(e) => setNeedle(e.target.value)}
          />
        </div>

        <select
          className="td-select td-fav-toolbar__service"
          value={service}
          aria-label={t('按服务筛选')}
          onChange={(e) => setService(e.target.value)}
        >
          <option value="">{t('全部服务')}</option>
          {services.map((svc) => (
            <option key={svc.name} value={svc.name}>
              {svc.label || svc.name} ({svc.entries})
            </option>
          ))}
        </select>
      </div>

      <section className="td-settings-card td-fav-card">
        <div className="td-settings-card__header td-fav-card__header">
          <div className="td-fav-card__title-group">
            <h2 className="td-settings-card__title">
              {fav ? t('收藏的单词') : t('查询历史')}
            </h2>
            {rows !== null && (
              <span className="td-badge">{t('{n} 条', { n: rows.length })}</span>
            )}
          </div>

          <div className="td-fav-card__actions">
            <ConfirmButton
              label={
                <span className="td-inline-icon">
                  <Icon name="trash" size={13} />
                  <span>{t('清理')}</span>
                </span>
              }
              question={t('确认清空？')}
              title={
                fav
                  ? t('清空所有收藏？此操作不可撤销。')
                  : t('清空所有历史？收藏会保留。')
              }
              disabled={empty}
              onConfirm={clear}
            />

            <Popover
              open={menuOpen}
              onOpenChange={setMenuOpen}
              align="right"
              ariaLabel={t('导出')}
              trigger={
                <Button
                  size="sm"
                  disabled={empty}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((prev) => !prev)}
                >
                  <Icon name="export" size={13} />
                  <span>{t('导出')}</span>
                </Button>
              }
            >
              <PopoverItem onClick={() => exportRecords(true)}>
                <Icon name="starFilled" size={13} />
                <span>{t('导出收藏')}</span>
              </PopoverItem>
              <PopoverItem onClick={() => exportRecords(false)}>
                <Icon name="history" size={13} />
                <span>{t('导出历史')}</span>
              </PopoverItem>
            </Popover>
          </div>
        </div>

        <div className="td-fav-list">
          {rows === null ? (
            <div className="td-empty">
              <p className="td-empty__desc">{t('读取中…')}</p>
            </div>
          ) : empty ? (
            <div className="td-empty">
              <span className="td-empty__icon">
                <Icon name={fav ? 'star' : 'history'} size={20} />
              </span>
              <p className="td-empty__title">
                {hasFilter
                  ? t('没有匹配的记录')
                  : fav
                    ? t('暂无收藏')
                    : t('暂无查询记录')}
              </p>
            </div>
          ) : (
            rows.map((r) => (
              <div className="td-fav-row" key={r.id}>
                <div className="td-fav-row__content">
                  <div className="td-fav-row__source">{r.source}</div>
                  {r.target && <div className="td-fav-row__target">{r.target}</div>}
                  <div className="td-fav-row__meta">
                    <span>{formatStamp(r.createdAt)}</span>
                    {(r.services ?? []).map((svc) => (
                      <span className="td-badge" key={svc}>
                        {svc}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="td-fav-row__actions">
                  <IconButton
                    size="sm"
                    active={r.favorite}
                    label={r.favorite ? t('取消收藏') : t('收藏')}
                    onClick={() => toggleStar(r)}
                  >
                    <Icon name={r.favorite ? 'starFilled' : 'star'} size={14} />
                  </IconButton>
                  <Button size="sm" variant="ghost" onClick={() => replay(r.source)}>
                    <Icon name="search" size={13} />
                    <span>{t('查询')}</span>
                  </Button>
                  <IconButton
                    size="sm"
                    danger
                    label={t('删除')}
                    onClick={() => remove(r.id)}
                  >
                    <Icon name="trash" size={14} />
                  </IconButton>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
