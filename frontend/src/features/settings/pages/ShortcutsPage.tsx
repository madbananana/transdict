import { useCallback, useEffect, useState } from 'react'
import { Icon, IconButton, Toast } from '../../../components'
import { appAccel, appActions } from '../../../lib/appkeys'
import {
  Service,
  SettingsService,
  isMac,
  prettyShortcut,
  safeCall,
  type Config,
  type Label,
  type ShortcutProblem,
} from '../../../services/api'
import { platformModifierHint, t } from '../../../services/i18n'
import type { RunAction, SetStatus } from '../types'

const namedKeys: Record<string, string> = {
  ' ': 'space',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  enter: 'return',
  escape: 'esc',
  ',': 'comma',
}

function nameable(key: string): boolean {
  return /^[a-z0-9]$/.test(key) || /^f([1-9]|1[0-2])$/.test(key) || /^[/=;.'`[\]-]$/.test(key)
}

function accelOf(e: KeyboardEvent): string {
  const mods: string[] = []
  if (e.ctrlKey) mods.push('ctrl')
  if (e.altKey) mods.push('alt')
  if (e.shiftKey) mods.push('shift')
  if (e.metaKey) mods.push(isMac ? 'cmd' : 'win')
  const key = e.key.toLowerCase()
  const name = namedKeys[key] ?? (nameable(key) ? key : '')
  if (!mods.length || !name) return ''
  return [...mods, name].join('+')
}

const slotOrder = [
  'input',
  'capture',
  'selection',
  'toggleSelect',
  'clipboard',
  'polish',
  'replace',
  'silentOcr',
  'ocrShot',
  'ocrClipboard',
  'ocrWindow',
  'odict',
  'settings',
]

function slotRank(key: string): number {
  const i = slotOrder.indexOf(key)
  return i === -1 ? slotOrder.length : i
}

export function ShortcutsPage({
  cfg,
  slots,
  run,
  setStatus,
  visibleSections,
}: {
  cfg: Config
  slots: Label[]
  run: RunAction
  setStatus: SetStatus
  visibleSections?: Set<string> | null
}) {
  const [rec, setRec] = useState('')
  const [dead, setDead] = useState<ShortcutProblem[]>([])
  const [conflict, setConflict] = useState<{ key: string; name: string } | null>(null)

  const refreshDead = useCallback(() => {
    void safeCall(Service.ShortcutProblems()).then((p) => setDead(p ?? []))
  }, [])

  useEffect(() => {
    refreshDead()
  }, [refreshDead])

  const rebind = useCallback(
    (slot: string, accel: string, label = t('绑定…')) =>
      run(label, async () => {
        if (slot.startsWith('app:')) {
          await SettingsService.SetAppShortcut(slot.slice(4), accel)
        } else {
          await SettingsService.SetShortcut(slot, accel)
        }
        refreshDead()
      }),
    [run, refreshDead],
  )

  const conflictOwner = useCallback(
    (accel: string, slot: string): string | undefined => {
      for (const s of slots) {
        if (s.key === slot) continue
        if ((cfg.shortcuts?.[s.key] ?? []).includes(accel)) return s.name
      }
      for (const a of appActions) {
        if (`app:${a.action}` === slot) continue
        if (appAccel(cfg, a.action) === accel) return t(a.label)
      }
      return undefined
    },
    [cfg, slots],
  )

  useEffect(() => {
    if (!rec) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRec('')
        setStatus(null)
        return
      }
      const accel = accelOf(e)
      if (!accel) {
        setStatus(t('至少需要一个修饰键（{mods}）', { mods: platformModifierHint(isMac) }), 'warning')
        return
      }
      const owner = conflictOwner(accel, rec)
      if (owner) {
        setConflict({ key: prettyShortcut(accel), name: owner })
        setRec('')
        setStatus(null)
        return
      }
      setConflict(null)
      rebind(rec, accel)
      setRec('')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [rec, conflictOwner, rebind, setStatus])

  const show = (id: string) => !visibleSections || visibleSections.has(id)

  if (slots.length === 0) {
    return <p className="td-settings-note">{t('载入快捷键…')}</p>
  }

  return (
    <div className="td-settings-stack">
      {conflict && (
        <Toast
          tone="warning"
          message={
            <>
              <strong>{t('快捷键"{key}"，无法使用', { key: conflict.key })}</strong>
              {' — '}
              {t('当前快捷键无法使用，因为它已被 "{name}"占用', { name: conflict.name })}
            </>
          }
          onDismiss={() => setConflict(null)}
        />
      )}

      {dead.length > 0 && (
        <div className="td-shortcut-alerts">
          {dead.map((p, i) => (
            <Toast
              key={`${p.accel}-${i}`}
              tone="error"
              message={
                p.accel
                  ? t('{key} 注册失败，可能已被其他程序占用：{err}', {
                      key: prettyShortcut(p.accel),
                      err: p.err,
                    })
                  : t('清除旧快捷键失败：{err}', { err: p.err })
              }
            />
          ))}
        </div>
      )}

      {show('shortcuts-global') && (
        <section className="td-settings-card" data-section-id="shortcuts-global">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('全局快捷键')}</h2>
          </div>
          <div className="td-settings-card__body">
            {[...slots]
              .sort((a, b) => slotRank(a.key) - slotRank(b.key))
              .map((s) => {
                const accels = cfg.shortcuts?.[s.key] ?? []
                const recording = rec === s.key
                return (
                  <div className="td-shortcut-row" key={s.key}>
                    <span className="td-shortcut-row__label">{s.name}</span>
                    <div className="td-shortcut-row__controls">
                      <button
                        type="button"
                        className={`td-key-recorder${recording ? ' is-recording' : ''}${
                          accels.length === 0 ? ' is-empty' : ''
                        }`}
                        aria-pressed={recording}
                        aria-label={`${s.name}: ${
                          recording
                            ? t('按组合键…')
                            : accels.length
                              ? accels.map(prettyShortcut).join(' / ')
                              : t('未设置')
                        }`}
                        onClick={() => {
                          setConflict(null)
                          setRec(recording ? '' : s.key)
                        }}
                      >
                        {recording
                          ? t('按组合键…')
                          : accels.length
                            ? accels.map(prettyShortcut).join(' / ')
                            : t('未设置')}
                      </button>
                      {accels.length > 0 && !recording && (
                        <IconButton
                          size="sm"
                          label={t('清除')}
                          onClick={() => rebind(s.key, '', t('解绑…'))}
                        >
                          <Icon name="close" size={13} />
                        </IconButton>
                      )}
                    </div>
                  </div>
                )
              })}
          </div>
        </section>
      )}

      {show('shortcuts-inapp') && (
        <section className="td-settings-card" data-section-id="shortcuts-inapp">
          <div className="td-settings-card__header">
            <h2 className="td-settings-card__title">{t('应用内快捷键')}</h2>
          </div>
          <div className="td-settings-card__body">
            {appActions.map(({ action, label }) => {
              const id = `app:${action}`
              const accel = appAccel(cfg, action)
              const recording = rec === id
              const displayLabel = t(label)
              return (
                <div className="td-shortcut-row" key={action}>
                  <span className="td-shortcut-row__label">{displayLabel}</span>
                  <div className="td-shortcut-row__controls">
                    <button
                      type="button"
                      className={`td-key-recorder${recording ? ' is-recording' : ''}${
                        !accel ? ' is-empty' : ''
                      }`}
                      aria-pressed={recording}
                      aria-label={`${displayLabel}: ${
                        recording ? t('按组合键…') : accel ? prettyShortcut(accel) : t('未设置')
                      }`}
                      onClick={() => {
                        setConflict(null)
                        setRec(recording ? '' : id)
                      }}
                    >
                      {recording ? t('按组合键…') : accel ? prettyShortcut(accel) : t('未设置')}
                    </button>
                    {accel && !recording && (
                      <IconButton
                        size="sm"
                        label={t('清除')}
                        onClick={() => rebind(id, '', t('解绑…'))}
                      >
                        <Icon name="close" size={13} />
                      </IconButton>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
