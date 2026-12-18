// Elevated, guaranteed-opaque Popover with Escape (capture-phase) and outside-click dismissal.
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'

export interface PopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: ReactNode
  children: ReactNode
  align?: 'left' | 'right'
  placement?: 'bottom' | 'top'
  role?: 'menu' | 'listbox' | 'dialog'
  ariaLabel?: string
  className?: string
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  align = 'right',
  placement = 'bottom',
  role = 'menu',
  ariaLabel,
  className = '',
}: PopoverProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      onOpenChange(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onOpenChange])

  return (
    <div className="td-popover-anchor">
      {trigger}
      {open && (
        <>
          <div
            className="td-popover-shade"
            aria-hidden="true"
            onClick={() => onOpenChange(false)}
          />
          <div
            className={`td-popover td-popover--${placement} td-popover--${align}${className ? ` ${className}` : ''}`}
            role={role}
            aria-label={ariaLabel}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </div>
        </>
      )}
    </div>
  )
}

export interface PopoverItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean
}

export function PopoverItem({ selected = false, className = '', type = 'button', role = 'menuitem', ...rest }: PopoverItemProps) {
  return (
    <button
      type={type}
      role={role}
      className={`td-popover__item${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      {...rest}
    />
  )
}

export function PopoverSeparator() {
  return <div className="td-popover__sep" role="separator" />
}
