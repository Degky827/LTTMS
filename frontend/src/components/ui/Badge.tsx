import React from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | 'default'
    | 'primary'
    | 'secondary'
    | 'accent'
    | 'success'
    | 'warning'
    | 'danger'
    | 'info'
    | 'outline'
    | 'status'
    | 'eco-badge'
  size?: 'sm' | 'md'
  dot?: boolean
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  className,
  variant = 'default',
  size = 'md',
  dot = false,
  ...props
}) => {
  const sizeClasses = {
    sm: 'text-[11px] px-2 py-0.5 gap-1 font-medium',
    md: 'text-xs px-2.5 py-1 gap-1.5 font-semibold',
  }

  const variantClasses = {
    default: 'bg-sand text-text-primary border-surface-border dark:bg-surface-card',
    primary: 'bg-lake-light text-lake-dark border-lake/20 dark:bg-lake/20 dark:text-lake-light',
    secondary: 'bg-eco-light text-eco border-eco/20 dark:bg-eco/20 dark:text-eco-light',
    accent: 'bg-amber/15 text-warning border-amber/30 dark:text-amber',
    success: 'bg-eco-light text-eco border-eco/25 dark:bg-eco/20 dark:text-eco-light',
    warning: 'bg-amber/15 text-warning border-amber/30 dark:text-amber',
    danger: 'bg-danger/10 text-danger border-danger/25 dark:bg-danger/20',
    info: 'bg-lake-light text-lake border-lake/25 dark:bg-lake/20 dark:text-lake-light',
    outline: 'bg-transparent text-text-primary border-surface-border',
    status: 'bg-lake-light text-lake-dark border-lake/25 dark:bg-lake/20 dark:text-lake-light',
    'eco-badge': 'bg-eco-light text-eco border-eco/30 dark:bg-eco/20 dark:text-eco-light',
  }

  const dotClasses = {
    default: 'bg-text-muted',
    primary: 'bg-lake',
    secondary: 'bg-eco',
    accent: 'bg-amber',
    success: 'bg-eco',
    warning: 'bg-warning',
    danger: 'bg-danger',
    info: 'bg-lake',
    outline: 'bg-text-muted',
    status: 'bg-lake',
    'eco-badge': 'bg-eco',
  }

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border tracking-wide uppercase leading-none select-none',
        sizeClasses[size],
        variantClasses[variant],
        className
      )}
      {...props}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClasses[variant])} />}
      {children}
    </span>
  )
}

export interface ChipProps extends BadgeProps {
  onRemove?: () => void
  removeLabel?: string
}

export const Chip: React.FC<ChipProps> = ({
  children,
  className,
  variant = 'default',
  size = 'md',
  dot = false,
  onRemove,
  removeLabel,
  ...props
}) => {
  const { t } = useLanguage()

  return (
    <Badge
      variant={variant}
      size={size}
      dot={dot}
      className={cn(
        onRemove && 'pr-1 normal-case tracking-normal',
        !onRemove && 'normal-case tracking-normal',
        className
      )}
      {...props}
    >
      <span>{children}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel || t('common.remove', 'Remove')}
          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -my-3 -mr-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </Badge>
  )
}
