// Stale-closure-free keyboard shortcut and Go menu-action hook for the main panel.
// Reads the latest state & handlers through a ref so listeners attach once and
// never drift out of sync with text, source, target, dictOnly, forced, or pinned.
import { useEffect, useRef } from 'react'
import { isMac, onMenuAction, type Config } from '../../services/api'
import { appAccel, matchesAccel, type AppAction } from '../../lib/appkeys'
import { copySelection, cutSelection } from '../../lib/editing'
import type { QuickLink } from '../../lib/links'

export interface PanelShortcutHandlers {
  openSettings: () => void
  openExternal: (kind: QuickLink) => void
  copyQuery: () => void
  copyFirst: () => void
  focusInput: (selectIfConfigured?: boolean) => void
  clearInput: () => void
  clearAll: () => void
  stepFont: (delta: number) => void
  toggleSpeak: () => void
  swap: () => void
  flipPin: () => void
  closePanel: () => void
  retranslate: () => void
}

export function usePanelShortcuts(cfg: Config | null, handlers: PanelShortcutHandlers) {
  const latestRef = useRef({ cfg, handlers })
  latestRef.current = { cfg, handlers }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const { cfg: currentCfg, handlers: h } = latestRef.current
      const key = e.key.toLowerCase()
      const hit = (action: AppAction) => matchesAccel(e, appAccel(currentCfg, action))

      if (key === 'c' && !e.shiftKey) {
        if (copySelection()) e.preventDefault()
        return
      }
      if (key === 'x') {
        if (cutSelection()) e.preventDefault()
        return
      }
      if (key === ',') {
        e.preventDefault()
        h.openSettings()
        return
      }
      if (hit('google')) {
        e.preventDefault()
        h.openExternal('google')
        return
      }
      if (hit('eudic')) {
        e.preventDefault()
        h.openExternal('eudic')
        return
      }
      if (hit('appleDic')) {
        if (!isMac) return
        e.preventDefault()
        h.openExternal('apple')
        return
      }
      if (hit('copy')) {
        e.preventDefault()
        h.copyQuery()
        return
      }
      if (hit('copyFirstResult')) {
        e.preventDefault()
        h.copyFirst()
        return
      }
      if (hit('focus')) {
        e.preventDefault()
        h.focusInput(false)
        return
      }
      if (hit('clearAll')) {
        e.preventDefault()
        h.clearAll()
        return
      }
      if (hit('clearInput')) {
        e.preventDefault()
        h.clearInput()
        return
      }
      if (hit('decreaseFontSize')) {
        e.preventDefault()
        h.stepFont(-1)
        return
      }
      if (hit('increaseFontSize')) {
        e.preventDefault()
        h.stepFont(1)
        return
      }
      if (hit('play')) {
        e.preventDefault()
        h.toggleSpeak()
        return
      }
      if (hit('toggle')) {
        e.preventDefault()
        h.swap()
        return
      }
      if (hit('pin')) {
        e.preventDefault()
        h.flipPin()
        return
      }
      if (hit('hide')) {
        e.preventDefault()
        h.closePanel()
        return
      }
      if (hit('retry')) {
        e.preventDefault()
        h.retranslate()
      }
    }

    const offMenu = onMenuAction('main', (action) => {
      const h = latestRef.current.handlers
      switch (action) {
        case 'clearInput':
          h.clearInput()
          break
        case 'clearAll':
          h.clearAll()
          break
        case 'copy':
          h.copyQuery()
          break
        case 'copyFirstResult':
          h.copyFirst()
          break
        case 'focus':
          h.focusInput(true)
          break
        case 'play':
          h.toggleSpeak()
          break
        case 'retry':
          h.retranslate()
          break
        case 'toggle':
          h.swap()
          break
        case 'pin':
          h.flipPin()
          break
        case 'hide':
          h.closePanel()
          break
        case 'increaseFontSize':
          h.stepFont(1)
          break
        case 'decreaseFontSize':
          h.stepFont(-1)
          break
        case 'google':
          h.openExternal('google')
          break
        case 'eudic':
          h.openExternal('eudic')
          break
        case 'appleDic':
          h.openExternal('apple')
          break
      }
    })

    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      offMenu()
    }
  }, [])
}
