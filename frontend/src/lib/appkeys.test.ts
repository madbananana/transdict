import { describe, expect, it } from 'vitest'
import { appAccel, defaultAppShortcuts, matchesAccel } from './appkeys'

type Press = {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

function press(k: Press): KeyboardEvent {
  return {
    key: k.key,
    metaKey: !!k.metaKey,
    ctrlKey: !!k.ctrlKey,
    altKey: !!k.altKey,
    shiftKey: !!k.shiftKey,
  } as KeyboardEvent
}

describe('matchesAccel (macOS)', () => {
  const cases: [string, Press, string, boolean][] = [
    ['default ⌘K clears input', { key: 'k', metaKey: true }, 'cmd+k', true],
    ['⌘⇧K is not ⌘K', { key: 'k', metaKey: true, shiftKey: true }, 'cmd+k', false],
    ['⌘⇧K clears all', { key: 'k', metaKey: true, shiftKey: true }, 'cmd+shift+k', true],
    ['Enter maps to return', { key: 'Enter', metaKey: true }, 'cmd+return', true],
    ['⌘↩ is not ⌘⇧↩', { key: 'Enter', metaKey: true }, 'cmd+shift+return', false],
    ['⌘⇧↩ opens Eudic', { key: 'Enter', metaKey: true, shiftKey: true }, 'cmd+shift+return', true],
    ['⌘= increases font size', { key: '=', metaKey: true }, 'cmd+=', true],
    ['⌘⇧= is not ⌘=', { key: '=', metaKey: true, shiftKey: true }, 'cmd+=', false],
    ['⌘+ maps to ⌘=', { key: '+', metaKey: true, shiftKey: true }, 'cmd+=', true],
    ['⌘- decreases font size', { key: '-', metaKey: true }, 'cmd+-', true],
    ['⌘_ maps to ⌘-', { key: '_', metaKey: true, shiftKey: true }, 'cmd+-', true],
    ['Ctrl does not match cmd on macOS', { key: 'k', ctrlKey: true }, 'cmd+k', false],
    ['ctrl+alt+a matches ctrl', { key: 'a', ctrlKey: true, altKey: true }, 'ctrl+alt+a', true],
    ['extra Option fails match', { key: 'k', metaKey: true, altKey: true }, 'cmd+k', false],
    ['empty accel never matches', { key: 'k', metaKey: true }, '', false],
  ]

  it.each(cases)('%s', (_name, key, accel, want) => {
    expect(matchesAccel(press(key), accel, true)).toBe(want)
  })
})

describe('matchesAccel (Windows/Linux)', () => {
  const cases: [string, Press, string, boolean][] = [
    ['Ctrl+K matches cmd+k on Windows/Linux', { key: 'k', ctrlKey: true }, 'cmd+k', true],
    ['Ctrl+Shift+K matches cmd+shift+k', { key: 'k', ctrlKey: true, shiftKey: true }, 'cmd+shift+k', true],
    ['Ctrl+Shift+C matches cmd+shift+c', { key: 'c', ctrlKey: true, shiftKey: true }, 'cmd+shift+c', true],
    ['Ctrl+Enter matches cmd+return', { key: 'Enter', ctrlKey: true }, 'cmd+return', true],
    ['Ctrl+T swaps language pair', { key: 't', ctrlKey: true }, 'cmd+t', true],
    ['Ctrl++ maps to cmd+=', { key: '+', ctrlKey: true, shiftKey: true }, 'cmd+=', true],
    ['Meta+K does NOT match cmd+k on Windows/Linux', { key: 'k', metaKey: true }, 'cmd+k', false],
    ['Win+K matches win+k on Windows/Linux', { key: 'k', metaKey: true }, 'win+k', true],
    ['Ctrl+Alt+A matches ctrl+alt+a', { key: 'a', ctrlKey: true, altKey: true }, 'ctrl+alt+a', true],
  ]

  it.each(cases)('%s', (_name, key, accel, want) => {
    expect(matchesAccel(press(key), accel, false)).toBe(want)
  })
})

describe('appAccel', () => {
  it('falls back to default when unset', () => {
    expect(appAccel({ appShortcuts: undefined }, 'retry')).toBe(defaultAppShortcuts.retry)
  })

  it('uses custom shortcut when configured', () => {
    expect(appAccel({ appShortcuts: { retry: 'alt+r' } }, 'retry')).toBe('alt+r')
  })

  it('respects explicit empty string as unbound', () => {
    expect(appAccel({ appShortcuts: { retry: '' } }, 'retry')).toBe('')
  })
})
