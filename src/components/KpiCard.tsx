import { Card } from './Card'
import './KpiCard.css'

export interface KpiCardProps {
  label: string
  value: string | number
  helperText?: string
  /** Use 'problem' only when displaying a money issue such as an overcharge. */
  tone?: 'default' | 'problem'
  className?: string
}

/**
 * Displays a single plain-English label and a large, easy-to-read number.
 */
export function KpiCard({
  label,
  value,
  helperText,
  tone = 'default',
  className = '',
}: KpiCardProps) {
  return (
    <Card padding="md" className={className}>
      <div className="cs-kpi">
        <span className="cs-kpi__label">{label}</span>
        <span
          className={[
            'cs-kpi__value',
            tone === 'problem' ? 'cs-kpi__value--problem' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {value}
        </span>
        {helperText && <span className="cs-kpi__helper">{helperText}</span>}
      </div>
    </Card>
  )
}
