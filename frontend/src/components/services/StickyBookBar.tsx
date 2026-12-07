import React from 'react'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'
import { Button } from '@/components/ui'

export interface StickyBookBarProps {
  price: number
  currency?: string
  pricingUnit?: string
  onBookNow: () => void
  disabled?: boolean
  className?: string
}

export const StickyBookBar: React.FC<StickyBookBarProps> = ({
  price,
  currency = 'ETB',
  pricingUnit = 'per_person',
  onBookNow,
  disabled = false,
  className,
}) => {
  const { t } = useLanguage()
  const unitLabel =
    pricingUnit === 'per_group'
      ? t('servicesComponents.perGroup', 'per group')
      : t('servicesComponents.perPerson', 'per person')

  return (
    <div
      className={cn(
        'fixed bottom-0 inset-x-0 z-40 md:hidden bg-surface/95 backdrop-blur-md border-t border-surface-border px-4 py-3 shadow-lake-xl',
        className
      )}
    >
      <div className="flex items-center justify-between gap-4 max-w-lg mx-auto">
        <div className="min-w-0">
          <span className="block text-[11px] text-text-muted">
            {t('servicesComponents.fromPrice', 'From')}
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-lg font-extrabold text-text-primary tabular-nums">
              {currency} {price.toLocaleString()}
            </span>
            <span className="text-xs text-text-secondary truncate">{unitLabel}</span>
          </div>
        </div>

        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={disabled}
          onClick={onBookNow}
          className="min-h-[44px] px-6 shrink-0"
        >
          {t('servicesComponents.bookNow', 'Book now')}
        </Button>
      </div>
    </div>
  )
}
