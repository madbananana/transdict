import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyFontSize, applyTheme, getResolvedTheme, getThemeMode, resetThemeForTest, resolveTheme } from './theme'

describe('theme service', () => {
  let darkMatches = true
  let changeHandlers: ((e: MediaQueryListEvent) => void)[] = []

  beforeEach(() => {
    darkMatches = true
    changeHandlers = []
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      get matches() {
        return darkMatches
      },
      media: '(prefers-color-scheme: dark)',
      addEventListener: (_ev: string, fn: (e: MediaQueryListEvent) => void) => {
        changeHandlers.push(fn)
      },
      removeEventListener: (_ev: string, fn: (e: MediaQueryListEvent) => void) => {
        changeHandlers = changeHandlers.filter((h) => h !== fn)
      },
    })))
    resetThemeForTest()
  })

  afterEach(() => {
    resetThemeForTest()
    vi.unstubAllGlobals()
  })

  it('resolves explicit light/dark and auto via system preference', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('auto', true)).toBe('dark')
    expect(resolveTheme('auto', false)).toBe('light')
  })

  it('writes resolved light/dark to <html data-theme> and tracks OS changes in auto mode', () => {
    applyTheme('auto')
    expect(getThemeMode()).toBe('auto')
    expect(getResolvedTheme()).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')

    // Simulate OS switching to light mode
    darkMatches = false
    for (const fn of changeHandlers) fn({ matches: false } as MediaQueryListEvent)
    expect(getResolvedTheme()).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')

    // Explicit dark ignores OS change
    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    for (const fn of changeHandlers) fn({ matches: false } as MediaQueryListEvent)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('clamps font size scale between 1 and 5', () => {
    expect(applyFontSize(3)).toBe('3')
    expect(document.documentElement.dataset.fs).toBe('3')
    expect(applyFontSize(99)).toBe('5')
    expect(applyFontSize(0)).toBe('1')
  })
})
