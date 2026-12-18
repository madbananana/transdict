import { describe, expect, it } from 'vitest'
import { speechKey, stopsPlayback } from './speech'

describe('speechKey & stopsPlayback', () => {
  const cases: [string, boolean, string, string, string, boolean, boolean][] = [
    ['stops matching active clip', true, speechKey('good', 'en', false), 'good', 'en', false, true],
    ['restarts when clip ended', false, speechKey('good', 'en', false), 'good', 'en', false, false],
    ['different text starts new clip', true, speechKey('good', 'en', false), 'better', 'en', false, false],
    ['different lang starts new clip', true, speechKey('good', 'en', false), 'good', 'zh-CN', false, false],
    ['slow speed is a distinct clip', true, speechKey('good', 'en', false), 'good', 'en', true, false],
    ['stops matching active slow clip', true, speechKey('good', 'en', true), 'good', 'en', true, true],
  ]

  it.each(cases)('%s', (_name, playing, playingKey, text, lang, slow, want) => {
    expect(stopsPlayback(playing, playingKey, text, lang, slow)).toBe(want)
  })

  it('prevents delimiter collisions between lang and text', () => {
    expect(speechKey('a|b', 'en', false)).not.toBe(speechKey('a', 'b|en', false))
    expect(speechKey('c', 'a|b', false)).not.toBe(speechKey('b|c', 'a', false))
  })
})
