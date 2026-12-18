import type { Response } from '../services/api'

export type TextLanguage = { text: string; code: string }

export const noLanguage: TextLanguage = { text: '', code: '' }

export function resolveDetected(
  value: string,
  forced: TextLanguage | null,
  typed: TextLanguage,
  res: Response | null,
): string {
  if (!value) return ''
  if (forced && forced.text === value) return forced.code
  if (res && (res.sourceText ?? '').trim() === value) {
    const code = res.sourceLang || res.detected
    if (code) return code
  }
  return typed.text === value ? typed.code : ''
}

export function detectedLabel(code: string, name: (code: string) => string): string {
  if (!code) return ''
  return code === 'auto' ? name('auto') : name(code) || code
}
