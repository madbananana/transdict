// Caption buttons for Windows/Linux frameless windows (macOS uses native traffic lights).
import type { CSSProperties } from 'react'
import { isMac } from '../services/api'
import { t } from '../services/i18n'
import { Icon } from './Icon'

const region = (kind: 'minimize' | 'maximize'): CSSProperties =>
  ({ ['--wails-non-client-region']: kind } as CSSProperties)

export interface WindowControlsProps {
  onClose?: () => void
  maximizable?: boolean
}

export function WindowControls({ onClose, maximizable = true }: WindowControlsProps) {
  if (isMac) return null

  return (
    <div className="td-wincontrols wincontrols">
      <button
        type="button"
        className="td-wincontrols__btn winbtn"
        title={t('最小化')}
        aria-label={t('最小化')}
        style={region('minimize')}
      >
        <Icon name="minimize" size={14} strokeWidth={1.6} />
      </button>
      {maximizable && (
        <button
          type="button"
          className="td-wincontrols__btn winbtn"
          title={t('最大化')}
          aria-label={t('最大化')}
          style={region('maximize')}
        >
          <Icon name="maximize" size={14} strokeWidth={1.6} />
        </button>
      )}
      {onClose && (
        <button
          type="button"
          className="td-wincontrols__btn td-wincontrols__btn--close winbtn close"
          title={t('关闭')}
          aria-label={t('关闭')}
          onClick={onClose}
        >
          <Icon name="close" size={14} strokeWidth={1.6} />
        </button>
      )}
    </div>
  )
}

export default WindowControls
