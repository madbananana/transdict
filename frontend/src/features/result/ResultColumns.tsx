// Orchestrates Source, OCR, Dictionary, and Translation result cards plus the
// actionable SkippedHint and bottom action bar (copy all, favorite, re-translate).
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Button, Icon } from '../../components'
import { Service, safeCall, stopSpeech, type Response } from '../../services/api'
import { t } from '../../services/i18n'
import { copyAll, firstResult } from '../../lib/copy'
import type { QuickLink } from '../../lib/links'
import { DictCard } from './DictCard'
import { CopyAction, followLinks, type Notice } from './helpers'
import { OCRList } from './OCRList'
import { SourceCard } from './SourceCard'
import { TranslateCard } from './TranslateCard'
import { useWordMenu } from './useWordMenu'

export { followLinks }

export interface SkippedHintProps {
  names: string[]
  notice?: Notice
}

export function SkippedHint({ names, notice }: SkippedHintProps) {
  if (names.length === 0) return null
  return (
    <div className="td-skipped-hint" role="status">
      <Icon name="info" size={14} className="td-skipped-hint__icon" />
      <span className="td-skipped-hint__text">
        {t('尚未配置：{names}', { names: names.join('、') })}
      </span>
      <button
        type="button"
        className="td-skipped-hint__btn"
        onClick={() => void safeCall(Service.OpenSettings(), (msg) => notice?.(msg))}
      >
        {`${t('去配置')} →`}
      </button>
    </div>
  )
}

export interface ResultColumnsProps {
  res: Response
  busy: string
  notice?: Notice
  compact?: boolean
  langNames?: Record<string, string>
  showSource?: boolean
  markdown?: boolean
  anki?: boolean
  links?: QuickLink[]
  scrollInnerRef?: RefObject<HTMLDivElement>
}

export function ResultColumns({
  res,
  busy,
  notice,
  compact = true,
  langNames,
  showSource = true,
  markdown = true,
  anki = false,
  links,
  scrollInnerRef,
}: ResultColumnsProps) {
  const edit = (text: string) => {
    void safeCall(Service.QueryText(text, res.context), (msg) => notice?.(msg))
  }

  const menu = useWordMenu(notice, res.sourceLang || res.detected, links)
  const [saved, setSaved] = useState<boolean>(false)
  useEffect(() => {
    setSaved(false)
  }, [res.id])

  const [replaced, setReplaced] = useState(false)
  useEffect(() => {
    setReplaced(false)
  }, [res.id])

  const replace = res.replaceable
    ? (text: string) => {
        if (!text.trim()) return
        void safeCall(Service.ReplaceWithText(text), (msg) => notice?.(msg)).then((ok) => {
          if (ok !== undefined) setReplaced(true)
        })
      }
    : undefined

  const localScrollRef = useRef<HTMLDivElement | null>(null)
  const scroller = scrollInnerRef ?? localScrollRef

  useEffect(() => {
    if (!compact || !scroller.current) return
    if (typeof scroller.current.scrollTo === 'function') {
      scroller.current.scrollTo({ top: 0 })
    } else {
      scroller.current.scrollTop = 0
    }
  }, [res.id, res.partial, compact, scroller])

  const toggleStar = () => {
    void safeCall(Service.StarHistory(res.id), (msg) => notice?.(msg)).then((on) => {
      if (on === undefined) return
      setSaved(!!on)
      notice?.(on ? t('已加入收藏') : t('已取消收藏'))
    })
  }

  const retranslate = () => {
    stopSpeech()
    void safeCall(Service.ReTranslate(), (msg) => notice?.(msg))
  }

  const skipped = res.skipped ?? []

  const source = (
    <>
      {showSource && <SourceCard res={res} onEdit={edit} notice={notice} langNames={langNames} />}
      <OCRList items={res.ocr ?? []} disabled={!!busy} notice={notice} />
    </>
  )

  const answer = (
    <>
      {res.error && (
        <section className="td-result-card is-failed">
          <div className="td-result-card__body">
            <div className="td-result-error" role="alert">
              <span className="td-result-error__icon" aria-hidden="true">
                <Icon name="alertCircle" size={15} />
              </span>
              <div className="td-result-error__body">
                <span className="td-result-error__title">{t('失败')}</span>
                <span className="td-result-error__msg">{res.error}</span>
              </div>
            </div>
            <SkippedHint names={skipped} notice={notice} />
          </div>
        </section>
      )}

      {!res.error && skipped.length > 0 && <SkippedHint names={skipped} notice={notice} />}

      {(res.dict ?? []).map((d) => (
        <DictCard
          key={d.provider}
          item={d}
          notice={notice}
          resetKey={res.id}
          lang={res.detected}
          onEdit={edit}
          anki={anki}
          translation={firstResult(res)}
          replace={replace}
          replaced={replaced}
        />
      ))}

      {(res.translate ?? []).map((it) => (
        <TranslateCard
          key={it.provider}
          item={it}
          compact={compact}
          notice={notice}
          resetKey={res.id}
          lang={res.targetLang}
          markdown={markdown}
          replace={replace}
          replaced={replaced}
          partial={res.partial}
          context={res.context}
        />
      ))}

      {res.sourceText && (
        <div className="td-result-foot">
          <CopyAction text={copyAll(res)} label={t('复制全文')} notice={notice} disabled={!!busy} />
          <Button
            size="sm"
            variant={saved ? 'primary' : 'default'}
            disabled={!!busy}
            aria-pressed={saved}
            title={t('收藏这次查询，历史里可以只看收藏')}
            onClick={toggleStar}
          >
            <Icon name={saved ? 'starFilled' : 'star'} size={13} />
            <span>{saved ? t('已收藏') : t('收藏')}</span>
          </Button>
          <Button size="sm" disabled={!!busy} onClick={retranslate}>
            <Icon name="refresh" size={13} />
            <span>{t('全部重新查询')}</span>
          </Button>
        </div>
      )}
    </>
  )

  if (compact) {
    return (
      <div className="td-results td-results--compact" onContextMenu={menu.onContextMenu}>
        <div className="td-results__col" ref={scroller}>
          {source}
          {answer}
        </div>
        {menu.wordMenu}
      </div>
    )
  }

  return (
    <div className="td-results" onContextMenu={menu.onContextMenu}>
      <div className="td-results__col">{source}</div>
      <div className="td-results__col">{answer}</div>
      {menu.wordMenu}
    </div>
  )
}
