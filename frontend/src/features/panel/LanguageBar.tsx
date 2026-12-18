// Crisp Source <-> Target language bar with smooth swap button and >= 24px
// dictionary-only pill toggle.
import { Icon, IconButton } from '../../components'
import {
  accelHint, flagFor, isMac, langName, langOption, pickableLangs,
  type Config, type Lang, type Response,
} from '../../services/api'
import { t } from '../../services/i18n'

export interface LanguageBarProps {
  cfg: Config | null
  langs: Lang[]
  langNames: Record<string, string>
  res: Response | null
  source: string
  target: string
  shownDetected: string
  detectedName: string
  narrow: boolean
  dictOnly: boolean
  onSourceChange: (code: string) => void
  onTargetChange: (code: string) => void
  onSwap: () => void
  onToggleDictOnly: () => void
}

export function LanguageBar({
  cfg,
  langs,
  langNames,
  res,
  source,
  target,
  shownDetected,
  detectedName,
  narrow,
  dictOnly,
  onSourceChange,
  onTargetChange,
  onSwap,
  onToggleDictOnly,
}: LanguageBarProps) {
  const sourceName =
    source === 'auto'
      ? t('自动检测')
      : langs.find((l) => l.code === source)?.name ?? source
  const targetName =
    target === 'auto'
      ? t('自动选择')
      : langs.find((l) => l.code === target)?.name ?? target

  const sourceFlag =
    source === 'auto'
      ? flagFor(shownDetected !== 'auto' ? shownDetected : undefined) || '🌐'
      : flagFor(source)
  const targetFlag =
    target === 'auto'
      ? flagFor(res?.targetLang) || '🌐'
      : flagFor(target)

  const pickable = pickableLangs(langs)

  return (
    <div className="td-langbar" data-fit-chrome="true">
      <div className="td-langbar__pair">
        <label
          className="td-lang-picker"
          title={source === 'auto' && detectedName ? detectedName : undefined}
        >
          <span className="td-lang-picker__face">
            {isMac && !narrow && sourceFlag && (
              <span className="td-lang-picker__flag" aria-hidden="true">
                {sourceFlag}
              </span>
            )}
            <span className="td-lang-picker__name">{sourceName}</span>
            <Icon name="chevronDown" size={12} className="td-lang-picker__chev" />
          </span>
          <select
            className="td-lang-picker__select"
            value={source}
            aria-label={t('源语言')}
            onChange={(e) => onSourceChange(e.target.value)}
          >
            <option value="auto">{langOption('auto', t('自动检测'))}</option>
            {pickable.map((l) => (
              <option key={l.code} value={l.code}>
                {langOption(l.code, l.name)}
              </option>
            ))}
          </select>
        </label>

        <IconButton
          size="sm"
          label={t('交换语言')}
          tooltip={`${t('交换语言')}${accelHint(cfg, 'toggle')}`}
          className="td-langbar__swap"
          onClick={onSwap}
        >
          <Icon name="swap" size={14} />
        </IconButton>

        <label
          className="td-lang-picker"
          title={
            target === 'auto' && res?.targetLang
              ? langName(res.targetLang, langNames) || res.targetLang
              : undefined
          }
        >
          <span className="td-lang-picker__face">
            {isMac && !narrow && targetFlag && (
              <span className="td-lang-picker__flag" aria-hidden="true">
                {targetFlag}
              </span>
            )}
            <span className="td-lang-picker__name">{targetName}</span>
            <Icon name="chevronDown" size={12} className="td-lang-picker__chev" />
          </span>
          <select
            className="td-lang-picker__select"
            value={target}
            aria-label={t('目标语言')}
            onChange={(e) => onTargetChange(e.target.value)}
          >
            <option value="auto">{langOption('auto', t('自动选择'))}</option>
            {pickable.map((l) => (
              <option key={l.code} value={l.code}>
                {langOption(l.code, l.name)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <button
        type="button"
        className={`td-chip td-dict-toggle${dictOnly ? ' is-active' : ''}`}
        aria-pressed={dictOnly}
        title={t('只查词典，不调用翻译服务')}
        onClick={onToggleDictOnly}
      >
        <Icon name="book" size={12} />
        <span>{t('仅词典')}</span>
      </button>
    </div>
  )
}
