import React, { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import Image from 'next/image'
import { PublicNavbar } from '@/components/public-home/PublicNavbar'
import { TravelerReviews } from '@/components/public-home/TravelerReviews'
import { BecomeVendorSection } from '@/components/public-home/BecomeVendorSection'
import { PublicFooter } from '@/components/public-home/PublicFooter'
import {
  CategoryTile,
  EcoBadgeChip,
  SearchBar,
  SectionHeader,
  ServiceCard,
  ServiceCardSkeleton,
} from '@/components/services'
import { Button, EmptyState, ErrorState } from '@/components/ui'
import { useLanguage } from '@/contexts/LanguageContext'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { Service, ServiceListResponse } from '@/features/services/types'

export default function HomePage() {
  const { t } = useLanguage()
  const [featuredServices, setFeaturedServices] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const loadFeatured = useCallback(async () => {
    try {
      setLoading(true)
      setError(false)
      const res = await apiClient.get<ServiceListResponse>(
        `${API_ENDPOINTS.SERVICES.LIST}?limit=6&sortBy=featured`
      )
      setFeaturedServices(Array.isArray(res?.data) ? res.data : [])
    } catch {
      setError(true)
      setFeaturedServices([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadFeatured()
  }, [loadFeatured])

  const categories = [
    { slug: 'eco-lodges', name: t('homeRedesign.catEcoLodges', 'Eco-Lodges') },
    { slug: 'boat-tours', name: t('homeRedesign.catBoatTours', 'Boat Tours') },
    { slug: 'monasteries', name: t('homeRedesign.catMonasteries', 'Monasteries') },
    { slug: 'cultural-experiences', name: t('homeRedesign.catCultural', 'Cultural Experiences') },
    { slug: 'nature-walks', name: t('homeRedesign.catNatureWalks', 'Nature Walks') },
  ]

  const whyPillars = [
    {
      title: t('homeRedesign.whyVerifiedTitle', 'Verified Local Vendors'),
      desc: t('homeRedesign.whyVerifiedDesc', 'Every boat cooperative, guide, and eco-lodge completes KYC document verification.'),
    },
    {
      title: t('homeRedesign.whyPaymentTitle', 'Secure Chapa Checkout'),
      desc: t('homeRedesign.whyPaymentDesc', 'Pay safely in ETB or international cards with instant verified receipts.'),
    },
    {
      title: t('homeRedesign.whyEcoTitle', 'Eco-Badge Standards'),
      desc: t('homeRedesign.whyEcoDesc', 'Spot operators committed to zero-plastic, clean boats, and local conservation.'),
    },
    {
      title: t('homeRedesign.whySupportTitle', '24/7 Local Support'),
      desc: t('homeRedesign.whySupportDesc', 'Dedicated Bahir Dar support team ready to assist before and during your trip.'),
    },
  ]

  return (
    <div className="min-h-screen flex flex-col bg-surface text-text-primary overflow-x-hidden">
      <Head>
        <title>{t('homeRedesign.metaTitle', 'Lake Tana Eco-Tourism & Booking Marketplace | LTTMS')}</title>
        <meta
          name="description"
          content={t(
            'homeRedesign.metaDescription',
            "Discover Ethiopia's largest lake and UNESCO Biosphere Reserve. Book verified island monastery tours, boat cruises, and lakeside eco-lodges."
          )}
        />
        <meta property="og:image" content="/images/hero-lake-tana.jpg" />
      </Head>

      <PublicNavbar />

      <main className="flex-1">
        {/* 1. Hero with Lake Background & Large SearchBar */}
        <section id="home" className="relative isolate overflow-hidden bg-lake-dark text-white">
          <Image
            src="/images/hero-lake-tana.jpg"
            alt={t('homeRedesign.heroImageAlt', 'Scenic view of Lake Tana waters and shoreline in Bahir Dar')}
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
          <div
            className="absolute inset-0 bg-gradient-to-b from-lake-dark/80 via-lake-dark/70 to-primary-950/85"
            aria-hidden="true"
          />
          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 space-y-8">
            <div className="max-w-3xl space-y-4">
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-eco-light text-eco">
                {t('homeRedesign.heroBadge', 'Lake Tana UNESCO Biosphere Reserve')}
              </span>
              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
                {t('homeRedesign.heroTitle', "Discover Lake Tana's Sacred Islands & Living Nature")}
              </h1>
              <p className="text-base sm:text-lg text-white/90 max-w-2xl">
                {t(
                  'homeRedesign.heroSubtitle',
                  'Book verified boat tours, 14th-century island monasteries, eco-lodges, and local guides across Bahir Dar.'
                )}
              </p>
            </div>

            <SearchBar variant="hero" categories={categories} className="max-w-4xl" />
          </div>
        </section>

        {/* 2. Category Shortcuts */}
        <section id="explore" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <SectionHeader
            title={t('homeRedesign.categoriesTitle', 'Explore by Experience')}
            subtitle={t('homeRedesign.categoriesSubtitle', 'Jump directly into the experiences Lake Tana is known for.')}
            actionLabel={t('common.viewAll', 'View All')}
            actionHref="/explore"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            {categories.map((cat) => (
              <CategoryTile key={cat.slug} name={cat.name} slug={cat.slug} />
            ))}
          </div>
        </section>

        {/* 3. Featured Services */}
        <section id="experiences" className="bg-sand/40 dark:bg-surface-card/40 border-y border-surface-border">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
            <SectionHeader
              title={t('homeRedesign.featuredTitle', 'Featured Experiences')}
              subtitle={t('homeRedesign.featuredSubtitle', 'Handpicked tours and stays from verified Lake Tana operators.')}
              actionLabel={t('common.viewAll', 'View All')}
              actionHref="/explore"
            />

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {Array.from({ length: 6 }, (_, i) => (
                  <ServiceCardSkeleton key={i} />
                ))}
              </div>
            ) : error ? (
              <ErrorState onRetry={loadFeatured} />
            ) : featuredServices.length === 0 ? (
              <EmptyState
                title={t('homeRedesign.featuredEmptyTitle', 'No Featured Experiences Yet')}
                description={t('homeRedesign.featuredEmptyDesc', 'Browse all available Lake Tana tours and stays in our marketplace.')}
                action={
                  <Link href="/explore">
                    <Button variant="primary" size="md">
                      {t('common.viewAll', 'View All')}
                    </Button>
                  </Link>
                }
              />
            ) : (
              <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:gap-6 sm:overflow-visible sm:pb-0">
                {featuredServices.map((svc) => (
                  <div key={svc._id} className="min-w-[280px] sm:min-w-0 snap-start">
                    <ServiceCard service={svc} className="h-full" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 4. Why Book With Us */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <SectionHeader
            title={t('homeRedesign.whyTitle', 'Why Book With Us')}
            subtitle={t('homeRedesign.whySubtitle', 'Built for transparent pricing, community stewardship, and reliable local support.')}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {whyPillars.map((pillar) => (
              <div
                key={pillar.title}
                className="rounded-2xl border border-surface-border bg-surface-card p-5 space-y-2"
              >
                <h3 className="text-base font-bold text-text-primary">{pillar.title}</h3>
                <p className="text-sm text-text-secondary leading-relaxed">{pillar.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 5. Eco-Tourism Highlight */}
        <section id="eco-tourism" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 sm:pb-16">
          <div className="rounded-2xl border border-eco/30 bg-eco-light/60 dark:bg-eco/10 p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <EcoBadgeChip name={t('homeRedesign.ecoHighlightBadge', 'Sustainable Tourism')} tier="gold" size="md" />
              <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary">
                {t('homeRedesign.ecoHighlightTitle', 'Protect Lake Tana While You Explore')}
              </h2>
              <p className="text-sm sm:text-base text-text-secondary">
                {t(
                  'homeRedesign.ecoHighlightDesc',
                  'Support certified local cooperatives, clean water initiatives, and heritage preservation.'
                )}
              </p>
            </div>
            <Link href="/eco-tourism" className="shrink-0">
              <Button variant="secondary" size="lg" className="min-h-[44px]">
                {t('homeRedesign.ecoHighlightCta', 'Explore Eco-Tourism')}
              </Button>
            </Link>
          </div>
        </section>

        {/* 6. Traveler Reviews */}
        <TravelerReviews />

        {/* 7. Become a Vendor CTA */}
        <BecomeVendorSection />
      </main>

      <div id="contact" className="scroll-mt-20">
        <PublicFooter />
      </div>
    </div>
  )
}
