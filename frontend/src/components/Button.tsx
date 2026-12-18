import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  armed?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'md', armed = false, className = '', type = 'button', ...rest },
  ref,
) {
  const classes = [
    'td-btn',
    size === 'sm' ? 'td-btn--sm' : '',
    variant !== 'default' ? `td-btn--${variant}` : '',
    armed ? 'td-btn--armed' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return <button ref={ref} type={type} className={classes} {...rest} />
})

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string
  tooltip?: string
  active?: boolean
  danger?: boolean
  size?: ButtonSize
  children: ReactNode
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, tooltip, active = false, danger = false, size = 'md', className = '', type = 'button', children, ...rest },
  ref,
) {
  const classes = [
    'td-icon-btn',
    size === 'sm' ? 'td-icon-btn--sm' : '',
    active ? 'is-active' : '',
    danger ? 'is-danger' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      aria-label={label}
      title={tooltip ?? label}
      {...rest}
    >
      {children}
    </button>
  )
})
