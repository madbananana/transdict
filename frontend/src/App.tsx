// Hash-based multi-window router with per-window code splitting via React.lazy.
// Go owns the window hash URLs; each window only loads the chunk it renders.
import { Suspense, lazy, useEffect } from 'react'
import { SettingsService, safeCall } from './services/api'
import { setLocale, useLocale } from './services/i18n'
import { applyFontSize, applyTheme } from './services/theme'

const Panel = lazy(() => import('./features/panel/Panel'))
const SettingsWindow = lazy(() => import('./features/settings/SettingsWindow'))
const OcrWindow = lazy(() => import('./features/ocr/OcrWindow'))
const CaptureOverlay = lazy(() => import('./features/capture/CaptureOverlay'))
const UpdateWindow = lazy(() => import('./features/update/UpdateWindow'))
const LogsWindow = lazy(() => import('./features/logs/LogsWindow'))
const QueryIcon = lazy(() => import('./features/queryicon/QueryIcon'))

export type View = 'panel' | 'queryicon' | 'capture' | 'settings' | 'ocr' | 'logs' | 'update'

export function hashRoute(hash: string = window.location.hash): { view: View; frame: number; live: boolean } {
  const parts = hash.replace(/^#\/?/, '').split('/')
  switch (parts[0]) {
    case 'capture':
      return { view: 'capture', frame: Number(parts[1] || '0') || 0, live: false }
    case 'shot':
      return { view: 'capture', frame: Number(parts[1] || '0') || 0, live: true }
    case 'queryicon':
      return { view: 'queryicon', frame: 0, live: false }
    case 'settings':
      return { view: 'settings', frame: 0, live: false }
    case 'ocr':
      return { view: 'ocr', frame: 0, live: false }
    case 'logs':
      return { view: 'logs', frame: 0, live: false }
    case 'update':
      return { view: 'update', frame: 0, live: false }
  }
  return { view: 'panel', frame: 0, live: false }
}

export default function App() {
  const route = hashRoute()
  // Subscribe the root shell to reactive locale switches so views re-render
  // immediately without forcing a disruptive location.reload().
  useLocale()

  useEffect(() => {
    let live = true
    void safeCall(SettingsService.Get()).then((cfg) => {
      if (!live || !cfg) return
      if (route.view !== 'capture') applyTheme(cfg.theme)
      if (cfg.resultFont) applyFontSize(cfg.resultFont)
      if (cfg.uiLang) setLocale(cfg.uiLang)
    })
    return () => {
      live = false
    }
  }, [route.view])

  const renderView = () => {
    switch (route.view) {
      case 'capture':
        return <CaptureOverlay frame={route.frame} live={route.live} />
      case 'queryicon':
        return <QueryIcon />
      case 'settings':
        return <SettingsWindow />
      case 'ocr':
        return <OcrWindow />
      case 'logs':
        return <LogsWindow />
      case 'update':
        return <UpdateWindow />
      default:
        return <Panel />
    }
  }

  return <Suspense fallback={<div className="td-route-fallback" />}>{renderView()}</Suspense>
}
