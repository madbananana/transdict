import { describe, expect, it } from 'vitest'
import { sanitizeHtml } from './sanitize'

describe('sanitizeHtml (DOM allowlist XSS defense)', () => {
  it('strips script, style, iframe, object, embed, form, svg, and math subtrees', () => {
    const dirty = [
      '<p>Hello</p>',
      '<script>alert("xss")</script>',
      '<style>body{display:none}</style>',
      '<iframe src="https://evil.com"></iframe>',
      '<svg onload="alert(1)"><script>evil()</script></svg>',
      '<math><mtext><img src=x onerror=alert(1)></mtext></math>',
      '<object data="javascript:alert(1)"></object>',
      '<form action="https://evil.com"><input name="pw"><button>Go</button></form>',
    ].join('')
    expect(sanitizeHtml(dirty)).toBe('<p>Hello</p>')
  })

  it('blocks inline event handlers including unquoted and mixed-case variants', () => {
    const dirty = '<div onclick="alert(1)" ONMOUSEOVER=alert(2) style="color:red"><b onfocus=alert(3)>Word</b></div>'
    expect(sanitizeHtml(dirty)).toBe('<div><b>Word</b></div>')
  })

  it('blocks javascript:, vbscript:, and obfuscated control-char link protocols', () => {
    const a1 = sanitizeHtml('<a href="javascript:alert(1)">click</a>')
    expect(a1).toBe('<a>click</a>')

    const a2 = sanitizeHtml('<a href="  java\tscript:alert(1)">click</a>')
    expect(a2).toBe('<a>click</a>')

    const a3 = sanitizeHtml('<a href="data:text/html,<script>alert(1)</script>">click</a>')
    expect(a3).toBe('<a>click</a>')

    const a4 = sanitizeHtml('<a href="vbscript:msgbox(1)">click</a>')
    expect(a4).toBe('<a>click</a>')
  })

  it('preserves safe http/https/dict/eudic/hash links with noopener noreferrer', () => {
    const out = sanitizeHtml('<a href="https://example.com/dict" title="ref">Look up</a>')
    expect(out).toContain('href="https://example.com/dict"')
    expect(out).toContain('rel="noopener noreferrer"')
    expect(out).toContain('title="ref"')

    expect(sanitizeHtml('<a href="dict://apple">Apple</a>')).toContain('href="dict://apple"')
    expect(sanitizeHtml('<a href="#sense-2">Sense 2</a>')).toContain('href="#sense-2"')
  })

  it('drops images with dangerous src (onerror, javascript:, data:image/svg+xml) and keeps safe raster data/https images', () => {
    expect(sanitizeHtml('<img src=x onerror=alert(1)>')).toBe('')
    expect(sanitizeHtml('<img src="javascript:alert(1)" alt="bad">')).toBe('')
    expect(sanitizeHtml('<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="svg">')).toBe('')

    const safeImg = sanitizeHtml('<img src="data:image/png;base64,iVBORw0KGgo=" alt="phonetic" width="16" height="16">')
    expect(safeImg).toContain('src="data:image/png;base64,iVBORw0KGgo="')
    expect(safeImg).toContain('alt="phonetic"')
    expect(safeImg).toContain('width="16"')
  })

  it('preserves rich dictionary markup (ruby, tables, lists, safe classes) and unwraps unknown tags', () => {
    const html = '<custom-entry><ruby>漢字<rt>かんじ</rt></ruby><table><tr><td colspan="2" class="def-row">Meaning</td></tr></table></custom-entry>'
    const out = sanitizeHtml(html)
    expect(out).toContain('<ruby>漢字<rt>かんじ</rt></ruby>')
    expect(out).toContain('<td colspan="2" class="def-row">Meaning</td>')
    expect(out).not.toContain('custom-entry')
  })
})
