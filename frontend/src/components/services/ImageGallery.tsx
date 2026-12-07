import React, { useRef, useState } from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface GalleryImageItem {
  url: string
  caption?: string
}

export interface ImageGalleryProps {
  images: GalleryImageItem[]
  title: string
  className?: string
}

export function getNextGalleryIndex(current: number, total: number, direction: 'prev' | 'next'): number {
  if (total <= 0) return 0
  if (direction === 'next') return (current + 1) % total
  return (current - 1 + total) % total
}

export const ImageGallery: React.FC<ImageGalleryProps> = ({
  images,
  title,
  className,
}) => {
  const { t } = useLanguage()
  const validImages = (images || []).filter((img) => Boolean(img?.url))
  const [activeIndex, setActiveIndex] = useState(0)
  const [failedIndices, setFailedIndices] = useState<Record<number, boolean>>({})
  const touchStartX = useRef<number | null>(null)

  const total = validImages.length
  const safeIndex = total > 0 ? Math.min(activeIndex, total - 1) : 0
  const current = validImages[safeIndex]

  const goPrev = () => setActiveIndex((prev) => getNextGalleryIndex(prev, total, 'prev'))
  const goNext = () => setActiveIndex((prev) => getNextGalleryIndex(prev, total, 'next'))

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (total <= 1) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      goPrev()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      goNext()
    }
  }

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null
  }

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || total <= 1) return
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current
    const delta = endX - touchStartX.current
    touchStartX.current = null
    if (Math.abs(delta) > 40) {
      if (delta > 0) goPrev()
      else goNext()
    }
  }

  if (total === 0) {
    return (
      <div
        className={cn(
          'aspect-[16/10] w-full rounded-2xl border border-surface-border bg-lake-light flex flex-col items-center justify-center text-lake-dark gap-2',
          className
        )}
      >
        <svg className="w-10 h-10 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
        <span className="text-sm font-medium">{t('servicesComponents.galleryEmpty', 'No images available')}</span>
      </div>
    )
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-roledescription="carousel"
      aria-label={t('servicesComponents.galleryMainAria', 'Service image gallery')}
      onKeyDown={handleKeyDown}
      className={cn(
        'space-y-3 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake focus-visible:ring-offset-2',
        className
      )}
    >
      {/* Main Image */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden border border-surface-border bg-sand"
      >
        {!failedIndices[safeIndex] ? (
          <Image
            src={current.url}
            alt={current.caption || title}
            fill
            sizes="(max-width: 768px) 100vw, 66vw"
            className="object-cover"
            onError={() => setFailedIndices((prev) => ({ ...prev, [safeIndex]: true }))}
            unoptimized
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-lake-light text-lake-dark">
            <span className="text-sm font-medium">{t('servicesComponents.galleryEmpty', 'No images available')}</span>
          </div>
        )}

        {total > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label={t('servicesComponents.galleryPrev', 'Previous image')}
              className="absolute left-3 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-full bg-surface/90 text-text-primary shadow-lake-sm hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>

            <button
              type="button"
              onClick={goNext}
              aria-label={t('servicesComponents.galleryNext', 'Next image')}
              className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-full bg-surface/90 text-text-primary shadow-lake-sm hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>

            <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-surface/90 text-xs font-semibold text-text-primary tabular-nums">
              {safeIndex + 1} / {total}
            </span>
          </>
        )}
      </div>

      {/* Thumbnails */}
      {total > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {validImages.map((img, idx) => {
            const isActive = idx === safeIndex
            const thumbLabel = t('servicesComponents.galleryThumbAria', 'View image {index} of {total}')
              .replace('{index}', String(idx + 1))
              .replace('{total}', String(total))

            return (
              <button
                key={`${img.url}-${idx}`}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={thumbLabel}
                aria-current={isActive ? 'true' : undefined}
                className={cn(
                  'relative shrink-0 w-16 h-12 min-w-[44px] min-h-[44px] rounded-lg overflow-hidden border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake',
                  isActive ? 'border-lake ring-1 ring-lake' : 'border-surface-border opacity-75 hover:opacity-100'
                )}
              >
                <Image
                  src={img.url}
                  alt={img.caption || title}
                  fill
                  sizes="64px"
                  className="object-cover"
                  unoptimized
                />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
