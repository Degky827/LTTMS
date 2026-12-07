import React, { useState } from 'react'
import { useRouter } from 'next/router'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'
import { Button } from '@/components/ui'

export interface SearchBarValues {
  what: string
  date: string
  guests: number
}

export interface SearchBarProps {
  variant?: 'hero' | 'compact'
  initialValues?: Partial<SearchBarValues>
  categories?: Array<{ name: string; slug: string }>
  onSubmit?: (values: SearchBarValues) => void
  className?: string
}

export function buildExploreSearchUrl(values: Partial<SearchBarValues>): string {
  const params = new URLSearchParams()
  if (values.what && values.what.trim()) {
    params.set('search', values.what.trim())
  }
  if (values.date && values.date.trim()) {
    params.set('date', values.date.trim())
  }
  if (values.guests && values.guests > 0) {
    params.set('guests', String(values.guests))
  }
  const qs = params.toString()
  return qs ? `/explore?${qs}` : '/explore'
}

export const SearchBar: React.FC<SearchBarProps> = ({
  variant = 'compact',
  initialValues,
  categories = [],
  onSubmit,
  className,
}) => {
  const { t } = useLanguage()
  const router = useRouter()
  const [what, setWhat] = useState(initialValues?.what || '')
  const [date, setDate] = useState(initialValues?.date || '')
  const [guests, setGuests] = useState<number>(initialValues?.guests || 2)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const payload = { what, date, guests }
    if (onSubmit) {
      onSubmit(payload)
      return
    }
    router.push(buildExploreSearchUrl(payload))
  }

  const isHero = variant === 'hero'

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      aria-label={t('servicesComponents.searchSubmit', 'Search')}
      className={cn(
        'w-full bg-surface-card border border-surface-border rounded-2xl shadow-lake-md',
        isHero ? 'p-3 sm:p-4' : 'p-2.5 sm:p-3',
        className
      )}
    >
      <div
        className={cn(
          'grid gap-2.5 sm:gap-3',
          isHero
            ? 'grid-cols-1 md:grid-cols-[1.5fr_1fr_0.8fr_auto]'
            : 'grid-cols-1 sm:grid-cols-[1.4fr_1fr_0.75fr_auto]'
        )}
      >
        {/* What */}
        <div className="flex flex-col">
          <label
            htmlFor={`search-what-${variant}`}
            className={cn(
              'font-semibold text-text-secondary mb-1',
              isHero ? 'text-xs' : 'sr-only'
            )}
          >
            {t('servicesComponents.searchWhatLabel', 'What')}
          </label>
          <input
            id={`search-what-${variant}`}
            type="text"
            value={what}
            onChange={(e) => setWhat(e.target.value)}
            list={categories.length > 0 ? `search-cat-list-${variant}` : undefined}
            placeholder={t('servicesComponents.searchWhatPlaceholder', 'Boat tour, monastery, eco-lodge...')}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-surface-border bg-surface text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          />
          {categories.length > 0 && (
            <datalist id={`search-cat-list-${variant}`}>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.name} />
              ))}
            </datalist>
          )}
        </div>

        {/* Date */}
        <div className="flex flex-col">
          <label
            htmlFor={`search-date-${variant}`}
            className={cn(
              'font-semibold text-text-secondary mb-1',
              isHero ? 'text-xs' : 'sr-only'
            )}
          >
            {t('servicesComponents.searchDateLabel', 'Date')}
          </label>
          <input
            id={`search-date-${variant}`}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label={t('servicesComponents.searchDateLabel', 'Date')}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          />
        </div>

        {/* Guests */}
        <div className="flex flex-col">
          <label
            htmlFor={`search-guests-${variant}`}
            className={cn(
              'font-semibold text-text-secondary mb-1',
              isHero ? 'text-xs' : 'sr-only'
            )}
          >
            {t('servicesComponents.searchGuestsLabel', 'Guests')}
          </label>
          <input
            id={`search-guests-${variant}`}
            type="number"
            min={1}
            max={50}
            value={guests}
            onChange={(e) => setGuests(Math.max(1, Number(e.target.value) || 1))}
            aria-label={t('servicesComponents.searchGuestsLabel', 'Guests')}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
          />
        </div>

        {/* Submit */}
        <div className="flex items-end">
          <Button
            type="submit"
            variant="primary"
            size={isHero ? 'lg' : 'md'}
            className="w-full md:w-auto min-h-[44px]"
          >
            <svg className="w-4 h-4 mr-1.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <span>{t('servicesComponents.searchSubmit', 'Search')}</span>
          </Button>
        </div>
      </div>
    </form>
  )
}
