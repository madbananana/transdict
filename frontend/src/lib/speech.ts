/** speechKey produces a collision-free identity for a TTS playback request. */
export function speechKey(text: string, lang: string, slow: boolean): string {
  return `${slow ? 'slow' : 'normal'}\u0000${lang}\u0000${text}`
}

/** stopsPlayback decides whether a trigger press should stop active playback. */
export function stopsPlayback(
  playing: boolean,
  playingKey: string,
  text: string,
  lang: string,
  slow: boolean,
): boolean {
  return playing && playingKey === speechKey(text, lang, slow)
}
