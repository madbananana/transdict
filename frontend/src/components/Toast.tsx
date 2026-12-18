// Semantic Toast / Status banner supporting info, success, warning, and error tones.
// Replaces Settings.tsx's red-error-only status line.
import type { ReactNode } from 'react'
import { t } from '../services/i18n'
import { IconButton } from './Button'
import { Icon, type IconName } from './Icon'

export type ToastTone = 'info' | 'success' | 'warning' | 'error'

const toneIcon: Record<ToastTone, IconName> = {
  info: 'info',
  success: 'checkCircle',
  warning: 'alertTriangle',
  error: 'alertCircle',
}

export interface ToastProps {
  tone?: ToastTone
  message: ReactNode
  action?: ReactNode
  onDismiss?: () => void
  className?: string
}

export function Toast({ tone = 'info', message, action, onDismiss, className = '' }: ToastProps) {
  return (
    <div
      className={`td-toast td-toast--${tone}${className ? ` ${className}` : ''}`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
    >
      <span className="td-toast__icon">
        <Icon name={toneIcon[tone]} size={15} />
      </span>
      <span className="td-toast__msg">{message}</span>
      {(action || onDismiss) && (
        <span className="td-toast__actions">
          {action}
          {onDismiss && (
            <IconButton size="sm" label={t('关闭')} onClick={onDismiss}>
              <Icon name="close" size={13} />
            </IconButton>
          )}
        </span>
      )}
    </div>
  )
}
