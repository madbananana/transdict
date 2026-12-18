// Right-click word lookup context menu for result cards.
// Offers in-app lookup, copy, speak (unified audio player), and enabled quick links.
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Icon } from '../../components'
import { Service, errMsg, readAloud, safeCall } from '../../services/api'
import { t } from '../../services/i18n'
import { quickLink, type QuickLink } from '../../lib/links'

interface MenuState {
  x: number
  y: number
  word: string
}

const wordChar = /[\p{L}\p{N}_'’-]/u

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const pos = doc.caretPositionFromPoint?.(x, y)
  if (pos) return { node: pos.offsetNode, offset: pos.offset }
  const range = doc.caretRangeFromPoint?.(x, y)
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

function wordUnderPointer(x: number, y: number): string {
  const caret = caretAt(x, y)
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE) return ''
  const text = caret.node.textContent ?? ''
  let start = Math.min(caret.offset, text.length)
  let end = start
  while (start > 0 && wordChar.test(text[start - 1])) start--
  while (end < text.length && wordChar.test(text[end])) end++
  return text.slice(start, end).trim()
}

export function useWordMenu(notice?: (msg: string) => void, speakLang = '', links: QuickLink[] = []) {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = boxRef.current
    if (!menu || !el) return
    const r = el.getBoundingClientRect()
    const x = Math.min(menu.x, Math.max(8, window.innerWidth - r.width - 8))
    const y = Math.min(menu.y, Math.max(8, window.innerHeight - r.height - 8))
    if (x !== menu.x || y !== menu.y) setMenu({ ...menu, x, y })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [menu])

  const onContextMenu = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, textarea, select')) return
    e.preventDefault()
    const selection = window.getSelection()
    let word = selection && !selection.isCollapsed ? selection.toString().trim() : ''
    if (!word) word = wordUnderPointer(e.clientX, e.clientY)
    if (!word) {
      setMenu(null)
      return
    }
    setMenu({ x: e.clientX, y: e.clientY, word })
  }

  const lookUp = () => {
    if (!menu) return
    const word = menu.word
    setMenu(null)
    void safeCall(
      Service.Ask({ text: word, context: 'main', mode: 'input', sourceLang: '', targetLang: '' }),
      (msg) => notice?.(msg),
    )
  }

  const copy = () => {
    if (!menu) return
    const word = menu.word
    setMenu(null)
    void safeCall(Service.CopyText(word), () => notice?.(t('复制失败，请手动选择文字'))).then((ok) => {
      if (ok === false) notice?.(t('复制失败，请手动选择文字'))
    })
  }

  const speak = () => {
    if (!menu) return
    const word = menu.word
    setMenu(null)
    void readAloud(word, speakLang, false, notice)
  }

  const openExternal = (kind: QuickLink) => {
    if (!menu) return
    const url = quickLink(kind, menu.word)
    setMenu(null)
    if (url) {
      void safeCall(Service.OpenLink(url), (_msg, raw) => notice?.(errMsg(raw)))
    }
  }

  const wordMenu: ReactNode = menu && (
    <div
      ref={boxRef}
      className="td-ctxmenu"
      role="menu"
      style={{ left: menu.x, top: menu.y }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button type="button" role="menuitem" className="td-ctxmenu__item td-ctxmenu__item--accent" onClick={lookUp}>
        <Icon name="search" size={13} />
        <span className="td-ctxmenu__label">{`${t('应用内查询')} "${menu.word}"`}</span>
      </button>
      <div className="td-ctxmenu__sep" role="separator" />
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={copy}>
        <Icon name="copy" size={13} />
        <span>{t('复制')}</span>
      </button>
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={speak}>
        <Icon name="speaker" size={13} />
        <span>{t('朗读')}</span>
      </button>
      {links.length > 0 && <div className="td-ctxmenu__sep" role="separator" />}
      {links.includes('google') && (
        <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={() => openExternal('google')}>
          <Icon name="externalLink" size={13} />
          <span>{t('通过 Google 搜索')}</span>
        </button>
      )}
      {links.includes('eudic') && (
        <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={() => openExternal('eudic')}>
          <Icon name="book" size={13} />
          <span>{t('在欧路词典中打开')}</span>
        </button>
      )}
      {links.includes('apple') && (
        <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={() => openExternal('apple')}>
          <Icon name="book" size={13} />
          <span>{t('在苹果词典中打开')}</span>
        </button>
      )}
    </div>
  )

  return { onContextMenu, wordMenu }
}
