export interface LoadingDotsProps {
  label: string
  size?: 'sm' | 'md'
}

export function LoadingDots({ label, size = 'md' }: LoadingDotsProps) {
  return (
    <span
      className={`td-loading-dots${size === 'sm' ? ' td-loading-dots--sm' : ''}`}
      role="status"
      aria-label={label}
    >
      <i />
      <i />
      <i />
    </span>
  )
}
