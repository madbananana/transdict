import { t } from '../services/i18n'
import { isMacPlatform } from './appkeys'

export type QuickLink = 'google' | 'apple' | 'eudic'

export function quickTitle(kind: QuickLink, mac: boolean = isMacPlatform()): string {
  switch (kind) {
    case 'google':
      return `${t('通过 Google 搜索')}, ${mac ? '⌘↩' : 'Ctrl+Enter'}`
    case 'apple':
      return `${t('在苹果词典中打开')}, ${mac ? '⌘⇧D' : 'Ctrl+Shift+D'}`
    case 'eudic':
      return `${t('在欧路词典中打开')}, ${mac ? '⌘⇧↩' : 'Ctrl+Shift+Enter'}`
  }
}

export function quickLink(kind: QuickLink, text: string): string {
  const query = text.trim()
  if (!query) return ''
  switch (kind) {
    case 'google':
      return /^https?:\/\/\S+$/i.test(query)
        ? query
        : `https://www.google.com/search?q=${encodeURIComponent(query)}`
    case 'apple':
      return `dict://${encodeURIComponent(query)}`
    case 'eudic':
      return `eudic://dict/${encodeURIComponent(query)}`
  }
}

export type LinkSpan = { start: number; end: number; shown: string; url: string }

const linkPattern = /(?:https?:\/\/|www\.)[^\s<>"'“”‘’（）()【】[\]]+/g

export function linkSpans(text: string): LinkSpan[] {
  const spans: LinkSpan[] = []
  for (const m of text.matchAll(linkPattern)) {
    const shown = m[0].replace(/[.,;:!?]+$/, '')
    const start = m.index ?? 0
    spans.push({
      start,
      end: start + shown.length,
      shown,
      url: shown.startsWith('www.') ? `https://${shown}` : shown,
    })
  }
  return spans
}
