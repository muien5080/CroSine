import type { ReactNode } from 'react'
import './Card.css'

export interface CardProps {
  title?: string
  subtitle?: string
  headerAction?: ReactNode
  padding?: 'sm' | 'md' | 'lg'
  className?: string
  children: ReactNode
}

/**
 * Rounded white container with a soft shadow for grouping related details.
 */
export function Card({
  title,
  subtitle,
  headerAction,
  padding = 'md',
  className = '',
  children,
}: CardProps) {
  const classes = ['cs-card', `cs-card--${padding}`, className]
    .filter(Boolean)
    .join(' ')

  const hasHeader = Boolean(title || subtitle || headerAction)

  return (
    <section className={classes}>
      {hasHeader && (
        <div className="cs-card__header">
          <div>
            {title && <h2 className="cs-card__title">{title}</h2>}
            {subtitle && <p className="cs-card__subtitle">{subtitle}</p>}
          </div>
          {headerAction && <div className="cs-card__action">{headerAction}</div>}
        </div>
      )}
      {children}
    </section>
  )
}
