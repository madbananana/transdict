// Safe Markdown subset renderer for AI translation & release notes output.
// Everything is HTML-escaped before tags are emitted, and inline code spans
// plus links are extracted into placeholders before emphasis regexes run so
// tokens like `a **b** __c__` or URLs with underscores are never corrupted.

const escaped = new Map<string, string>([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
])

function esc(text: string): string {
  let out = ''
  for (const ch of text) out += escaped.get(ch) ?? ch
  return out
}

const fence = /^\s*```/
const rule = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/
const heading = /^(#{1,6})\s+(.*)$/
const quote = /^>\s?(.*)$/
const bullet = /^\s*[-*+]\s+(.*)$/
const numbered = /^\s*\d+[.)]\s+(.*)$/
const blockStart = /^\s*(?:```|#{1,6}\s|[-*+]\s|\d+[.)]\s|>)/

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null

  const closeList = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (fence.test(line)) {
      closeList()
      const body: string[] = []
      i++
      while (i < lines.length && !fence.test(lines[i])) {
        body.push(lines[i])
        i++
      }
      out.push(`<pre><code>${esc(body.join('\n').replace(/\n$/, ''))}</code></pre>`)
      continue
    }
    if (rule.test(line)) {
      closeList()
      out.push('<hr>')
      continue
    }
    const h = heading.exec(line)
    if (h) {
      closeList()
      const level = h[1].length
      out.push(`<h${level}>${inline(h[2])}</h${level}>`)
      continue
    }
    const q = quote.exec(line)
    if (q) {
      closeList()
      out.push(`<blockquote>${inline(q[1])}</blockquote>`)
      continue
    }
    const ul = bullet.exec(line)
    const ol = ul ? null : numbered.exec(line)
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol'
      if (list !== kind) {
        closeList()
        out.push(`<${kind}>`)
        list = kind
      }
      out.push(`<li>${inline(ul ? ul[1] : ol![1])}</li>`)
      continue
    }
    if (!line.trim()) {
      closeList()
      continue
    }

    closeList()
    const paragraph = [line]
    while (i + 1 < lines.length && lines[i + 1].trim() && !blockStart.test(lines[i + 1])) {
      paragraph.push(lines[++i])
    }
    out.push(`<p>${inline(paragraph.join('\n')).replace(/\n/g, '<br>')}</p>`)
  }
  closeList()
  return out.join('')
}

// Inline spans: extract code spans FIRST into private-use placeholders so no
// link or emphasis regex can alter code contents; likewise protect link hrefs
// before running emphasis regexes.
function inline(text: string): string {
  const placeholders: string[] = []
  const stash = (html: string): string => {
    const token = `\uE000${placeholders.length}\uE001`
    placeholders.push(html)
    return token
  }

  let out = esc(text)

  // 1. Protect inline code spans before any other inline formatting runs.
  out = out.replace(/`([^`\n]+)`/g, (_m, code: string) => stash(`<code>${code}</code>`))

  // 2. Convert http(s) links and protect the resulting anchor tag (href may contain `_` or `*`).
  out = out.replace(/\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, href: string) => {
    const formattedLabel = applyEmphasis(label)
    return stash(`<a href="${href}">${formattedLabel}</a>`)
  })

  // 3. Apply bold, italic, strikethrough to remaining text.
  out = applyEmphasis(out)

  // 4. Restore stashed anchors and code spans (supports code inside link labels).
  for (let pass = 0; pass < 2; pass++) {
    out = out.replace(/\uE000(\d+)\uE001/g, (_m, idx: string) => placeholders[Number(idx)] ?? '')
  }

  return out
}

function applyEmphasis(input: string): string {
  let out = input
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/(^|[\s(（【《「])\*(\S[^*\n]*?)\*(?=[\s)）】。，、：！？,.:;!?]|$)/g, '$1<em>$2</em>')
  out = out.replace(/(^|[\s(（【《「])__([^_]+)__(?=[\s)）】。，、：！？,.:;!?]|$)/g, '$1<strong>$2</strong>')
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return out
}
