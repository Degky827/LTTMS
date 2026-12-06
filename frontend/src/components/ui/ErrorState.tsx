import React from 'react'
import { Button } from './Button'
import { cn } from '@/lib/utils/cn'
import { useLanguage } from '@/contexts/LanguageContext'

export interface ErrorStateProps {
  title?: string
  message?: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  onRetry,
  retryLabel,
  className,
}) => {
  const { t } = useLanguage()
  const resolvedTitle = title || t('common.somethingWentWrong', 'Something went wrong')
  const resolvedMessage =
    message ||
    t(
      'common.unexpectedError',
      'We encountered an unexpected error while loading this data. Please try again.'
    )

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-2xl border border-danger/30 bg-danger/5',
        className
      )}
    >
      <div className="w-14 h-14 rounded-2xl bg-danger/10 text-danger flex items-center justify-center mb-4">
        <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          />
        </svg>
      </div>
      <h3 className="text-base font-bold text-text-primary mb-1">{resolvedTitle}</h3>
      <p className="text-xs text-text-secondary max-w-sm mb-6 leading-relaxed">{resolvedMessage}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {retryLabel || t('common.retry', 'Try Again')}
        </Button>
      )}
    </div>
  )
}
