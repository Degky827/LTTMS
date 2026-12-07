import React, { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'
import { Button, Checkbox, Chip } from '@/components/ui'

export interface ServiceFilterState {
  category: string
  minPrice: string
  maxPrice: string
  rating: string
  ecoFriendly: boolean
}

export const INITIAL_FILTER_STATE: ServiceFilterState = {
  category: '',
  minPrice: '',
  maxPrice: '',
  rating: '',
  ecoFriendly: false,
}

export interface FilterPanelProps {
  value: ServiceFilterState
  onChange: (next: ServiceFilterState) => void
  onClearAll?: () => void
  categories?: Array<{ name: string; slug: string }>
  className?: string
}

export function countActiveFilters(state: ServiceFilterState): number {
  let count = 0
  if (state.category) count++
  if (state.minPrice) count++
  if (state.maxPrice) count++
  if (state.rating) count++
  if (state.ecoFriendly) count++
  return count
}

export function getActiveFilterChips(
  state: ServiceFilterState,
  t: (key: string, fallback?: string) => string
): Array<{ key: keyof ServiceFilterState; label: string }> {
  const chips: Array<{ key: keyof ServiceFilterState; label: string }> = []
  if (state.category) {
    chips.push({ key: 'category', label: `${t('servicesComponents.filterCategory', 'Category')}: ${state.category}` })
  }
  if (state.minPrice) {
    chips.push({ key: 'minPrice', label: `${t('servicesComponents.minPrice', 'Min')}: ${state.minPrice}` })
  }
  if (state.maxPrice) {
    chips.push({ key: 'maxPrice', label: `${t('servicesComponents.maxPrice', 'Max')}: ${state.maxPrice}` })
  }
  if (state.rating) {
    chips.push({
      key: 'rating',
      label: t('servicesComponents.ratingStarsAndUp', '{rating}+ stars').replace('{rating}', state.rating),
    })
  }
  if (state.ecoFriendly) {
    chips.push({ key: 'ecoFriendly', label: t('servicesComponents.filterEcoFriendly', 'Eco-friendly only') })
  }
  return chips
}

export function createFilterSheetController(initialOpen = false) {
  let isOpen = initialOpen
  return {
    get isOpen() {
      return isOpen
    },
    open() {
      isOpen = true
      return isOpen
    },
    close() {
      isOpen = false
      return isOpen
    },
    handleKeyDown(key: string) {
      if (key === 'Escape' && isOpen) {
        isOpen = false
      }
      return isOpen
    },
  }
}

export const FilterPanel: React.FC<FilterPanelProps> = ({
  value,
  onChange,
  onClearAll,
  categories = [],
  className,
}) => {
  const { t } = useLanguage()
  const [mobileOpen, setMobileOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)

  const activeCount = countActiveFilters(value)
  const activeChips = getActiveFilterChips(value, t)

  const handleClear = () => {
    if (onClearAll) {
      onClearAll()
      return
    }
    onChange({ ...INITIAL_FILTER_STATE })
  }

  const removeSingleFilter = (key: keyof ServiceFilterState) => {
    if (key === 'ecoFriendly') {
      onChange({ ...value, ecoFriendly: false })
    } else {
      onChange({ ...value, [key]: '' })
    }
  }

  useEffect(() => {
    if (!mobileOpen) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const sheetEl = sheetRef.current
    const focusableSelector =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const focusables = sheetEl ? Array.from(sheetEl.querySelectorAll<HTMLElement>(focusableSelector)) : []
    focusables[0]?.focus()

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMobileOpen(false)
        triggerRef.current?.focus()
        return
      }
      if (e.key === 'Tab' && focusables.length > 0) {
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [mobileOpen])

  const closeMobileSheet = () => {
    setMobileOpen(false)
    triggerRef.current?.focus()
  }

  const renderFields = (idPrefix: string) => (
    <div className="space-y-5">
      {/* Category */}
      <div>
        <label htmlFor={`${idPrefix}-category`} className="block text-xs font-bold uppercase tracking-wide text-text-secondary mb-2">
          {t('servicesComponents.filterCategory', 'Category')}
        </label>
        <select
          id={`${idPrefix}-category`}
          value={value.category}
          onChange={(e) => onChange({ ...value, category: e.target.value })}
          className="w-full min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
        >
          <option value="">{t('servicesComponents.allCategories', 'All categories')}</option>
          {categories.map((cat) => (
            <option key={cat.slug} value={cat.slug}>
              {cat.name}
            </option>
          ))}
        </select>
      </div>

      {/* Price Range */}
      <div>
        <span className="block text-xs font-bold uppercase tracking-wide text-text-secondary mb-2">
          {t('servicesComponents.filterPriceRange', 'Price range')}
        </span>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor={`${idPrefix}-min-price`} className="sr-only">
              {t('servicesComponents.minPrice', 'Min')}
            </label>
            <input
              id={`${idPrefix}-min-price`}
              type="number"
              min={0}
              placeholder={t('servicesComponents.minPrice', 'Min')}
              value={value.minPrice}
              onChange={(e) => onChange({ ...value, minPrice: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-max-price`} className="sr-only">
              {t('servicesComponents.maxPrice', 'Max')}
            </label>
            <input
              id={`${idPrefix}-max-price`}
              type="number"
              min={0}
              placeholder={t('servicesComponents.maxPrice', 'Max')}
              value={value.maxPrice}
              onChange={(e) => onChange({ ...value, maxPrice: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
            />
          </div>
        </div>
      </div>

      {/* Minimum Rating */}
      <div>
        <label htmlFor={`${idPrefix}-rating`} className="block text-xs font-bold uppercase tracking-wide text-text-secondary mb-2">
          {t('servicesComponents.filterRating', 'Minimum rating')}
        </label>
        <select
          id={`${idPrefix}-rating`}
          value={value.rating}
          onChange={(e) => onChange({ ...value, rating: e.target.value })}
          className="w-full min-h-[44px] px-3 rounded-xl border border-surface-border bg-surface text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
        >
          <option value="">{t('servicesComponents.anyRating', 'Any rating')}</option>
          {['4.5', '4', '3.5', '3'].map((r) => (
            <option key={r} value={r}>
              {t('servicesComponents.ratingStarsAndUp', '{rating}+ stars').replace('{rating}', r)}
            </option>
          ))}
        </select>
      </div>

      {/* Eco-friendly */}
      <div className="pt-1">
        <Checkbox
          id={`${idPrefix}-eco`}
          checked={value.ecoFriendly}
          onChange={(e) => onChange({ ...value, ecoFriendly: e.target.checked })}
          label={t('servicesComponents.filterEcoFriendly', 'Eco-friendly only')}
        />
      </div>
    </div>
  )

  return (
    <div className={cn('w-full', className)}>
      {/* Mobile trigger + active filter chips */}
      <div className="flex flex-wrap items-center gap-2 lg:hidden">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-expanded={mobileOpen}
          aria-controls="mobile-filter-sheet"
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-surface-border bg-surface-card text-sm font-semibold text-text-primary hover:border-lake focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
        >
          <svg className="w-4 h-4 text-lake" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
          </svg>
          <span>{t('servicesComponents.filtersButton', 'Filters')}</span>
          {activeCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-lake text-white text-xs font-bold">
              {activeCount}
            </span>
          )}
        </button>

        {activeCount > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[44px] px-3 text-xs font-semibold text-lake hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake rounded-lg"
          >
            {t('servicesComponents.clearAll', 'Clear all')}
          </button>
        )}
      </div>

      {/* Active filter chips (visible on both mobile & desktop when active) */}
      {activeChips.length > 0 && (
        <div
          aria-label={t('servicesComponents.activeFilters', 'Active filters')}
          className="flex flex-wrap items-center gap-2 mt-3"
        >
          {activeChips.map((chip) => (
            <Chip
              key={chip.key}
              variant="primary"
              onRemove={() => removeSingleFilter(chip.key)}
            >
              {chip.label}
            </Chip>
          ))}
        </div>
      )}

      {/* Desktop Left Sidebar */}
      <aside
        aria-label={t('servicesComponents.filtersTitle', 'Filters')}
        className="hidden lg:block rounded-2xl border border-surface-border bg-surface-card p-5 mt-3"
      >
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-surface-border">
          <h3 className="text-base font-bold text-text-primary">
            {t('servicesComponents.filtersTitle', 'Filters')}
          </h3>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="text-xs font-semibold text-lake hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake rounded px-1 py-1"
            >
              {t('servicesComponents.clearAll', 'Clear all')}
            </button>
          )}
        </div>
        {renderFields('desktop')}
      </aside>

      {/* Mobile Bottom Sheet */}
      {mobileOpen && (
        <div
          id="mobile-filter-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="filter-sheet-title"
          className="fixed inset-0 z-50 flex items-end justify-center lg:hidden"
        >
          <div
            className="fixed inset-0 bg-primary-950/60 backdrop-blur-sm"
            onClick={closeMobileSheet}
          />
          <div
            ref={sheetRef}
            className="relative z-10 w-full max-h-[85vh] bg-surface rounded-t-2xl border-t border-surface-border shadow-lake-xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-surface-border">
              <h2 id="filter-sheet-title" className="text-base font-bold text-text-primary">
                {t('servicesComponents.filtersTitle', 'Filters')}
              </h2>
              <button
                type="button"
                onClick={closeMobileSheet}
                aria-label={t('servicesComponents.closeFilters', 'Close filters')}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {renderFields('mobile')}
            </div>

            <div className="flex items-center gap-3 p-4 border-t border-surface-border bg-surface-card">
              <Button type="button" variant="outline" onClick={handleClear} className="flex-1 min-h-[44px]">
                {t('servicesComponents.clearAll', 'Clear all')}
              </Button>
              <Button type="button" variant="primary" onClick={closeMobileSheet} className="flex-1 min-h-[44px]">
                {t('servicesComponents.applyFilters', 'Apply filters')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
