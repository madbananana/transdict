// Brand-consistent service monogram badge shared identically across Result
// cards and Settings Services list (eliminates the color mismatch between the
// old Result.tsx palette and Settings.tsx's HSL hash).

const BRAND_COLORS: [RegExp, string][] = [
  [/google/, '#2b6de0'],
  [/youdao|有道/, '#cf342b'],
  [/bing|edge|微软|必应/, '#0c7c8c'],
  [/apple|system|苹果|系统/, '#5b6172'],
  [/openai|chatgpt/, '#0f9473'],
  [/claude|anthropic/, '#be6236'],
  [/gemini/, '#3b6df0'],
  [/deepl/, '#12385c'],
  [/deepseek/, '#345de6'],
  [/baidu|百度/, '#2932d6'],
  [/tencent|腾讯/, '#156fe0'],
  [/volc|huoshan|火山|豆包/, '#1b5ee6'],
  [/zhipu|glm|智谱/, '#4355e8'],
  [/moonshot|kimi/, '#2a3347'],
  [/groq/, '#cf5127'],
  [/mistral/, '#d96318'],
  [/ollama/, '#3e4756'],
  [/silicon|硅基/, '#6944e6'],
  [/minimax/, '#c73a7f'],
  [/grok|xai/, '#2f343d'],
  [/mdict|词典/, '#6d48cc'],
  [/caiyun|彩云/, '#1c9658'],
  [/niu|小牛/, '#1c72c9'],
  [/alibaba|qwen|通义|千问/, '#5b4ce6'],
]

const FALLBACK_PALETTE = [
  '#3461d6',
  '#0f8578',
  '#8c46c9',
  '#c4512d',
  '#237a9c',
  '#5a6578',
]

export function serviceBrandColor(providerOrKind: string, label = ''): string {
  const key = `${providerOrKind} ${label}`.toLowerCase()
  const matched = BRAND_COLORS.find(([re]) => re.test(key))
  if (matched) return matched[1]
  let hash = 0
  const seed = (providerOrKind || label).toLowerCase()
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length]
}

export interface ServiceBadgeProps {
  provider?: string
  kind?: string
  label: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

export function ServiceBadge({ provider = '', kind = '', label, size = 'sm', className = '' }: ServiceBadgeProps) {
  const id = kind || provider
  const bg = serviceBrandColor(id, label)
  const glyph = ([...(label || id).trim()][0] ?? '?').toUpperCase()
  return (
    <span
      className={`td-service-badge td-service-badge--${size}${className ? ` ${className}` : ''}`}
      style={{ backgroundColor: bg }}
      aria-hidden="true"
    >
      {glyph}
    </span>
  )
}
