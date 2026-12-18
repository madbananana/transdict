import { useEffect, useState } from 'react'
import { Button, Icon, IconButton } from '../../../components'
import { Service, SettingsService, safeCall, type Field, type Provider, type ServiceType } from '../../../services/api'
import { t } from '../../../services/i18n'
import { ModelFetchModal } from '../modals/ModelFetchModal'
import { fieldOf, setField, type RunAction, type SetStatus } from '../types'
import { SettingsGlyph, type GlyphName } from './SettingsGlyph'

export function ProviderField({
  field,
  value,
  onSave,
  run,
  setStatus,
  icon,
}: {
  field: Field
  value: string
  onSave: (v: string) => void
  run: RunAction
  setStatus?: SetStatus
  icon?: GlyphName
}) {
  const [draft, setDraft] = useState(value)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    setDraft(value)
  }, [value])

  const commit = () => {
    if (draft !== value) onSave(draft)
  }

  return (
    <label className="td-field">
      <span className="td-field__label">
        {icon && <SettingsGlyph name={icon} />}
        <span>{field.label}</span>
        {field.required && <span className="td-badge td-badge--warning">{t('必填')}</span>}
      </span>

      {field.options?.length ? (
        <select
          className="td-select"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            onSave(e.target.value)
          }}
        >
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : field.text ? (
        <textarea
          className="td-textarea"
          rows={4}
          value={draft}
          placeholder={field.placeholder}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
        />
      ) : (
        <span className="td-field__control">
          <input
            className="td-input"
            type={field.secret && !shown ? 'password' : 'text'}
            value={draft}
            placeholder={field.placeholder}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
            }}
          />
          {field.secret && (
            <IconButton
              size="sm"
              label={shown ? t('隐藏') : t('显示')}
              onClick={() => setShown((prev) => !prev)}
            >
              <Icon name={shown ? 'eyeOff' : 'eye'} size={14} />
            </IconButton>
          )}
          {field.folder && (
            <Button
              size="sm"
              onClick={() => {
                void safeCall(Service.PickDirectory(), (err) => setStatus?.(err, 'error')).then((dir) => {
                  if (dir) {
                    setDraft(dir)
                    run(t('选择文件夹…'), async () => {
                      onSave(dir)
                    })
                  }
                })
              }}
            >
              <Icon name="folder" size={13} />
              {t('浏览…')}
            </Button>
          )}
        </span>
      )}

      {field.note && <span className="td-field__note">{field.note}</span>}
    </label>
  )
}

export function ProviderFields({
  p,
  fields,
  meta,
  run,
  setStatus,
}: {
  p: Provider
  fields: Field[]
  meta?: ServiceType
  run: RunAction
  setStatus?: SetStatus
}) {
  // Translate providers expose `supportedModels` (multi-select), whereas OCR
  // `vision` exposes `model` with FetchModels: true (single-select).
  const hasSupportedModels = (meta?.fields ?? []).some((f) => f.key === 'supportedModels')

  return (
    <div className="td-provider-fields">
      {fields.map((f) => {
        const showMultiFetch = meta?.fetchModels && f.key === 'supportedModels'
        const showSingleFetch = meta?.fetchModels && !hasSupportedModels && f.key === 'model'
        return (
          <div className="td-provider-field-block" key={f.key}>
            <ProviderField
              field={f}
              value={fieldOf(p, f.key)}
              run={run}
              setStatus={setStatus}
              onSave={(v) => {
                run(t('保存…'), () => SettingsService.UpdateProvider(setField(p, f.key, v)))
              }}
            />
            {showMultiFetch && (
              <ModelFetchModal p={p} run={run} local={!!meta.fetchLocalModels} mode="multi" />
            )}
            {showSingleFetch && (
              <ModelFetchModal p={p} run={run} local={!!meta.fetchLocalModels} mode="single" />
            )}
          </div>
        )
      })}
    </div>
  )
}

export function ProviderProbe({ id }: { id: string }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    setMsg(null)
    setBusy(false)
  }, [id])

  const test = () => {
    setBusy(true)
    setMsg(null)
    void safeCall(SettingsService.TestProvider(id), (err) => setMsg({ ok: false, text: err }))
      .then((text) => {
        if (text !== undefined) setMsg({ ok: true, text })
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className="td-provider-probe">
      <Button size="sm" disabled={busy} onClick={test}>
        <Icon name="checkCircle" size={13} />
        {busy ? t('验证中…') : t('验证')}
      </Button>
      {msg && (
        <span className={`td-badge ${msg.ok ? 'td-badge--success' : 'td-badge--danger'}`}>
          {msg.ok
            ? t('验证成功 🎉 {text}', { text: msg.text })
            : t('验证失败 💔 {err}', { err: msg.text })}
        </span>
      )}
    </div>
  )
}
