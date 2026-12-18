// Copy, Anki note serialization, and dictionary entry text formatting helpers.
import type { Entry, Response } from '../services/api'

function bracketed(symbol: string): string {
  const s = (symbol ?? '').trim()
  return `[${s.startsWith('[') && s.endsWith(']') ? s.slice(1, -1) : s}]`
}

export type Phone = { text: string; lang: string; audio?: string }

/** phones deduplicates identical phonetic transcriptions and keeps UK/US tags
 * only when more than one distinct pronunciation is present. */
export function phones(entry: Entry): Phone[] {
  const seen = new Set<string>()
  const out: Phone[] = []
  for (const p of entry.phonetics ?? []) {
    if (!p.symbol) continue
    const text = bracketed(p.symbol)
    if (seen.has(text)) continue
    seen.add(text)
    out.push({ text, lang: p.lang ?? '', audio: p.audio })
  }
  if (out.length < 2) for (const p of out) p.lang = ''
  return out
}

/** splitExchange splits an inflection row like "复数：apples" or "复数 apples"
 * into its label and lookup value so space-separated rows also link cleanly. */
export function splitExchange(text: string): [string, string] {
  const trimmed = (text ?? '').trim()
  const at = trimmed.search(/[：:]/)
  if (at >= 0) {
    return [trimmed.slice(0, at + 1), trimmed.slice(at + 1).trim()]
  }
  const space = trimmed.indexOf(' ')
  if (space > 0) {
    return [trimmed.slice(0, space), trimmed.slice(space + 1).trim()]
  }
  return ['', trimmed]
}

/** plainEntry converts a dictionary entry (plain text, HTML MDX, or structured)
 * into clean copyable text. */
export function plainEntry(entry: Entry): string {
  if (entry.text) {
    let body = entry.text
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s*▸\s*/g, '\n▸ ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    if (entry.word) {
      const bar = body.indexOf('|')
      if (bar > 0 && body.slice(0, bar).trim().toLowerCase() === entry.word.trim().toLowerCase()) {
        body = body.slice(bar + 1).trim()
      }
    }
    return body
  }
  const lines: string[] = []
  const head = [entry.word, ...phones(entry).map((p) => (p.lang ? `${p.lang} ${p.text}` : p.text))]
    .filter(Boolean)
    .join(' ')
  if (head) lines.push(head)
  if (entry.exchange?.length) lines.push(entry.exchange.filter(Boolean).join('　'))
  for (const d of entry.definitions ?? []) {
    const sense = [d.pos, (d.meanings ?? []).join('；')].filter(Boolean).join(' ')
    if (sense) lines.push(sense)
    for (const e of d.examples ?? []) if (e) lines.push(e)
  }
  for (const w of entry.web ?? []) {
    for (const c of w.conts ?? []) {
      const sense = [w.value, c].filter(Boolean).join('：')
      if (sense) lines.push(sense)
    }
  }
  for (const w of entry.related ?? []) {
    const sense = [w.value, (w.conts ?? []).join('；')].filter(Boolean).join(' ')
    if (sense) lines.push(sense)
  }
  for (const e of entry.examples ?? []) {
    if (e.source) lines.push(e.source)
    if (e.translation) lines.push(e.translation)
  }
  return lines.join('\n')
}

function escapeHTML(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\n/g, '<br>')
}

function entryHTML(entry: Entry): string {
  if (entry.text && /<[a-z][\s\S]*>/i.test(entry.text)) return entry.text.trim()
  return escapeHTML(plainEntry(entry))
}

/** ankiNote builds the ten AnkiConnect field template variables from dictionary
 * entries, including etymology when present. */
export function ankiNote(entries: Entry[], translation: string) {
  const text = entries.map(plainEntry).filter(Boolean).join('\n\n')
  return {
    word: entries.map((e) => e.word).filter(Boolean).join('，'),
    translation: (translation ?? '').trim() || text,
    definition: entries
      .flatMap((e) => (e.definitions ?? []).map((d) =>
        [d.pos, (d.meanings ?? []).join('；')].filter(Boolean).join(' ')))
      .filter(Boolean)
      .join('\n'),
    phonetic: entries
      .flatMap((e) => phones(e).map((p) => (p.lang ? `${p.lang} ${p.text}` : p.text)))
      .join(' '),
    exchange: entries.flatMap((e) => e.exchange ?? []).filter(Boolean).join('\n'),
    related: entries
      .flatMap((e) => (e.related ?? []).map((w) =>
        [w.value, (w.conts ?? []).join('；')].filter(Boolean).join(' ')))
      .filter(Boolean)
      .join('\n'),
    fullResult: text,
    dictionaryText: text,
    dictionaryHTML: entries.map(entryHTML).filter(Boolean).join('<br><br>'),
    etymology: entries.map((e) => (e.etymology ?? '').trim()).filter(Boolean).join('\n\n'),
  }
}

export function firstResult(res: Response): string {
  for (const x of res.translate ?? []) if (!x.error && x.text) return x.text.trim()
  return ''
}

export function copyAll(res: Response): string {
  const parts: string[] = []
  if (res.sourceText) parts.push(res.sourceText)
  for (const d of res.dict ?? []) {
    const lines = (d.entries ?? []).map(plainEntry).filter(Boolean)
    if (lines.length) parts.push(`${d.label}: ${lines.join('\n\n')}`)
  }
  for (const x of res.translate ?? []) if (!x.error && x.text) parts.push(`${x.label}: ${x.text.trim()}`)
  return parts.join('\n\n')
}
