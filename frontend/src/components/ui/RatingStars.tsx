import React from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface RatingStarsProps {
  rating: number
  max?: number
  size?: 'sm' | 'md' | 'lg'
  showValue?: boolean
  reviewCount?: number
  onChange?: (rating: number) => void
  className?: string
}

export const RatingStars: React.FC<RatingStarsProps> = ({
  rating,
  max = 5,
  size = 'md',
  showValue = false,
  reviewCount,
  onChange,
  className,
}) => {
  const { t } = useLanguage()

  const sizeClasses = {
    sm: 'w-3.5 h-3.5',
    md: 'w-5 h-5',
    lg: 'w-6 h-6',
  }

  const label = t('common.ratingOutOf', 'Rated {rating} out of {max}')
    .replace('{rating}', rating.toFixed(1))
    .replace('{max}', String(max))

  if (onChange) {
    return (
      <div
        role="radiogroup"
        aria-label={label}
        className={cn('inline-flex items-center gap-0.5', className)}
      >
        {Array.from({ length: max }, (_, idx) => {
          const starValue = idx + 1
          const filled = starValue <= Math.round(rating)
          const starLabel = t('common.selectRating', 'Select {star} out of {max} stars')
            .replace('{star}', String(starValue))
            .replace('{max}', String(max))

          return (
            <button
              key={starValue}
              type="button"
              role="radio"
              aria-checked={Math.round(rating) === starValue}
              aria-label={starLabel}
              onClick={() => onChange(starValue)}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake transition-transform hover:scale-110"
            >
              <svg
                className={cn(
                  sizeClasses[size],
                  filled ? 'text-amber fill-amber' : 'text-surface-border fill-transparent stroke-text-muted'
                )}
                viewBox="0 0 24 24"
                strokeWidth={1.75}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
                />
              </svg>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <div
      className={cn('inline-flex items-center gap-1.5', className)}
      role="img"
      aria-label={label}
    >
      <div className="inline-flex items-center gap-0.5">
        {Array.from({ length: max }, (_, idx) => {
          const starValue = idx + 1
          const filled = starValue <= Math.round(rating)
          return (
            <svg
              key={starValue}
              className={cn(
                sizeClasses[size],
                filled ? 'text-amber fill-amber' : 'text-surface-border fill-surface-border'
              )}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
            </svg>
          )
        })}
      </div>
      {showValue && (
        <span className="text-sm font-semibold text-text-primary tabular-nums">
          {rating.toFixed(1)}
        </span>
      )}
      {typeof reviewCount === 'number' && (
        <span className="text-xs text-text-muted">
          ({reviewCount} {t('common.reviews', 'reviews')})
        </span>
      )}
    </div>
  )
}
