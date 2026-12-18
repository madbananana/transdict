import { useEffect, useState } from 'react'
import { Button, Icon } from '../../../components'
import { Service, SettingsService, safeCall, type Provider } from '../../../services/api'
import { t } from '../../../services/i18n'
import type { RunAction, SetStatus } from '../types'

export function DictFiles({
  p,
  run,
  setStatus,
}: {
  p: Provider
  run: RunAction
  setStatus?: SetStatus
}) {
  const [files, setFiles] = useState<string[]>([])
  const saved = p.extra?.files ?? ''

  useEffect(() => {
    let live = true
    void safeCall(SettingsService.DictFiles(p.id)).then((list) => {
      if (live) setFiles(list ?? [])
    })
    return () => {
      live = false
    }
  }, [p.id, saved])

  const add = () => {
    void safeCall(Service.PickDictFiles(), (err) => setStatus?.(err, 'error')).then((paths) => {
      if (!paths || paths.length === 0) return
      run(t('导入词典…'), () => SettingsService.AddDictFiles(p.id, paths))
    })
  }

  const base = (path: string) => path.split(/[\\/]/).pop() || path

  return (
    <div className="td-dict-files">
      {files.map((file) => (
        <div className="td-dict-files__row" key={file}>
          <span className="td-dict-files__name" title={file}>
            <Icon name="book" size={13} />
            <span>{base(file)}</span>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run(t('移除…'), () => SettingsService.RemoveDictFile(p.id, file))}
          >
            {t('移除')}
          </Button>
        </div>
      ))}
      {files.length === 0 && (
        <p className="td-settings-note">
          {p.extra?.path
            ? t('未单独导入词典，使用文件夹中的全部 .mdx。')
            : t('尚未导入任何词典，点击「导入词典」选择 .mdx 文件。')}
        </p>
      )}
      <div className="td-dict-files__actions">
        <Button size="sm" onClick={add}>
          <Icon name="plus" size={13} />
          {t('导入词典')}
        </Button>
      </div>
    </div>
  )
}
