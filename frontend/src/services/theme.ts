// Theme & font-size service. Resolves 'auto' | 'light' | 'dark' onto
// document.documentElement.dataset.theme ('dark' | 'light') via matchMedia,
// eliminating 4x CSS media-query duplication across stylesheets.
import { useSyncExternalStore } from 'react'

export type ThemeMode = 'auto' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

interface ThemeSnapshot {
  mode: ThemeMode
  resolved: ResolvedTheme
}

let currentMode: ThemeMode = 'auto'
let currentResolved: ResolvedTheme = detectInitialResolved()
let snapshot: ThemeSnapshot = { mode: currentMode, resolved: currentResolved }
const listeners = new Set<() => void>()

let mediaQuery: MediaQueryList | null = null
let mediaListener: ((e: MediaQueryListEvent) => void) | null = null

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function detectInitialResolved(): ResolvedTheme {
  if (typeof document !== 'undefined') {
    const preset = document.documentElement.dataset.theme
    if (preset === 'light' || preset === 'dark') return preset
  }
  return systemPrefersDark() ? 'dark' : 'light'
}

export function normalizeThemeMode(mode: string | null | undefined): ThemeMode {
  if (mode === 'light' || mode === 'dark') return mode
  return 'auto'
}

export function resolveTheme(mode: string | null | undefined, prefersDark = systemPrefersDark()): ResolvedTheme {
  const normalized = normalizeThemeMode(mode)
  if (normalized === 'light' || normalized === 'dark') return normalized
  return prefersDark ? 'dark' : 'light'
}

function notify() {
  snapshot = { mode: currentMode, resolved: currentResolved }
  for (const fn of listeners) fn()
}

function ensureMediaWatcher() {
  if (mediaQuery || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return
  }
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  mediaListener = (e: MediaQueryListEvent) => {
    if (currentMode !== 'auto') return
    const next: ResolvedTheme = e.matches ? 'dark' : 'light'
    if (next === currentResolved) return
    currentResolved = next
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next
    }
    notify()
  }
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', mediaListener)
  }
}

/** applyTheme sets the active theme mode and resolves 'auto' onto <html data-theme>. */
export function applyTheme(mode: string | null | undefined): ResolvedTheme {
  ensureMediaWatcher()
  const nextMode = normalizeThemeMode(mode)
  const nextResolved = resolveTheme(nextMode)
  const changed = nextMode !== currentMode || nextResolved !== currentResolved
  currentMode = nextMode
  currentResolved = nextResolved
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = nextResolved
  }
  if (changed) notify()
  return nextResolved
}

/** applyFontSize clamps the reading scale step ('1'..'5') onto <html data-fs>. */
export function applyFontSize(size: string | number | null | undefined): string {
  const n = Math.min(5, Math.max(1, Math.round(Number(size) || 1)))
  const clamped = String(n)
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.fs = clamped
  }
  return clamped
}

export function getThemeMode(): ThemeMode {
  return currentMode
}

export function getResolvedTheme(): ResolvedTheme {
  return currentResolved
}

export function useTheme(): ThemeSnapshot {
  return useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange)
      return () => {
        listeners.delete(onStoreChange)
      }
    },
    () => snapshot,
    () => snapshot,
  )
}

/** Test-only helper to clear matchMedia listeners and reset theme state. */
export function resetThemeForTest() {
  if (mediaQuery && mediaListener && typeof mediaQuery.removeEventListener === 'function') {
    mediaQuery.removeEventListener('change', mediaListener)
  }
  mediaQuery = null
  mediaListener = null
  currentMode = 'auto'
  currentResolved = systemPrefersDark() ? 'dark' : 'light'
  snapshot = { mode: currentMode, resolved: currentResolved }
  listeners.clear()
}
