import React from 'react'
import { useLanguage } from '@/contexts/LanguageContext'
import { cn } from '@/lib/utils/cn'

export interface LanguageSwitcherProps {
  className?: string
  variant?: 'dropdown' | 'buttons' | 'inline'
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  className,
  variant = 'inline',
}) => {
  const { language, setLanguage, languages } = useLanguage()

  // Order Amharic first, then English (French is hidden unless NEXT_PUBLIC_ENABLE_FRENCH=true)
  const orderedLanguages = [...languages].sort((a, b) => {
    if (a.code === 'am') return -1
    if (b.code === 'am') return 1
    return 0
  })

  return (
    <div
      role="group"
      aria-label="Select Language"
      className={cn(
        'inline-flex items-center text-xs sm:text-sm font-medium',
        variant === 'buttons' && 'gap-1',
        className
      )}
    >
      {orderedLanguages.map((l, idx) => {
        const isActive = language === l.code
        return (
          <React.Fragment key={l.code}>
            {idx > 0 && (
              <span aria-hidden="true" className="mx-1.5 text-text-muted select-none">
                |
              </span>
            )}
            <button
              type="button"
              onClick={() => setLanguage(l.code)}
              aria-pressed={isActive}
              className={cn(
                'min-h-[44px] px-1.5 inline-flex items-center transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lake',
                isActive
                  ? 'font-bold text-lake dark:text-emerald-400 underline underline-offset-4'
                  : 'text-text-secondary hover:text-text-primary'
              )}
            >
              {l.nativeName}
            </button>
          </React.Fragment>
        )
      })}
    </div>
  )
}
