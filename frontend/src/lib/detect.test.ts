import { describe, expect, it } from 'vitest'
import { detectedLabel, noLanguage, resolveDetected } from './detectlang'
import type { Response } from '../services/api'

describe('resolveDetected', () => {
  const cases: [string, string, { text: string; code: string } | null, { text: string; code: string }, Partial<Response> | null, string][] = [
    ['empty text has no language', '', null, noLanguage, null, ''],
    ['uses typing detection result', 'hello', null, { text: 'hello', code: 'en' }, null, 'en'],
    ['shows auto when detector returned auto', 'hello', null, { text: 'hello', code: 'auto' }, null, 'auto'],
    ['ignores stale typing detection', 'world', null, { text: 'hello', code: 'en' }, null, ''],
    ['ignores stale response detection', 'world', null, noLanguage, { sourceText: 'hello', detected: 'en' }, ''],
    ['prefers response detected over typing', 'hello', null, { text: 'hello', code: 'en' },
      { sourceText: 'hello', detected: 'fr' }, 'fr'],
    ['prefers explicit response sourceLang', 'hello', null, noLanguage,
      { sourceText: 'hello', sourceLang: 'ja', detected: 'en' }, 'ja'],
    ['user forced pick outranks everything for same text', 'hello', { text: 'hello', code: 'ja' },
      { text: 'hello', code: 'en' }, { sourceText: 'hello', detected: 'en' }, 'ja'],
    ['forced pick does not leak to other text', 'world', { text: 'hello', code: 'ja' },
      { text: 'world', code: 'en' }, null, 'en'],
  ]

  it.each(cases)('%s', (_name, value, forced, typed, res, want) => {
    expect(resolveDetected(value, forced, typed, res as Response | null)).toBe(want)
  })

  it('formats detected labels cleanly', () => {
    expect(detectedLabel('', () => '')).toBe('')
    expect(detectedLabel('en', () => '英语')).toBe('英语')
    expect(detectedLabel('auto', () => '自动检测')).toBe('自动检测')
    expect(detectedLabel('xx', () => '')).toBe('xx')
  })
})
