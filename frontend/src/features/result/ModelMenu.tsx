// Guaranteed-opaque model switcher menu built on Wave 2A's Popover primitive.
import { useEffect, useRef, useState } from 'react'
import { Icon, Popover, PopoverItem } from '../../components'
import { t } from '../../services/i18n'

export interface ModelMenuProps {
  model: string
  models?: string[] | null
  onSelect: (model: string) => void
  onOpenChange?: (open: boolean) => void
}

export function ModelMenu({ model, models, onSelect, onOpenChange }: ModelMenuProps) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<'bottom' | 'top'>('bottom')
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const list = models && models.length > 0 ? models : [model]

  const setMenuOpen = (next: boolean) => {
    if (next && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      setPlacement(spaceBelow < 180 && rect.top > 180 ? 'top' : 'bottom')
    }
    setOpen(next)
    onOpenChange?.(next)
  }

  // Close when the bound model resets across queries.
  useEffect(() => {
    setOpen(false)
    onOpenChange?.(false)
  }, [model, onOpenChange])

  if (!model) return null

  return (
    <Popover
      open={open}
      onOpenChange={setMenuOpen}
      align="left"
      placement={placement}
      role="listbox"
      ariaLabel={t('切换模型')}
      className="td-model-popover"
      trigger={
        <button
          ref={triggerRef}
          type="button"
          className={`td-model-chip${open ? ' is-open' : ''}`}
          title={model}
          aria-label={`${t('切换模型')}: ${model}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation()
            setMenuOpen(!open)
          }}
        >
          <span className="td-model-chip__text">{model}</span>
          <Icon name="chevronDown" size={11} className="td-model-chip__chev" />
        </button>
      }
    >
      {list.map((m) => {
        const selected = m === model
        return (
          <PopoverItem
            key={m}
            role="option"
            aria-selected={selected}
            selected={selected}
            onClick={(e) => {
              e.stopPropagation()
              setMenuOpen(false)
              if (!selected) onSelect(m)
            }}
          >
            <span className="td-model-option__check" aria-hidden="true">
              {selected ? <Icon name="check" size={12} /> : null}
            </span>
            <span className="td-model-option__label">{m}</span>
          </PopoverItem>
        )
      })}
    </Popover>
  )
}
