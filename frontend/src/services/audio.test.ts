import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { speechKey } from '../lib/speech'
import {
  configureAudioForTest,
  getPlayingKey,
  phoneticKey,
  playAudioUrl,
  resetAudioForTest,
  stopSpeech,
  toggleAudioUrl,
  toggleSpeech,
  type AudioLike,
} from './audio'

class FakeAudio implements AudioLike {
  src = ''
  playbackRate = 1
  paused = true
  currentTime = 0
  onerror: OnErrorEventHandler = null
  private listeners: Record<string, (() => void)[]> = {}
  playCalls = 0
  pauseCalls = 0

  async play() {
    this.playCalls++
    this.paused = false
  }

  pause() {
    this.pauseCalls++
    this.paused = true
  }

  addEventListener(event: string, listener: () => void) {
    ;(this.listeners[event] ??= []).push(listener)
  }

  emitEnded() {
    this.paused = true
    for (const fn of this.listeners['ended'] ?? []) fn()
  }
}

describe('unified audio service', () => {
  let fakeAudio: FakeAudio
  let speakMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fakeAudio = new FakeAudio()
    speakMock = vi.fn(async (text: string) => ({ clip: { url: `data:audio/mp3;text=${text}` }, error: '' }))
    configureAudioForTest({
      factory: () => fakeAudio,
      speak: speakMock as never,
    })
  })

  afterEach(() => {
    resetAudioForTest()
  })

  it('plays and toggles TTS clips cleanly on one shared player', async () => {
    await toggleSpeech('hello', 'en', false)
    expect(getPlayingKey()).toBe(speechKey('hello', 'en', false))
    expect(fakeAudio.paused).toBe(false)
    expect(fakeAudio.playCalls).toBe(1)

    // Toggling the exact same clip stops it
    await toggleSpeech('hello', 'en', false)
    expect(getPlayingKey()).toBe('')
    expect(fakeAudio.paused).toBe(true)
  })

  it('stops active TTS when playing a direct phonetic URL (no audio overlap)', async () => {
    await toggleSpeech('serendipity', 'en', false)
    expect(getPlayingKey()).toBe(speechKey('serendipity', 'en', false))

    const pKey = phoneticKey('https://dict.example/us.mp3', 'US')
    const ok = await playAudioUrl('https://dict.example/us.mp3', pKey)
    expect(ok).toBe(true)
    expect(fakeAudio.pauseCalls).toBeGreaterThanOrEqual(1)
    expect(fakeAudio.src).toBe('https://dict.example/us.mp3')
    expect(getPlayingKey()).toBe(pKey)

    // Clicking the same phonetic clip again stops it
    await toggleAudioUrl('https://dict.example/us.mp3', pKey)
    expect(getPlayingKey()).toBe('')
    expect(fakeAudio.paused).toBe(true)
  })

  it('clears playing key when audio clip ends naturally', async () => {
    await playAudioUrl('https://dict.example/uk.mp3', 'uk-key')
    expect(getPlayingKey()).toBe('uk-key')
    fakeAudio.emitEnded()
    expect(getPlayingKey()).toBe('')
    stopSpeech()
  })
})
