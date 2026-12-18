// AA-compliant language detection chip ("识别为 XX") backed by Wave 2A Popover.
import { useState } from 'react'
import { Icon, Popover, PopoverItem } from '../../components'
import { langOption, pickableLangs, type Lang } from '../../services/api'
import { t } from '../../services/i18n'

export interface DetectChipProps {
  label: string
  current: string
  disabled?: boolean
  langs: Lang[]
  onPick: (code: string) => void
}

export function DetectChip({ label, current, disabled = false, langs, onPick }: DetectChipProps) {
  const [open, setOpen] = useState(false)

  return (
    <Popover
      open={open && !disabled}
      onOpenChange={setOpen}
      align="left"
      placement="bottom"
      role="listbox"
      ariaLabel={t('源语言')}
      className="td-detect-popover"
      trigger={
        <button
          type="button"
          className="td-detect-chip"
          title={t('识别为 {lang}', { lang: label })}
          aria-haspopup="listbox"
          aria-expanded={open && !disabled}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="td-detect-chip__lead">{t('识别为')}</span>
          <span className="td-detect-chip__lang">{label}</span>
          {!disabled && <Icon name="chevronDown" size={11} className="td-detect-chip__chev" />}
        </button>
      }
    >
      {pickableLangs(langs).map((l) => {
        const selected = current === l.code
        return (
          <PopoverItem
            key={l.code}
            role="option"
            aria-selected={selected}
            selected={selected}
            onClick={() => {
              setOpen(false)
              onPick(l.code)
            }}
          >
            <span className="td-detect-option__check" aria-hidden="true">
              {selected ? <Icon name="check" size={12} /> : null}
            </span>
            <span>{langOption(l.code, l.name)}</span>
          </PopoverItem>
        )
      })}
    </Popover>
  )
}
