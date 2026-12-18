// Unified singleton audio player handling BOTH TTS (Service.Speak) and direct
// dictionary phonetic URL clips. Playing any new clip stops the previous one
// immediately so voices never overlap across cards or windows.
import { useSyncExternalStore } from 'react'
import { Service } from '../../bindings/transdict/internal/gui/index.js'
import { speechKey, stopsPlayback } from '../lib/speech'
import { t } from './i18n'

export interface AudioLike {
  src: string
  playbackRate: number
  paused: boolean
  currentTime: number
  onerror: OnErrorEventHandler
  play: () => Promise<void>
  pause: () => void
  addEventListener: (event: string, listener: () => void) => void
}

type AudioFactory = () => AudioLike
type SpeakFn = (text: string, lang: string, slow: boolean) => Promise<{ clip?: { url?: string } | null; error?: string } | null>

let audioFactory: AudioFactory = () => new Audio()
let speakProvider: SpeakFn = (text, lang, slow) => Service.Speak(text, lang, slow)

let clip: AudioLike | null = null
let playingKey = ''
let playSeq = 0
const subscribers = new Set<() => void>()

function announcePlaying(key: string) {
  if (playingKey === key) return
  playingKey = key
  for (const notify of subscribers) notify()
}

function ensureClip(): AudioLike {
  if (!clip) {
    clip = audioFactory()
    clip.addEventListener('ended', () => announcePlaying(''))
  }
  return clip
}

/** phoneticKey builds a collision-free playback key for direct phonetic URLs. */
export function phoneticKey(url: string, label = ''): string {
  return `phonetic|${label}|${url}`
}

export function getPlayingKey(): string {
  return playingKey
}

export function isAudioPlaying(): boolean {
  return !!clip && !clip.paused && playingKey !== ''
}

export function usePlayingKey(): string {
  return useSyncExternalStore(
    (notify) => {
      subscribers.add(notify)
      return () => {
        subscribers.delete(notify)
      }
    },
    () => playingKey,
    () => '',
  )
}

export function stopSpeech() {
  playSeq++
  if (clip) {
    clip.pause()
    clip.currentTime = 0
    clip.src = ''
  }
  announcePlaying('')
}

/** speak fetches a TTS clip from Go and plays it on the shared audio element. */
export async function speak(text: string, lang: string, slow = false): Promise<string> {
  if (!text.trim()) return ''
  const seq = ++playSeq
  // Stop any currently audible clip immediately while the next clip loads.
  if (clip && !clip.paused) {
    clip.pause()
    announcePlaying('')
  }
  const result = await speakProvider(text, lang, slow)
  // Drop stale responses if stopSpeech() or a newer playback request won.
  if (seq !== playSeq) return ''
  const source = result?.clip?.url
  if (!source || result?.error) {
    return result?.error || '没有可用的朗读服务'
  }
  const player = ensureClip()
  player.src = source
  player.playbackRate = slow ? 0.7 : 1
  player.onerror = () => announcePlaying('')
  const key = speechKey(text, lang, slow)
  announcePlaying(key)
  try {
    await player.play()
  } catch {
    if (playingKey === key) announcePlaying('')
  }
  return ''
}

/** readAloud speaks and forwards any failure message through notice(). */
export function readAloud(text: string, lang: string, slow = false, notice?: (msg: string) => void): Promise<void> {
  return speak(text, lang, slow)
    .then((message) => {
      if (message && notice) notice(t(message))
    })
    .catch((e) => {
      if (notice) notice(t(e instanceof Error ? e.message : String(e ?? '没有可用的朗读服务')))
    })
}

/** toggleSpeech stops playback if the exact clip is already playing, else plays it. */
export function toggleSpeech(text: string, lang: string, slow = false, notice?: (msg: string) => void): Promise<void> {
  const playing = !!clip && !clip.paused
  if (stopsPlayback(playing, playingKey, text, lang, slow)) {
    stopSpeech()
    return Promise.resolve()
  }
  return readAloud(text, lang, slow, notice)
}

/** playAudioUrl plays a direct audio URL (e.g. dictionary phonetic clip) using
 * the shared singleton player so it never overlaps with TTS or other clips. */
export async function playAudioUrl(url: string, key?: string, notice?: (msg: string) => void): Promise<boolean> {
  const trimmed = (url ?? '').trim()
  if (!trimmed) return false
  const seq = ++playSeq
  const clipKey = key || phoneticKey(trimmed)
  const player = ensureClip()
  player.pause()
  player.currentTime = 0
  player.src = trimmed
  player.playbackRate = 1
  player.onerror = () => announcePlaying('')
  announcePlaying(clipKey)
  try {
    await player.play()
    if (seq !== playSeq) return false
    return true
  } catch (e) {
    if (playingKey === clipKey) announcePlaying('')
    if (notice && e instanceof Error && e.message) notice(t(e.message))
    return false
  }
}

/** toggleAudioUrl toggles a direct audio URL clip on the shared audio element. */
export function toggleAudioUrl(url: string, key?: string, notice?: (msg: string) => void): Promise<void> {
  const clipKey = key || phoneticKey(url)
  const playing = !!clip && !clip.paused
  if (playing && playingKey === clipKey) {
    stopSpeech()
    return Promise.resolve()
  }
  return playAudioUrl(url, clipKey, notice).then(() => undefined)
}

/** Test-only hooks for deterministic audio unit tests. */
export function configureAudioForTest(opts: { factory?: AudioFactory; speak?: SpeakFn }) {
  if (opts.factory) audioFactory = opts.factory
  if (opts.speak) speakProvider = opts.speak
  clip = null
  playingKey = ''
  playSeq = 0
}

export function resetAudioForTest() {
  stopSpeech()
  clip = null
  playingKey = ''
  playSeq = 0
  subscribers.clear()
  audioFactory = () => new Audio()
  speakProvider = (text, lang, slow) => Service.Speak(text, lang, slow)
}
