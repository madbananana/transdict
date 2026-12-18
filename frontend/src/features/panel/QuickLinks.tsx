// External quick-link icons (Google, Apple Dictionary, Eudic) in the panel titlebar.
import type { ReactNode } from 'react'
import { DictionaryMark, EudicMark, GoogleMark, IconButton } from '../../components'
import { accelHint, isMac, type Config } from '../../services/api'
import { t } from '../../services/i18n'
import type { QuickLink } from '../../lib/links'

export interface QuickLinksProps {
  cfg: Config | null
  onOpen: (kind: QuickLink) => void
}

export function QuickLinks({ cfg, onOpen }: QuickLinksProps) {
  const items: { kind: QuickLink; on: boolean; label: string; tooltip: string; icon: ReactNode }[] = [
    {
      kind: 'google',
      on: !!cfg?.showGoogleLink,
      label: t('通过 Google 搜索'),
      tooltip: `${t('通过 Google 搜索')}${accelHint(cfg, 'google')}`,
      icon: <GoogleMark size={14} />,
    },
    {
      kind: 'apple',
      on: isMac && !!cfg?.showAppleDictLink,
      label: t('在苹果词典中打开'),
      tooltip: `${t('在苹果词典中打开')}${accelHint(cfg, 'appleDic')}`,
      icon: <DictionaryMark size={14} />,
    },
    {
      kind: 'eudic',
      on: !!cfg?.showEudicLink,
      label: t('在欧路词典中打开'),
      tooltip: `${t('在欧路词典中打开')}${accelHint(cfg, 'eudic')}`,
      icon: <EudicMark size={14} />,
    },
  ]

  const shown = items.filter((i) => i.on)
  if (shown.length === 0) return null

  return (
    <div className="td-quicklinks">
      {shown.map((i) => (
        <IconButton
          key={i.kind}
          size="sm"
          label={i.label}
          tooltip={i.tooltip}
          onClick={() => onOpen(i.kind)}
        >
          {i.icon}
        </IconButton>
      ))}
    </div>
  )
}
