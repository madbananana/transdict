import { Icon } from '../../components'
import { Service, safeCall } from '../../services/api'
import { t, useLocale } from '../../services/i18n'

export default function QueryIcon() {
  useLocale()

  return (
    <button
      type="button"
      className="td-qicon"
      title={t('查询')}
      aria-label={t('查询')}
      onClick={() => void safeCall(Service.IconQuery())}
    >
      <Icon name="translate" size={16} strokeWidth={2} />
    </button>
  )
}
