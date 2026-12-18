import { Button, Modal, ServiceBadge } from '../../../components'
import type { ServiceType } from '../../../services/api'
import { requirementLabel, t } from '../../../services/i18n'
import { REQUIREMENT_ORDER, requirementOf } from '../types'

export function AddServiceModal({
  open,
  types,
  picked,
  onToggle,
  onCancel,
  onAdd,
}: {
  open: boolean
  types: ServiceType[]
  picked: string[]
  onToggle: (kind: string) => void
  onCancel: () => void
  onAdd: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={t('添加服务')}
      size="lg"
      footer={
        <>
          <Button onClick={onCancel}>{t('取消')}</Button>
          <Button variant="primary" disabled={picked.length === 0} onClick={onAdd}>
            {t('好')}
          </Button>
        </>
      }
    >
      {types.length === 0 ? (
        <div className="td-empty">
          <p className="td-empty__desc">{t('已添加全部服务')}</p>
        </div>
      ) : (
        <div className="td-addsvc-groups">
          {REQUIREMENT_ORDER.map((req) => {
            const items = types.filter((s) => requirementOf(s.kind, s) === req)
            if (items.length === 0) return null
            return (
              <div className="td-addsvc-group" key={req}>
                <h3 className="td-addsvc-group__title">{requirementLabel(req)}</h3>
                <div className="td-addsvc-grid">
                  {items.map((s) => {
                    const active = picked.includes(s.kind)
                    return (
                      <button
                        type="button"
                        key={s.kind}
                        className={`td-addsvc-tile${active ? ' is-selected' : ''}`}
                        aria-pressed={active}
                        onClick={() => onToggle(s.kind)}
                      >
                        <ServiceBadge kind={s.kind} label={s.name} size="md" />
                        <span className="td-addsvc-tile__name" title={s.name}>
                          {s.name}
                        </span>
                        {s.free && (
                          <span className="td-badge td-badge--success">{t('免费')}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
