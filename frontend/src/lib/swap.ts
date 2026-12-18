import type { Response } from '../services/api'

export type SwapPlan =
  | { kind: 'auto'; text: string }
  | { kind: 'reverse'; text: string; from: string; to: string }
  | { kind: 'pair'; from: string; to: string }
  | { kind: 'none' }

export function firstTranslation(res: Response | null | undefined): string {
  const first = res?.translate?.[0]
  if (!first || first.pending || first.error) return ''
  return (first.text ?? '').trim()
}

export function planSwap(
  res: Response | null,
  current: string,
  source: string,
  target: string,
): SwapPlan {
  const text = current.trim()
  const answered = !!res && !res.partial && text !== '' && text === (res.sourceText ?? '').trim()
  const back = answered ? firstTranslation(res) : ''
  const revFrom = res?.detected ?? ''
  const revTo = res?.targetLang ?? ''
  if (back && source === 'auto' && target === 'auto') return { kind: 'auto', text: back }
  if (back && revFrom && revTo && revFrom !== 'auto' && revTo !== 'auto' && revFrom !== revTo) {
    return { kind: 'reverse', text: back, from: revTo, to: revFrom }
  }
  const to = target === 'auto' ? (res?.targetLang || 'zh-CN') : target
  let from = source
  if (from === 'auto') {
    from = res?.detected && res.detected !== to ? res.detected : to === 'en' ? 'zh-CN' : 'en'
  }
  if (from === to) return { kind: 'none' }
  return { kind: 'pair', from, to }
}
