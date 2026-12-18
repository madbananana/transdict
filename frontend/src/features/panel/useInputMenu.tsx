// Right-click context menu for the ComposeBox textarea:
// Look Up in App, Cut, Copy, Paste, Select All, and Speak.
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { Icon } from '../../components'
import { Service, readAloud, safeCall } from '../../services/api'
import { t } from '../../services/i18n'

const wordChar = /[\p{L}\p{N}_'’-]/u

interface MenuState {
  x: number
  y: number
  word: string
  start: number
  end: number
}

function wordAround(text: string, caret: number): [number, number] {
  let start = Math.min(caret, text.length)
  let end = start
  while (start > 0 && wordChar.test(text[start - 1])) start--
  while (end < text.length && wordChar.test(text[end])) end++
  return [start, end]
}

export interface UseInputMenuOptions {
  box: RefObject<HTMLTextAreaElement>
  from: 'main'
  onChange: (text: string) => void
  notice?: (msg: string) => void
  speakLang?: string
  beforeLookUp?: () => void
  onPasted?: (text: string) => void
}

export function useInputMenu(opts: UseInputMenuOptions) {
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

  const onContextMenu = (e: MouseEvent<HTMLTextAreaElement>) => {
    const el = opts.box.current
    if (!el || e.target !== el) return
    let start = el.selectionStart ?? 0
    let end = el.selectionEnd ?? start
    if (start === end) [start, end] = wordAround(el.value, start)
    const word = el.value.slice(start, end).trim()
    if (!word) {
      setMenu(null)
      return
    }
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, word, start, end })
  }

  const apply = (next: string, caret: number) => {
    opts.onChange(next)
    requestAnimationFrame(() => {
      const el = opts.box.current
      if (!el) return
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }

  const lookUp = () => {
    const current = menu
    setMenu(null)
    if (!current) return
    opts.beforeLookUp?.()
    void safeCall(Service.QueryInApp(current.word, opts.from), (msg) => opts.notice?.(msg))
  }

  const copy = () => {
    const current = menu
    setMenu(null)
    if (!current) return
    void safeCall(Service.CopyText(current.word), () => opts.notice?.(t('复制失败，请手动选择文字'))).then((ok) => {
      if (ok === false) opts.notice?.(t('复制失败，请手动选择文字'))
    })
  }

  const cut = () => {
    const current = menu
    const el = opts.box.current
    setMenu(null)
    if (!current || !el) return
    apply(el.value.slice(0, current.start) + el.value.slice(current.end), current.start)
    void safeCall(Service.CopyText(current.word))
  }

  const paste = () => {
    const current = menu
    const el = opts.box.current
    setMenu(null)
    if (!current || !el) return
    const value = el.value
    void safeCall(Service.ClipboardText(), (msg) => opts.notice?.(msg)).then((clip) => {
      const pasted = (clip ?? '').trim()
      if (!pasted) return
      const next = value.slice(0, current.start) + pasted + value.slice(current.end)
      apply(next, current.start + pasted.length)
      opts.onPasted?.(next)
    })
  }

  const selectAll = () => {
    setMenu(null)
    const el = opts.box.current
    if (!el) return
    el.focus()
    el.select()
  }

  const speak = () => {
    const current = menu
    setMenu(null)
    if (!current) return
    void readAloud(current.word, opts.speakLang ?? '', false, opts.notice)
  }

  const inputMenu: ReactNode = menu && (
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
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={cut}>
        <span>{t('剪切')}</span>
      </button>
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={copy}>
        <span>{t('复制')}</span>
      </button>
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={paste}>
        <span>{t('粘贴')}</span>
      </button>
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={selectAll}>
        <span>{t('全选')}</span>
      </button>
      <div className="td-ctxmenu__sep" role="separator" />
      <button type="button" role="menuitem" className="td-ctxmenu__item" onClick={speak}>
        <Icon name="speaker" size={13} />
        <span>{t('朗读')}</span>
      </button>
    </div>
  )

  return { onContextMenu, inputMenu }
}
