import { describe, expect, it } from 'vitest'
import { autoReadAnswer } from './autoread'

type Case = [
  string,
  Parameters<typeof autoReadAnswer>[0],
  string,
  unknown,
  Parameters<typeof autoReadAnswer>[2]?,
]

describe('autoReadAnswer', () => {
  const cases: Case[] = [
    ['off mode stays silent', { sourceText: 'hello', translate: [{ text: '你好' }] }, 'off', null],
    ['empty mode stays silent', { sourceText: 'hello', translate: [{ text: '你好' }] }, '', null],
    ['partial answers stay silent', { partial: true, sourceText: 'hello', translate: [] }, 'target', null],
    ['silentOcr stays silent', { context: 'silentOcr', sourceText: 'hello' }, 'source', null],
    ['reads source with detected lang', { sourceText: ' hello ', detected: 'en' }, 'source',
      { text: 'hello', lang: 'en' }],
    ['falls back to auto when source detected missing', { sourceText: 'hello' }, 'source',
      { text: 'hello', lang: 'auto' }],
    ['returns null if source missing', { translate: [{ text: '你好' }] }, 'source', null],
    ['reads target translation', { targetLang: 'zh-CN', translate: [{ text: '你好' }] }, 'target',
      { text: '你好', lang: 'zh-CN' }],
    ['skips errored/empty translations', {
      targetLang: 'zh-CN',
      translate: [{ error: '超时' }, { text: '' }, { text: '你好' }],
    }, 'target', { text: '你好', lang: 'zh-CN' }],
    ['falls back to detected lang when targetLang absent', { detected: 'en', translate: [{ text: '你好' }] }, 'target',
      { text: '你好', lang: 'en' }],
    ['returns null when all translations failed', { targetLang: 'zh-CN', translate: [{ error: '超时' }] }, 'target', null],
    ['auto pronounces single English word', { sourceText: ' hello ', detected: 'en' }, 'off',
      { text: 'hello', lang: 'en' }, { pronounceEnglishWord: true }],
    ['auto pronounces English word with apostrophe', { sourceText: "don't", detected: 'en' }, 'off',
      { text: "don't", lang: 'en' }, { pronounceEnglishWord: true }],
    ['skips multi-word sentences for word pronounce', { sourceText: 'hello world', detected: 'en' }, 'off', null,
      { pronounceEnglishWord: true }],
    ['skips Chinese for English word pronounce', { sourceText: '你好', detected: 'zh-CN' }, 'off', null,
      { pronounceEnglishWord: true }],
    ['skips numbers for English word pronounce', { sourceText: '42', detected: 'en' }, 'off', null,
      { pronounceEnglishWord: true }],
    ['stays silent when option disabled', { sourceText: 'hello', detected: 'en' }, 'off', null],
    ['explicit auto-read overrides word pronounce', {
      sourceText: 'hello', detected: 'en', targetLang: 'zh-CN', translate: [{ text: '你好' }],
    }, 'target', { text: '你好', lang: 'zh-CN' }, { pronounceEnglishWord: true }],
  ]

  it.each(cases)('%s', (_name, res, mode, want, opts) => {
    expect(autoReadAnswer(res, mode, opts)).toEqual(want)
  })
})
