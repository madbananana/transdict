export type AutoReadAnswer = { text: string; lang: string }

export type AutoReadOptions = {
  pronounceEnglishWord?: boolean
}

type Readable = {
  partial?: boolean
  context?: string
  sourceText?: string
  detected?: string
  targetLang?: string
  translate?: { text?: string; error?: string }[] | null
}

export function autoReadAnswer(
  res: Readable | null,
  mode: string,
  opts: AutoReadOptions = {},
): AutoReadAnswer | null {
  if (!res) return null
  if (res.partial) return null
  if (res.context === 'silentOcr') return null

  if (!mode || mode === 'off') {
    const word = opts.pronounceEnglishWord ? englishWord(res) : ''
    return word ? { text: word, lang: 'en' } : null
  }

  if (mode === 'source') {
    const text = (res.sourceText ?? '').trim()
    return text ? { text, lang: res.detected || 'auto' } : null
  }

  const answer = (res.translate ?? []).find((x) => !x.error && (x.text ?? '').trim())
  if (!answer?.text) return null
  return { text: answer.text, lang: res.targetLang || res.detected || 'auto' }
}

export function englishWord(res: Readable | null): string {
  if (res?.detected !== 'en') return ''
  const text = (res?.sourceText ?? '').trim()
  return /^[A-Za-z][A-Za-z'’-]*$/.test(text) ? text : ''
}
