import React from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface SpinnerProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  variant?: 'primary' | 'secondary' | 'accent' | 'white' | 'current'
  className?: string
  label?: string
}

const sizeClasses = {
  xs: 'w-3.5 h-3.5 border-2',
  sm: 'w-4 h-4 border-2',
  md: 'w-6 h-6 border-2',
  lg: 'w-8 h-8 border-[3px]',
  xl: 'w-12 h-12 border-4',
}

const variantClasses = {
  primary: 'border-lake/20 border-t-lake',
  secondary: 'border-eco/20 border-t-eco',
  accent: 'border-amber/20 border-t-amber',
  white: 'border-white/25 border-t-white',
  current: 'border-current/20 border-t-current',
}

export const Spinner: React.FC<SpinnerProps> = ({
  size = 'md',
  variant = 'primary',
  className,
  label,
}) => {
  const { t } = useLanguage()
  const resolvedLabel = label || t('common.loading', 'Loading...')

  return (
    <div
      role="status"
      aria-label={resolvedLabel}
      className={cn(
        'inline-block animate-spin rounded-full shrink-0',
        sizeClasses[size],
        variantClasses[variant],
        className
      )}
    >
      <span className="sr-only">{resolvedLabel}</span>
    </div>
  )
}
