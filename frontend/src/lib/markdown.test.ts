import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('renderMarkdown', () => {
  const cases: [string, string, string][] = [
    ['paragraphs and bullet lists', '**译**\n- 一\n- 二\n\n结尾',
      '<p><strong>译</strong></p><ul><li>一</li><li>二</li></ul><p>结尾</p>'],
    ['headings, inline code, and fenced code blocks', '### 标题\n用 `map` 映射\n\n```js\nconst a = 1\n```\n',
      '<h3>标题</h3><p>用 <code>map</code> 映射</p><pre><code>const a = 1</code></pre>'],
    ['ordered lists', '1. 甲\n2. 乙', '<ol><li>甲</li><li>乙</li></ol>'],
    ['blockquotes and rules', '> 引用\n\n---\n正文', '<blockquote>引用</blockquote><hr><p>正文</p>'],
    ['soft line breaks inside paragraph', '第一行\n第二行', '<p>第一行<br>第二行</p>'],
    ['unclosed fenced code block closes cleanly', '```js\nlet a\n', '<pre><code>let a</code></pre>'],
    ['plain translation text unchanged', '这是一句普通的翻译结果。', '<p>这是一句普通的翻译结果。</p>'],
    ['escapes raw script tags', '安全 <script>alert(1)</script>',
      '<p>安全 &lt;script&gt;alert(1)&lt;/script&gt;</p>'],
    ['escapes raw style tags', '<style>body{display:none}</style>',
      '<p>&lt;style&gt;body{display:none}&lt;/style&gt;</p>'],
    ['rejects javascript: links', '[点我](javascript:alert(1))', '<p>[点我](javascript:alert(1))</p>'],
    ['allows https links', '看 [官网](https://example.com/a?b=1)',
      '<p>看 <a href="https://example.com/a?b=1">官网</a></p>'],
    ['does not turn multiplication into italics', '3 * 4 * 5 等于 12', '<p>3 * 4 * 5 等于 12</p>'],
    ['renders italics hugging word', '这是 *重点* 内容', '<p>这是 <em>重点</em> 内容</p>'],
    // P1-4 regression tests: inline code & URL protection
    ['keeps **bold**, __under__, *star*, ~~del~~ literal inside inline code',
      'Run `a **b** __c__ *d* ~~e~~` now',
      '<p>Run <code>a **b** __c__ *d* ~~e~~</code> now</p>'],
    ['keeps markdown links literal inside inline code',
      'Example `[text](https://example.com)` here',
      '<p>Example <code>[text](https://example.com)</code> here</p>'],
    ['keeps underscores inside link href untouched',
      'See [doc](https://example.com/__init__/a__b)',
      '<p>See <a href="https://example.com/__init__/a__b">doc</a></p>'],
    ['supports inline code inside link label',
      'Check [`foo__bar`](https://example.com)',
      '<p>Check <a href="https://example.com"><code>foo__bar</code></a></p>'],
  ]

  it.each(cases)('%s', (_name, input, want) => {
    expect(renderMarkdown(input)).toBe(want)
  })
})
