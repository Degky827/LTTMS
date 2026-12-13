import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Service } from '../types'
import { useLanguage } from '@/contexts/LanguageContext'

export interface ServiceCardProps {
  service: Service
}

const CATEGORY_NAMES: Record<string, string> = {
  boat: 'Boat Tour',
  monastery: 'Monastery & Cultural',
  hotel: 'Eco-Lodge & Stay',
  tour: 'Guided Tour',
  food: 'Cultural Dining',
  wildlife: 'Nature & Bird Walk',
  waterfall: 'Waterfalls & Hikes',
}

function getNextAvailableDateLabel(service: Service, isAm: boolean): string | null {
  if (service.availability === false) return null
  if (service.nextAvailableDate) {
    const d = new Date(service.nextAvailableDate)
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(isAm ? 'am-ET' : 'en-US', { month: 'short', day: 'numeric' })
    }
  }
  const unavailableSet = new Set(
    (service.unavailableDates || []).map((d) => String(d).slice(0, 10))
  )
  const operatingDays = Array.isArray(service.operatingDays) ? service.operatingDays : []
  const candidate = new Date()
  for (let i = 1; i <= 30; i++) {
    const d = new Date(candidate)
    d.setDate(candidate.getDate() + i)
    const iso = d.toISOString().slice(0, 10)
    if (unavailableSet.has(iso)) continue
    if (operatingDays.length > 0 && !operatingDays.includes(d.getDay())) continue
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }
  return null
}

export const ServiceCard: React.FC<ServiceCardProps> = ({ service }) => {
  const { language } = useLanguage()
  const isAm = language === 'am'

  const imageUrl = service.coverImage || service.images?.[0]?.url || '/images/hotel.jpg'
  const vendorName = service.vendor?.businessName || 'Local Operator'
  const isVendorVerified =
    (service.vendor?.kyc_status || service.vendor?.verificationStatus || service.vendor?.status) ===
    'approved'
  const currency = service.currency || 'ETB'
  const targetSlug = service.slug || service._id
  const categoryLabel = CATEGORY_NAMES[service.category] || service.category || 'Experience'

  const awardedBadge = service.ecoBadges?.[0]?.badge
  const ecoTierLabel =
    awardedBadge?.name ||
    (service.vendor?.ecoBadgeTier ? `${service.vendor.ecoBadgeTier} Eco-Badge` : null) ||
    (service.ecoFriendly ? 'Eco-Certified' : null)

  const nextAvailable = getNextAvailableDateLabel(service, isAm)

  return (
    <div className="group relative flex flex-col h-full bg-white dark:bg-[#132620] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 shadow-sm hover:shadow-xl hover:border-emerald-600/50 dark:hover:border-emerald-500/50 transition-all duration-300 hover:-translate-y-1 overflow-hidden">
      {/* 1. Image Container (next/image for lazy loading & zero CLS) */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-slate-900">
        <Link href={`/services/${targetSlug}`} className="block w-full h-full">
          <Image
            src={imageUrl}
            alt={service.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover transition-transform duration-700 ease-out group-hover:scale-105"
          />
        </Link>
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent pointer-events-none" />

        {/* Top Badges */}
        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 z-10">
          <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#244B3A]/90 backdrop-blur-md text-white shadow-sm border border-white/20 capitalize">
            {categoryLabel}
          </span>
          {ecoTierLabel && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-600/95 backdrop-blur-md text-white shadow-sm border border-emerald-400/30">
              <svg className="w-3 h-3 text-emerald-100 fill-current" viewBox="0 0 20 20" aria-hidden="true">
                <path fillRule="evenodd" d="M4 2a2 2 0 00-2 2v11a3 3 0 106 0V4a2 2 0 00-2-2H4zm1 14a1 1 0 100-2 1 1 0 000 2zm5-1.757l4.9-4.9a2 2 0 000-2.828L13.485 5.1a2 2 0 00-2.828 0L10 5.757v8.486z" clipRule="evenodd" />
              </svg>
              <span>{ecoTierLabel}</span>
            </span>
          )}
        </div>

        {/* Bottom Price Tag Overlay in ETB */}
        <div className="absolute bottom-3 right-3 z-10 bg-white/95 dark:bg-[#0B1613]/95 backdrop-blur-md px-3 py-1.5 rounded-xl shadow-md border border-slate-200/80 dark:border-slate-700/80 text-right">
          <span className="text-[10px] text-slate-600 dark:text-slate-300 block font-bold uppercase tracking-wider leading-none">
            {isAm ? 'ከ' : 'From'}
          </span>
          <span className="text-sm sm:text-base font-extrabold font-heading text-[#173829] dark:text-emerald-400 leading-tight">
            {Number(service.price).toLocaleString()} <span className="text-xs font-semibold">{currency}</span>
          </span>
        </div>
      </div>

      {/* 2. Content Details */}
      <div className="p-5 flex-1 flex flex-col justify-between">
        <div>
          {/* Vendor Name + Verified Tick & Rating Header */}
          <div className="flex items-center justify-between gap-2 text-xs mb-2">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[190px]">
              <span className="truncate">{vendorName}</span>
              {isVendorVerified && (
                <span
                  title={isAm ? 'የተረጋገጠ አቅራቢ' : 'Verified vendor'}
                  aria-label="Verified vendor"
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded-full shrink-0"
                >
                  <svg className="w-3 h-3 text-emerald-600 dark:text-emerald-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  <span>{isAm ? 'የተረጋገጠ' : 'Verified'}</span>
                </span>
              )}
            </span>
            <div className="flex items-center gap-1 text-amber-500 font-bold shrink-0">
              <svg className="w-4 h-4 fill-current" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
              <span className="text-slate-800 dark:text-slate-100 font-extrabold">
                {service.rating ? Number(service.rating).toFixed(1) : 'New'}
              </span>
              {service.reviewCount > 0 && (
                <span className="text-slate-500 dark:text-slate-400 font-normal">({service.reviewCount})</span>
              )}
            </div>
          </div>

          {/* Title */}
          <h3 className="text-base sm:text-lg font-bold font-heading text-slate-900 dark:text-white group-hover:text-[#244B3A] dark:group-hover:text-emerald-400 transition-colors line-clamp-1 leading-snug">
            <Link href={`/services/${targetSlug}`}>{service.title}</Link>
          </h3>

          {/* Short Description */}
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 line-clamp-2 leading-relaxed">
            {service.shortDescription || service.description}
          </p>

          {/* Meta Tags: Location, Duration & Next Available Date */}
          <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {nextAvailable && (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span>{isAm ? `ቀጣይ ክፍት ቀን: ${nextAvailable}` : `Next: ${nextAvailable}`}</span>
              </span>
            )}
            {service.duration && (
              <span className="inline-flex items-center gap-1 shrink-0">
                <svg className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>{service.duration}</span>
              </span>
            )}
          </div>
        </div>

        {/* 3. Action Button: View Details (44px min touch target) */}
        <div className="mt-5 pt-3.5 border-t border-slate-100 dark:border-slate-800/80">
          <Link
            href={`/services/${targetSlug}`}
            className="w-full min-h-[44px] py-2.5 px-4 text-center text-xs sm:text-sm font-bold rounded-xl bg-[#244B3A] hover:bg-[#1b392c] text-white shadow-sm transition-all flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          >
            <span>{isAm ? 'ዝርዝር ይመልከቱ' : 'View details'}</span>
            <svg className="w-3.5 h-3.5 text-emerald-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </Link>
        </div>
      </div>
    </div>
  )
}
