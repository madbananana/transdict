import { describe, expect, it } from 'vitest'
import { linkSpans, quickLink, quickTitle } from './links'

describe('quickLink', () => {
  it('builds Google search URL', () => {
    expect(quickLink('google', '  hello world ')).toBe('https://www.google.com/search?q=hello%20world')
  })

  it('opens direct URL as-is for Google link', () => {
    expect(quickLink('google', 'https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
  })

  it('builds dict:// and eudic:// URLs', () => {
    expect(quickLink('apple', 'apple')).toBe('dict://apple')
    expect(quickLink('eudic', 'hello world')).toBe('eudic://dict/hello%20world')
    expect(quickLink('google', '   ')).toBe('')
  })

  it('formats platform-aware quick titles', () => {
    expect(quickTitle('google', true)).toContain('⌘↩')
    expect(quickTitle('google', false)).toContain('Ctrl+Enter')
  })
})

describe('linkSpans', () => {
  it('extracts http(s) and bare www links without trailing punctuation', () => {
    expect(linkSpans('见 https://example.com/a?b=1 的说明').map((s) => ({ shown: s.shown, url: s.url }))).toEqual([
      { shown: 'https://example.com/a?b=1', url: 'https://example.com/a?b=1' },
    ])
    expect(linkSpans('打开 www.apple.com 查看').map((s) => ({ shown: s.shown, url: s.url }))).toEqual([
      { shown: 'www.apple.com', url: 'https://www.apple.com' },
    ])
    expect(linkSpans('这里是 https://example.com/x.').map((s) => ({ shown: s.shown, url: s.url }))).toEqual([
      { shown: 'https://example.com/x', url: 'https://example.com/x' },
    ])
    expect(linkSpans('https://a.cn 和 https://b.cn').map((s) => ({ shown: s.shown, url: s.url }))).toEqual([
      { shown: 'https://a.cn', url: 'https://a.cn' },
      { shown: 'https://b.cn', url: 'https://b.cn' },
    ])
    expect(linkSpans('hello world')).toEqual([])
  })
})
