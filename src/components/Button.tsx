import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import './Button.css'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  fullWidth?: boolean
  /** When provided, renders as an in-app navigation link styled as a button. */
  to?: string
  children: ReactNode
}

/**
 * Reusable calm-styled action button or navigation link.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  to,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const classes = [
    'cs-btn',
    `cs-btn--${variant}`,
    `cs-btn--${size}`,
    fullWidth ? 'cs-btn--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  if (to) {
    return (
      <Link to={to} className={classes}>
        {children}
      </Link>
    )
  }

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  )
}
