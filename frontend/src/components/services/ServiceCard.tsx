import React, { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'
import { RatingStars, Skeleton } from '@/components/ui'
import { Service } from '@/features/services/types'
import { EcoBadgeChip } from './EcoBadgeChip'

export interface ServiceCardProps {
  service: Partial<Service> & {
    _id: string
    title: string
    price: number
  }
  className?: string
}

export function mapServiceToCardView(service: ServiceCardProps['service']) {
  const primaryImage =
    service.coverImage ||
    (Array.isArray(service.images) && service.images.length > 0 ? service.images[0]?.url : undefined) ||
    null

  const categoryLabel = service.categoryRef?.name || service.category || ''
  const href = `/services/${service.slug || service._id}`
  const ecoBadge = Array.isArray(service.ecoBadges) && service.ecoBadges.length > 0
    ? service.ecoBadges[0]?.badge
    : null
  const showEco = Boolean(ecoBadge || service.ecoFriendly || (service.vendor?.ecoBadgeTier && service.vendor.ecoBadgeTier !== 'none'))

  return {
    id: service._id,
    title: service.title,
    href,
    primaryImage,
    categoryLabel,
    location: service.location || service.destination?.name || '',
    rating: typeof service.rating === 'number' ? service.rating : 0,
    reviewCount: typeof service.reviewCount === 'number' ? service.reviewCount : 0,
    price: typeof service.price === 'number' ? service.price : 0,
    currency: service.currency || 'ETB',
    showEco,
    ecoBadgeName: ecoBadge?.name,
    ecoBadgeTier: ecoBadge?.tier || service.vendor?.ecoBadgeTier || 'bronze',
  }
}

export const ServiceCard: React.FC<ServiceCardProps> = ({ service, className }) => {
  const { t } = useLanguage()
  const [imgError, setImgError] = useState(false)
  const view = mapServiceToCardView(service)

  const hasValidImage = Boolean(view.primaryImage) && !imgError

  return (
    <Link
      href={view.href}
      className={cn(
        'group flex flex-col rounded-xl border border-surface-border bg-surface-card overflow-hidden transition-all duration-200 hover:shadow-lake-md hover:border-lake/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake focus-visible:ring-offset-2',
        className
      )}
    >
      {/* Image */}
      <div className="relative aspect-[16/10] w-full bg-sand overflow-hidden">
        {hasValidImage && view.primaryImage ? (
          <Image
            src={view.primaryImage}
            alt={view.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover transition-transform duration-300 group-hover:scale-105"
            onError={() => setImgError(true)}
            unoptimized
          />
        ) : (
          <div
            className="w-full h-full flex items-center justify-center bg-lake-light text-lake-dark"
            aria-hidden="true"
          >
            <svg className="w-10 h-10 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
          </div>
        )}

        {view.showEco && (
          <div className="absolute top-3 left-3 z-10">
            <EcoBadgeChip name={view.ecoBadgeName} tier={view.ecoBadgeTier} size="sm" />
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex flex-col flex-1 p-4 gap-2">
        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span className="font-semibold uppercase tracking-wide text-lake truncate">
            {view.categoryLabel}
          </span>
          {view.location && (
            <span className="truncate text-text-secondary">{view.location}</span>
          )}
        </div>

        <h3 className="text-base font-bold text-text-primary group-hover:text-lake transition-colors line-clamp-2">
          {view.title}
        </h3>

        <div className="flex items-center gap-1.5 mt-auto pt-1">
          <RatingStars rating={view.rating} size="sm" showValue={view.reviewCount > 0} />
          <span className="text-xs text-text-muted">
            {view.reviewCount > 0
              ? t('servicesComponents.reviewsCount', '({count})').replace('{count}', String(view.reviewCount))
              : t('servicesComponents.noReviews', 'New')}
          </span>
        </div>

        <div className="flex items-baseline justify-between pt-3 mt-1 border-t border-surface-border min-h-[44px]">
          <div className="flex items-baseline gap-1">
            <span className="text-xs text-text-muted">
              {t('servicesComponents.fromPrice', 'From')}
            </span>
            <span className="text-base font-extrabold text-text-primary tabular-nums">
              {view.currency} {view.price.toLocaleString()}
            </span>
          </div>
          <span className="text-xs font-semibold text-lake group-hover:underline">
            {t('servicesComponents.viewDetails', 'View details')}
          </span>
        </div>
      </div>
    </Link>
  )
}

export const ServiceCardSkeleton: React.FC<{ className?: string }> = ({ className }) => {
  return (
    <div
      className={cn(
        'flex flex-col rounded-xl border border-surface-border bg-surface-card overflow-hidden',
        className
      )}
      aria-hidden="true"
    >
      <Skeleton variant="rectangular" className="aspect-[16/10] w-full rounded-none" />
      <div className="p-4 space-y-3">
        <div className="flex justify-between gap-2">
          <Skeleton variant="text" className="w-20 h-3" />
          <Skeleton variant="text" className="w-24 h-3" />
        </div>
        <Skeleton variant="text" className="w-full h-5" />
        <Skeleton variant="text" className="w-2/3 h-4" />
        <div className="pt-3 border-t border-surface-border flex justify-between items-center">
          <Skeleton variant="text" className="w-24 h-5" />
          <Skeleton variant="text" className="w-16 h-4" />
        </div>
      </div>
    </div>
  )
}
