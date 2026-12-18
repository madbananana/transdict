import { describe, expect, it } from 'vitest'
import { firstTranslation, planSwap } from './swap'
import type { Response } from '../services/api'

function answer(over: Partial<Response> = {}): Response {
  return {
    id: 'q1', context: 'main', mode: 'input', sourceText: 'serendipity',
    detected: 'en', targetLang: 'zh-CN', elapsedMs: 12,
    translate: [{ provider: 'google', label: 'Google', text: '机缘巧合', elapsedMs: 12 }],
    ...over,
  }
}

describe('planSwap & firstTranslation', () => {
  const cases: [string, Response | null, string, string, string, ReturnType<typeof planSwap>][] = [
    ['reverses first translation', answer(), 'serendipity', 'auto', 'zh-CN',
      { kind: 'reverse', text: '机缘巧合', from: 'zh-CN', to: 'en' }],
    ['auto/auto swaps text only', answer(), 'serendipity', 'auto', 'auto',
      { kind: 'auto', text: '机缘巧合' }],
    ['failed first service swaps pair only',
      answer({ translate: [{ provider: 'google', label: 'Google', text: '', error: '超时', elapsedMs: 9 }] }),
      'serendipity', 'auto', 'zh-CN', { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['pending first service swaps pair only',
      answer({ translate: [{ provider: 'google', label: 'Google', text: '', pending: true, elapsedMs: 0 }] }),
      'serendipity', 'auto', 'zh-CN', { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['partial response swaps pair only', answer({ partial: true }),
      'serendipity', 'auto', 'zh-CN', { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['edited text swaps pair only', answer(), 'another word', 'auto', 'zh-CN',
      { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['same detected and target swaps pair only', answer({ detected: 'zh-CN', targetLang: 'zh-CN' }),
      'serendipity', 'auto', 'zh-CN', { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['no response swaps explicit pair', null, 'serendipity', 'en', 'zh-CN',
      { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['empty text still swaps explicit pair', null, '   ', 'en', 'zh-CN',
      { kind: 'pair', from: 'en', to: 'zh-CN' }],
    ['identical pair returns none', null, 'hi', 'en', 'en', { kind: 'none' }],
  ]

  it.each(cases)('%s', (_name, res, text, source, target, want) => {
    expect(planSwap(res, text, source, target)).toEqual(want)
  })

  it('extracts first non-error, non-pending translation', () => {
    expect(firstTranslation(answer())).toBe('机缘巧合')
    expect(firstTranslation(answer({ translate: [{ provider: 'g', label: 'G', text: '', error: 'x', elapsedMs: 1 }] }))).toBe('')
    expect(firstTranslation(answer({ translate: [{ provider: 'g', label: 'G', text: 'x', pending: true, elapsedMs: 1 }] }))).toBe('')
    expect(firstTranslation(null)).toBe('')
  })
})
