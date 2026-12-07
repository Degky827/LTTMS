import React from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface CategoryTileProps {
  name: string
  slug: string
  icon?: React.ReactNode
  count?: number
  href?: string
  isActive?: boolean
  onClick?: () => void
  className?: string
}

export const CategoryTile: React.FC<CategoryTileProps> = ({
  name,
  slug,
  icon,
  count,
  href,
  isActive = false,
  onClick,
  className,
}) => {
  const { t } = useLanguage()
  const targetHref = href || `/explore?category=${encodeURIComponent(slug)}`

  const content = (
    <>
      <span
        className={cn(
          'inline-flex items-center justify-center w-10 h-10 rounded-lg shrink-0 transition-colors',
          isActive
            ? 'bg-lake text-white'
            : 'bg-lake-light text-lake-dark group-hover:bg-lake group-hover:text-white'
        )}
        aria-hidden="true"
      >
        {icon || (
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M5 12h14M12 5l7 7-7 7" />
          </svg>
        )}
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-sm font-bold text-text-primary truncate">{name}</span>
        {typeof count === 'number' && (
          <span className="block text-xs text-text-muted mt-0.5">
            {t('servicesComponents.categoryServicesCount', '{count} experiences').replace('{count}', String(count))}
          </span>
        )}
      </span>
    </>
  )

  const baseClass = cn(
    'group flex items-center gap-3 min-h-[56px] p-3.5 rounded-xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake focus-visible:ring-offset-2',
    isActive
      ? 'border-lake bg-lake-light/40 shadow-lake-sm'
      : 'border-surface-border bg-surface-card hover:border-lake/50 hover:shadow-lake-sm',
    className
  )

  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={isActive} className={baseClass}>
        {content}
      </button>
    )
  }

  return (
    <Link href={targetHref} className={baseClass}>
      {content}
    </Link>
  )
}
