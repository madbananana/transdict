// In-place two-click destructive confirmation button (Wails webview does not
// display window.confirm). First click arms it; second click confirms; 4s
// timeout automatically disarms it.
import { useEffect, useState, type ReactNode } from 'react'

export interface ConfirmButtonProps {
  label: ReactNode
  question: string
  title?: string
  className?: string
  disabled?: boolean
  onConfirm: () => void
}

export function ConfirmButton({
  label,
  question,
  title,
  className = '',
  disabled = false,
  onConfirm,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 4000)
    return () => window.clearTimeout(timer)
  }, [armed])

  return (
    <button
      type="button"
      className={`${className || 'td-btn td-btn--sm td-btn--danger'}${armed ? ' td-btn--armed armed' : ''}`}
      title={title}
      disabled={disabled}
      aria-live="polite"
      onClick={() => {
        if (!armed) {
          setArmed(true)
          return
        }
        setArmed(false)
        onConfirm()
      }}
    >
      {armed ? question : label}
    </button>
  )
}
