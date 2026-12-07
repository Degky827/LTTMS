import React from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils/cn'

export interface SectionHeaderProps {
  title: string
  subtitle?: string
  actionLabel?: string
  actionHref?: string
  onAction?: () => void
  className?: string
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  actionLabel,
  actionHref,
  onAction,
  className,
}) => {
  return (
    <div className={cn('flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6', className)}>
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-text-primary tracking-tight">
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm text-text-secondary mt-1 max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>

      {actionLabel && actionHref && (
        <Link
          href={actionHref}
          className="inline-flex items-center min-h-[44px] px-3 text-sm font-semibold text-lake hover:text-lake-dark rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake shrink-0"
        >
          <span>{actionLabel}</span>
          <svg className="w-4 h-4 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </Link>
      )}

      {actionLabel && !actionHref && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center min-h-[44px] px-3 text-sm font-semibold text-lake hover:text-lake-dark rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake shrink-0"
        >
          <span>{actionLabel}</span>
          <svg className="w-4 h-4 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      )}
    </div>
  )
}
