import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { PublicNavbar } from '@/components/public-home/PublicNavbar'
import { PublicFooter } from '@/components/public-home/PublicFooter'
import {
  EcoBadgeChip,
  ImageGallery,
  SectionHeader,
  ServiceCard,
  StickyBookBar,
} from '@/components/services'
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  EmptyState,
  ErrorState,
  Pagination,
  RatingStars,
  Skeleton,
} from '@/components/ui'
import { AvailabilityCalendar } from '@/features/services/components/AvailabilityCalendar'
import { marketplaceService } from '@/features/services/services/marketplaceService'
import { Service } from '@/features/services/types'
import { Review, ReviewListResponse } from '@/features/reviews/types'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { useLanguage } from '@/contexts/LanguageContext'

type ServiceWithExtras = Service & {
  languages?: string[]
  pricingUnit?: string
  vendor?: Service['vendor'] & {
    id?: string
    verificationStatus?: string
    ecoCertification?: boolean
  }
}

export function normalizeOperatingDays(days?: Array<number | string>): number[] {
  if (!Array.isArray(days) || days.length === 0) return [0, 1, 2, 3, 4, 5, 6]
  const map: Record<string, number> = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
  }
  const parsed = days
    .map((d) => (typeof d === 'number' ? d : map[String(d).toLowerCase()]))
    .filter((n): n is number => typeof n === 'number' && n >= 0 && n <= 6)
  return parsed.length > 0 ? parsed : [0, 1, 2, 3, 4, 5, 6]
}

export function computePriceSummary(
  unitPrice: number,
  childUnitPrice: number | undefined | null,
  adults: number,
  children: number
) {
  const safeAdultPrice = Math.max(0, Number(unitPrice) || 0)
  const safeChildPrice =
    childUnitPrice !== undefined && childUnitPrice !== null
      ? Math.max(0, Number(childUnitPrice))
      : safeAdultPrice * 0.5
  const adultTotal = safeAdultPrice * Math.max(0, adults)
  const childTotal = safeChildPrice * Math.max(0, children)
  return {
    adultPrice: safeAdultPrice,
    childPrice: safeChildPrice,
    adultTotal,
    childTotal,
    grandTotal: adultTotal + childTotal,
    totalGuests: Math.max(1, adults + children),
  }
}

export function resolveDetailStatus(opts: {
  loading: boolean
  notFound: boolean
  error: boolean
  service: Service | null
  remainingCapacity: number | null
}): 'loading' | 'not_found' | 'error' | 'unavailable' | 'ready' {
  if (opts.loading) return 'loading'
  if (opts.notFound) return 'not_found'
  if (opts.error || !opts.service) return 'error'
  const isUnpublished = opts.service.status && opts.service.status !== 'published'
  const isFull = opts.remainingCapacity !== null && opts.remainingCapacity <= 0
  if (isUnpublished || !opts.service.availability || isFull) return 'unavailable'
  return 'ready'
}

