// Shared result helper utilities and interactive copy button with checkmark feedback.
import { useEffect, useState, type MouseEvent } from 'react'
import { Button, Icon, IconButton } from '../../components'
import { Service, openURL, safeCall } from '../../services/api'
import { t } from '../../services/i18n'

export type Notice = (msg: string) => void

export function followLinks(e: MouseEvent<HTMLDivElement>) {
  const link = (e.target as HTMLElement).closest?.('a')
  if (!link) return
  e.preventDefault()
  openURL(link.getAttribute('href') ?? '')
}

export function formatLatency(ms?: number): string {
  if (!ms || ms <= 0) return ''
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
}

export function topBarClick(toggle: () => void) {
  return (e: MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, textarea, select, [role="listbox"], [role="menu"]')) return
    toggle()
  }
}

export interface CopyActionProps {
  text: string
  label?: string
  notice?: Notice
  disabled?: boolean
  iconOnly?: boolean
}

export function CopyAction({ text, label, notice, disabled, iconOnly = false }: CopyActionProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = () => {
    void safeCall(Service.CopyText(text), () => notice?.(t('复制失败，请手动选择文字'))).then((ok) => {
      if (ok) setCopied(true)
      else if (ok === false) notice?.(t('复制失败，请手动选择文字'))
    })
  }

  if (iconOnly) {
    return (
      <IconButton
        size="sm"
        label={copied ? t('已复制') : (label ?? t('拷贝文本'))}
        active={copied}
        disabled={disabled}
        onClick={copy}
      >
        <Icon name={copied ? 'check' : 'copy'} size={14} />
      </IconButton>
    )
  }

  return (
    <Button
      size="sm"
      disabled={disabled}
      className={copied ? 'td-copy-btn is-copied' : 'td-copy-btn'}
      onClick={copy}
    >
      <Icon name={copied ? 'check' : 'copy'} size={13} />
      <span>{copied ? t('已复制') : (label ?? t('复制'))}</span>
    </Button>
  )
}
