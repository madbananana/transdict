import { describe, expect, it } from 'vitest'
import { ankiNote, copyAll, firstResult, plainEntry, splitExchange } from './copy'

describe('plainEntry', () => {
  it('strips repeated Apple Dictionary headword and breaks senses', () => {
    expect(
      plainEntry({
        word: 'apple',
        text: "apple | BrE ˈapl, AmE ˈæp(ə)l | noun (fruit) 苹果; (tree) 苹果树 ▸ the apple of sb's eye figurative 掌上明珠",
      }),
    ).toBe("BrE ˈapl, AmE ˈæp(ə)l | noun (fruit) 苹果; (tree) 苹果树\n▸ the apple of sb's eye figurative 掌上明珠")
  })

  it('strips HTML and scripts from MDX entries', () => {
    expect(
      plainEntry({
        word: 'apple',
        text: '<p>第一段</p><p>第二段<br>续行</p><script>bad()</script>',
      }),
    ).toBe('第一段\n第二段\n续行')
  })

  it('formats structured dictionary entry cleanly', () => {
    expect(
      plainEntry({
        word: 'apple',
        phonetics: [{ symbol: 'ˈæp(ə)l' }],
        exchange: ['复数：apples'],
        definitions: [{ pos: 'n.', meanings: ['苹果', '苹果树'] }],
        examples: [{ source: 'He ate the apple.', translation: '他吃了苹果。' }],
      }),
    ).toBe('apple [ˈæp(ə)l]\n复数：apples\nn. 苹果；苹果树\nHe ate the apple.\n他吃了苹果。')
  })

  it('includes web definitions', () => {
    expect(
      plainEntry({
        word: '云端',
        web: [{ value: 'cloud', conts: ['云端', '云'] }],
      }),
    ).toBe('云端\ncloud：云端\ncloud：云')
  })
})

describe('splitExchange', () => {
  it('splits colon-delimited inflections', () => {
    expect(splitExchange('复数：apples')).toEqual(['复数：', 'apples'])
    expect(splitExchange('Plural: apples')).toEqual(['Plural:', 'apples'])
  })

  it('splits space-delimited inflections without colons', () => {
    expect(splitExchange('复数 serendipities')).toEqual(['复数', 'serendipities'])
  })

  it('returns plain value when no delimiter exists', () => {
    expect(splitExchange('apples')).toEqual(['', 'apples'])
  })
})

describe('copyAll and firstResult', () => {
  it('orders dictionaries before translations and omits failed/empty cards', () => {
    expect(
      copyAll({
        id: 'x', context: 'main', mode: 'input', sourceText: 'apple', detected: 'en',
        targetLang: 'zh-CN', elapsedMs: 1,
        translate: [
          { provider: 'google', label: 'Google', text: ' 苹果 ', detected: '', elapsedMs: 1 },
          { provider: 'youdao', label: '有道', text: '', detected: '', error: '超时', elapsedMs: 1 },
        ],
        dict: [
          { provider: 'apple', label: '苹果词典', elapsedMs: 1, entries: [{ word: 'apple', text: 'apple | noun 苹果' }] },
          { provider: 'youdao', label: '有道词典', elapsedMs: 1, entries: [] },
        ],
      }),
    ).toBe('apple\n\n苹果词典: noun 苹果\n\nGoogle: 苹果')
  })

  it('picks the first successful translation for firstResult', () => {
    expect(
      firstResult({
        id: 'x', context: 'main', mode: 'input', sourceText: 'apple', detected: 'en',
        targetLang: 'zh-CN', elapsedMs: 1,
        translate: [
          { provider: 'youdao', label: '有道', text: '', detected: '', error: '超时', elapsedMs: 1 },
          { provider: 'google', label: 'Google', text: ' 苹果 ', detected: '', elapsedMs: 1 },
        ],
      }),
    ).toBe('苹果')
  })
})

describe('ankiNote', () => {
  it('populates all ten variables including etymology', () => {
    const note = ankiNote(
      [
        {
          word: 'apple',
          phonetics: [{ lang: 'US', symbol: 'ˈæp(ə)l' }],
          exchange: ['复数：apples'],
          definitions: [{ pos: 'n.', meanings: ['苹果', '苹果树'] }],
          related: [{ value: 'apple pie', conts: ['苹果派'] }],
          etymology: 'Old English æppel, of Germanic origin.',
        },
      ],
      ' 苹果 ',
    )

    expect(note).toEqual({
      word: 'apple',
      translation: '苹果',
      definition: 'n. 苹果；苹果树',
      phonetic: '[ˈæp(ə)l]',
      exchange: '复数：apples',
      related: 'apple pie 苹果派',
      fullResult: 'apple [ˈæp(ə)l]\n复数：apples\nn. 苹果；苹果树\napple pie 苹果派',
      dictionaryText: 'apple [ˈæp(ə)l]\n复数：apples\nn. 苹果；苹果树\napple pie 苹果派',
      dictionaryHTML: 'apple [ˈæp(ə)l]<br>复数：apples<br>n. 苹果；苹果树<br>apple pie 苹果派',
      etymology: 'Old English æppel, of Germanic origin.',
    })
  })

  it('falls back to dictionary text when translation is empty', () => {
    const bare = ankiNote([{ word: 'apple', definitions: [{ pos: 'n.', meanings: ['苹果'] }] }], '')
    expect(bare.translation).toBe('apple\nn. 苹果')
    expect(bare.etymology).toBe('')
  })
})
