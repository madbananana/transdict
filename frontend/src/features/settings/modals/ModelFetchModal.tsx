import { useState } from 'react'
import { Button, Icon, Modal } from '../../../components'
import { SettingsService, safeCall, type Provider } from '../../../services/api'
import { t } from '../../../services/i18n'
import { fieldOf, setField, type RunAction } from '../types'

export function ModelFetchModal({
  p,
  run,
  local = false,
  mode = 'multi',
}: {
  p: Provider
  run: RunAction
  local?: boolean
  mode?: 'multi' | 'single'
}) {
  const [models, setModels] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const action = local ? t('获取本地模型') : t('从云端获取模型')

  const fetchModels = () => {
    setBusy(true)
    setErr('')
    setQuery('')
    void safeCall(SettingsService.FetchModels(p.id), (msg) => setErr(msg))
      .then((list) => {
        if (list === undefined) return
        const all = list ?? []
        if (mode === 'single') {
          const cur = fieldOf(p, 'model').trim()
          setModels(all)
          setPicked(cur && all.includes(cur) ? [cur] : all.slice(0, 1))
        } else {
          const saved = fieldOf(p, 'supportedModels')
            .split(/[,，]/)
            .map((m) => m.trim())
            .filter(Boolean)
          setModels(all)
          setPicked(saved.length ? all.filter((m) => saved.includes(m)) : all)
        }
      })
      .finally(() => setBusy(false))
  }

  const shown = (models ?? []).filter((m) =>
    m.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const allShown = shown.length > 0 && shown.every((m) => picked.includes(m))

  const toggleItem = (m: string) => {
    if (mode === 'single') {
      setPicked([m])
      return
    }
    setPicked((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]))
  }

  const commit = () => {
    setModels(null)
    if (mode === 'single') {
      const chosen = picked[0] ?? ''
      if (!chosen) return
      run(t('保存…'), () => SettingsService.UpdateProvider(setField(p, 'model', chosen)))
      return
    }
    run(t('保存…'), () =>
      SettingsService.UpdateProvider(setField(p, 'supportedModels', picked.join(', '))),
    )
  }

  return (
    <div className="td-modelfetch">
      <Button size="sm" disabled={busy} onClick={fetchModels}>
        <Icon name="refresh" size={13} />
        {busy ? t('获取模型…') : action}
      </Button>
      {err && <span className="td-field-error">{err}</span>}

      <Modal
        open={models !== null}
        onClose={() => setModels(null)}
        title={action}
        size="md"
        footer={
          <>
            {mode === 'multi' && (models?.length ?? 0) > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setPicked(
                    allShown
                      ? picked.filter((m) => !shown.includes(m))
                      : [...new Set([...picked, ...shown])],
                  )
                }
              >
                {allShown ? t('取消全选') : t('全选')}
              </Button>
            )}
            <span className="td-spacer" />
            <Button onClick={() => setModels(null)}>{t('取消')}</Button>
            <Button variant="primary" disabled={mode === 'single' && picked.length === 0} onClick={commit}>
              {t('好')}
            </Button>
          </>
        }
      >
        {(models?.length ?? 0) === 0 ? (
          <p className="td-settings-note">{t('没有获取到模型')}</p>
        ) : (
          <div className="td-model-picker">
            <div className="td-search-box">
              <Icon name="search" size={14} className="td-search-box__icon" />
              <input
                type="search"
                className="td-input td-search-box__input"
                value={query}
                placeholder={t('搜索模型')}
                aria-label={t('搜索模型')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {shown.length === 0 ? (
              <p className="td-settings-note">{t('没有匹配的模型')}</p>
            ) : (
              <div className="td-model-picker__list" role="group" aria-label={t('支持的模型')}>
                {shown.map((m) => (
                  <label key={m} className="td-model-picker__row">
                    <input
                      type={mode === 'single' ? 'radio' : 'checkbox'}
                      name={mode === 'single' ? `model-${p.id}` : undefined}
                      checked={picked.includes(m)}
                      onChange={() => toggleItem(m)}
                    />
                    <span>{m}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
