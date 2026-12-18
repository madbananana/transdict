// DOM-based allowlist HTML sanitizer for untrusted/vendor dictionary markup
// (e.g. MDX articles). Replaces brittle regex sanitization so payloads such as
// <svg/onload>, <img onerror>, unquoted event attributes, or obfuscated
// javascript:/data: URLs cannot bypass filtering.

const DROP_SUBTREE_TAGS = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'svg', 'math', 'form', 'input', 'button', 'textarea', 'select', 'option',
  'template', 'noscript', 'meta', 'link', 'base', 'head', 'title',
  'audio', 'video', 'source', 'track', 'canvas', 'portal',
])

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'caption', 'cite', 'code',
  'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em',
  'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img',
  'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 'rp', 'rt', 'ruby', 's',
  'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'var', 'wbr',
])

const GLOBAL_ATTRS = new Set(['title', 'lang', 'dir'])

const TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'title']),
  img: new Set(['src', 'alt', 'title', 'width', 'height']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
  ol: new Set(['start', 'type']),
}

const SAFE_HREF_PROTOCOL = /^(?:https?|mailto|dict|eudic):/i
const SAFE_IMG_DATA_URL = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i
const SAFE_IMG_HTTP_URL = /^https?:\/\//i
const SAFE_CLASS_TOKEN = /^[a-zA-Z0-9_-]+$/

function stripControlAndSpace(raw: string): string {
  // Remove ASCII control chars & whitespace that browsers ignore before scheme parsing.
  return raw.replace(/[\u0000-\u0020\u007f]+/g, '')
}

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('#')) return true
  const normalized = stripControlAndSpace(trimmed)
  return SAFE_HREF_PROTOCOL.test(normalized)
}

function isSafeImgSrc(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  const normalized = stripControlAndSpace(trimmed)
  if (SAFE_IMG_HTTP_URL.test(normalized)) return true
  return SAFE_IMG_DATA_URL.test(normalized)
}

function sanitizeClassAttr(raw: string): string {
  return raw
    .split(/\s+/)
    .filter((token) => token && SAFE_CLASS_TOKEN.test(token))
    .join(' ')
}

function escapeFallback(html: string): string {
  return html
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function cleanNode(node: Node, outDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent ?? '')
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null
  }

  const el = node as Element
  const tag = el.tagName.toLowerCase()

  if (DROP_SUBTREE_TAGS.has(tag)) {
    return null
  }

  if (!ALLOWED_TAGS.has(tag)) {
    // Unwrap unknown non-dangerous wrapper tags while sanitizing their children.
    const frag = outDoc.createDocumentFragment()
    for (const child of Array.from(el.childNodes)) {
      const cleaned = cleanNode(child, outDoc)
      if (cleaned) frag.appendChild(cleaned)
    }
    return frag
  }

  const cleanEl = outDoc.createElement(tag)
  const tagAllowed = TAG_ATTRS[tag]

  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase()
    const value = attr.value

    // Never allow inline event handlers or style/script attributes.
    if (name.startsWith('on') || name === 'style' || name === 'srcdoc') continue

    if (name === 'class') {
      const safeClasses = sanitizeClassAttr(value)
      if (safeClasses) cleanEl.setAttribute('class', safeClasses)
      continue
    }

    if (!GLOBAL_ATTRS.has(name) && !tagAllowed?.has(name)) continue

    if (tag === 'a' && name === 'href') {
      if (isSafeHref(value)) {
        cleanEl.setAttribute('href', value.trim())
        cleanEl.setAttribute('rel', 'noopener noreferrer')
      }
      continue
    }

    if (tag === 'img' && name === 'src') {
      if (isSafeImgSrc(value)) {
        cleanEl.setAttribute('src', value.trim())
      }
      continue
    }

    if ((name === 'width' || name === 'height' || name === 'colspan' || name === 'rowspan' || name === 'span' || name === 'start')) {
      if (/^\d{1,4}$/.test(value.trim())) {
        cleanEl.setAttribute(name, value.trim())
      }
      continue
    }

    cleanEl.setAttribute(name, value)
  }

  // Drop <img> elements whose src was rejected.
  if (tag === 'img' && !cleanEl.getAttribute('src')) {
    return null
  }

  for (const child of Array.from(el.childNodes)) {
    const cleaned = cleanNode(child, outDoc)
    if (cleaned) cleanEl.appendChild(cleaned)
  }

  return cleanEl
}

/** sanitizeHtml parses untrusted HTML via DOMParser and reconstructs only
 * allowlisted tags, attributes, and protocols. */
export function sanitizeHtml(html: string): string {
  if (!html) return ''
  if (typeof DOMParser === 'undefined' || typeof document === 'undefined') {
    return escapeFallback(html)
  }
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const outDoc = document.implementation.createHTMLDocument('')
  const container = outDoc.createElement('div')
  for (const child of Array.from(parsed.body.childNodes)) {
    const cleaned = cleanNode(child, outDoc)
    if (cleaned) container.appendChild(cleaned)
  }
  return container.innerHTML
}

export { sanitizeHtml as sanitize }
