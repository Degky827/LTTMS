import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { PublicNavbar } from '@/components/public-home/PublicNavbar'
import { PublicFooter } from '@/components/public-home/PublicFooter'
import {
  FilterPanel,
  INITIAL_FILTER_STATE,
  SearchBar,
  ServiceCard,
  ServiceCardSkeleton,
  ServiceFilterState,
} from '@/components/services'
import { Button, EmptyState, ErrorState, Pagination } from '@/components/ui'
import { useLanguage } from '@/contexts/LanguageContext'
import { apiClient } from '@/lib/api/client'
import { API_ENDPOINTS } from '@/lib/api/endpoints'
import { Service, ServiceListResponse } from '@/features/services/types'

const PAGE_LIMIT = 9

export default function ExplorePage() {
  const { t } = useLanguage()
  const router = useRouter()

  const [services, setServices] = useState<Service[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const [searchText, setSearchText] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [filters, setFilters] = useState<ServiceFilterState>(INITIAL_FILTER_STATE)
  const [sortBy, setSortBy] = useState('featured')
  const [page, setPage] = useState(1)

  const initializedFromUrl = useRef(false)

  const categories = useMemo(
    () => [
      { slug: 'eco-lodges', name: t('homeRedesign.catEcoLodges', 'Eco-Lodges') },
      { slug: 'boat-tours', name: t('homeRedesign.catBoatTours', 'Boat Tours') },
      { slug: 'monasteries', name: t('homeRedesign.catMonasteries', 'Monasteries') },
      { slug: 'cultural-experiences', name: t('homeRedesign.catCultural', 'Cultural Experiences') },
      { slug: 'nature-walks', name: t('homeRedesign.catNatureWalks', 'Nature Walks') },
    ],
    [t]
  )

  // Hydrate state from URL query params (supports direct links & browser back/forward)
  useEffect(() => {
    if (!router.isReady) return
    const q = router.query
    const nextSearch = typeof q.search === 'string' ? q.search : ''
    const nextFilters: ServiceFilterState = {
      category: typeof q.category === 'string' ? q.category : '',
      minPrice: typeof q.minPrice === 'string' ? q.minPrice : '',
      maxPrice: typeof q.maxPrice === 'string' ? q.maxPrice : '',
      rating: typeof q.rating === 'string' ? q.rating : '',
      ecoFriendly: q.ecoFriendly === 'true',
    }
    const nextSort = typeof q.sortBy === 'string' ? q.sortBy : 'featured'
    const nextPage = typeof q.page === 'string' ? Math.max(1, parseInt(q.page, 10) || 1) : 1

    setSearchText(nextSearch)
    setDebouncedSearch(nextSearch)
    setFilters(nextFilters)
    setSortBy(nextSort)
    setPage(nextPage)
    initializedFromUrl.current = true
  }, [router.isReady, router.query])

  // Debounce text search input (300ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText])

  const syncUrlParams = useCallback(
    (next: {
      search: string
      filters: ServiceFilterState
      sortBy: string
      page: number
    }) => {
      if (!router.isReady) return
      const query: Record<string, string> = {}
      if (next.search.trim()) query.search = next.search.trim()
      if (next.filters.category) query.category = next.filters.category
      if (next.filters.minPrice) query.minPrice = next.filters.minPrice
      if (next.filters.maxPrice) query.maxPrice = next.filters.maxPrice
      if (next.filters.rating) query.rating = next.filters.rating
      if (next.filters.ecoFriendly) query.ecoFriendly = 'true'
      if (next.sortBy && next.sortBy !== 'featured') query.sortBy = next.sortBy
      if (next.page > 1) query.page = String(next.page)

      router.replace({ pathname: '/explore', query }, undefined, { shallow: true })
    },
    [router]
  )

  const fetchServices = useCallback(async () => {
    if (!router.isReady) return
    try {
      setLoading(true)
      setError(false)
      const params = new URLSearchParams()
      params.set('page', String(page))
      params.set('limit', String(PAGE_LIMIT))
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim())
      if (filters.category) params.set('category', filters.category)
      if (filters.minPrice) params.set('minPrice', filters.minPrice)
      if (filters.maxPrice) params.set('maxPrice', filters.maxPrice)
      if (filters.rating) params.set('rating', filters.rating)
      if (filters.ecoFriendly) params.set('ecoFriendly', 'true')
      if (sortBy) params.set('sortBy', sortBy)

      const res = await apiClient.get<ServiceListResponse>(
        `${API_ENDPOINTS.SERVICES.LIST}?${params.toString()}`
      )
      setServices(Array.isArray(res?.data) ? res.data : [])
      setTotal(typeof res?.total === 'number' ? res.total : 0)
      setTotalPages(Math.max(typeof res?.totalPages === 'number' ? res.totalPages : 1, 1))
    } catch {
      setError(true)
      setServices([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [router.isReady, page, debouncedSearch, filters, sortBy])

  useEffect(() => {
    if (!initializedFromUrl.current) return
    fetchServices()
  }, [fetchServices])

  const handleFiltersChange = (next: ServiceFilterState) => {
    setFilters(next)
    setPage(1)
    syncUrlParams({ search: debouncedSearch, filters: next, sortBy, page: 1 })
  }

  const handleClearAll = () => {
    setSearchText('')
    setDebouncedSearch('')
    setFilters({ ...INITIAL_FILTER_STATE })
    setSortBy('featured')
    setPage(1)
    syncUrlParams({ search: '', filters: INITIAL_FILTER_STATE, sortBy: 'featured', page: 1 })
  }

  const handleSortChange = (nextSort: string) => {
    setSortBy(nextSort)
    setPage(1)
    syncUrlParams({ search: debouncedSearch, filters, sortBy: nextSort, page: 1 })
  }

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage)
    syncUrlParams({ search: debouncedSearch, filters, sortBy, page: nextPage })
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-surface text-text-primary overflow-x-hidden">
      <Head>
        <title>{t('explorePage.metaTitle', 'Explore Lake Tana Experiences | LTTMS')}</title>
        <meta
          name="description"
          content={t(
            'explorePage.metaDescription',
            'Search and filter verified boat tours, island monasteries, eco-lodges, and cultural experiences on Lake Tana.'
          )}
        />
      </Head>

      <PublicNavbar />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
        {/* Header + Compact SearchBar */}
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
              {t('explorePage.title', 'Explore Lake Tana')}
            </h1>
            <p className="text-sm text-text-secondary mt-1">
              {t('explorePage.subtitle', 'Compare verified local tours, stays, and experiences with transparent pricing.')}
            </p>
          </div>

          <SearchBar
            variant="compact"
            categories={categories}
            initialValues={{ what: searchText }}
            onSubmit={(vals) => {
              setSearchText(vals.what)
              setDebouncedSearch(vals.what)
              setPage(1)
              syncUrlParams({ search: vals.what, filters, sortBy, page: 1 })
            }}
          />
        </div>

        {/* Desktop Sidebar + Results Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
          <FilterPanel
            value={filters}
            onChange={handleFiltersChange}
            onClearAll={handleClearAll}
            categories={categories}
          />

          <div className="min-w-0 space-y-6">
            {/* Result Count + Sort */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-border">
              <p className="text-sm font-semibold text-text-secondary">
                {loading
                  ? t('explorePage.loadingResults', 'Loading experiences...')
                  : t('explorePage.resultsCount', '{count} experiences found').replace('{count}', String(total))}
              </p>

              <div className="flex items-center gap-2">
                <label htmlFor="explore-sort" className="text-xs font-semibold text-text-muted shrink-0">
                  {t('explorePage.sortLabel', 'Sort by')}
                </label>
                <select
                  id="explore-sort"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value)}
                  className="min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface-card text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
                >
                  <option value="featured">{t('explorePage.sortFeatured', 'Featured')}</option>
                  <option value="rating">{t('explorePage.sortRating', 'Highest Rated')}</option>
                  <option value="price-low">{t('explorePage.sortPriceLow', 'Price: Low to High')}</option>
                  <option value="price-high">{t('explorePage.sortPriceHigh', 'Price: High to Low')}</option>
                  <option value="newest">{t('explorePage.sortNewest', 'Newest')}</option>
                </select>
              </div>
            </div>

            {/* Grid / Loading / Empty / Error */}
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {Array.from({ length: 6 }, (_, i) => (
                  <ServiceCardSkeleton key={i} />
                ))}
              </div>
            ) : error ? (
              <ErrorState onRetry={fetchServices} />
            ) : services.length === 0 ? (
              <EmptyState
                title={t('explorePage.emptyTitle', 'No Experiences Match Your Filters')}
                description={t('explorePage.emptyDesc', 'Try clearing a filter or searching with broader terms.')}
                action={
                  <Button variant="primary" onClick={handleClearAll} className="min-h-[44px]">
                    {t('explorePage.clearFilters', 'Clear filters')}
                  </Button>
                }
              />
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {services.map((svc) => (
                    <ServiceCard key={svc._id} service={svc} />
                  ))}
                </div>

                {totalPages > 1 && (
                  <div className="pt-4 flex justify-center">
                    <Pagination
                      currentPage={page}
                      totalPages={totalPages}
                      onPageChange={handlePageChange}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  )
}
