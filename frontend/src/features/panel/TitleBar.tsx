// Frameless panel titlebar with drag region, Pin + QuickLinks on the left,
// primary capture/history/settings tools + opaque Quick Actions Popover +
// platform window controls / close button on the right.
import { Icon, IconButton, Popover, PopoverItem, PopoverSeparator, WindowControls } from '../../components'
import { accelHint, isMac, prettyShortcut, type Config } from '../../services/api'
import { t } from '../../services/i18n'
import type { QuickLink } from '../../lib/links'
import { QuickLinks } from './QuickLinks'

export interface TitleBarProps {
  cfg: Config | null
  pinned: boolean
  dictOnly: boolean
  menuOpen: boolean
  canFavorite: boolean
  onMenuOpenChange: (open: boolean) => void
  onTogglePin: () => void
  onOpenExternal: (kind: QuickLink) => void
  onCapture: () => void
  onSelection: () => void
  onClipboard: () => void
  onOpenHistory: () => void
  onOpenSettings: () => void
  onOpenLogs: () => void
  onFavorite: () => void
  onRewrite: (action: 'newline' | 'comments' | 'words') => void
  onToggleDictOnly: () => void
  onStepFont: (delta: number) => void
  onClose: () => void
}

export function TitleBar({
  cfg,
  pinned,
  dictOnly,
  menuOpen,
  canFavorite,
  onMenuOpenChange,
  onTogglePin,
  onOpenExternal,
  onCapture,
  onSelection,
  onClipboard,
  onOpenHistory,
  onOpenSettings,
  onOpenLogs,
  onFavorite,
  onRewrite,
  onToggleDictOnly,
  onStepFont,
  onClose,
}: TitleBarProps) {
  const fontSize = Number(cfg?.resultFont || '1') || 1
  const settingsHint = prettyShortcut('cmd+,')

  return (
    <header className="td-titlebar" data-fit-chrome="true">
      <div className="td-titlebar__left">
        <IconButton
          size="sm"
          active={pinned}
          label={pinned ? t('取消钉住') : t('钉住窗口')}
          tooltip={`${pinned ? t('取消钉住') : t('钉住窗口')}${accelHint(cfg, 'pin')}`}
          aria-pressed={pinned}
          onClick={onTogglePin}
        >
          <Icon name={pinned ? 'pinFilled' : 'pin'} size={14} />
        </IconButton>
        <QuickLinks cfg={cfg} onOpen={onOpenExternal} />
      </div>

      <div className="td-titlebar__drag" aria-hidden="true" />

      <div className="td-titlebar__right">
        <IconButton size="sm" label={t('截图翻译')} onClick={onCapture}>
          <Icon name="camera" size={14} />
        </IconButton>
        <IconButton size="sm" label={t('划词翻译')} onClick={onSelection}>
          <Icon name="cursor" size={14} />
        </IconButton>
        <IconButton size="sm" label={t('剪贴板')} onClick={onClipboard}>
          <Icon name="clipboard" size={14} />
        </IconButton>
        <IconButton size="sm" label={t('历史')} onClick={onOpenHistory}>
          <Icon name="history" size={14} />
        </IconButton>
        <IconButton
          size="sm"
          label={t('设置')}
          tooltip={`${t('设置')}, ${settingsHint}`}
          onClick={onOpenSettings}
        >
          <Icon name="settings" size={14} />
        </IconButton>

        {cfg?.showQuickActionButton !== false && (
          <Popover
            open={menuOpen}
            onOpenChange={onMenuOpenChange}
            align="right"
            placement="bottom"
            role="menu"
            ariaLabel={t('快捷动作')}
            className="td-quick-popover"
            trigger={
              <IconButton
                size="sm"
                active={menuOpen}
                label={t('快捷动作')}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => onMenuOpenChange(!menuOpen)}
              >
                <Icon name="quickAction" size={14} />
              </IconButton>
            }
          >
            <PopoverItem disabled={!canFavorite} onClick={onFavorite}>
              <Icon name="star" size={13} />
              <span>{t('添加到收藏')}</span>
            </PopoverItem>
            <PopoverSeparator />
            <PopoverItem onClick={() => onRewrite('newline')}>
              <span>{t('将换行符替换为空格')}</span>
            </PopoverItem>
            <PopoverItem onClick={() => onRewrite('comments')}>
              <span>{t('去除代码注释符号')}</span>
            </PopoverItem>
            <PopoverItem onClick={() => onRewrite('words')}>
              <span>{t('单词分词')}</span>
            </PopoverItem>
            <PopoverSeparator />
            <div className="td-font-stepper" role="group" aria-label={t('字号')}>
              <span className="td-font-stepper__label">{t('字号')}</span>
              <div className="td-font-stepper__controls">
                <IconButton
                  size="sm"
                  label={t('减小字体')}
                  disabled={fontSize <= 1}
                  onClick={() => onStepFont(-1)}
                >
                  <Icon name="minus" size={12} />
                </IconButton>
                <span className="td-font-stepper__value">{`${fontSize}/5`}</span>
                <IconButton
                  size="sm"
                  label={t('增大字体')}
                  disabled={fontSize >= 5}
                  onClick={() => onStepFont(1)}
                >
                  <Icon name="plus" size={12} />
                </IconButton>
              </div>
            </div>
            <PopoverItem
              selected={dictOnly}
              onClick={() => {
                onMenuOpenChange(false)
                onToggleDictOnly()
              }}
            >
              <Icon name={dictOnly ? 'check' : 'book'} size={13} />
              <span>{t('仅词典')}</span>
            </PopoverItem>
            <PopoverSeparator />
            <PopoverItem
              onClick={() => {
                onMenuOpenChange(false)
                onOpenLogs()
              }}
            >
              <Icon name="info" size={13} />
              <span>{t('显示调试日志窗口')}</span>
            </PopoverItem>
            <PopoverItem
              onClick={() => {
                onMenuOpenChange(false)
                onOpenSettings()
              }}
            >
              <Icon name="settings" size={13} />
              <span>{t('打开应用设置')}</span>
            </PopoverItem>
          </Popover>
        )}

        {isMac ? (
          <IconButton
            size="sm"
            label={t('收起')}
            tooltip={`${t('收起')}${accelHint(cfg, 'hide')}`}
            className="td-titlebar__close"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </IconButton>
        ) : (
          <WindowControls onClose={onClose} maximizable={false} />
        )}
      </div>
    </header>
  )
}
