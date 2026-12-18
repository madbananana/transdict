// Accessible Modal dialog with Escape key handling, backdrop click dismissal,
// and focus management (restores prior focus when closed).
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { t } from '../services/i18n'
import { IconButton } from './Button'
import { Icon } from './Icon'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  ariaLabel?: string
  size?: 'sm' | 'md' | 'lg'
  footer?: ReactNode
  children: ReactNode
}

export function Modal({
  open,
  onClose,
  title,
  ariaLabel,
  size = 'md',
  footer,
  children,
}: ModalProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const prevFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    prevFocus.current = document.activeElement as HTMLElement | null
    const focusTimer = window.requestAnimationFrame(() => {
      const target = dialogRef.current?.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      ;(target ?? dialogRef.current)?.focus()
    })

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.cancelAnimationFrame(focusTimer)
      window.removeEventListener('keydown', onKey, true)
      prevFocus.current?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="td-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={`td-modal td-modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel : undefined}
        tabIndex={-1}
      >
        {title && (
          <div className="td-modal__header">
            <h2 id={titleId} className="td-modal__title">{title}</h2>
            <IconButton size="sm" label={t('关闭')} onClick={onClose}>
              <Icon name="close" size={14} />
            </IconButton>
          </div>
        )}
        <div className="td-modal__body">{children}</div>
        {footer && <div className="td-modal__footer">{footer}</div>}
      </div>
    </div>
  )
}