export default function ServiceDetailPage() {
  const router = useRouter()
  const { slug } = router.query
  const { t } = useLanguage()
  const bookingSectionRef = useRef<HTMLDivElement | null>(null)

  const [service, setService] = useState<ServiceWithExtras | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState(false)

  const [reviews, setReviews] = useState<Review[]>([])
  const [reviewPage, setReviewPage] = useState(1)
  const [reviewTotalPages, setReviewTotalPages] = useState(1)
  const [reviewsLoading, setReviewsLoading] = useState(false)

  const [relatedServices, setRelatedServices] = useState<Service[]>([])

  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return d.toISOString().split('T')[0]
  })
  const [adults, setAdults] = useState(1)
  const [children, setChildren] = useState(0)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [remainingCapacity, setRemainingCapacity] = useState<number | null>(null)
  const [checkingCapacity, setCheckingCapacity] = useState(false)

  const loadService = useCallback(async () => {
    if (!slug || Array.isArray(slug)) return
    try {
      setLoading(true)
      setNotFound(false)
      setError(false)
      const res = await marketplaceService.getByIdOrSlug(slug)
      const svc = res?.data as ServiceWithExtras | undefined
      if (!svc) {
        setNotFound(true)
        setService(null)
        return
      }
      setService(svc)

      const firstSlot = Array.isArray(svc.timeSlots) && svc.timeSlots.length > 0
        ? typeof svc.timeSlots[0] === 'string'
          ? svc.timeSlots[0]
          : `${(svc.timeSlots[0] as any).startTime || '09:00'}-${(svc.timeSlots[0] as any).endTime || '12:00'}`
        : 'all_day'
      setSelectedSlot(firstSlot)

      // Related services (optional, non-blocking)
      if (svc.category) {
        marketplaceService
          .getAll({ category: svc.category, limit: 4 })
          .then((rel) => {
            if (Array.isArray(rel?.data)) {
              setRelatedServices(rel.data.filter((item) => item._id !== svc._id).slice(0, 3))
            }
          })
          .catch(() => setRelatedServices([]))
      }
    } catch (err: any) {
      if (err?.status === 404 || err?.response?.status === 404) {
        setNotFound(true)
      } else {
        setError(true)
      }
      setService(null)
    } finally {
      setLoading(false)
    }
  }, [slug])

  useEffect(() => {
    loadService()
  }, [loadService])

  // Load paginated reviews
  useEffect(() => {
    if (!service?._id) return
    let mounted = true
    setReviewsLoading(true)
    apiClient
      .get<ReviewListResponse>(`${API_ENDPOINTS.REVIEWS.FOR_SERVICE(service._id)}?page=${reviewPage}&limit=5`)
      .then((res) => {
        if (!mounted) return
        setReviews(Array.isArray(res?.data) ? res.data : [])
        setReviewTotalPages(Math.max((res as any)?.pages || 1, 1))
      })
      .catch(() => {
        if (mounted) setReviews([])
      })
      .finally(() => {
        if (mounted) setReviewsLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [service?._id, reviewPage])

  // Check real remaining capacity whenever date or guests change
  const totalGuests = adults + children
  useEffect(() => {
    if (!service?._id || !selectedDate) return
    let mounted = true
    setCheckingCapacity(true)
    marketplaceService
      .checkAvailability(service._id, {
        date: selectedDate,
        participants: totalGuests,
        timeSlot: selectedSlot || undefined,
      })
      .then((res) => {
        if (!mounted) return
        const cap = res?.data?.remainingCapacity
        setRemainingCapacity(typeof cap === 'number' ? cap : null)
      })
      .catch(() => {
        if (mounted) setRemainingCapacity(null)
      })
      .finally(() => {
        if (mounted) setCheckingCapacity(false)
      })
    return () => {
      mounted = false
    }
  }, [service?._id, selectedDate, totalGuests, selectedSlot])

  const pricing = useMemo(
    () => computePriceSummary(service?.price || 0, service?.childPrice, adults, children),
    [service?.price, service?.childPrice, adults, children]
  )

  const detailStatus = resolveDetailStatus({
    loading,
    notFound,
    error,
    service,
    remainingCapacity,
  })

  const isBookable = detailStatus === 'ready'
  const maxGuests = service?.maxBookingCapacity || service?.dailyCapacity || 20
  const minGuests = service?.minBookingCapacity || 1

  const handleBookNow = () => {
    if (!service || !isBookable) return
    const queryParams = new URLSearchParams({
      date: selectedDate,
      adults: String(adults),
      children: String(children),
      guests: String(totalGuests),
      timeSlot: selectedSlot || 'all_day',
    })
    router.push(`/booking/${service._id}?${queryParams.toString()}`)
  }

  const galleryImages = useMemo(() => {
    if (!service) return []
    const list: Array<{ url: string; caption?: string }> = []
    if (service.coverImage) list.push({ url: service.coverImage, caption: service.title })
    if (Array.isArray(service.images)) {
      for (const img of service.images) {
        if (img?.url && !list.some((existing) => existing.url === img.url)) {
          list.push({ url: img.url, caption: img.caption || service.title })
        }
      }
    }
    return list
  }, [service])

  const firstPhoto = galleryImages[0]?.url || '/images/LakeTana.jpg'
  const currency = service?.currency || 'ETB'
  const vendorVerified = Boolean(
    service?.vendor?.status === 'approved' || service?.vendor?.verificationStatus === 'approved'
  )
  const vendorSlugOrId = service?.vendor?.slug || service?.vendor?.id || service?.vendor?._id
  const ecoBadge = Array.isArray(service?.ecoBadges) && service.ecoBadges.length > 0 ? service.ecoBadges[0]?.badge : null
  const showEco = Boolean(ecoBadge || service?.ecoFriendly || (service?.vendor?.ecoBadgeTier && service.vendor.ecoBadgeTier !== 'none'))
  const operatingDaysNums = useMemo(() => normalizeOperatingDays(service?.operatingDays), [service?.operatingDays])

  const timeSlotStrings = useMemo(() => {
    if (!Array.isArray(service?.timeSlots)) return []
    return service.timeSlots.map((slot: any) =>
      typeof slot === 'string' ? slot : `${slot.startTime || '09:00'}-${slot.endTime || '12:00'}`
    )
  }, [service?.timeSlots])

  const renderBookingForm = (idPrefix: string) => (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between pb-3 border-b border-surface-border">
        <div>
          <span className="text-xs text-text-muted block">{t('servicesComponents.fromPrice', 'From')}</span>
          <span className="text-2xl font-extrabold text-text-primary tabular-nums">
            {currency} {pricing.adultPrice.toLocaleString()}
          </span>
          <span className="text-xs text-text-secondary ml-1">
            / {t('servicesComponents.perPerson', 'per person')}
          </span>
        </div>
        {remainingCapacity !== null && !checkingCapacity && (
          <Badge variant={remainingCapacity > 0 ? 'success' : 'danger'} size="sm">
            {remainingCapacity > 0
              ? t('serviceDetail.remainingSeats', '{count} seats remaining').replace('{count}', String(remainingCapacity))
              : t('serviceDetail.fullForDate', 'Full for selected date')}
          </Badge>
        )}
      </div>

      {/* Date Input + Keyboard-usable Calendar */}
      <div>
        <label htmlFor={`${idPrefix}-date`} className="block text-xs font-bold uppercase tracking-wide text-text-secondary mb-1.5">
          {t('serviceDetail.selectDate', 'Select Date')}
        </label>
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={selectedDate}
          min={new Date().toISOString().split('T')[0]}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="w-full min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake mb-3"
        />
        {service && (
          <AvailabilityCalendar
            serviceId={service._id}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            operatingDays={operatingDaysNums}
            unavailableDates={service.unavailableDates}
          />
        )}
      </div>

      {/* Time Slot */}
      {timeSlotStrings.length > 0 && (
        <div>
          <label htmlFor={`${idPrefix}-slot`} className="block text-xs font-bold uppercase tracking-wide text-text-secondary mb-1.5">
            {t('serviceDetail.timeSlotLabel', 'Time Slot')}
          </label>
          <select
            id={`${idPrefix}-slot`}
            value={selectedSlot}
            onChange={(e) => setSelectedSlot(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          >
            {timeSlotStrings.map((slot) => (
              <option key={slot} value={slot}>
                {slot}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Guests: Adults & Children (44px tap targets) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-surface-border p-3">
          <span className="block text-xs font-semibold text-text-secondary mb-1.5">
            {t('serviceDetail.adultsLabel', 'Adults')}
          </span>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setAdults((a) => Math.max(minGuests, a - 1))}
              aria-label={`Decrease ${t('serviceDetail.adultsLabel', 'Adults')}`}
              className="w-11 h-11 rounded-lg border border-surface-border font-bold text-text-primary hover:border-lake focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              -
            </button>
            <span className="text-sm font-bold text-text-primary tabular-nums">{adults}</span>
            <button
              type="button"
              onClick={() => setAdults((a) => (totalGuests < maxGuests ? a + 1 : a))}
              aria-label={`Increase ${t('serviceDetail.adultsLabel', 'Adults')}`}
              className="w-11 h-11 rounded-lg border border-surface-border font-bold text-text-primary hover:border-lake focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              +
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-surface-border p-3">
          <span className="block text-xs font-semibold text-text-secondary mb-1.5">
            {t('serviceDetail.childrenLabel', 'Children')}
          </span>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setChildren((c) => Math.max(0, c - 1))}
              aria-label={`Decrease ${t('serviceDetail.childrenLabel', 'Children')}`}
              className="w-11 h-11 rounded-lg border border-surface-border font-bold text-text-primary hover:border-lake focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              -
            </button>
            <span className="text-sm font-bold text-text-primary tabular-nums">{children}</span>
            <button
              type="button"
              onClick={() => setChildren((c) => (totalGuests < maxGuests ? c + 1 : c))}
              aria-label={`Increase ${t('serviceDetail.childrenLabel', 'Children')}`}
              className="w-11 h-11 rounded-lg border border-surface-border font-bold text-text-primary hover:border-lake focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {/* Price Summary */}
      <div className="rounded-xl bg-sand/50 dark:bg-surface-muted p-3.5 space-y-1.5 text-sm">
        <div className="flex justify-between text-text-secondary">
          <span>{t('serviceDetail.adultsLine', '{count} × Adult').replace('{count}', String(adults))}</span>
          <span className="tabular-nums">{currency} {pricing.adultTotal.toLocaleString()}</span>
        </div>
        {children > 0 && (
          <div className="flex justify-between text-text-secondary">
            <span>{t('serviceDetail.childrenLine', '{count} × Child').replace('{count}', String(children))}</span>
            <span className="tabular-nums">{currency} {pricing.childTotal.toLocaleString()}</span>
          </div>
        )}
        <div className="flex justify-between font-extrabold text-text-primary pt-2 border-t border-surface-border">
          <span>{t('serviceDetail.totalEstimate', 'Total Estimate')}</span>
          <span className="tabular-nums">{currency} {pricing.grandTotal.toLocaleString()}</span>
        </div>
      </div>

      <Button
        type="button"
        variant="primary"
        size="lg"
        disabled={!isBookable}
        onClick={handleBookNow}
        className="w-full min-h-[44px]"
      >
        {t('serviceDetail.bookNow', 'Book now')}
      </Button>
    </div>
  )

  return (
    <div className="min-h-screen flex flex-col bg-surface text-text-primary overflow-x-hidden">
      <Head>
        <title>
          {service
            ? `${service.title} | LTTMS`
            : t('serviceDetail.metaFallbackTitle', 'Experience Details | LTTMS')}
        </title>
        <meta
          name="description"
          content={
            service?.shortDescription ||
            service?.description?.slice(0, 160) ||
            t('serviceDetail.metaFallbackDesc', 'Book verified Lake Tana eco-tourism experiences.')
          }
        />
        <meta property="og:title" content={service?.title || t('serviceDetail.metaFallbackTitle', 'Experience Details | LTTMS')} />
        <meta property="og:description" content={service?.shortDescription || service?.description?.slice(0, 160) || ''} />
        <meta property="og:image" content={firstPhoto} />
      </Head>

      <PublicNavbar />

      <main className="flex-1 pb-24 md:pb-12">
        {detailStatus === 'loading' ? (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6" aria-busy="true">
            <Skeleton variant="text" className="w-48 h-4" />
            <Skeleton variant="text" className="w-3/4 h-9" />
            <Skeleton variant="rectangular" className="aspect-[16/10] w-full rounded-2xl" />
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8">
              <div className="space-y-4">
                <Skeleton variant="rectangular" className="h-36 w-full rounded-2xl" />
                <Skeleton variant="rectangular" className="h-48 w-full rounded-2xl" />
              </div>
              <Skeleton variant="rectangular" className="h-96 w-full rounded-2xl" />
            </div>
          </div>
        ) : detailStatus === 'not_found' ? (
          <div className="max-w-2xl mx-auto px-4 py-16">
            <EmptyState
              title={t('serviceDetail.notFoundTitle', 'Experience Not Found')}
              description={t('serviceDetail.notFoundDesc', 'This experience may have been removed or the link is incorrect.')}
              action={
                <Link href="/explore">
                  <Button variant="primary" className="min-h-[44px]">
                    {t('serviceDetail.browseAll', 'Browse All Experiences')}
                  </Button>
                </Link>
              }
            />
          </div>
        ) : detailStatus === 'error' || !service ? (
          <div className="max-w-2xl mx-auto px-4 py-16">
            <ErrorState onRetry={loadService} />
          </div>
        ) : (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
            <Breadcrumb
              items={[
                { label: t('serviceDetail.breadcrumbHome', 'Home'), href: '/' },
                { label: t('serviceDetail.breadcrumbExplore', 'Explore'), href: '/explore' },
                { label: service.title },
              ]}
            />

            {detailStatus === 'unavailable' && (
              <Alert
                variant="warning"
                title={t('serviceDetail.unavailableTitle', 'Currently Unavailable')}
              >
                {t('serviceDetail.unavailableDesc', 'This experience is not accepting bookings right now.')}
              </Alert>
            )}

            {/* Header Info */}
            <header className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {service.category && (
                  <Badge variant="primary" size="sm">
                    {service.categoryRef?.name || service.category}
                  </Badge>
                )}
                {showEco && (
                  <EcoBadgeChip
                    name={ecoBadge?.name}
                    tier={ecoBadge?.tier || service.vendor?.ecoBadgeTier || 'bronze'}
                    size="sm"
                  />
                )}
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold text-text-primary tracking-tight">
                {service.title}
              </h1>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-text-secondary">
                <div className="flex items-center gap-1.5">
                  <RatingStars rating={service.rating || 0} size="sm" showValue />
                  <span>
                    {t('servicesComponents.reviewsCount', '({count})').replace('{count}', String(service.reviewCount || 0))}
                  </span>
                </div>

                {service.location && <span>{service.location}</span>}

                {service.vendor?.businessName && (
                  <div className="flex items-center gap-1.5">
                    <span>{t('serviceDetail.offeredBy', 'Offered by')}</span>
                    {vendorSlugOrId ? (
                      <Link
                        href={`/vendors/${vendorSlugOrId}`}
                        className="font-semibold text-lake hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake rounded"
                      >
                        {service.vendor.businessName}
                      </Link>
                    ) : (
                      <span className="font-semibold text-text-primary">{service.vendor.businessName}</span>
                    )}
                    {vendorVerified && (
                      <Badge variant="success" size="sm">
                        {t('serviceDetail.verifiedVendor', 'Verified Operator')}
                      </Badge>
                    )}
                  </div>
                )}
              </div>
            </header>

            {/* Gallery */}
            <ImageGallery images={galleryImages} title={service.title} />

            {/* Two-Column Body: Left Details + Right Sticky Booking Box */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8 items-start">
              <div className="min-w-0 space-y-8">
                {/* Description */}
                {service.description && (
                  <section className="space-y-3">
                    <h2 className="text-xl font-bold text-text-primary">
                      {t('serviceDetail.aboutTitle', 'About This Experience')}
                    </h2>
                    <p className="text-sm sm:text-base text-text-secondary leading-relaxed whitespace-pre-line">
                      {service.description}
                    </p>
                  </section>
                )}

                {/* Key Facts (only render fields the API provides) */}
                {(service.duration || service.dailyCapacity || (Array.isArray(service.languages) && service.languages.length > 0) || service.cancellationPolicy) && (
                  <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {service.duration && (
                      <div className="rounded-xl border border-surface-border bg-surface-card p-4">
                        <span className="text-xs font-semibold text-text-muted block">
                          {t('serviceDetail.durationLabel', 'Duration')}
                        </span>
                        <span className="text-sm font-bold text-text-primary mt-1 block">{service.duration}</span>
                      </div>
                    )}
                    {(service.minBookingCapacity || service.maxBookingCapacity || service.dailyCapacity) && (
                      <div className="rounded-xl border border-surface-border bg-surface-card p-4">
                        <span className="text-xs font-semibold text-text-muted block">
                          {t('serviceDetail.capacityLabel', 'Group Size')}
                        </span>
                        <span className="text-sm font-bold text-text-primary mt-1 block">
                          {t('serviceDetail.capacityRange', '{min}–{max} guests')
                            .replace('{min}', String(minGuests))
                            .replace('{max}', String(maxGuests))}
                        </span>
                      </div>
                    )}
                    {Array.isArray(service.languages) && service.languages.length > 0 && (
                      <div className="rounded-xl border border-surface-border bg-surface-card p-4">
                        <span className="text-xs font-semibold text-text-muted block">
                          {t('serviceDetail.languagesLabel', 'Languages')}
                        </span>
                        <span className="text-sm font-bold text-text-primary mt-1 block">
                          {service.languages.join(', ')}
                        </span>
                      </div>
                    )}
                    {service.cancellationPolicy && (
                      <div className="rounded-xl border border-surface-border bg-surface-card p-4">
                        <span className="text-xs font-semibold text-text-muted block">
                          {t('serviceDetail.cancellationLabel', 'Cancellation Policy')}
                        </span>
                        <span className="text-sm font-bold text-text-primary mt-1 block">
                          {service.cancellationPolicy}
                        </span>
                      </div>
                    )}
                  </section>
                )}

                {/* What's Included */}
                {Array.isArray(service.included) && service.included.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xl font-bold text-text-primary">
                      {t('serviceDetail.includedTitle', "What's Included")}
                    </h2>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {service.included.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-sm text-text-secondary">
                          <span className="text-eco font-bold" aria-hidden="true">✓</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Mobile Inline Booking Section (reachable by scrolling on mobile) */}
                <section ref={bookingSectionRef} className="lg:hidden rounded-2xl border border-surface-border bg-surface-card p-5">
                  <h2 className="text-lg font-bold text-text-primary mb-4">
                    {t('serviceDetail.availabilityTitle', 'Check Availability & Book')}
                  </h2>
                  {renderBookingForm('mobile')}
                </section>

                {/* Reviews Section */}
                <section className="space-y-4 pt-4 border-t border-surface-border">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h2 className="text-xl font-bold text-text-primary">
                      {t('serviceDetail.reviewsTitle', 'Traveler Reviews')}
                    </h2>
                    <div className="flex items-center gap-2 text-sm text-text-secondary">
                      <RatingStars rating={service.rating || 0} size="sm" />
                      <span>
                        {t('serviceDetail.reviewsSummary', '{rating} out of 5 · {count} reviews')
                          .replace('{rating}', (service.rating || 0).toFixed(1))
                          .replace('{count}', String(service.reviewCount || 0))}
                      </span>
                    </div>
                  </div>

                  {reviewsLoading ? (
                    <div className="space-y-3">
                      <Skeleton variant="rectangular" className="h-24 w-full rounded-xl" />
                      <Skeleton variant="rectangular" className="h-24 w-full rounded-xl" />
                    </div>
                  ) : reviews.length === 0 ? (
                    <EmptyState
                      title={t('serviceDetail.reviewsEmptyTitle', 'No Reviews Yet')}
                      description={t('serviceDetail.reviewsEmptyDesc', 'Be the first traveler to share feedback after your trip.')}
                    />
                  ) : (
                    <div className="space-y-4">
                      {reviews.map((rev) => (
                        <article
                          key={rev._id}
                          className="rounded-xl border border-surface-border bg-surface-card p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar name={rev.user?.name || 'Traveler'} src={rev.user?.avatar} size="sm" />
                              <div className="min-w-0">
                                <span className="text-sm font-bold text-text-primary block truncate">
                                  {rev.user?.name || 'Traveler'}
                                </span>
                                {(rev as Review & { isVerifiedBooking?: boolean }).isVerifiedBooking && (
                                  <Badge variant="eco-badge" size="sm">
                                    {t('serviceDetail.verifiedBooking', 'Verified booking')}
                                  </Badge>
                                )}
                              </div>
                            </div>
                            <RatingStars rating={rev.rating} size="sm" showValue />
                          </div>
                          {(rev as Review & { title?: string }).title && (
                            <h3 className="text-sm font-semibold text-text-primary">
                              {(rev as Review & { title?: string }).title}
                            </h3>
                          )}
                          <p className="text-sm text-text-secondary leading-relaxed">{rev.comment}</p>
                        </article>
                      ))}

                      {reviewTotalPages > 1 && (
                        <div className="pt-2 flex justify-center">
                          <Pagination
                            currentPage={reviewPage}
                            totalPages={reviewTotalPages}
                            onPageChange={setReviewPage}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {/* Desktop Sticky Price & Booking Box */}
              <aside className="hidden lg:block sticky top-24 rounded-2xl border border-surface-border bg-surface-card p-6 shadow-lake-md">
                {renderBookingForm('desktop')}
              </aside>
            </div>

            {/* Related Services */}
            {relatedServices.length > 0 && (
              <section className="pt-8 border-t border-surface-border">
                <SectionHeader
                  title={t('serviceDetail.relatedTitle', 'Similar Experiences')}
                  actionLabel={t('common.viewAll', 'View All')}
                  actionHref="/explore"
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {relatedServices.map((rel) => (
                    <ServiceCard key={rel._id} service={rel} />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {service && detailStatus !== 'loading' && !notFound && !error && (
        <StickyBookBar
          price={pricing.grandTotal}
          currency={currency}
          pricingUnit={service.pricingUnit}
          disabled={!isBookable}
          onBookNow={handleBookNow}
        />
      )}

      <PublicFooter />
    </div>
  )
}
