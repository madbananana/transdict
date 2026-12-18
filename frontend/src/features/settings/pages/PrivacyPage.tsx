import { isMac } from '../../../services/api'
import { t } from '../../../services/i18n'
import { PermissionsCard } from '../components/PermissionsCard'

export function PrivacyPage() {
  return (
    <div className="td-settings-stack" data-section-id="privacy-statement">
      <section className="td-settings-card">
        <div className="td-settings-card__header">
          <h2 className="td-settings-card__title">{t('隐私声明')}</h2>
        </div>
        <div className="td-settings-card__body">
          <p className="td-settings-note td-settings-note--body">
            {t(
              '查询的文字与截图只会发送给「服务」页里启用的服务；历史、收藏、生词本与配置保存在本机用户目录，不会上传。',
            )}
          </p>
        </div>
      </section>

      {isMac && <PermissionsCard />}
    </div>
  )
}
